import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createHmac} from 'node:crypto';
import {allowedDestination,basic,createGate,destination,gateName,guardedProfile,makeChannel,targets,tunnel,verifyChannel} from '../lib/work-gateway.mjs';
import {authorize,blankWork,groupName,rejectOnly,reviewWork} from '../lib/work-lines.mjs';

const local='127.0.0.1', authority='asset.example.invalid:443';
const sign=(kind,text)=>createHmac('sha256','offline-fixture').update(kind+'\0'+text).digest('hex');
const ticket=sign('ticket','first'), nextTicket=sign('ticket','second');
const credential=(password=ticket,user='am-solo-claude')=>basic(user,password);
function deferred(){
  let resolve;
  const promise=new Promise(r=>{resolve=r});
  return {promise,resolve};
}
function deadline(promise,label='condition'){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('Timed out waiting for '+label)),2500);
  })]).finally(()=>clearTimeout(timer));
}

// Real HTTP CONNECT at both loopback boundaries. The mock private listener only echoes
// incoming bytes. The requested authority is never resolved or used to open a socket.
async function fixture(t,authorityOverride=authority){
  const authority=authorityOverride;
  const sockets=new Set(),servers=[],attempts=[],checks=[],exclusions=[],upstreams=[];
  const track=socket=>{
    sockets.add(socket);socket.once('close',()=>sockets.delete(socket));socket.on('error',()=>{});
  };
  const serve=async handler=>{
    const server=http.createServer((req,res)=>res.writeHead(405).end());
    servers.push(server);
    server.on('connection',track);
    server.on('connect',handler);
    server.listen(0,local);
    await once(server,'listening');
    assert.equal(server.address().address,local);
    return server.address().port;
  };
  const clock={now:10000};
  const password=sign('private','synthetic');
  const privatePort=await serve((req,socket,head)=>{
    if(req.headers['proxy-authorization']!==basic('am-local',password)||req.url!==authority){
      socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');return;
    }
    upstreams.push(socket);
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if(head.length)socket.write(head);
    socket.on('data',data=>socket.write(data));
  });
  const channel=(leaf='A',endpoint=ticket)=>({
    id:'claude',kind:'solo',target:'claude.ai',leaf,endpoint,
    key:sign('channel',leaf+endpoint),password,port:privatePort,
    exit:sign('exit','8.8.8.8'),country:'US',until:clock.now+10000
  });
  const f={
    clock,channel,attempts,checks,exclusions,upstreams,current:channel(),verify:async()=> 'ok',
    exclude:()=>{f.current=null},connect:(c,host)=>tunnel(c,host,1000)
  };
  const gate=createGate({
    resolve:(id,kind)=>id==='claude'&&kind==='solo'?f.current:null,
    verify:c=>{checks.push(c.leaf);return f.verify(c)},
    exclude:(c,e)=>{exclusions.push([c.leaf,e]);f.exclude(c,e)},
    connect:(c,host)=>{
      assert.equal(c.port,privatePort);
      assert.equal(host,authority);
      attempts.push(c.leaf);
      return f.connect(c,host);
    },
    now:()=>clock.now,ttl:1000,interval:60000
  });
  t.after(async()=>{
    gate.stop();
    for(const socket of sockets)socket.destroy();
    await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve))));
  });
  const panelPort=await serve(gate.accept);
  f.gate=gate;
  f.info=()=>gate.info('claude','solo');
  f.client=(auth=credential(),path=authority)=>deadline(new Promise((resolve,reject)=>{
    const req=http.request({
      host:local,port:panelPort,method:'CONNECT',path,agent:false,
      headers:{Host:path,...(auth?{'Proxy-Authorization':auth}:{})}
    });
    req.on('socket',track);
    req.once('error',reject);
    req.once('connect',(res,socket,head)=>{
      const closed=new Promise(done=>socket.once('close',done));
      socket.resume();
      resolve({status:res.statusCode,socket,head,closed});
    });
    req.end();
  }),'CONNECT');
  return f;
}

test('valid CONNECT carries bytes only through the authenticated local private listener',async t=>{
  const f=await fixture(t);
  const r=await f.client();
  assert.equal(r.status,200);
  assert.equal(r.head.length,0);
  assert.deepEqual(f.info(),{at:10000,expires:11000,open:1});
  const echo=once(r.socket,'data');
  r.socket.write('loopback');
  assert.equal((await deadline(echo))[0].toString(),'loopback');
  assert.deepEqual(f.attempts,['A']);
  assert.equal(f.upstreams.length,1);
});

