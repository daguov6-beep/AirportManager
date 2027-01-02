// Opt-in local work profiles. No writes to the daily subscription or to legacy pins.
import { skipsVerification } from './subscription-changes.mjs';

export const scopes = {
  claude: [['claude.ai','claude.com','anthropic.com','claudeusercontent.com'],['Claude.exe']],
  chatgpt: [['openai.com','chatgpt.com','oaistatic.com','oaiusercontent.com'],['ChatGPT.exe','codex.exe']],
  gemini: [['gemini.google.com','geminiweb-pa.clients6.google.com','geminiweb-pa.googleapis.com','generativelanguage.googleapis.com','aistudio.google.com','cloudcode-pa.googleapis.com','daily-cloudcode-pa.googleapis.com','antigravity.google'],['Gemini.exe']],
  store: [['amazon.com','shopify.com','myshopify.com','ebay.com','etsy.com','business.facebook.com','adsmanager.facebook.com','ads.google.com','tiktokshop.com','seller-us.tiktok.com','temu.com','shein.com','walmart.com','aliexpress.com','shopee.com','lazada.com','rakuten.co.jp'],[]],
  pay: [['paypal.com','paypalobjects.com','stripe.com','stripe.network','wise.com','transferwise.com','revolut.com','payoneer.com','worldfirst.com','airwallex.com','mercury.com','braintreegateway.com','adyen.com','paddle.com','lemonsqueezy.com','cash.app','venmo.com','skrill.com','brex.com'],[]],
  social: [['x.com','facebook.com','instagram.com','tiktok.com','youtube.com','linkedin.com','reddit.com','whatsapp.com','discord.com'],[]],
};
const deadline=(time,hours)=>typeof time==='string'?Date.parse(time)+hours*3600000:NaN;
export const fresh = (t,now,hours=24) => Number.isFinite(now)&&now>=Date.parse(t)&&now<deadline(t,hours);
export const blankWork = ()=>({version:1,revision:0,plans:{},history:[]});
const valid = s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
const shape = s=>JSON.stringify(['work-1',s,scopes[s]]);
export const isBusiness=s=>typeof s==='string' && Object.hasOwn(scopes,s);
const validMode=(mode,len)=>mode==='strict'?len===1:mode==='approved'&&len>=1&&len<=8;
const validPlan=p=>Array.isArray(p?.keys)&&validMode(p.mode,p.keys.length)&&
  new Set(p.keys).size===p.keys.length&&p.keys.every(valid)&&typeof p.requireHome==='boolean'&&
  (p.limitHosts===undefined||typeof p.limitHosts==='boolean')&&
  (p.excluded===undefined||(Array.isArray(p.excluded)&&new Set(p.excluded).size===p.excluded.length&&
    p.excluded.every(key=>p.keys.includes(key))))&&
  typeof p.held==='string'&&(p.held?p.picked==='':p.keys.includes(p.picked));
const aiServices=['claude','chatgpt','gemini'];
function independentHome(rec){
  const ids=rec?.homeSources;
  return rec?.homeConflict===false&&Array.isArray(ids)&&ids.length>=2&&ids.length<=rec.exitSources&&
    new Set(ids).size===ids.length&&ids.every(id=>['ipinfo.io','api.ip.sb','api.ipapi.is'].includes(id))&&
    rec.isResidentialVerified===true&&rec.resVotes>=1&&rec.dcVotes===0&&
    (!rec.residentialVerdict||rec.residentialVerdict==='verified_residential');
}

