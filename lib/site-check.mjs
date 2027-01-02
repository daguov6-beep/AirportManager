// Public HTTP diagnostics only. Do not submit credentials, mutate business
// routing, follow redirects or use system proxy / DIRECT as a fallback.
import http from 'node:http';
import tls from 'node:tls';
import {publicSites} from './site-catalog.mjs';
import {groupName,reviewWork,scopes} from './work-lines.mjs';
import {allowedDestination,gateName,makeChannel,tunnel} from './work-gateway.mjs';

const labels={
  ai:'AI 网页',api:'AI 接口',coding:'编程工具与文档',dev:'开发平台',
  social:'社交与应用',commerce:'电商与支付公开页',video:'流媒体与音乐',
  local_jp:'日本流媒体',local_us_ca:'北美流媒体',local_asia:'亚洲流媒体',local_eu_au:'欧洲澳新流媒体',
};
const categories=Object.entries(labels).map(([id,name])=>({id,name,label:name}));
const byBusiness={
  chatgpt:['chatgpt','openai_api','openai_platform','codex_docs'],
  claude:['claude','claude_api','claude_platform','claude_code'],
  gemini:['gemini','aistudio','gemini_api','antigravity'],
  social:['x','youtube','youtube_p','facebook','instagram','tiktok','reddit','linkedin','threads','discord','whatsapp','telegram','pinterest','messenger','snapchat','bluesky','signal','mastodon','line'],
  store:['amazon','amazon_seller','shopify','etsy','ebay','tiktok_shop','walmart'],
  pay:['paypal','stripe','wise'],
};
const paths={
  openai_api:'/v1/models',claude_api:'/v1/models',gemini_api:'/v1beta/models',
  mistral_api:'/v1/models',xai_api:'/v1/models',openrouter:'/api/v1/models',
  gemini:'/app',copilot_code:'/features/copilot',claude_code:'/docs',codex_docs:'/codex/',
  youtube_p:'/premium',
};
// The same host can appear under a media alias as well as its own business
// name. Use the most specific work suffix so aliases cannot bypass a pause.
const domains=Object.entries(scopes).flatMap(([id,[roots]])=>roots.map(root=>({id,root})))
  .sort((a,b)=>b.root.length-a.root.length);
const items=publicSites.map(([id,cat,name,domain,tag])=>{
  if(!Object.hasOwn(labels,cat)||!/^[\w-]+$/.test(id)||!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(domain))throw Error('站点目录无效');
  const business=domains.find(({root})=>domain===root||domain.endsWith('.'+root))?.id||
    Object.keys(byBusiness).find(s=>byBusiness[s].includes(id))||'';
  return Object.freeze({id,cat,name,domain,tag,business});
});
const sites=new Map(items.map(i=>[i.id,i]));
const media=s=>!!s&&(s.cat==='video'||s.cat.startsWith('local_'));
export const canRemoveMediaOverride=id=>typeof id==='string'&&media(sites.get(id));
export function mediaOverrides(map){
  return items.filter(i=>media(i)&&Object.hasOwn(map||{},i.id)).map(({id,name})=>({id,name}));
}
const token=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const leaf=p=>!p?.all&&/^(?:shadowsocksr?|vmess|vless|ssr?|tuic|wireguard|trojan|hysteria2?|socks5|http|anytls)$/i.test(p?.type||'');
function identity(p,name){
  if(!leaf(p)||p.name!==name||p['dialer-proxy'])return '';
  return JSON.stringify([name,p.type,p.id,p['provider-name'],p.interface,p['routing-mark']]);
}
const publicPath=i=>Object.hasOwn(paths,i.id)?paths[i.id]:'/';
function labelOf(name,index){
  // Preserve a useful local label but never expose an embedded URL or account.
  const label=String(name).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ');
  return /[:/?#@=\\]|%[0-9a-f]{2}|[a-z0-9_-]{22}/i.test(label)?'单节点 '+index:label.slice(0,88);
}
// Request paths are built internally. Even a configured remote controller
// cannot receive local credentials or initiate probes from a different host.
export function localControllers(cfg={}){
  const raw=String(cfg?.controllerUrl||'').trim();
  if(!raw&&cfg?.secret)return [];
  const addresses=raw?[raw]:['http://127.0.0.1:9090','http://127.0.0.1:9097','http://127.0.0.1:53411'];
  return addresses.flatMap(a=>{
    const m=a.match(/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})\/?$/i);
    if(!m||+m[2]>65535)return [];
    return [{host:m[1]==='[::1]'?'::1':'127.0.0.1',port:+m[2],secret:raw?String(cfg.secret||''):''}];
  });
}
function localJson(c,path,timeout=1500){
  return new Promise((resolve,reject)=>{
    let timer,finished=false;
    const fail=()=>{if(finished)return;finished=true;clearTimeout(timer);req.destroy();reject(Error('本机代理未确认'))};
    const req=http.request({host:c.host,port:c.port,path,agent:false,method:'GET',
      headers:c.secret?{Authorization:'Bearer '+c.secret}:{}},res=>{
      if(res.statusCode!==200){res.destroy();return fail()}
      let text='';
      res.setEncoding('utf8');
      res.on('data',buff=>{text+=buff;if(text.length>16*1024*1024)fail()});
      res.on('aborted',fail);res.on('error',fail);
      res.on('end',()=>{
        if(finished)return;
        try{const j=JSON.parse(text);clearTimeout(timer);finished=true;resolve(j)}catch{fail()}
      });
    });
    timer=setTimeout(fail,timeout);
    req.on('error',fail);req.end();
  });
}
function singleGroup(group,member){
  return group?.type==='Selector'&&group.now===member&&Array.isArray(group.all)&&group.all.length===1&&group.all[0]===member;
}
const nodePath=name=>'/proxies/'+encodeURIComponent(name);
const fixedChannel=(c,lease,now)=>c&&token(c.key)&&token(c.exit)&&c.until>now+7000&&
  Number.isFinite(lease?.at)&&Number.isFinite(lease?.expires)&&lease.at<=now&&lease.expires>now+7000;