test('invalid credentials, wrong service/kind and restricted destinations never start verification or a tunnel',async t=>{
  const f=await fixture(t);
  for(const bad of ['', 'Basic AAAA', 'Bearer example',credential(nextTicket),
    credential(ticket,'am-all-claude'),credential(ticket,'am-solo-chatgpt'),credential(ticket,'am-solo-unknown')]){
    assert.equal((await f.client(bad)).status,403);
  }
  for(const path of ['127.0.0.1:443','localhost:80','169.254.1.1:80','10.0.0.1:443',
    'printer.local:443','foo.internal:80','[::1]:443','host.test:65536','a@b.test:80']){
    assert.equal(destination(path),'');
  }
  assert.equal((await f.client(credential(),'127.0.0.1:443')).status,403);
  assert.deepEqual([f.checks,f.attempts,f.upstreams],[[],[],[]]);
});

test('renewing approval closes old connections, rejects the old ticket and checks the new ticket',async t=>{
  const f=await fixture(t);
  const first=await f.client();
  f.current=f.channel('A',nextTicket);
  f.gate.invalidate();
  await deadline(first.closed,'previous stream close');
  assert.equal(f.info(),null);
  assert.equal((await f.client()).status,403);
  assert.equal((await f.client(credential(nextTicket))).status,200);
  assert.deepEqual(f.checks,['A','A']);
});

test('concurrent clients share one preflight and one active retest, failure immediately drops every stream',async t=>{
  const f=await fixture(t);
  const first=deferred(),started=deferred();
  f.verify=()=>{started.resolve();return first.promise};
  const requests=Array.from({length:6},()=>f.client());
  await deadline(started.promise);
  assert.deepEqual(f.attempts,[]);
  first.resolve('ok');
  const clients=await Promise.all(requests);
  assert(clients.every(x=>x.status===200));
  assert.deepEqual(f.checks,['A']);
  assert.equal(f.info().open,6);
  const retest=deferred();
  f.verify=()=>retest.promise;
  f.clock.now+=701;
  f.gate.tick();f.gate.tick();
  assert.deepEqual(f.checks,['A','A']);
  retest.resolve('changed');
  await deadline(Promise.all(clients.map(c=>c.closed)),'all streams closed');
  assert.equal(f.info(),null);
  assert.deepEqual(f.exclusions,[['A','changed']]);
  assert.equal((await f.client()).status,403);
  assert.equal(f.attempts.length,6);
});

test('revoking while the initial probe is pending prevents dial, even on a late success',async t=>{
  const f=await fixture(t);
  const begun=deferred(),answer=deferred();
  f.verify=()=>{begun.resolve();return answer.promise};
  const pending=f.client();
  await deadline(begun.promise);
  f.current=null;
  f.gate.invalidate();
  answer.resolve('ok');
  assert.equal((await pending).status,403);
  assert.deepEqual(f.attempts,[]);
  assert.equal(f.info(),null);
});

test('late failed retest cannot exclude a replacement approval',async t=>{
  const f=await fixture(t);
  const active=await f.client(),answer=deferred();
  f.verify=()=>answer.promise;
  f.clock.now+=702;
  f.gate.tick();
  assert.equal(f.checks.length,2);
  f.current=f.channel('B',nextTicket);
  f.gate.invalidate();
  await deadline(active.closed);
  answer.resolve('changed');
  f.verify=async()=> 'ok';
  assert.equal((await f.client(credential(nextTicket))).status,200);
  assert.deepEqual(f.exclusions,[]);
  assert.deepEqual(f.attempts,['A','B']);
});

test('a change while dialing closes the candidate and never returns 200 for the revoked stream',async t=>{
  const f=await fixture(t);
  const begun=deferred(),release=deferred();
  f.connect=async(c,host)=>{
    const up=await tunnel(c,host,1000);
    begun.resolve(up);
    await release.promise;
    return up;
  };
  const pending=f.client();
  const socket=await deadline(begun.promise);
  f.current=null;
  f.gate.invalidate();
  release.resolve();
  assert.equal((await pending).status,403);
  assert(socket.destroyed);
});

