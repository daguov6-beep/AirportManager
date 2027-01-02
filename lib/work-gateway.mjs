// A downloaded work profile cannot decide that its approval is still valid.
// Only streams entering this process are controlled. Never change system proxy or TUN.
import http from 'node:http';
import tls from 'node:tls';
import {Transform} from 'node:stream';
import {timingSafeEqual} from 'node:crypto';
import {publicAddress} from './ip-lookup.mjs';
import {collectExitEvidence} from './purity.mjs';
import {scopes,isBusiness,profileFor,reason,rejectOnly,groupName} from './work-lines.mjs';

export const targets={
  claude:['claude.ai'],chatgpt:['chatgpt.com'],gemini:['gemini.google.com'],
  store:[...scopes.store[0]],pay:[...scopes.pay[0]],social:[...scopes.social[0]]
};
const targetOnly=new Set(['store','pay','social']);
// Keep the first five services' old port numbers intact. Their 80-slot
// buckets are already full (5 services × 2 profile types × 8 choices).
const slots=['claude','chatgpt','gemini','store','pay'];
function listenerPort(id,kind,index,endpoint){
  if(index<0||index>=8)return 0;
  const bucket=parseInt(endpoint.slice(0,6),16)%150;
  const offset=(kind==='all'?8:0)+index;
  if(id==='social')return 33000+16*bucket+offset;
  const i=slots.indexOf(id);
  return i<0?0:36000+80*bucket+16*i+offset;
}
const secret=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const same=(a,b)=>secret(a)&&secret(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const local=x=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(x);
export const gateName=(id,ticket)=>'AM-Guard-'+id+'-'+ticket.slice(0,16);
export const basic=(user,password)=>'Basic '+Buffer.from(user+':'+password).toString('base64');
export function makeChannel(snap,id,kind,sign){
  if(!isBusiness(id)||!['all','solo'].includes(kind))return;
  const p=snap.doc.plans[id],d=snap.decisions[id];
  if(!d?.picked||!p||p.held||!secret(p.approval)||!targets[id].includes(p.target)||
     (p.limitHosts!==undefined&&typeof p.limitHosts!=='boolean')||d.limitHosts!==(p.limitHosts===true))return;
  const index=p.keys.indexOf(d.picked),node=snap.nodes.find(n=>n.key===d.picked);
  if(index<0||reason(node,id,p.requireHome))return;
  const fields=[id,kind,p.approval,p.target,p.mode,p.keys,p.requireHome,p.scope];
  // Only old records without a preference use the historic inlet key.
  if(p.limitHosts!==undefined)fields.push(p.limitHosts);
  const endpoint=sign('work-inlet',JSON.stringify(fields));
  const key=sign('work-channel',endpoint+'|'+d.picked);
  if(!secret(endpoint)||!secret(key))return;
  // The listener accepts loopback clients holding this approval's private credential.
  const port=listenerPort(id,kind,index,endpoint);
  if(!port)return;
  const password=sign('work-private',key);
  const until=Math.min(node.validUntil,targetOnly.has(id)?Infinity:node.serviceUntil);
  if(!Number.isFinite(until)||!secret(password))return;
  return {id,kind,endpoint,port,password,key,until,nodeKey:node.key,approval:p.approval,target:p.target,
    limitHosts:p.limitHosts===true,country:node.country,exit:snap.evidence?.get(node.key),leaf:node.name};
}

// Make the local HTTP gateway the *only* member of each protected group. The
// private listener dials just its one named leaf, never the user's default selector.
export function guardedProfile(id,snap,sign,panelPort){
  if(!Number.isInteger(panelPort)||panelPort<1||panelPort>65535)return rejectOnly;
  const {doc,nodes,decisions,yaml}=snap,kind=id==='all'?'all':'solo';
  let src=profileFor(id,decisions,nodes,yaml);
  if(src===rejectOnly||/^listeners\s*:/m.test(src)||/AM-(Guard|Loop)-/.test(src))return rejectOnly;
  const inject=[],listeners=[],ports=new Set([panelPort]),extra=new Map();
  // Never silently pick a new channel port. The downloaded profile and the
  // running gateway derive the same port from the user's authorization.
  for(const m of src.matchAll(/^(?:port|mixed-port|redir-port|socks-port|tproxy-port|external-controller(?:-tls)?|  listen):[ \t]*["']?(?:[^'"\r\n]*:)?(\d+)["']?[ \t]*(?:#[^\n]*)?$/gm)){
    ports.add(Number(m[1]));
  }
  for(const s of (kind==='all'?Object.keys(decisions).sort():[id])){
    const d=decisions[s];
    if(!d?.picked)continue;
    const c=makeChannel(snap,s,kind,sign);
    if(!c||!secret(c.exit))return rejectOnly;
    const g=groupName(s,d),guard=gateName(s,c.endpoint);
    const find=['  - name: '+JSON.stringify(g),'    type: select','    proxies:','      - '+JSON.stringify(c.leaf)].join('\n')+'\n';
    if(src.split(find).length!==2)return rejectOnly;
    src=src.replace(find,()=>find.slice(0,find.lastIndexOf('      - '))+'      - '+JSON.stringify(guard)+'\n');
    inject.push('  - name: '+JSON.stringify(guard),'    type: http','    server: 127.0.0.1','    port: '+panelPort,
      '    username: "am-'+kind+'-'+s+'"','    password: "'+c.endpoint+'"','    udp: false');
    for(const key of d.keys){
      if(doc.plans[s].excluded?.includes(key))continue;
      const n=nodes.find(n=>n.key===key);
      if(reason(n,s,d.requireHome))continue;
      const sub=makeChannel({...snap,decisions:{...decisions,[s]:{...d,picked:key}}},s,kind,sign);
      if(!sub||ports.has(sub.port))return rejectOnly;
      ports.add(sub.port);
      if(kind==='solo'&&key!==d.picked)extra.set(n.name,n.yamlBlock);
      listeners.push('  - name: "AM-Loop-'+s+'-'+sub.key.slice(0,16)+'"','    type: http','    listen: 127.0.0.1',
        '    port: '+sub.port,'    proxy: '+JSON.stringify(n.name),'    users:','      - username: am-local','        password: "'+sub.password+'"');
    }
  }
  if(!listeners.length)return kind==='all'&&!Object.values(decisions).some(p=>p.picked)?src:rejectOnly;
  if(!/^proxies:[ \t]*\n/m.test(src))return rejectOnly;
  if(extra.size)src=src.replace(/^proxy-groups:[ \t]*\n/m,head=>[...extra.values()].join('\n')+'\n'+head);
  return src.replace(/^proxies:[ \t]*\n/m,head=>'listeners:\n'+listeners.join('\n')+'\n'+head+inject.join('\n')+'\n');
}

export function destination(value){
  if(typeof value!=='string'||value.length>261)return '';
  const m=value.match(/^([A-Za-z0-9.-]+):([1-9][0-9]{0,4})$/);
  if(!m||Number(m[2])>65535)return '';
  const h=m[1].toLowerCase();
  if(!publicAddress(h)&&(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(h)
     ||/\.(?:localhost|local|internal|lan|home|arpa|onion)$/.test(h)))return '';
  return h+':'+m[2];
}

// Check the actual CONNECT authority, not a UI label or an HTTP Host header.
// A strict profile intentionally blocks other login providers and third-party
// assets. Protocol-internal exit verification uses separate fixed targets.
const within=(host,suffix)=>host===suffix||host.endsWith('.'+suffix);
export function allowedDestination(channel,authority){
  const clean=destination(authority);
  if(!clean||!channel)return '';
  if(channel.limitHosts===undefined||channel.limitHosts===false)return clean;
  const {id,target}=channel;
  if(channel.limitHosts!==true||!isBusiness(id)||!targets[id].includes(target))return '';
  const [host,port]=clean.split(':');
  if(port!=='443'||host.length>253)return '';
  if(id==='social'&&scopes.store[0].some(root=>within(host,root)))return '';
  const allowed=targetOnly.has(id)?[target]:scopes[id][0];
  return allowed.some(root=>within(host,root))?clean:'';
}

export function tunnel(c,authority,timeout=5500){
  return new Promise((resolve,reject)=>{
    let done=false;
    const req=http.request({host:'127.0.0.1',port:c.port,method:'CONNECT',path:authority,agent:false,
      headers:{Host:authority,'Proxy-Authorization':basic('am-local',c.password)}});
    const fail=()=>{if(done)return;done=true;clearTimeout(timer);req.destroy();reject(Error('工作通道不可达'))};
    const timer=setTimeout(fail,timeout);
    req.on('error',fail);
    req.on('connect',(response,socket,head)=>{
      if(done||response.statusCode!==200||head.length){socket.destroy();return fail()}
      clearTimeout(timer);done=true;socket.on('error',()=>socket.destroy());resolve(socket);
    });
    req.end();
  });
}

// All checks go over the same single-leaf listener, without any current account
// cookies, automatic redirects, environment proxy, system DNS or direct fallback.
async function inspect(c,host,path,head=false){
  const raw=await tunnel(c,host+':443',3200);
  return new Promise(resolve=>{
    let request,done=false;
    const socket=tls.connect({socket:raw,servername:host,rejectUnauthorized:true,ALPNProtocols:['http/1.1']});
    const finish=v=>{if(done)return;done=true;clearTimeout(timer);request?.destroy();socket.destroy();resolve(v)};
    const timer=setTimeout(()=>finish(null),3800);
    socket.on('error',()=>finish(null));
    socket.on('secureConnect',()=>{
      if(!socket.authorized)return finish(null);
      request=http.request({host,path,method:head?'HEAD':'GET',createConnection:()=>socket,
        headers:{Host:host,'Accept-Encoding':'identity',Connection:'close'}},r=>{
        if(head)return finish(r.statusCode>=200&&r.statusCode<400);
        if(r.statusCode!==200)return finish(null);
        let body='';
        r.setEncoding('utf8');
        r.on('data',s=>{body+=s;if(body.length>65536)finish(null)});
        r.on('error',()=>finish(null));
        r.on('end',()=>{
          if(host==='speed.cloudflare.com'){
            const ips=[...body.matchAll(/^ip=([^\r\n]*)$/gm)];
            return finish({ip:ips.length===1?ips[0][1]:'',country:body.match(/^loc=([A-Z]{2})\s*$/m)?.[1]});
          }
          try{finish(JSON.parse(body))}catch{finish(null)}
        });
      });
      request.on('error',()=>finish(null));request.end();
    });
  });
}
export async function verifyChannel(c,sign,read=inspect){
  if(!secret(c.exit)||!targets[c.id]?.includes(c.target))return 'unconfirmed';
  const get=async(...args)=>{try{return await read(c,...args)}catch{return null}};
  const [trace,ipSb,service]=await Promise.all([
    get('speed.cloudflare.com','/cdn-cgi/trace'),get('api.ip.sb','/geoip'),get(c.target,'/',true)
  ]);
  const ipInfo=(!trace?.ip||!ipSb?.ip)?await get('ipinfo.io','/json'):null;
  const proof=collectExitEvidence({trace,ipSb,ipInfo},ip=>sign('exit',ip));
  if(proof.exitConflict||proof.exitProof&&!same(c.exit,proof.exitProof))return 'changed';
  if(!proof.exitProof||proof.exitSources<2)return 'unconfirmed';
  const countries=[trace?.ip&&trace.country,ipSb?.ip&&ipSb.country_code,ipInfo?.ip&&ipInfo.country].filter(Boolean);
  if(countries.length<2||countries.some(x=>x!==c.country))return 'country';
  if(service!==true)return 'service';
  return 'ok';
}

function parseClient(req){
  if(!local(req.socket.remoteAddress)||!local(req.socket.localAddress)||!destination(req.url))return;
  const raw=req.headers['proxy-authorization'];
  if(typeof raw!=='string'||!/^Basic [\w+/=]{80,150}$/i.test(raw))return;
  const parts=Buffer.from(raw.slice(6),'base64').toString('ascii').match(/^am-(solo|all)-([a-z]+):([0-9a-f]{64})$/);
  if(!parts||!isBusiness(parts[2]))return;
  return {kind:parts[1],id:parts[2],endpoint:parts[3]};
}
function deny(s){
  if(!s.destroyed)s.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
}
export function createGate({resolve,verify,exclude,connect=tunnel,now=Date.now,ttl=60000,interval=3000}){
  const channels=new Map(), leases=new Map(),checking=new Map(),failed=new Set();
  let timer,opening=0,stopped=false;
  const match=(a,b)=>a&&b&&same(a.key,b.key)&&a.until>now()&&b.until>now()&&same(a.exit,b.exit);
  function live(c){
    if(stopped)return false;
    try{const latest=resolve(c.id,c.kind);return !failed.has(c.key)&&match(c,latest)}catch{return false}
  }
  function close(c){
    leases.delete(c.key);
    for(const pair of channels.get(c.key)?.pairs||[]){pair.down.destroy();pair.up.destroy()}
    channels.delete(c.key);
    if(!channels.size){clearInterval(timer);timer=undefined}
  }
  function revoke(c,error){
    if(!live(c))return close(c);
    failed.add(c.key);close(c);
    try{exclude(c,error)}catch{/* The in-memory deny stays until a new approval. */}
  }
  function prove(c,force=false){
    const lease=leases.get(c.key);
    if(!force&&lease&&lease.at<=now()&&now()<lease.end&&live(c))return Promise.resolve(true);
    if(checking.has(c.key))return checking.get(c.key);
    const request=(async()=>{
      const at=now();
      let verdict;
      try{verdict=await verify(c)}catch{verdict='unconfirmed'}
      if(!live(c))return false;
      if(verdict!=='ok'||now()<at||now()>=at+ttl){revoke(c,verdict);return false}
      leases.set(c.key,{at,end:Math.min(at+ttl,c.until),id:c.id,kind:c.kind});
      return true;
    })().finally(()=>checking.delete(c.key));
    checking.set(c.key,request);
    return request;
  }
  function tick(){
    for(const {c} of channels.values()){
      const l=leases.get(c.key),time=now();
      if(!live(c)||!l||time<l.at||time>=l.end){close(c);continue}
      if(time>=l.at+ttl*0.7)prove(c,true).catch(()=>close(c));
    }
    for(const [key,l] of leases)if(now()>=l.end)leases.delete(key);
  }
  async function accept(req,socket,head){
    socket.on('error',()=>socket.destroy());
    const client=parseClient(req);
    if(stopped||!client||opening>=64)return deny(socket);
    opening++;
    socket.setTimeout(24000,()=>socket.destroy());
    let up;
    try{
      for(let attempt=0;attempt<8;attempt++){
        const c=resolve(client.id,client.kind);
        if(!c||!same(client.endpoint,c.endpoint)||failed.has(c.key))return deny(socket);
        const authority=allowedDestination(c,req.url);
        if(!authority||!live(c))return deny(socket);
        if(!await prove(c)){if(failed.has(c.key))continue;return deny(socket)}
        if(socket.destroyed||!live(c))return deny(socket);
        try{up=await connect(c,authority)}catch{
          // A destination outage is not evidence that the ISP changed.
          if(!await prove(c,true)&&failed.has(c.key))continue;
          return deny(socket);
        }
        if(socket.destroyed||up.destroyed||!live(c)||!(leases.get(c.key)?.end>now())){
          up.destroy();return deny(socket);
        }
        const set=channels.get(c.key)||{c,pairs:new Set()};
        channels.set(c.key,set);
        const pair={down:socket,up};
        set.pairs.add(pair);
        const finish=()=>{
          if(!set.pairs.delete(pair))return;
          socket.destroy();pair.up.destroy();
          if(!set.pairs.size&&channels.get(c.key)===set)channels.delete(c.key);
          if(!channels.size){clearInterval(timer);timer=undefined}
        };
        socket.once('close',finish);up.once('close',finish);up.once('error',finish);
        if(!timer)timer=setInterval(tick,interval).unref();
        // The timer can be delayed by sleep or a stalled event loop. Refuse even
        // the first byte after the lease expires, in both directions.
        const streamCheck=()=>new Transform({transform(buf,enc,callback){
          const l=leases.get(c.key),time=now();
          if(stopped||!l||time<l.at||time>=l.end||time>=c.until){
            finish();callback();return;
          }
          callback(null,buf);
        }});
        const outgoing=streamCheck(),incoming=streamCheck();
        socket.setTimeout(0);
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        outgoing.pipe(up);incoming.pipe(socket);
        if(head?.length)outgoing.write(head);
        socket.pipe(outgoing);up.pipe(incoming);
        return;
      }
      deny(socket);
    }catch{up?.destroy();deny(socket)}finally{opening--}
  }
  function invalidate(){
    for(const {c} of channels.values())if(!live(c))close(c);
    for(const [key,lease] of leases){
      try{if(resolve(lease.id,lease.kind)?.key===key)continue}catch{}
      leases.delete(key);
    }
  }
  function info(id,kind){
    const c=resolve(id,kind), l=c&&leases.get(c.key);
    if(!c||!live(c)||!l||now()<l.at||now()>=l.end)return null;
    return {at:l.at,expires:l.end,open:channels.get(c.key)?.pairs.size||0};
  }
  function peek(key){
    const l=leases.get(key),t=now();
    return !stopped&&!failed.has(key)&&l&&t>=l.at&&t<l.end?{at:l.at,expires:l.end}:null;
  }
  return {accept,tick,invalidate,info,peek,stop(){
    stopped=true;
    for(const {c} of channels.values())close(c);
    clearInterval(timer);timer=undefined;leases.clear();
  }};
}