// Inspect the normalized top-level blocks produced by the aggregator. A name
// collision must invalidate both candidates, even when one cache has vanished.
function catalogBlocks(source){
  const sections=source.split(/^proxies:[ \t]*\n/m);
  if(sections.length!==2)return new Map();
  const raw=sections[1].split(/^proxy-groups:/m)[0];
  const blocks=new Map(),counts=new Map();
  for(const item of raw.split(/\n(?=  - )/)){
    const block=item.trimEnd();
    const m=block.match(/(?:^|[,{ \t])["']?name["']?[ \t]*:[ \t]*("(?:\\.|[^"\\])*"|'(?:''|[^'])*')/m);
    if(!m)continue;
    let name;
    try{name=m[1][0]==='"'?JSON.parse(m[1]):m[1].slice(1,-1).replaceAll("''","'")}catch{continue}
    counts.set(name,(counts.get(name)||0)+1);
    blocks.set(block,{name});
  }
  for(const row of blocks.values())row.ambiguous=counts.get(row.name)!==1;
  return blocks;
}

// Accept only unambiguous top-level fields. A type in a name, header or nested
// transport block must never turn DIRECT or a dialer chain into an approved leaf.
function plainProxy(text,name){
  if(typeof name!=='string'||!name.trim()||/[\x00-\x1f\x7f\u0085\u2028\u2029]/.test(name)||
    !/^  - +/.test(text)||/[\r\x00\u0085\u2028\u2029]/.test(text))return false;
  const src=text.trim().replace(/^-\s+/,'');
  if(/(?:^|[\s,{:])(?:[&*!]|<<\s*:)|(?:dialer-proxy|proxy-providers|interface-name|routing-mark)["']?\s*:/im.test(src))return false;
  const pairs=[];
  if(src.startsWith('{')){
    if(!src.endsWith('}')||src.includes('\n'))return false;
    let depth=0,q='',start=1;
    for(let i=1;i<src.length;i++){
      const c=src[i];
      if(q){
        if(q==='"'&&c==='\\'){i++;continue}
        if(q===c)q='';
      }else if(c==='"'||c==="'")q=c;
      else if(c==='{'||c==='[')depth++;
      else if(i===src.length-1||c===','&&depth===0){pairs.push(src.slice(start,i).trim());start=i+1}
      else if(c==='}'||c===']'){if(--depth<0)return false}
    }
    if(depth||q)return false;
  }else{
    const lines=src.split('\n');
    if(lines.slice(1).some(l=>!/^ {4,}\S/.test(l)))return false;
    pairs.push(lines[0],...lines.slice(1).filter(l=>/^ {4}\S/.test(l)).map(l=>l.trim()));
  }
  const fields=new Map();
  for(const pair of pairs){
    const m=pair.match(/^(?:"([\w-]+)"|'([\w-]+)'|([\w-]+))\s*:\s*(.*)$/);
    if(!m)return false;
    const key=(m[1]||m[2]||m[3]).toLowerCase();
    if(fields.has(key))return false;
    fields.set(key,m[4].trim());
  }
  const label=fields.get('name');
  if(![name,JSON.stringify(name),"'"+name+"'"].includes(label))return false;
  const port=fields.get('port')?.match(/^["']?([1-9]\d{0,4})["']?$/)?.[1];
  const host=(fields.get('server')||'').replace(/^["']|["']$/g,'');
  if(!port||Number(port)>65535||!host||/[\s'"{},/\\]|^null$|^~$/i.test(host))return false;
  return /^["']?(ss|ssr|trojan|vless|vmess|hysteria2|hysteria|tuic|anytls|socks5|http|wireguard)["']?$/i.test(fields.get('type')||'');
}

// A fresh probe has to refer to the same exact source and block, even across renames.
// Only normalized blocks that exist verbatim in the current aggregation are eligible.
export function workCatalog({state,readCache,parse,quota,sign,yaml,now=Date.now()}) {
  const blocks=catalogBlocks(yaml.replaceAll('\r\n','\n'));
  const nodes=[],freq=new Map(), used=new Set();
  const blocked=new Set(state.settings?.routing?.purityRouting?.blockedPurityNodes||[]);
  const hours=Math.min(24,Math.max(6,Number(state.settings?.routing?.purityRouting?.autoScanHours)||24));
  for(const ap of state.airports||[]){
    if(ap.enabled!==true||typeof ap.id!=='string'||!ap.name||!/^[\w-]{1,128}$/.test(ap.id))continue;
    const input=readCache(ap.id);
    if(!input)continue;
    const q=quota(ap.status?.userInfoHeader,ap.customExpireDate);
    const identity=[ap.id,ap.name,ap.manualSubUrl||'',ap.publishPageUrl||'',ap.status?.lastSubUrl||''];
    if(!ap.manualSubUrl&&(ap.email||ap.panelUrls?.length)){
      identity.push(ap.email||'',[...new Set(ap.panelUrls||[])].sort());
    }
    const source=JSON.stringify(identity);
    for(const row of parse(input,ap.name)){
      const {name,yamlBlock}=row;
      const current=blocks.get(yamlBlock.trimEnd());
      if(!current||current.name!==name)continue;
      const digest=sign('line',JSON.stringify([source,yamlBlock]));
      const rec=state.nodePurityMap?.[name],check=state.serviceChecks?.[name];
      const country=rec?.country||'';
      let issue='';
      if(current.ambiguous)issue='同名来源不唯一';
      else if(ap.status?.ok!==true||!fresh(ap.lastCheckedAt,now,2)||!q||q.isExpired||q.isExhausted||
        q.total>0&&(!Number.isFinite(q.remain)||q.remain<=0))issue='订阅过期、同步失败或已无流量';
      else if(skipsVerification(yamlBlock)||/(?:skip-cert-verify|insecure)["']?\s*:(?![ \t]*["']?(?:false|no|0|off)["']?[ \t]*(?:[,}\r\n]|$))/i.test(yamlBlock))issue='跳过证书校验或校验配置不明';
      else if(!name.startsWith('['+ap.name+'] ')||!plainProxy(yamlBlock,name))issue='连接类型或链路需要单独核实';
      else if(blocked.has(name)||state.aiNodeMemory?.nodes?.[name]?.manualLock==='blocked'||state.lastProbeReport?.deadNodes?.includes(name))issue='已排除或离线';
      else if(!rec||rec.nodeName!==name||!fresh(rec.checkedAt,now,hours))issue='缺少 '+hours+' 小时内的检测';
      else if(rec.isBlockedCountry!==false||rec.countryConflict!==false||rec.isFakeResidential!==false||rec.isAbuser!==false||
        typeof country!=='string'||!(/^[A-Z]{2}$/).test(country)||['CN','ZZ','XX','AP','EU'].includes(country)||
        !Array.isArray(rec.countries)||!rec.countries.length||rec.countries.some(c=>c!==country)||
        [rec.resVotes,rec.dcVotes].some(v=>!Number.isInteger(v)||v<0||v>2)||rec.resVotes>0&&rec.dcVotes>0||
        ['fake_residential','contested'].includes(rec.residentialVerdict))issue='地区或线路属性需要复核';
      else if(rec.exitConflict)issue='多个来源的出口地址不同';
      else if(!valid(digest)||!valid(rec.exitProof)||rec.exitSources<2||rec.exitSources>4||!Number.isInteger(rec.exitSources)||rec.exitConflict!==false||rec.lineProof!==digest)issue='待重新核验出口和连接参数';
      const home=!issue&&independentHome(rec);
      const validUntil=Math.min(deadline(ap.lastCheckedAt,2),deadline(rec?.checkedAt,hours));
      const serviceUntil=deadline(check?.at,24);
      const pass={};
      for(const id of aiServices){
        const value=check?.[id+'Ok'];
        pass[id]=rec?.[id+'Ok']===true&&fresh(check?.at,now)&&Number.isFinite(value)&&value>0;
      }
      const key=sign('choice',JSON.stringify([digest,rec?.exitProof||'',country]));
      freq.set(name,(freq.get(name)||0)+1);
      if(used.has(key))continue;
      used.add(key);
      nodes.push({key,name,airport:ap.name,country,home,pass,issue,checkedAt:rec?.checkedAt||'',digest,yamlBlock,
        observedAt:now,validUntil,serviceUntil});
    }
  }
  for(const n of nodes)if(freq.get(n.name)!==1)n.issue='同名来源不唯一';
  return nodes;
}
export function reason(n,service,home,now=Date.now()) {
  if(!n||!valid(n.key)||!valid(n.digest)||!isBusiness(service))return '节点缺失、连接参数或公网出口变化';
  if(n.issue)return n.issue;
  if(!(now>=n.observedAt&&now<n.validUntil))return '订阅或检测已过期，请刷新后重新确认';
  if(home&&n.home!==true)return '住宅证据不足';
  if(aiServices.includes(service)&&(n.pass?.[service]!==true||!(now<n.serviceUntil)))return '该服务最近检测未通过';
  return '';
}
function record(doc,service,event,now){
  doc.revision++;
  doc.history=[{service,event,at:new Date(now).toISOString()},...doc.history].slice(0,50);
}
export function authorize(doc,nodes,body,now=Date.now()){
  const {service,mode,keys,requireHome,revision,limitHosts}=body||{};
  if(revision!==doc.revision)throw Error('版本已变化，请刷新后重新确认');
  if(!isBusiness(service)||typeof requireHome!=='boolean'||(limitHosts!==undefined&&typeof limitHosts!=='boolean')||
    !Array.isArray(keys)||new Set(keys).size!==keys.length)throw Error('方案参数无效');
  if(mode==='auto'&&!keys.length){
    delete doc.plans[service];record(doc,service,'移除工作限制，独立配置将拒绝全部连接',now);return;
  }
  if(!validMode(mode,keys.length))throw Error('请选择允许使用的线路');
  for(const k of keys){
    const why=reason(nodes.find(n=>n.key===k),service,requireHome,now);
    if(!valid(k)||why)throw Error(why||'线路标识无效');
  }
  doc.plans[service]={mode,keys:[...keys],requireHome,scope:shape(service),held:'',picked:keys[0]};
  if(limitHosts!==undefined)doc.plans[service].limitHosts=limitHosts;
  record(doc,service,mode==='strict'?'已授权唯一线路':'已授权 '+keys.length+' 条线路',now);
}

// A failed check disables the binding, even if a later refresh becomes green.
export function reviewWork(doc,nodes,now=Date.now()){
  if(doc?.version!==1||!Number.isSafeInteger(doc.revision)||doc.revision<0||!doc.plans||
    typeof doc.plans!=='object'||Array.isArray(doc.plans)||!Array.isArray(doc.history))throw Error('invalid work file');
  const results={};
  for(const [s,p] of Object.entries(doc.plans)){
    if(!isBusiness(s)||!validPlan(p))throw Error('invalid plan');
    let why=p.held||(p.scope!==shape(s)?'业务规则已更新，请重新确认':'');
    let pick;
    if(!why){
      const choices=p.keys.filter(k=>!p.excluded?.includes(k)).map(k=>nodes.find(n=>n.key===k));
      pick=choices.find(n=>!reason(n,s,p.requireHome,now));
      if(!pick)why=p.excluded?.length?'工作连接复核未通过，请重新确认':reason(choices[0],s,p.requireHome,now);
    }
    if(!p.held&&why){p.held=why;p.picked='';record(doc,s,'已暂停 · '+why,now)}
    if(pick&&p.picked!==pick.key){p.picked=pick.key;record(doc,s,'已切换至授权范围中的第 '+(p.keys.indexOf(pick.key)+1)+' 条',now)}
    results[s]={mode:p.mode,requireHome:p.requireHome,limitHosts:p.limitHosts===true,keys:p.keys,held:why,picked:pick?.key||''};
  }
  return results;
}
export function viewWork(doc,nodes,decisions){
  const safe=nodes.map(({key,name,airport,country,home,pass,issue,checkedAt})=>
    ({key,name,airport,country,home,pass,issue,checkedAt}));
  return {ok:true,version:1,revision:doc.revision,nodes:safe,plans:decisions,history:doc.history};
}
export const rejectOnly='mode: rule\nallow-lan: false\nipv6: false\nproxies: []\nproxy-groups: []\nrules:\n  - MATCH,REJECT\n';
export const groupName=(s,p)=>'AM-Work-'+s+'-'+p.picked.slice(0,16);
function group(s,p,n){
  return ['  - name: '+JSON.stringify(groupName(s,p)),'    type: select','    proxies:','      - '+JSON.stringify(n.name)].join('\n');
}
export function profileFor(id,plans,nodes,yaml,now=Date.now()){
  if(!plans||typeof plans!=='object'||!Array.isArray(nodes)||typeof yaml!=='string')return rejectOnly;
  let src=yaml.replaceAll('\r\n','\n');
  const blocks=catalogBlocks(src);
  const chosen=s=>{
    const p=plans[s];
    if(!validPlan(p)||p.held||p.excluded?.includes(p.picked))return;
    const matches=nodes.filter(n=>n.key===p.picked);
    if(matches.length!==1)return;
    const n=matches[0];
    if(reason(n,s,p.requireHome,now)||typeof n.yamlBlock!=='string')return;
    const current=blocks.get(n.yamlBlock.trimEnd());
    if(!current||current.ambiguous||current.name!==n.name||!plainProxy(n.yamlBlock,n.name))return;
    return n;
  };
  if(isBusiness(id)){
    const n=chosen(id);
    if(!n)return rejectOnly;
    return ['mode: rule','allow-lan: false','ipv6: false','proxies:',n.yamlBlock,'proxy-groups:',group(id,plans[id],n),
            'rules:','  - NETWORK,UDP,REJECT','  - MATCH,'+groupName(id,plans[id]),''].join('\n');
  }
  if(id!=='all'||!Object.keys(plans).length)return rejectOnly;
  // Accept only the known shape of a generated aggregate. Duplicate or inline
  // sections can shadow the one receiving the new rules.
  const headers=[...src.matchAll(/^["']?(mode|proxies|proxy-groups|rules|find-process-mode)["']?[ \t]*:/gim)]
    .map(m=>m[1].toLowerCase());
  if(new Set(headers).size!==headers.length||!/^mode: rule[ \t]*$/m.test(src)||
    !['rules','proxy-groups','proxies'].every(key=>new RegExp('^'+key+':[ \\t]*\\n','m').test(src))||
    /[\r\x00\u0085\u2028\u2029]|^(?:---|\.\.\.)[ \t]*$/m.test(src)||src.includes('AM-Work-'))return rejectOnly;
  // Route business.facebook.com / adsmanager.facebook.com and
  // seller-us.tiktok.com before the broader social network domains. Paused
  // rules still precede all positive matches, irrespective of service order.
  const services=Object.keys(plans).sort((a,b)=>Number(a==='social')-Number(b==='social')||(a<b?-1:a>b?1:0));
  if(!services.every(isBusiness))return rejectOnly;
  const groups=[],paused=[],conflicts=[],udp=[],allow=[],active=[];
  for(const s of services){
    const n=chosen(s);
    const [hosts,apps]=scopes[s];
    const domains=hosts.map(d=>'DOMAIN-SUFFIX,'+d),processes=apps.map(p=>'PROCESS-NAME,'+p);
    const predicates=[...domains,...processes];
    if(!n){
      for(const test of predicates)paused.push('  - '+test+',REJECT');
      continue;
    }
    active.push({service:s,domains,processes});
    groups.push(group(s,plans[s],n));
    for(const test of predicates){
      udp.push('  - AND,((NETWORK,UDP),('+test+')),REJECT');
      allow.push('  - '+test+','+groupName(s,plans[s]));
    }
  }
  // Both predicates can match one connection. No positive predicate may
  // precede a suspension or a conflict, regardless of the order of approval.
  for(const from of active)for(const to of active){
    // Even if today's leaf is shared, one authorization can be revoked or
    // switch independently before an old combined profile is refreshed.
    if(from.service===to.service)continue;
    for(const proc of from.processes)for(const dom of to.domains){
      conflicts.push('  - AND,(('+proc+'),('+dom+')),REJECT');
    }
  }
  if(services.some(s=>scopes[s][1].length)){
    const mode=/^find-process-mode:[ \t]*(?:always|strict|off)[ \t]*$/m;
    if(headers.includes('find-process-mode')&&!mode.test(src))return rejectOnly;
    src=mode.test(src)?src.replace(mode,'find-process-mode: always'):'find-process-mode: always\n'+src;
  }
  const rules=[...paused,...conflicts,...udp,...allow];
  return src.replace(/^proxy-groups:[ \t]*\n/m,t=>t+(groups.length?groups.join('\n')+'\n':''))
            .replace(/^rules:[ \t]*\n/m,t=>t+rules.join('\n')+'\n');
}