// Match the loaded profile by its signed marker. A standalone work profile
// deliberately has no marker and must present its own group + rule receipt.
export async function findSiteRoutes({cfg,snap,sign,marker,lease,read=localJson,now=Date.now()}){
  const found=[];
  for(const ctrl of localControllers(cfg)){
    try{
      const config=await read(ctrl,'/configs');
      if(config?.mode?.toLowerCase()!=='rule')continue;
      const p=(await read(ctrl,'/proxies'))?.proxies;
      if(!p||typeof p!=='object')continue;
      const routes=[];
      const key=(kind,value)=>sign('site-probe',JSON.stringify([ctrl.host,ctrl.port,kind,value]));
      const protectedProfile=Object.keys(p).some(n=>n.startsWith('AM-Guard-')||n.startsWith('AM-Work-'));
      if(protectedProfile){
        const rules=(await read(ctrl,'/rules'))?.rules;
        if(!Array.isArray(rules)||!rules.length)continue;
        for(const [id,d] of Object.entries(snap.decisions)){
          if(!byBusiness[id]||!d.picked||d.held)continue;
          for(const kind of ['solo','all']){
            const c=makeChannel(snap,id,kind,sign);
            if(!c||!fixedChannel(c,lease(c.key),now)||!leaf(p[c.leaf]))continue;
            const g=groupName(id,d),expected=gateName(id,c.endpoint);
            if(!singleGroup(p[g],expected)||p[expected]?.type?.toLowerCase()!=='http')continue;
            const enabled=r=>r&&!r.disabled&&!r.extra?.disabled;
            const solo=rules.length===2&&rules.every(enabled)&&rules[0].type?.toLowerCase()==='network'&&
              rules[0].payload?.toLowerCase()==='udp'&&rules[0].proxy==='REJECT'&&
              rules[1].type?.toLowerCase()==='match'&&rules[1].proxy===g;
            if(kind==='solo'?!solo:!rules.some(r=>enabled(r)&&r.proxy===g))continue;
            // Same physical leaf as the work channel, never send to arbitrary
            // hosts through a payment or store-specific authorization.
            const ids=items.filter(i=>i.business===id&&allowedDestination(c,i.domain+':443')&&(!['pay','store','social'].includes(id)||
              i.domain===c.target||i.domain==='www.'+c.target||i.domain==='m.'+c.target)).map(i=>i.id);
            if(!ids.length)continue;
            routes.push({key:key('work',c.key),label:'工作线路 · '+c.target,kind:'work',business:id,ids,
              binding:'已核对工作组和有效授权，仅测同一线路的公开入口，不代表登录或应用全程受保护。',
              ctrl,c,g,expected,lease});
          }
        }
      }else if(marker&&singleGroup(p[marker],'REJECT')){
        const excluded=Object.keys(snap.doc?.plans||{}).sort();
        const ids=excluded.length?items.filter(i=>!excluded.includes(i.business)).map(i=>i.id):undefined;
        for(const n of snap.nodes){
          const signature=identity(p[n.name],n.name);
          if(n.issue!==''||!token(n.key)||!token(n.digest)||!signature||!Number.isFinite(n.validUntil)||n.validUntil<=now+7000)continue;
          routes.push({key:key('node',[marker,n.key,signature,excluded]),label:labelOf(n.name,routes.length+1),kind:'node',business:'',ids,
            binding:'仅对手选节点进行公开网址模拟，不代表软件当前分流。内核可能更新该节点的延迟记录。',
            ctrl,marker,name:n.name,signature,until:n.validUntil});
        }
      }
      if(routes.length)found.push(routes);
    }catch{ /* unavailable controllers cannot establish an eligible route */ }
  }
  // Multiple candidate controllers can indicate independent applications.
  return found.length===1?found[0]:[];
}
export function catalog(routes,overrides){
  return {ok:true,version:2,categories,items,overrides:mediaOverrides(overrides),
    reason:routes.length?'':'尚未确认可用线路。请检查本机内核是否在规则模式，更新订阅并复测。工作线路还需有有效的网关核验记录。',
    routes:routes.map(({key,label,kind,business,binding,ids})=>({key,label,kind,business,binding,ids}))};
}

