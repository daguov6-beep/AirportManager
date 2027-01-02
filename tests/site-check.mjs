import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import * as Site from '../lib/site-check.mjs';
import {catalog,findSiteRoutes,httpVerdict,localControllers,canRemoveMediaOverride,siteReport,snapshot} from '../lib/site-check.mjs';
import {authorize,blankWork,groupName} from '../lib/work-lines.mjs';
import {gateName,makeChannel} from '../lib/work-gateway.mjs';

const sign=(k,v)=>crypto.createHmac('sha256','fixture').update(k+'\0'+v).digest('hex');
const cfg={controllerUrl:'http://127.0.0.1:19000',secret:'fake-controller-secret'};
const marker='AM-Source-1234';
const guard=()=>({type:'Selector',all:['REJECT'],now:'REJECT'});
const now=Date.now(),clock=()=>now;
const name='[Mock] user@example.invalid';
const leaf={type:'Trojan',name};
const n={key:sign('key',name),digest:sign('digest',name),name,home:true,pass:{claude:true},country:'JP',issue:'',observedAt:now-1000,
 validUntil:now+3600000,serviceUntil:now+3600000,yamlBlock:'private-proxy-string'};
const routeInput={cfg,sign,snap:{nodes:[n]},marker,now};
const ordinary=(proxies,mode='rule')=>async(c,p)=>{
  if(p==='/proxies')return {proxies};
  if(p==='/configs')return {mode};
  throw Error('only local controller metadata allowed');
};
const fresh=()=>findSiteRoutes({...routeInput,read:ordinary({[marker]:guard(),[name]:leaf})});
const work=async (id='claude',target='claude.ai',kind='solo',limitHosts)=>{
 const doc=blankWork();authorize(doc,[n],{service:id,keys:[n.key],mode:'strict',revision:0,requireHome:true,limitHosts},now);
 Object.assign(doc.plans[id],{approval:sign('approval',id),target});
 const snap=snapshot({nodePurityMap:{[name]:{exitProof:sign('exit','proof')}}},{nodes:[n]},doc);
 const c=makeChannel(snap,id,kind,sign),g=groupName(id,snap.decisions[id]),expected=gateName(id,c.endpoint);
 const select={type:'Selector',all:[expected],now:expected};
 const proxies={[name]:leaf,[expected]:{type:'Http'},[g]:select};
 const rules=[{type:'Network',payload:'UDP',proxy:'REJECT'},{type:'Match',proxy:g}];
 const read=async(ctrl,p)=>{
   if(p==='/rules')return {rules};
   if(p==='/proxies/'+encodeURIComponent(g))return select;
   return ordinary(proxies)(ctrl,p);
 };
 const lease=k=>k===c.key?{at:now-200,expires:now+50000}:null;
 const opts={cfg,sign,snap,marker,lease,read,now};
 const routes=()=>findSiteRoutes(opts);
 return {opts,c,g,expected,proxies,rules,read,routes,key:(await routes())[0]?.key};
};

test('fixed catalog retains media and separates AI, coding, API, developer, social and store checks',()=>{
 const v=catalog([],{netflix:{password:'private'},claude:{nodeName:'sensitive'}});
 assert(v.items.length>=180);
 assert.equal(new Set(v.items.map(i=>i.id)).size,v.items.length);
 for(const [id,cat] of Object.entries({claude:'ai',openai_api:'api',claude_api:'api',codex_docs:'coding',github:'dev',
   linkedin:'social',amazon_seller:'commerce',disney:'video',tver:'local_jp',peacock:'video'})){
   assert.equal(v.items.find(i=>i.id===id)?.cat,cat);
 }
 assert.equal(v.items.find(x=>x.id==='x').business,'social');
 assert.doesNotMatch(JSON.stringify(v),/sora\.com|private|sensitive|https?:|trace|registerDevice/);
 assert.deepEqual(v.overrides,[{id:'netflix',name:'Netflix'}]);
 for(const id of ['claude','x','paypal','amazon','unknown','constructor','__proto__','',null,{},['netflix']])assert(!canRemoveMediaOverride(id));
 assert(canRemoveMediaOverride('netflix'));
});

test('controller addresses reject remote, invalid, redirected and ambiguous locations',async()=>{
 for(const a of ['http://external.invalid:9090','http://localhost:1234@evil.invalid:9999','http://127.0.0.1:0',
   'http://127.0.0.1:12345/admin','http://localhost:66000','https://localhost:443']){
   assert.deepEqual(localControllers({controllerUrl:a,secret:'fake'}),[]);
 }
 assert.deepEqual(localControllers({secret:'fake'}),[]);
 const routes=await findSiteRoutes({...routeInput,cfg:{},read:ordinary({[marker]:guard(),[name]:leaf})});
 assert.deepEqual(routes,[]);
});