test('whitelist transfer is limited to the same approval and independently rechecks the next leaf',async t=>{
  const f=await fixture(t);
  f.verify=async c=>c.leaf==='A'?'changed':'ok';
  f.exclude=()=>{f.current=f.channel('B')};
  assert.equal((await f.client()).status,200);
  assert.deepEqual(f.exclusions,[['A','changed']]);
  assert.deepEqual(f.checks,['A','B']);
  assert.deepEqual(f.attempts,['B']);
  f.current=f.channel('A');
  f.gate.invalidate();
  assert.equal((await f.client()).status,403);
  assert.deepEqual(f.attempts,['B']);
});

test('a different approval cannot be substituted after failure, even if its leaf is eligible',async t=>{
  const f=await fixture(t);
  f.verify=async()=> 'service';
  f.exclude=()=>{f.current=f.channel('B',nextTicket)};
  assert.equal((await f.client()).status,403);
  assert.deepEqual(f.checks,['A']);
  assert.deepEqual(f.attempts,[]);
});

test('unreachable destination rechecks the channel without blacklisting a healthy exit',async t=>{
  const f=await fixture(t);
  f.connect=async()=>{throw Error('fixture unavailable')};
  assert.equal((await f.client()).status,403);
  assert.deepEqual(f.checks,['A','A']);
  assert.deepEqual(f.exclusions,[]);
});

test('loss of the local exclusion store cannot reopen a rejected channel',async t=>{
  const f=await fixture(t);
  f.verify=async()=>{throw Error('probe offline')};
  f.exclude=()=>{throw Error('store offline')};
  assert.equal((await f.client()).status,403);
  assert.equal((await f.client()).status,403);
  assert.deepEqual(f.exclusions,[['A','unconfirmed']]);
  assert.deepEqual(f.checks,['A']);
  assert.deepEqual(f.attempts,[]);
});

test('lease expiry closes active sockets while an inconclusive check is still pending',async t=>{
  const f=await fixture(t);
  const r=await f.client(),late=deferred();
  f.verify=()=>late.promise;
  f.clock.now+=701;
  f.gate.tick();
  f.clock.now+=299;
  f.gate.tick();
  await deadline(r.closed);
  assert.equal(f.info(),null);
  late.resolve('unconfirmed');
});

test('stopping the gateway fences pending verification and cannot reopen a lease',async t=>{
  const f=await fixture(t);
  const started=deferred(),late=deferred();
  f.verify=()=>{started.resolve();return late.promise};
  const request=f.client();
  await deadline(started.promise);
  f.gate.stop();
  late.resolve('ok');
  assert.notEqual((await request).status,200);
  assert.deepEqual(f.attempts,[]);
  assert.equal(f.info(),null);
});

function verification(changes={},overrides={}){
  const c={id:'claude',target:'claude.ai',country:'US',exit:sign('exit','8.8.8.8'),...overrides};
  const reports={
    'speed.cloudflare.com':{ip:'8.8.8.8',country:'US'},
    'api.ip.sb':{ip:'8.8.8.8',country_code:'US'},
    'ipinfo.io':{ip:'8.8.8.8',country:'US'},
    'claude.ai':true,...changes
  };
  const calls=[];
  const read=async(channel,host,path,head)=>{
    calls.push([host,path,head]);
    assert.equal(channel,c);
    const answer=reports[host];
    if(answer instanceof Error)throw answer;
    return answer;
  };
  return {calls,result:verifyChannel(c,sign,read)};
}
test('independent concordant evidence and successful service probe are both required',async()=>{
  const {calls,result}=verification();
  assert.equal(await result,'ok');
  assert.deepEqual(calls,[['speed.cloudflare.com','/cdn-cgi/trace',undefined],['api.ip.sb','/geoip',undefined],['claude.ai','/',true]]);
  const backup=verification({'speed.cloudflare.com':new Error('offline')});
  assert.equal(await backup.result,'ok');
  assert(backup.calls.some(([host])=>host==='ipinfo.io'));
  for(const [reports,expected] of [
    [{'api.ip.sb':null,'ipinfo.io':null},'unconfirmed'],
    [{'speed.cloudflare.com':{ip:'1.1.1.1',country:'US'}},'changed'],
    [{'api.ip.sb':{ip:'8.8.8.8',country_code:'JP'}},'country'],
    [{'speed.cloudflare.com':{ip:'127.0.0.1',country:'US'}},'unconfirmed'],
    [{'claude.ai':false},'service'],
    [{'claude.ai':new Error('offline')},'service'],
    [{'claude.ai':{status:200}},'service']
  ])assert.equal(await verification(reports).result,expected);
  assert.equal(await verification({},{exit:sign('exit','1.1.1.1')}).result,'changed');
  for(const c of [{exit:''},{target:'example.invalid'}]){
    const invalid=verification({},c);
    assert.equal(await invalid.result,'unconfirmed');
    assert.equal(invalid.calls.length,0);
  }
});

