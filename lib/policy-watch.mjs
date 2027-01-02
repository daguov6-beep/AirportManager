// Check the public help pages packaged with the application. No website lookup,
// subscription address, selected region, credentials or user URL enters fetch.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const day=86400000;
const authorities=new Set(('help.openai.com www.anthropic.com support.google.com aistudio.google.com antigravity.google developers.google.com support.microsoft.com docs.github.com cursor.com www.perplexity.ai spacexsi.com help.x.com cdn.deepseek.com support.apple.com newsroom.tiktok.com ads.tiktok.com seller-us.tiktok.com about.fb.com srt.facebook.com support.reddithelp.com www.linkedin.com faq.whatsapp.com support.discord.com creator-support.discord.com sellercentral.amazon.com help.shopify.com www.ebay.com help.etsy.com stripe.com developer.paypal.com wise.com stat.ripe.net developers.cloudflare.com ipinfo.io ip.sb ipapi.is ipwhois.io proxycheck.io wiki.metacubex.one github.com').split(' '));
const cleanLink=s=>{try{
  if(typeof s!=='string'||s!==s.trim())return false;
  const u=new URL(s);
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&authorities.has(u.hostname)&&
    ![...u.searchParams.keys()].some(k=>/(?:token|password|secret|auth|api[-_]?key|signature)/i.test(k));
}catch{return false}};
const digest=x=>createHash('sha256').update(x).digest('hex');
const known=new Set(['listed','absent','limited','blocked','unknown']);
export function validatePolicy(d){
  if(d?.schema!==2||!Array.isArray(d.products)||!d.products.length||d.products.length>240||!Array.isArray(d.sources)||!d.version
    ||!Number.isFinite(Date.parse(d.reviewedAt)))throw Error('地区资料格式错误');
  const ids=new Set();
  for(const row of [...d.products,...d.sources]){
    if(typeof row?.id!=='string'||!/^[-a-zA-Z0-9_]+$/.test(row.id)||Object.hasOwn(Object.prototype,row.id)||
       ids.has(row.id)||!cleanLink(row.url)||!row.label||!row.note)throw Error('来源信息不完整');
    ids.add(row.id);
    if(d.products.includes(row)&&(!Array.isArray(row.hosts)||!['ai','social','store','pay'].includes(row.category)||
       !row.regions||typeof row.regions!=='object'||Array.isArray(row.regions)||
       Object.entries(row.regions).some(([k,v])=>!/^[A-Z]{2}$/.test(k)||!known.has(v))))throw Error('地区条目无效');
  }
  return d;
}
export function readCatalog(){
  return validatePolicy(JSON.parse(fs.readFileSync(new URL('../rules/region_policy.json',import.meta.url),'utf8')));
}
export async function pageSignal(url,fetcher=fetch){
  if(!cleanLink(url))return {status:'invalid'};
  try{
    const r=await fetcher(url,{method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
      headers:{Accept:'text/html,text/plain,application/xhtml+xml','Accept-Language':'en-US,en;q=0.8'},signal:AbortSignal.timeout(6500)});
    if(r.redirected||r.status!==200||!/^(?:text\/(?:html|plain|markdown)|application\/xhtml\+xml)(?:\s*;|$)/i.test(r.headers.get('content-type')||'')){
      await r.body?.cancel?.();return {status:r.redirected||r.status>=300&&r.status<400?'redirect':'failed',code:r.status};
    }
    const pieces=[];let size=0;
    for await(const bytes of r.body){size+=bytes.length;if(size>3000000)return {status:'unreadable'};pieces.push(bytes)}
    const body=Buffer.concat(pieces).toString('utf8');
    const txt=body.replace(/<(script|style|svg|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
      .replace(/<[^>]{0,4096}>/g,' ').replace(/\s+/g,' ').trim();
    if(txt.length<180||/just a moment|checking your browser|verify you are human|enable javascript and cookies|access denied|page not found|captcha verification/i.test(txt.slice(0,550)))return {status:'unreadable'};
    return {status:'read',fingerprint:digest(txt)};
  }catch{return {status:'failed'}}
}
export function policyWatcher({catalog=readCatalog(),file,fetcher=fetch,now=Date.now,log=()=>{}}={}){
  validatePolicy(catalog);
  const entries=[...catalog.products,...catalog.sources];
  const urls=[...new Set(entries.map(p=>p.url))];
  // Pin the exact catalog independently of saved state. A cache cannot add a URL.
  const key=digest(JSON.stringify([catalog.version,urls]));
  const validTime=t=>Number.isSafeInteger(t)&&t>0&&t<=8640000000000000;
  // Only replay complete, well-typed observations for this version. Never
  // copy arbitrary cached strings, errors, URLs or future dates to the UI.
  function restore(j,baseline){
    if(j?.key!==key||!validTime(j.last)||j.last>now()||!j.rows||typeof j.rows!=='object')return null;
    const rows={};
    for(const u of urls){
      const id=digest(u),v=j.rows[id],initial=baseline?.rows[id]?.first;
      if(!v||!['read','failed','unreadable','redirect'].includes(v.status)||typeof v.changed!=='boolean'||
         typeof v.first!=='string'||(v.first!==''&&!/^[a-f0-9]{64}$/.test(v.first))||
         (initial&&initial!==v.first)||(v.status==='read'&&!v.first)||
         (v.first?(!validTime(v.lastOK)||v.lastOK>j.last):v.lastOK!==0)||
         (v.code!=null&&(!Number.isInteger(v.code)||v.code<100||v.code>599)))return null;
      rows[id]={status:v.status,changed:v.changed,first:v.first,lastOK:v.lastOK,code:v.code??null};
    }
    return {key,rows,last:j.last};
  }
  const initial=restore(catalog.baseline);
  let state=initial||{key,rows:{},last:0},busy=null,progress=0;
  try{
    if(file&&fs.existsSync(file)){
      const j=restore(JSON.parse(fs.readFileSync(file,'utf8')),initial);
      if(j&&j.last>state.last)state=j;
    }
  }catch{}
  function snapshot(){
    const at=now(),invalid=!validTime(at)||state.last>at;
    const visible=invalid?{rows:{},last:0}:state;
    const rows={},summary={total:urls.length,read:0,failed:0,changed:0};
    for(const u of urls){
      const row=visible.rows[digest(u)];
      if(row?.status==='read')summary.read++;
      else if(row)summary.failed++;
      if(row?.changed)summary.changed++;
    }
    for(const {id,url} of entries){
      const row=visible.rows[digest(url)];
      rows[id]={status:row?.status||'pending',lastOK:row?.lastOK||0,changed:!!row?.changed,code:row?.code||null};
    }
    const due=visible.last?Math.min(...urls.map(u=>{
      const r=visible.rows[digest(u)];
      return r?.status==='read'?r.lastOK+7*day:visible.last+day;
    })):0;
    return {schema:2,version:catalog.version,reviewedAt:catalog.reviewedAt,products:catalog.products,sources:catalog.sources,
      watch:{...summary,rows,last:visible.last,next:due,running:!!busy,done:busy?progress:0,
        stale:invalid||at<Date.parse(catalog.reviewedAt)||at-Date.parse(catalog.reviewedAt)>30*day,
        overdue:!!due&&at>due+3600000,writeError:!!state.writeError}};
  }
  function run(force=false){
    if(busy)return busy;
    const at=now();
    if(!validTime(at))return Promise.resolve(false);
    force=force===true;
    if(state.last<=at&&state.last&&(force?at-state.last<300000:at<snapshot().watch.next))return Promise.resolve(false);
    progress=0;
    busy=(async()=>{
      const rows={};let i=0;
      const worker=async()=>{
        while(i<urls.length){
          const u=urls[i++],id=digest(u),old=state.last<=at?(state.rows[id]||{}):{};
          if(!force&&old.status==='read'&&old.lastOK<=at&&at-old.lastOK<7*day){rows[id]=old;progress++;continue;}
          const signal=await pageSignal(u,fetcher);
          const first=old.first||signal.fingerprint||'';
          const changed=!!(old.changed||(first&&signal.fingerprint&&first!==signal.fingerprint));
          rows[id]={first,changed,status:signal.status,code:signal.code||null,
            lastOK:signal.fingerprint?at:old.lastOK||0};
          progress++;
        }
      };
      await Promise.all([worker(),worker(),worker()]);
      const next={key,rows,last:now()};
      if(!validTime(next.last)||next.last<at)return false;
      if(file){
        try{
          fs.writeFileSync(file+'.next',JSON.stringify(next),{mode:0o600});
          fs.renameSync(file+'.next',file);
        }catch{next.writeError=true}
      }
      state=next;
      const r=snapshot().watch;
      log('[来源巡检] '+r.total+' 页，可读 '+r.read+'，需重试 '+r.failed+'，有变化 '+r.changed+(next.writeError?'，本次未能保存':''));
      return true;
    })().finally(()=>{busy=null});
    return busy;
  }
  return {snapshot,run};
}