test('route discovery needs current signed generation, an eligible leaf, rule mode and no protected group',async()=>{
 const [r]=await fresh();assert.equal(r.kind,'node');
 const publicView=JSON.stringify(catalog([r],{}));
 for(const secret of [cfg.secret,n.name,n.key,n.yamlBlock,marker])assert(!publicView.includes(secret));
 for(const invalid of [{}, {[marker]:guard(),[name]:{type:'Direct'}}, {[marker]:guard(),[name]:{type:'Selector',all:['A']}},
  {[marker]:guard(),[name]:leaf,'AM-Guard-any':{type:'Http'}}, {[marker]:{...guard(),now:'DIRECT'},[name]:leaf}]){
   assert.deepEqual(await findSiteRoutes({...routeInput,read:ordinary(invalid)}),[]);
 }
 for(const mode of ['direct','global','script']){
   assert.deepEqual(await findSiteRoutes({...routeInput,read:ordinary({[marker]:guard(),[name]:leaf},mode)}),[]);
 }
 const invalid={...routeInput,snap:{nodes:[{...n,issue:'blocked'}]},read:ordinary({[marker]:guard(),[name]:leaf})};
 assert.deepEqual(await findSiteRoutes(invalid),[]);
});
test('a public success never claims an unlocked service or good account',()=>{
 for(const [code,status] of [[200,'ok'],[204,'ok'],[302,'warn'],[401,'warn'],[403,'warn'],[405,'warn'],[429,'warn'],
   [451,'warn'],[500,'warn'],[0,'unknown'],[undefined,'unknown'],['200','unknown'],[null,'unknown']]){
   const result=httpVerdict(code);
   assert.equal(result.status,status);
   assert.doesNotMatch(result.note,/已解锁|封禁|脏|安全|可登录|可调用/);
 }
});
test('URL-specific evidence is mandatory even if controller returns a positive delay',async()=>{
 const [r]=await fresh();
 const target='https://claude.ai/';
 const entry={delay:15,time:new Date(now).toISOString()};
 const scenarios=[
   [undefined,'unknown'],[{alive:false,history:[{...entry,delay:0}]},'warn'],
   [{alive:true,history:[{...entry,delay:17}]},'unknown'],
   [{alive:true,history:[{...entry,time:new Date(0).toISOString()}]},'unknown'],
   [{alive:true,history:[entry]},'ok'],
 ];
 for(const [extra,status] of scenarios){
   let queried=false;
   const read=async(c,p)=>{
     assert.equal(c.host,'127.0.0.1');
     if(p.endsWith(marker))return guard();
     if(p.includes('/delay?')){
       assert(p.includes('expected=200-299'));
       assert.equal(new URL('http://mock.invalid'+p).searchParams.get('url'),target);
       queried=true;return {delay:15};
     }
     return queried?{...leaf,extra:{[target]:extra}}:leaf;
   };
   const out=await siteReport({routeKey:r.key,ids:['claude']},fresh,{read,clock});
   assert.equal(out.data.results[0].status,status);
   assert.equal(out.data.results[0].fixable,false);
   const raw=JSON.stringify(out.data);
   for(const t of [cfg.secret,target,n.key,name,'dirty_ip','已解锁'])assert(!raw.includes(t));
 }
});
test('unknown keys, extra user URL, duplicate or excessive IDs never initiate probes',async()=>{
 let attempts=0;
 const [route]=await fresh(),key=route.key;
 const read=async()=>{attempts++;throw Error('must not run')};
 const many=catalog([],{}).items.slice(0,13).map(x=>x.id);
 for(const body of [{},{routeKey:key,ids:[]},{routeKey:key,ids:['claude','claude']},{routeKey:key,ids:many},
   {routeKey:key,ids:['claude'],url:'https://arbitrary.invalid'}, {routeKey:key,ids:['__proto__']},
   {routeKey:sign('wrong','leaf'),ids:['claude']}]){
    const result=await siteReport(body,fresh,{read,clock});
    assert.equal(result.data.ok,false);
 }
 assert.equal(attempts,0);
});
test('stale controller or disconnected request cannot silently turn into a direct check',async()=>{
 const [r]=await fresh();
 let count=0;
 const gone=async()=>count++===0?[r]:[];
 const read=async()=>{throw Error('fake-controller-secret')};
 const changed=await siteReport({routeKey:r.key,ids:['claude']},gone,{clock,read});
 assert.equal(changed.status,409);
 assert(!JSON.stringify(changed).includes('fake-controller-secret'));
 const closed=await siteReport({routeKey:r.key,ids:['claude']},fresh,{closed:()=>true,clock,read});
 assert.equal(closed.status,409);
});
test('work route requires active lease and a matching receipt, never generic approval',async()=>{
 const x=await work();
 const route=(await x.routes())[0];
 assert.equal(route.kind,'work');
 assert.equal(route.business,'claude');
 assert(route.ids.includes('claude_api')&&!route.ids.includes('paypal'));
 assert.deepEqual(await findSiteRoutes({...x.opts,lease:()=>null}),[]);
 assert.deepEqual(await findSiteRoutes({...x.opts,lease:()=>({at:now,expires:now+100})}),[]);
 for(const v of [x.c.password,x.c.endpoint,x.c.key,x.c.approval,x.c.exit,cfg.secret])assert(!JSON.stringify(catalog([route])).includes(v));
 x.rules[0].disabled=true;assert.deepEqual(await x.routes(),[]);
 x.rules[0].disabled=false;x.proxies[x.g].now='DIRECT';assert.deepEqual(await x.routes(),[]);
});
test('work check cannot submit cross-business requests, change authorization or treat 401/403/429 as success',async()=>{
 const x=await work();
 const before=JSON.stringify(x.opts.snap.doc);
 let calls=0;
 const head=async(c,i)=>{assert.equal(c.key,x.c.key);assert.equal(i.domain,'claude.ai');calls++;return 403};
 const params={clock,read:x.read,head};
 for(const id of ['paypal','chatgpt','netflix','gemini']){
   assert.equal((await siteReport({routeKey:x.key,ids:[id]},x.routes,params)).status,400);
 }
 assert.equal(calls,0);
 for(const code of [401,403,429]){
   const res=await siteReport({routeKey:x.key,ids:['claude']},x.routes,{...params,head:async(...a)=>{await head(...a);return code}});
   assert.equal(res.data.summary.warn,1);
   assert.equal(res.data.summary.ok,0);
   assert.equal(res.data.results[0].code,code);
 }
 assert.equal(calls,3);
 assert.equal(before,JSON.stringify(x.opts.snap.doc));
});
test('store scope exposes only the authorized platform and preserves privacy on errors',async()=>{
 const x=await work('store','amazon.com');
 const route=(await x.routes())[0];
 assert.deepEqual(route.ids,['amazon']);
 const result=await siteReport({routeKey:x.key,ids:['amazon']},x.routes,{
   clock,read:x.read,head:async()=>{throw Error('https://hidden.invalid?secret='+x.c.password)}});
 assert.equal(result.data.summary.fail,1);
 assert.doesNotMatch(JSON.stringify(result),/hidden\.invalid|secret=|封禁/);
});
test('read-only snapshot does not write revocations into an existing approval document',()=>{
 const doc=blankWork();authorize(doc,[n],{service:'claude',mode:'strict',keys:[n.key],requireHome:true,revision:0},now);
 const before=JSON.stringify(doc);
 const value=snapshot({},{nodes:[]},doc);
 assert(value.decisions.claude.held);
 assert.equal(before,JSON.stringify(doc));
});
test('social site routes only offer the approved HTTPS platform, including its media alias',async()=>{
 for(const [target,ids] of Object.entries({
   'x.com':['x'],'facebook.com':['facebook'],'instagram.com':['instagram'],'tiktok.com':['tiktok'],
   'youtube.com':['youtube','youtube_p'],'linkedin.com':['linkedin'],'reddit.com':['reddit'],
   'whatsapp.com':['whatsapp'],'discord.com':['discord'],
 })){
   const x=await work('social',target,'solo',true);
   const [r]=await x.routes();
   assert.equal(r.business,'social');assert.deepEqual(r.ids.slice().sort(),ids);
   const called=[];
   const run=ids=>siteReport({routeKey:x.key,ids},x.routes,{clock,read:x.read,
      head:async(c,i)=>{assert.equal(c.limitHosts,true);called.push(i.domain);return 200}});
   assert.equal((await run([ids.includes('x')?'instagram':'x'])).status,400);
   assert.deepEqual(called,[]);
   assert.equal((await run(ids)).data.summary.ok,ids.length);
   assert.equal(called.length,ids.length);
   assert(called.every(d=>d===target||d.endsWith('.'+target)));
 }
});
test('even a paused work plan excludes its destinations from manual node simulations',async()=>{
 const configured=()=>findSiteRoutes({...routeInput,snap:{nodes:[n],doc:{plans:{claude:{held:'pending'},social:{},store:{}}}},
    read:ordinary({[marker]:guard(),[name]:leaf})});
 const [r]=await configured();
 assert.notEqual(r.key,(await fresh())[0].key);
 assert(!r.ids.includes('claude')&&!r.ids.includes('claude_api')&&!r.ids.includes('claude_code')&&!r.ids.includes('x'));
 for(const alias of ['youtube','youtube_p','whatsapp','rakutentv_jp'])assert(!r.ids.includes(alias));
 assert(r.ids.includes('netflix'));
 let calls=0;
 const denied=await siteReport({routeKey:r.key,ids:['claude']},configured,{read:async()=>{calls++}});
 assert.equal(denied.status,400);
 assert.equal(calls,0);
});

