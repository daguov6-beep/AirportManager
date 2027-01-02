// First-match analysis of explicit predicates. No fetching, resolving or modifying rules.
function auditRouteOrder(rules) {
  const suffix=new Map(), exact=new Map(), procs=new Map(), shadows=[], rows=[];
  let any;
  for (const [index,raw] of rules.entries()) {
    if(typeof raw!=='string')continue;
    const p=raw.split(',').map(x=>x.trim()), type=p[0].toUpperCase();
    const match=type==='MATCH', key=match?'*':p[1]?.toLowerCase(), target=p[match?1:2];
    if (!key || !target || (match?p.length!==2:p.length!==3) || !type) continue;
    if ((type==='DOMAIN-SUFFIX'||type==='DOMAIN')&&!/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/.test(key)) continue;
    const row={index:index+1,type,key,target};
    rows.push(row);
    let first=any;
    const consider=x=>{if(x&&(!first||x.index<first.index))first=x};
    if (type==='DOMAIN-SUFFIX'||type==='DOMAIN') {
      if(type==='DOMAIN')consider(exact.get(key));
      let host=key;
      for (;;) {
        consider(suffix.get(host));
        const i=host.indexOf('.');
        if(i<0)break;
        host=host.slice(i+1);
      }
    } else if (type==='PROCESS-NAME') consider(procs.get(p[1]));
    if(first)shadows.push({first:first.index,later:index+1,sameTarget:first.target===target,from:first,to:row});
    if(first||target==='PASS')continue;
    if(match)any=row;
    if(type==='DOMAIN-SUFFIX')suffix.set(key,row);
    if(type==='DOMAIN')exact.set(key,row);
    if(type==='PROCESS-NAME')procs.set(p[1],row);
  }
  return {rows,shadows};
}
function sourceOrigin(raw){
  try {
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)return null;
    const isCdn=/^(?:fastly|cdn)\.jsdelivr\.net$/.test(u.hostname);
    if (u.hostname==='ruleset.skk.moe' && /^\/Clash\/[a-z0-9_/-]+\.txt$/i.test(u.pathname))
      return {label:'Sukka',link:u.href};
    if(!isCdn && u.hostname!=='raw.githubusercontent.com')return null;
    const m=u.pathname.match(isCdn?/^\/gh\/([\w.-]+\/[\w.-]+)@([\w.-]+)\/([\w.@/-]+)$/:/^\/([\w.-]+\/[\w.-]+)\/([\w.-]+)\/([\w.@/-]+)$/);
    if(!m)return null;
    return {label:m[1],link:'https://github.com/'+m[1]+'/blob/'+m[2]+'/'+m[3]};
  }catch{return null}
}
function parseRoutePlan(text){
  const doc=text.replace(/\r/g,''), sections=Object.create(null);
  for(const str of doc.split(/^(?=[a-z][a-z0-9-]*:\s*(?:#.*)?$)/im)){
    const head=str.match(/^([a-z][a-z0-9-]*):[ \t]*(?:#.*)?\n/i);
    if(head)sections[head[1]]=str.slice(head[0].length);
  }
  const rules=(sections.rules||'').split('\n').filter(l=>/^\s*-\s+/.test(l))
    .map(l=>l.trim().replace(/^-\s+/,'').replace(/^"(.*)"$/,'$1'));
  if(!rules.length)throw Error('No generated rules');
  const groups=[];
  for(const block of (sections['proxy-groups']||'').split(/^  - name: /m).slice(1)){
    const title=block.split('\n',1)[0];
    try{
      groups.push({name:JSON.parse(title),members:[...block.matchAll(/^      - (".*")$/gm)].map(x=>JSON.parse(x[1]))});
    }catch{throw Error('Unknown group format')}
  }
  if(!groups.length)throw Error('Missing groups');
  const decl=new Map();
  for (const def of (sections['rule-providers']||'').split(/(?=^  [\w.-]+:\s*$)/m)){
    const name=def.match(/^  ([\w.-]+):/m)?.[1];
    if(!name)continue;
    const origin=sourceOrigin(def.match(/^\s+url: *"?([^"\s]+)/m)?.[1]);
    decl.set(name,{name,origin,interval:Number(def.match(/^\s+interval: *(\d+)/m)?.[1])||null});
  }
  const sources=[];
  const seen=new Set();
  for(const [i,s] of rules.entries()){
    const m=s.match(/^RULE-SET,([\w.-]+),([^,]+)/);
    if(!m||seen.has(m[1]))continue;
    seen.add(m[1]);sources.push({...decl.get(m[1]),name:m[1],target:m[2],index:i+1,declared:decl.has(m[1])});
  }
  return {groups,rules,sources};
}
function compareRouteRules(expected,core){
  if(!Array.isArray(core))return null;
  const typ=x=>String(x).toLowerCase().replace(/[-_]/g,'');
  let changed=0;
  for(let i=0;i<Math.max(core.length,expected.length);i++){
    const x=core[i], y=expected[i];
    if(!x||!y){changed++;continue}
    const parts=y.replace(/,no-resolve$/,'').split(',');
    const kind=parts.shift(), target=parts.pop();
    const norm=v=>kind==='AND'?v.toLowerCase().replaceAll(' && ',',').replaceAll(' ','').replaceAll('domain-suffix,','domainsuffix,').replaceAll('dst-port,','dstport,'):kind==='GEOIP'?v.toLowerCase():v;
    if(typ(kind)!==typ(x.type)||x.proxy!==target||norm(parts.join(','))!==norm(String(x.payload??''))||x.index!==i||x.extra?.disabled)changed++;
  }
  return changed;
}
function reviewRoutePlan(plan,live,core,providers){
  const {rows,shadows}=auditRouteOrder(plan.rules);
  const mismatches=compareRouteRules(plan.rules,core);
  const map=new Map((live||[]).map(g=>[g.name,g]));
  const checked=plan.groups.filter(g=>!g.name.includes('🩺 体检专用通道')||map.has(g.name));
  const drift=!live?.length?null:checked.filter(g=>{
    const members=map.get(g.name)?.members;
    return !members||members.length!==g.members.length||g.members.some((n,i)=>n!==members[i]);
  }).length;
  const sites=[['ChatGPT','chatgpt.com'],['Claude','claude.ai'],['Gemini','gemini.google.com'],['Amazon 店铺','sellercentral.amazon.com'],['PayPal','paypal.com'],['Prime Video','atv-ps.amazon.com']];
  const pinned=shadows.filter(s=>s.to.type==='DOMAIN-SUFFIX'&&s.to.target.startsWith('AI · ')&&s.from.target.startsWith('🔒 '));
  const home=shadows.filter(s=>s.to.type==='DOMAIN-SUFFIX'&&s.to.target.startsWith('T1-')&&s.from.target.startsWith('🏠 家庭'));
  const routes=sites.map(([label,host])=>{
    const hits=rows.filter(r=>(r.type==='DOMAIN'&&r.key===host)||(r.type==='DOMAIN-SUFFIX'&&(host===r.key||host.endsWith('.'+r.key))));
    const row=hits[0], g=map.get(row?.target);
    const backup=g&&g.type==='Fallback'&&!!g.now&&!!g.members?.length&&g.now!==g.members[0];
    const other=hits.find(x=>x.target!==row.target);
    const parts=[row?.target];
    let current=g;
    while(current?.now&&parts.length<10&&!parts.includes(current.now)){
      parts.push(current.now);current=map.get(current.now);
    }
    return {label,host,target:row?.target,number:row?.index,other:other?.target,otherNumber:other?.index,
      selected:!!g?.now,backup:!!backup,chain:parts.slice(1)};
  });
  const sources=plan.sources.map(s=>{
    const rec=providers?.[s.name];
    const count=Number(rec?.ruleCount)||0;
    const at=Date.parse(rec?.updatedAt);
    return {...s,count:providers?count:null,at:Number.isFinite(at)&&at>0?at:null};
  });
  return {routes,sources,pinned:pinned.length,home:home.length,
    affected:[...pinned,...home].map(s=>[s.to.key,s.first,s.from.target,s.later,s.to.target]),
    ruleCount:plan.rules.length,groupCount:checked.length,drift,mismatches,
    loaded:providers?sources.filter(s=>s.count>0).length:null};
}


// Read-only checks against the configured local controller. Never request general web destinations.
export async function reviewLocalRoutes(yaml,settings,read=fetch){
  const plan=parseRoutePlan(yaml);
  const cfg=settings?.mihomoApi;
  let base;
  try{
    const u=new URL(cfg?.controllerUrl);
    if (['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&['http:','https:'].includes(u.protocol)&&
        u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash)base=u.origin;
  }catch{}
  const readCore=async path=>{
    if(!base)return null;
    try{
      const r=await read(base+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000),
        headers:cfg.secret?{Authorization:'Bearer '+String(cfg.secret).trim()}:{}});
      return r.ok?await r.json():null;
    }catch{return null}
  };
  const [p,r,t]=await Promise.all(['/proxies','/rules','/providers/rules'].map(readCore));
  const groups=Object.entries(p?.proxies||{}).filter(([,x])=>Array.isArray(x?.all))
    .map(([name,x])=>({name,type:x.type,now:x.now,members:x.all}));
  const providers=t?.providers&&typeof t.providers==='object'?t.providers:null;
  return reviewRoutePlan(plan,groups,r?.rules,providers);
}
export function automaticChecks(state){
  const r=state.settings.routing?.purityRouting;
  return {enabled:!!state.settings.autoSync?.enabled,interval:Math.max(10,Number(state.settings.autoSync?.intervalMinutes)||30),
    autoPurity:!!r?.autoScanEnabled,hours:Math.max(6,Math.min(72,Number(r?.autoScanHours)||24))};
}
export function enableChecks(state){
  const a=state.settings.autoSync??={};
  const p=(state.settings.routing??={}).purityRouting??={};
  if(!a.enabled){a.enabled=true;a.intervalMinutes=30}
  if(!p.autoScanEnabled){p.autoScanEnabled=true;p.autoScanHours=24}
  return automaticChecks(state);
}
export function summarizeOrder(yaml){
  const plan=parseRoutePlan(yaml);
  const r=reviewRoutePlan(plan);
  return {rules:r.ruleCount,sources:r.sources.length,locked:r.pinned,residential:r.home};
}
export {auditRouteOrder,parseRoutePlan,reviewRoutePlan,compareRouteRules};