test('a country report with no IP does not corroborate a second IP-only source',async()=>{
  const x=verification({'speed.cloudflare.com':{country:'US'},'api.ip.sb':{ip:'8.8.8.8'}});
  assert.notEqual(await x.result,'ok');
});

function sample(){
  const now=Date.now(),doc=blankWork();
  const nodes=['Alpha','Bravo','Charlie'].map(leaf=>{
    const name='[Demo] '+leaf;
    return {key:sign('node',leaf),digest:sign('line',leaf),name,country:'US',home:true,pass:{claude:true},
      observedAt:now-1000,validUntil:now+60000,serviceUntil:now+45000,
      yamlBlock:'  - {name: "'+name+'", type: trojan, server: demo.invalid, port: 443, password: "demo-'+leaf+'"}'};
  });
  const keys=nodes.slice(0,2).map(n=>n.key);
  authorize(doc,nodes,{service:'claude',revision:0,mode:'approved',keys,requireHome:true},now);
  Object.assign(doc.plans.claude,{approval:ticket,target:'claude.ai'});
  const decisions=reviewWork(doc,nodes,now);
  const yaml=['mode: rule','proxies:',...nodes.map(n=>n.yamlBlock),'proxy-groups:',
    '  - name: "Daily"','    type: select','    proxies:','      - "DIRECT"','rules:','  - MATCH,Daily',''].join('\n');
  return {doc,nodes,decisions,yaml,evidence:new Map(nodes.map(n=>[n.key,sign('exit','8.8.8.8')]))};
}
test('solo and combined profiles expose exactly the permitted listeners, guard group and distinct credentials',()=>{
  const snap=sample();
  const solo=makeChannel(snap,'claude','solo',sign),all=makeChannel(snap,'claude','all',sign);
  assert.notEqual(solo.endpoint,all.endpoint);
  assert.notEqual(solo.port,all.port);
  assert.equal(solo.until,snap.nodes[0].serviceUntil);
  for(const [id,c] of [['claude',solo],['all',all]]){
    const src=guardedProfile(id,snap,sign,25599);
    assert.notEqual(src,rejectOnly);
    assert.equal(src.match(/listen: 127\.0\.0\.1/g)?.length,2);
    assert(src.includes('password: "'+c.endpoint+'"'));
    assert(src.includes('password: "'+c.password+'"'));
    assert(src.includes('username: "am-'+c.kind+'-claude"'));
    const name=groupName('claude',snap.decisions.claude);
    const group=src.split('  - name: "'+name+'"\n')[1].split('\n').slice(0,3);
    assert.deepEqual(group,['    type: select','    proxies:','      - "'+gateName('claude',c.endpoint)+'"']);
    if(id==='claude')assert.doesNotMatch(src,/Charlie|DIRECT|fallback|url-test/);
  }
  assert.equal(guardedProfile('claude',snap,sign,solo.port),rejectOnly);
  snap.doc.plans.claude.excluded=[snap.nodes[0].key];
  snap.decisions=reviewWork(snap.doc,snap.nodes);
  const second=makeChannel(snap,'claude','solo',sign);
  assert.equal(second.endpoint,solo.endpoint);
  assert.notEqual(second.key,solo.key);
  assert.notEqual(second.port,solo.port);
  assert.doesNotMatch(guardedProfile('claude',snap,sign,25599),/Alpha|Charlie/);
  snap.evidence.clear();
  assert.equal(guardedProfile('claude',snap,sign,25599),rejectOnly);
});

test('suspended timers cannot pass application bytes after expiry or clock rollback',async t=>{
  for(const jump of [1001,-1]){
    const f=await fixture(t),user=await f.client();
    assert.equal(user.status,200);
    let touched=false;
    f.upstreams[0].on('data',()=>{touched=true});
    f.clock.now+=jump;
    user.socket.write('should-not-be-forwarded');
    await deadline(user.closed,'expired in-flight stream');
    assert.equal(touched,false);
  }
});