// Exercise the real HTTP handler's request and response contract without
// starting its timers, opening a socket or touching an installation or vault.
function fixture(){
 const source=fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const start=source.indexOf("      if (['/api/unlock-catalog'");
 const end=source.indexOf("      // 🔍 分流命中追踪器",start);
 assert(start>0&&end>start);
 const handler=source.slice(start,end).replace("const Site=await import('./lib/site-check.mjs');",'');
 assert(!handler.includes('import('));
 const overrides={netflix:{nodeName:'not-public'},claude:{nodeName:'not-public'},x:{nodeName:'not-public'}};
 let saves=0,rebuilds=0;
 const deps={
   Site:{...Site,findSiteRoutes:async()=>[]},loadVault:()=>({settings:{routing:{unlockFixOverrides:overrides}}}),
   readWork:()=>blankWork(),workSigner:()=>sign,workSource:()=>({nodes:[],yaml:''}),sourceMarker:()=>'',pushLog:()=>{},
   saveVault:()=>{saves++},rebuildMasterAggregation:async()=>{rebuilds++;return {}},
   isAllowedLocalHostHeader:x=>x==='127.0.0.1:10000',sendJson:(res,data,status=200)=>({data,status}),
   syncLock:false,purityBusy:false,sniffBusy:false,aiCleanEvalLock:false,measuringBandwidth:false,checkingServices:false,
   readJsonBody:async req=>req.body,
 };
 const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
 const apply=new AsyncFunction(...Object.keys(deps),'req','res','url','isLoopback','isCloudMode','reqHostHeader',handler);
 const invoke=(pathname,{method='POST',body={},local=true,cloud=false,host='127.0.0.1:10000',version='1'}={})=>{
   const req={method,body,headers:{'content-type':'application/json','content-length':String(JSON.stringify(body).length),'x-connectivity-check':version}};
   const res={setHeader(k,v){assert.equal(k,'Cache-Control');assert.equal(v,'no-store')}};
   return apply(...Object.values(deps),req,res,{pathname:'/api/unlock-'+pathname},local,cloud,host);
 };
 return {invoke,counts:()=>[saves,rebuilds],overrides};
}
test('HTTP guard rejects remote, old, implicit and invalid requests before any mutation',async()=>{
 const x=fixture();
 for(const opt of [{local:false},{cloud:true},{host:'example.invalid:1234'}])assert.equal((await x.invoke('catalog',{method:'GET',...opt})).status,403);
 assert.equal((await x.invoke('check/stream',{method:'GET'})).status,410);
 assert.equal((await x.invoke('fix',{body:{ids:['claude']}})).status,410);
 assert.equal((await x.invoke('check',{method:'GET'})).status,405);
 assert.equal((await x.invoke('check',{version:'0'})).status,400);
 assert.equal((await x.invoke('check',{body:{ids:['x'.repeat(5000)]}})).status,413);
 assert.equal((await x.invoke('check',{body:{routeKey:sign('missing','key'),ids:['chatgpt']}})).status,409);
 const view=await x.invoke('catalog',{method:'GET'});
 assert.equal(view.status,200);assert.equal(view.data.version,2);
 assert.deepEqual(view.data.routes,[]);
 assert(!JSON.stringify(view).includes('not-public'));
 assert.deepEqual(x.counts(),[0,0]);
});
test('HTTP manual undo only removes one existing media override after explicit confirmation',async()=>{
 const x=fixture();
 for(const body of [{},{id:'netflix'},{id:'unknown',confirm:true},{id:'claude',confirm:true},{id:'x',confirm:true},{id:'netflix',confirm:true,all:true}]){
   assert.equal((await x.invoke('fix/clear',{body})).status,400);
 }
 assert.deepEqual(x.counts(),[0,0]);
 const body={id:'netflix',confirm:true};
 const result=await x.invoke('fix/clear',{body});
 assert.equal(result.status,200);
 assert.deepEqual(result.data.overrides,[]);
 assert.equal((await x.invoke('fix/clear',{body})).status,404);
 assert.deepEqual(Object.keys(x.overrides),['claude','x']);
 assert.deepEqual(x.counts(),[1,1]);
});