// HEAD, no cookies, no account keys, no response body, no redirects. The sole
// transport is the authorized listener, not a proxy discovered by port scan.
async function headWork(c,i){
  const authority=allowedDestination(c,i.domain+':443');
  if(!authority)throw Error('站点不在允许范围内');
  const raw=await tunnel(c,authority,2800);
  return new Promise((resolve,reject)=>{
    let req,secure,timer,done=false;
    const finish=code=>{
      if(done)return;done=true;clearTimeout(timer);req?.destroy();secure?.destroy();raw.destroy();
      if(code)resolve(code);else reject(Error('未取得目标站响应'));
    };
    timer=setTimeout(()=>finish(),3300);
    try{
      secure=tls.connect({socket:raw,servername:i.domain,rejectUnauthorized:true,ALPNProtocols:['http/1.1']});
      secure.on('error',()=>finish());
      secure.once('secureConnect',()=>{
        if(done||!secure.authorized)return finish();
        // Supplying createConnection without an Agent pins the request to
        // this verified TLS socket; agent:false would create a new Agent.
        req=http.request({host:i.domain,path:publicPath(i),method:'HEAD',createConnection:()=>secure,
          headers:{Host:i.domain,Connection:'close','Accept-Encoding':'identity'}},r=>{r.destroy();finish(r.statusCode)});
        req.on('error',()=>finish());req.end();
      });
    }catch{finish()}
  });
}
export function httpVerdict(code){
  if(!Number.isInteger(code)||code<200||code>599)return {status:'unknown',code:null,note:'未取得可确认的 HTTP 状态。'};
  if(code<300)return {status:'ok',code,note:'公开入口响应成功，未验证登录、调用或播放。'};
  if(code<400)return {status:'warn',code,note:'站点要求跳转，未跟随。'};
  const notes={401:'接口需要身份验证。',403:'本次请求被拒绝，原因未知。',405:'站点不支持 HEAD 方法。',429:'本次请求受限，未继续重试。',451:'该请求收到法律限制响应。'};
  return {status:'warn',code,note:notes[code]||'已收到站点响应，不能确认功能是否可用。'};
}
const unknown=()=>({status:'unknown',code:null,ms:null,note:'线路或内核证据不足，本次不作判断。'});
async function sample(route,i,read,head,clock){
  const start=clock();
  if(route.kind==='work'){
    const live=()=>fixedChannel(route.c,route.lease(route.c.key),clock());
    if(!live()||!singleGroup(await read(route.ctrl,nodePath(route.g)),route.expected)||!live())return unknown();
    let code;
    try{code=await head(route.c,i)}catch{return {status:'fail',code:null,ms:null,note:'本次连接失败，未确定原因。'}}
    if(!live())return unknown();
    return {...httpVerdict(code),ms:Math.max(0,clock()-start)};
  }
  if(route.kind!=='node'||!route.marker||!(route.until>start+6000))return unknown();
  const base=nodePath(route.name);
  const target='https://'+i.domain+publicPath(i);
  const before=await read(route.ctrl,base);
  if(!route.signature||identity(before,route.name)!==route.signature||!singleGroup(await read(route.ctrl,nodePath(route.marker)),'REJECT'))return unknown();
  const previous=before.extra?.[target]?.history??[];
  const issued=clock();
  if(!Array.isArray(previous)||issued<start||!(route.until>issued+4500))return unknown();
  const result=await read(route.ctrl,base+'/delay?timeout=4000&expected=200-299&url='+encodeURIComponent(target),4900);
  const after=await read(route.ctrl,base),extra=after?.extra?.[target],entry=extra?.history?.at(-1);
  const time=Date.parse(entry?.time),end=clock();
  if(identity(after,route.name)!==route.signature||end<issued||end>=route.until||!Number.isFinite(time)||time<issued||time>end+1||
      !Array.isArray(extra?.history)||previous.at(-1)?.time===entry.time||
      !Number.isInteger(result?.delay)||result.delay<=0||result.delay>65535)return unknown();
  const dropped=previous.length+1-extra.history.length;
  if((dropped!==0&&dropped!==1)||extra.history.slice(0,-1).some((r,i)=>
    r?.time!==previous[i+dropped]?.time||r?.delay!==previous[i+dropped]?.delay))return unknown();
  // Mihomo returns non-zero delay even on HTTP 401/403/429. Only the URL-
  // specific history reflects the expected status range, not the overall one.
  if(extra?.alive===true&&entry.delay===result.delay)return {status:'ok',code:null,ms:result.delay,
    note:'内核确认公开入口返回 2xx，未验证登录、调用或播放。'};
  if(extra?.alive===false&&entry.delay===0)return {status:'warn',code:null,ms:null,
    note:'未通过 2xx 检查，内核没有提供具体 HTTP 状态。'};
  return unknown();
}