test('unknown hosts, raw IPs and third-party logins cannot trigger even the verifier in limited mode',async t=>{
  const f=await fixture(t,'api.anthropic.com:443');
  f.current.limitHosts=true;
  for(const path of ['evilclaude.ai:443','claude.ai.invalid:443','www.google.com:443','accounts.google.com:443',
    '8.8.8.8:443','claude.ai:8443','chatgpt.com:443','claude.ai.:443']){
    assert.equal((await f.client(credential(),path)).status,403,path);
  }
  assert.deepEqual(f.checks,[]);
  assert.deepEqual(f.attempts,[]);
  assert.deepEqual(f.exclusions,[]);
  const good=await f.client(credential(),'Api.ANTHROPIC.com:443');
  assert.equal(good.status,200);
  assert.deepEqual(f.checks,['A']);
  assert.deepEqual(f.attempts,['A']);
  assert.equal((await f.client(credential(),'accounts.google.com:443')).status,403);
  assert.equal(f.attempts.length,1,'warm lease cannot bypass domain checks');
});

test('limited AI channels accept exact official suffixes only',()=>{
  const c={id:'chatgpt',target:'chatgpt.com',limitHosts:true};
  for(const host of ['chatgpt.com','api.openai.com','cdn.oaistatic.com','files.oaiusercontent.com']){
    assert.equal(allowedDestination(c,host+':443'),host+':443');
  }
  for(const host of ['chatgpt.com.attacker.invalid','notopenai.com','chatgpt.com@evil.test','chatgpt.com.',
    'chatgpt..com','chatgpt%2ecom','xn--chatgpt-123.com','openai.com/','foo:443@openai.com','evil.openai.com#','::1']){
    assert.equal(allowedDestination(c,host+':443'),'',host);
  }
  assert.equal(allowedDestination({...c,target:'unknown.test'},'openai.com:443'),'');
  assert.equal(allowedDestination({...c,limitHosts:'false'},'openai.com:443'),'');
  assert.equal(allowedDestination({...c,limitHosts:false},authority),authority);
  assert.equal(allowedDestination({id:'claude'},authority),authority);
});

test('social, store and payment channels only authorize the chosen official target',()=>{
  assert.deepEqual(targets.social,['x.com','facebook.com','instagram.com','tiktok.com','youtube.com',
    'linkedin.com','reddit.com','whatsapp.com','discord.com']);
  for(const id of ['store','pay','social']){
    const allowed=targets[id];
    for(const [idx,target] of allowed.entries()){
      const c={id,target,limitHosts:true};
      assert.equal(allowedDestination(c,target+':443'),target+':443');
      assert.equal(allowedDestination(c,'www.'+target+':443'),'www.'+target+':443');
      assert.equal(allowedDestination(c,allowed[(idx+1)%allowed.length]+':443'),'');
      assert.equal(allowedDestination(c,'not'+target+':443'),'');
      assert.equal(allowedDestination(c,target+'.invalid:443'),'');
    }
  }
  for(const [target,host] of [['facebook.com','business.facebook.com'],['facebook.com','adsmanager.facebook.com'],['tiktok.com','seller-us.tiktok.com']]){
    assert.equal(allowedDestination({id:'social',target,limitHosts:true},host+':443'),'');
    assert.equal(allowedDestination({id:'store',target:host,limitHosts:true},host+':443'),host+':443');
  }
});

test('legacy endpoints remain byte-compatible while explicit preference changes rotate both credentials',()=>{
  const x=sample(),p=x.doc.plans.claude;
  const make=()=>makeChannel(x,'claude','solo',sign);
  const old=make();
  const expected=sign('work-inlet',JSON.stringify(['claude','solo',p.approval,p.target,p.mode,p.keys,p.requireHome,p.scope]));
  assert.equal(old.endpoint,expected);
  assert.equal(old.port,36000+80*(parseInt(expected.slice(0,6),16)%150));
  assert.equal(old.limitHosts,false);
  p.limitHosts=true;
  assert.equal(make(),undefined,'a stale decision may not bypass the new setting');
  x.decisions=reviewWork(x.doc,x.nodes);
  const on=make();
  assert.equal(on.limitHosts,true);
  p.limitHosts=false;
  x.decisions=reviewWork(x.doc,x.nodes);
  const off=make();
  assert.equal(off.limitHosts,false);
  for(const k of ['key','endpoint','password'])assert.equal(new Set([old[k],on[k],off[k]]).size,3);
  const y=guardedProfile('claude',x,sign,25599);
  assert(!y.includes(old.endpoint)&&!y.includes(on.endpoint)&&y.includes(off.endpoint));
  for(const bad of [1,0,'false','true',{},[],null]){
    assert.throws(()=>authorize(x.doc,x.nodes,{mode:'strict',service:'claude',keys:[x.nodes[0].key],
      revision:x.doc.revision,requireHome:true,limitHosts:bad}));
    const corrupt=structuredClone(x.doc);corrupt.plans.claude.limitHosts=bad;
    assert.throws(()=>reviewWork(corrupt,x.nodes));
  }
});