let busy=false;
export async function siteReport(body,resolveRoutes,{read=localJson,head=headWork,clock=Date.now,closed=()=>false}={}){
  const error=(status,message)=>({status,data:{ok:false,error:message}});
  if(!body||!token(body.routeKey)||!Array.isArray(body.ids)||!body.ids.length||body.ids.length>12||
    body.ids.some(id=>!sites.has(id))||new Set(body.ids).size!==body.ids.length||
    Object.keys(body).some(k=>!['routeKey','ids'].includes(k)))return error(400,'请选择一条明确的线路及 1 至 12 个预置站点。');
  if(busy)return error(409,'其他站点检测正在进行。');
  const start=clock();
  busy=true;
  try{
    const resolve=async()=> (await resolveRoutes()).find(r=>r.key===body.routeKey);
    const route=await resolve();
    if(!route||!['work','node'].includes(route.kind))return error(409,'所选线路已变化，请重新读取。');
    if((route.kind==='work'||route.ids)&&body.ids.some(id=>!route.ids?.includes(id)))return error(400,'站点不在允许范围内。已设工作授权的业务只能使用对应工作通道检测。');
    const results=[];
    for(const id of body.ids){
      if(closed())return error(409,'检测已取消。');
      const i=sites.get(id);
      const check=await sample(route,i,read,head,clock).catch(unknown);
      results.push({...i,...check,fixable:false});
    }
    const current=await resolve();
    if(!current||current.kind!==route.kind||current.kind==='work'&&current.c.key!==route.c.key)
      return error(409,'检测期间线路变化，已丢弃结果。');
    const summary=Object.fromEntries(['ok','warn','fail','unknown'].map(k=>[k,results.filter(x=>x.status===k).length]));
    return {status:200,data:{ok:true,version:2,kind:route.kind,binding:route.binding,summary,results,total:results.length,
      durationMs:Math.max(0,clock()-start),testedAt:new Date(clock()).toISOString()}};
  }catch{return error(503,'暂时无法确认测试线路，未改用其他出口。')}
  finally{busy=false}
}

export function snapshot(state,source,doc){
  const evidence=new Map(source.nodes.map(n=>[n.key,state.nodePurityMap?.[n.name]?.exitProof]));
  // Review only an in-memory copy. A connectivity request never saves a plan.
  const local=structuredClone(doc);
  return {...source,doc:local,decisions:reviewWork(local,source.nodes),evidence};
}