test('all six services, both profile kinds and eight choices have disjoint ports even with an identical bucket',()=>{
  const x=sample(),doc=blankWork(),ports=new Set();
  const nodes=Array.from({length:8},(_,i)=>({...x.nodes[0],pass:{claude:true,chatgpt:true,gemini:true},
    key:sign('id',String(i)),digest:sign('digest',String(i))}));
  for(const [service,roots] of Object.entries(targets)){
    authorize(doc,nodes,{service,mode:'approved',keys:nodes.map(n=>n.key),revision:doc.revision,requireHome:true,limitHosts:true});
    Object.assign(doc.plans[service],{approval:sign('ticket',service),target:roots[0]});
  }
  const decisions=reviewWork(doc,nodes);
  const sameBucket=(k,v)=>'000000'+sign(k,v).slice(6);
  for(const id of Object.keys(targets)){
    for(const kind of ['solo','all'])for(const n of nodes){
      decisions[id].picked=n.key;
      const c=makeChannel({doc,decisions,nodes},id,kind,sameBucket);
      assert.ok(c&&c.port>=33000&&c.port<48000);
      assert(!ports.has(c.port),id+' '+kind+' '+c.port);
      ports.add(c.port);
    }
  }
  assert.equal(ports.size,96);
});

test('combined profile rejects declared local port collisions',()=>{
  const x=sample(),port=makeChannel(x,'claude','all',sign).port;
  for(const line of ['mixed-port: '+port,'socks-port: '+port,'external-controller: "127.0.0.1:'+port+'"',
    'dns:\n  listen: 127.0.0.1:'+port]){
    assert.equal(guardedProfile('all',{...x,yaml:line+'\n'+x.yaml},sign,25599),rejectOnly);
  }
});

test('social eligibility uses the platform check instead of an unrelated AI deadline',()=>{
  const x=sample(),doc=blankWork(),n=x.nodes[0];
  n.pass={};n.serviceUntil=NaN;
  authorize(doc,x.nodes,{service:'social',revision:0,mode:'strict',keys:[n.key],requireHome:true,limitHosts:true});
  Object.assign(doc.plans.social,{approval:ticket,target:'linkedin.com'});
  const snap={...x,doc,decisions:reviewWork(doc,x.nodes)};
  const c=makeChannel(snap,'social','solo',sign);
  assert.equal(c.until,n.validUntil);
  assert.equal(c.target,'linkedin.com');
  assert.equal(c.limitHosts,true);
  const profile=guardedProfile('social',snap,sign,25599);
  assert.match(profile,/AM-Guard-social-/);
  assert.match(profile,/am-solo-social/);
  assert.doesNotMatch(profile,/DIRECT|fallback|url-test/);
});

test('combined media and store scope puts business subdomains ahead of broader social suffixes',()=>{
  const x=sample(),doc=blankWork();
  for(const [service,target] of [['social','facebook.com'],['store','business.facebook.com']]){
    authorize(doc,x.nodes,{service,mode:'strict',revision:doc.revision,keys:[x.nodes[0].key],requireHome:true,limitHosts:true});
    Object.assign(doc.plans[service],{approval:sign('ticket',service),target});
  }
  const snap={...x,doc,decisions:reviewWork(doc,x.nodes)};
  const profile=guardedProfile('all',snap,sign,25599);
  const business=profile.indexOf('DOMAIN-SUFFIX,business.facebook.com,AM-Work-store-');
  const social=profile.indexOf('DOMAIN-SUFFIX,facebook.com,AM-Work-social-');
  assert(business>0&&social>business);
});
