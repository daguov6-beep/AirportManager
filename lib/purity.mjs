import http from 'node:http';
import tls from 'node:tls';
import { isIP } from 'node:net';
import { basename } from 'node:path';
import { publicAddress } from './ip-lookup.mjs';
import { buildMihomoAuthHeaders, probeNodeDelay } from './mihomo.mjs';
import { scopes as workScopes } from './work-lines.mjs';
import { INFO_NODE_REGEX, LOW_RATE_DIRTY_AI_REGEX } from './rules-loader.mjs';

export const PURITY_THRESHOLDS = {
  T1_MIN: 80, // >= 80: 极净防风控（支付 / 电商 / 账号注册 / 核心 AI）
  T2_MIN: 60, // 60-79: 洁净解锁（社媒运营 / 严查流媒体 / AI 备用）
  // < 60: T3 高速带宽池（日常网页 / YouTube / 大文件下载，大流量机场物尽其用）
};

const BLOCKED_PURITY_COUNTRIES = new Set(['CN', 'HK', 'MO', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU', 'VE']);
const DATACENTER_ORG_RE = /(amazon|aws|google\s*cloud|microsoft|azure|oracle|digitalocean|linode|akamai|vultr|hetzner|ovh|racknerd|colocrossing|choopa|zenlayer|cogent|cloudflare|fastly|alibaba|tencent|huawei|ucloud|hostinger|contabo|kamatera|leaseweb|datacamp|m247|g-core|buyvm|frantech|server|hosting|cloud\s*inc|vps|cdn77|psychz|quadranet|sharktech|dmit|bandwagon|it7|rackspace|softlayer|scaleway|upcloud|hostwinds|xtom|kirino|misaka|packethub)/i;
const RESIDENTIAL_ISP_RE = /(comcast|xfinity|at&t|verizon|spectrum|charter|cox|t-mobile|frontier|centurylink|lumen|ntt|kddi|softbank|sonet|singtel|starhub|m1\s*limited|bt\s*group|virgin\s*media|sky\s*uk|vodafone|deutsche\s*telekom|orange|free\s*sas|chunghwa|hinet|kt\s*corp|sk\s*broadband|lg\s*uplus|rogers|bell\s*canada|telus|telstra|optus|kpn|swisscom|telefonica|movistar|tim\s*s\.p\.a|prodigy|residential|broadband|telecom|cable|fiber|fibre|home\s*net)/i;
export const RESIDENTIAL_NAME_HINT_REGEX = /(家宽|家庭宽带|住宅|双\s*isp|\bisp\b|原生(?:ip|家宽|住宅)?|静态(?:ip|住宅|家宽)|residential|home\s*broadband|static\s*ip)/i;

function parseAbuserScoreNum(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const m = String(raw || '').match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

let _purityScanState = {
  running: false,
  phase: '',
  done: 0,
  total: 0,
  currentNode: '',
  startedAt: '',
  unloadedNewCount: 0,
  unloadedAirports: [],
  lastMessage: '',
};

let _syncGapCache = { ts: 0, data: null };

export function computePuritySyncGapFromProxies(state, proxiesData, targetAirport = '') {
  const enabledNames = new Set(
    (Array.isArray(state?.airports) ? state.airports : [])
      .filter((ap) => ap && ap.enabled && ap.name)
      .map((ap) => String(ap.name).trim())
  );
  const loadedSet = new Set();
  if (proxiesData && typeof proxiesData === 'object') {
    for (const [k, p] of Object.entries(proxiesData)) {
      if (!p || !p.type) continue;
      if (['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject', 'Compatible', 'Pass', 'Relay'].includes(p.type)) continue;
      const stripped = k.replace(/^\[[^\]]+\]\s*/, '');
      if (INFO_NODE_REGEX.test(stripped)) continue;
      loadedSet.add(k);
    }
  }
  const byAp = new Map();
  let aggregatedTotal = 0;
  let unloadedNewCount = 0;
  const seen = new Set();
  for (const ap of (Array.isArray(state?.lastAggregation?.nodesByAirport) ? state.lastAggregation.nodesByAirport : [])) {
    const apName = String(ap?.name || '').trim();
    if (!apName) continue;
    if (enabledNames.size > 0 && !enabledNames.has(apName)) continue;
    if (targetAirport && apName !== targetAirport) continue;
    for (const rawName of (Array.isArray(ap?.nodes) ? ap.nodes : [])) {
      const n = String(rawName || '').trim();
      const stripped = n.replace(/^\[[^\]]+\]\s*/, '');
      if (!n || seen.has(n) || INFO_NODE_REGEX.test(stripped)) continue;
      seen.add(n);
      aggregatedTotal += 1;
      if (!byAp.has(apName)) byAp.set(apName, { name: apName, totalCount: 0, loadedCount: 0, unloadedCount: 0 });
      const rec = byAp.get(apName);
      rec.totalCount += 1;
      if (loadedSet.has(n)) {
        rec.loadedCount += 1;
      } else {
        rec.unloadedCount += 1;
        unloadedNewCount += 1;
      }
    }
  }
  const unloadedAirports = [...byAp.values()]
    .filter((x) => x.unloadedCount > 0)
    .sort((a, b) => b.unloadedCount - a.unloadedCount);
  return {
    mihomoOnline: Boolean(proxiesData && typeof proxiesData === 'object'),
    loadedTotal: aggregatedTotal - unloadedNewCount,
    aggregatedTotal,
    unloadedNewCount,
    unloadedAirports,
  };
}

export async function inspectPuritySyncGap(state, { forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && _syncGapCache.data && now - _syncGapCache.ts < 6000) {
    return _syncGapCache.data;
  }
  try {
    const controllers = await probeControllers(state?.settings?.mihomoApi, 900);
    const proxiesData = controllers.find(c=>c.proxies[PROBE])?.proxies || controllers[0]?.proxies;
    if (!proxiesData) {
      const offline = { mihomoOnline: false, loadedTotal: 0, aggregatedTotal: 0, unloadedNewCount: 0, unloadedAirports: [] };
      _syncGapCache = { ts: now, data: offline };
      return offline;
    }
    const gap = computePuritySyncGapFromProxies(state, proxiesData);
    _syncGapCache = { ts: now, data: gap };
    return gap;
  } catch {
    return _syncGapCache.data || { mihomoOnline: false, loadedTotal: 0, aggregatedTotal: 0, unloadedNewCount: 0, unloadedAirports: [] };
  }
}

export function getPurityScanProgress() {
  return { ..._purityScanState };
}

export function classifyPurityTier(score) {
  const s = Number(score || 0);
  if (s >= PURITY_THRESHOLDS.T1_MIN) return 'T1';
  if (s >= PURITY_THRESHOLDS.T2_MIN) return 'T2';
  return 'T3';
}

function publicExit(value) {
  if (typeof value !== 'string' || value.length > 45 || value.includes('%')) return '';
  const family = isIP(value);
  if (family === 4) return publicAddress(value);
  if (family !== 6) return '';
  // Keep only global unicast. Reject IPv4-mapped, transition and documentation space.
  const ip = new URL('http://[' + value + ']/').hostname.slice(1, -1);
  const [a, b] = ip.split(':', 2).map(part => parseInt(part || '0', 16));
  if (a < 0x2000 || a >= 0x4000 || a === 0x2002 || a === 0x3ffe ||
      (a === 0x2001 && (b < 0x200 || b === 0xdb8)) ||
      (a === 0x3fff && b < 0x1000)) return '';
  return ip;
}

function validProof(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

// A single request per fixed provider can cast one vote. No raw addresses leave the probe.
export function collectExitEvidence({ trace, ipInfo, ipSb, ipApiIs } = {}, signExit) {
  const reports = [trace, ipInfo, ipSb, ipApiIs].filter(x => x && Object.hasOwn(x, 'ip'));
  const addresses = reports.map(x => publicExit(x.ip)).filter(Boolean);
  const distinct = new Set(addresses);
  const evidence = { exitProof: '', exitConflict: distinct.size > 1, exitSources: addresses.length };
  if (addresses.length < 2 || addresses.length !== reports.length || distinct.size !== 1 ||
      typeof signExit !== 'function') return evidence;
  try {
    const proof = signExit(addresses[0]);
    if (validProof(proof)) evidence.exitProof = proof;
  } catch { /* The signing error may contain the input. Do not log it. */ }
  return evidence;
}

// Independent of the legacy score. Company name, ASN and ISP type within one
// response are only one observation. Cloudflare reports location, not line type.
const HOME_PROVIDERS = ['ipinfo.io','api.ip.sb','api.ipapi.is'];
export function collectHomeEvidence({trace,ipInfo,ipSb,ipApiIs} = {}) {
  const providers = [
    [null, trace, trace?.exitCountry, []],
    [HOME_PROVIDERS[0], ipInfo, ipInfo?.country, [ipInfo?.org,ipInfo?.company?.name,ipInfo?.asn?.name]],
    [HOME_PROVIDERS[1], ipSb, ipSb?.country_code, [ipSb?.isp,ipSb?.organization,ipSb?.asn_organization]],
    [HOME_PROVIDERS[2], ipApiIs, ipApiIs?.location?.country_code, [ipApiIs?.company?.name,ipApiIs?.asn?.org]],
  ];
  const homeSources=[], addresses=new Set(), countries=new Set(), networks=new Set(), seen=new Set();
  let homeConflict=false;
  for(const [host,row,region,labels] of providers){
    if(!row || typeof row!=='object'||seen.has(row))continue;
    seen.add(row);
    const ip=publicExit(row.ip);
    const country=typeof region==='string'?region.toUpperCase():'';
    const known=/^[A-Z]{2}$/.test(country)&&!['XX','ZZ','AP','EU'].includes(country);
    if(ip)addresses.add(ip);
    if(known)countries.add(country);
    if((Object.hasOwn(row,'ip')&&!ip)||BLOCKED_PURITY_COUNTRIES.has(country))homeConflict=true;
    if(!host)continue;
    const org=labels.filter(v=>typeof v==='string').join(' | ');
    const types=[row.company?.type,row.asn?.type,row.type]
      .filter(v=>typeof v==='string').map(v=>v.trim().toLowerCase());
    const negative=['is_datacenter','is_vpn','is_proxy','is_tor','is_abuser','is_bogon','is_mobile',
      'is_crawler','is_hosting','vpn','proxy','tor','relay','hosting'];
    const flagged=[row,row.privacy].some(info=>negative.some(k=>{
      const x=info?.[k];
      return x!=null && ![false,0,'false','0','no',''].includes(x);
    }));
    if(flagged||DATACENTER_ORG_RE.test(org)||/\b(?:vpn|vps|proxy|hosting|datacenter)\b/i.test(org)||
       types.some(t=>/^(?:hosting|business|education|government|mobile|datacenter|vpn|proxy)$/.test(t))||
       Math.max(parseAbuserScoreNum(row.company?.abuser_score),parseAbuserScoreNum(row.asn?.abuser_score))>=0.05){
      homeConflict=true;
    }
    for(const value of [row.asn?.asn,row.asn,row.org]){
      if(typeof value!=='string'&&typeof value!=='number')continue;
      const number=String(value).match(/^(?:AS\s*)?([1-9]\d{0,9})(?:\s|$)/i)?.[1];
      if(number)networks.add(number);
    }
    if(ip&&known&&(types.includes('isp')||RESIDENTIAL_ISP_RE.test(org)))homeSources.push(host);
  }
  if(addresses.size>1||countries.size>1||networks.size>1)homeConflict=true;
  return {homeSources:homeConflict?[]:homeSources,homeConflict};
}

function httpsGetViaLocalProxy(proxyPort, host, reqPath, attest, timeoutMs = 4200) {
  return new Promise(resolve => {
    let secure, socket, finished=false;
    const req=http.request({host:'127.0.0.1',port:proxyPort,method:'CONNECT',path:host+':443',headers:{Host:host+':443'},agent:false});
    const finish=value=>{
      if(finished)return;
      finished=true;
      clearTimeout(timer);
      secure?.destroy(); socket?.destroy(); req.destroy();
      resolve(value);
    };
    const timer=setTimeout(()=>finish(null),timeoutMs);
    req.on('error',()=>finish(null));
    req.on('connect',(res,stream)=>{
      socket=stream;
      if(finished||res.statusCode!==200){stream.destroy();return finish(null);}
      secure=tls.connect({socket,servername:host,rejectUnauthorized:true});
      secure.on('error',()=>finish(null));
      secure.on('secureConnect',async ()=>{
        // While the TLS tunnel is open, correlate this exact source port with the core.
        // A control-plane port and a plausible-looking selector alone do not prove routing.
        if(attest)await attest(host,secure.localPort);
        if(finished)return;
        const get=http.request({host,path:reqPath,headers:{Host:host,'Accept-Encoding':'identity',Connection:'close'},createConnection:()=>secure},resp=>{
          if(resp.statusCode!==200)return finish(null);
          let text='';
          resp.setEncoding('utf8');
          resp.on('data',chunk=>{text+=chunk;if(text.length>65536)finish(null);});
          resp.on('error',()=>finish(null));
          resp.on('end',()=>{
            if(host==='speed.cloudflare.com'){
              const loc=text.match(/^loc=([A-Z]{2})\s*$/m)?.[1];
              const ips = [...text.matchAll(/^ip=([^\r\n]*)$/gm)];
              const report = loc || ips.length ? { exitCountry: loc } : null;
              if (ips.length) report.ip = ips.length === 1 ? ips[0][1] : '';
              return finish(report);
            }
            try{finish(JSON.parse(text));}catch{finish(null);}
          });
        });
        get.on('error',()=>finish(null));get.end();
      });
    });
    req.end();
  });
}

const PROBE='🩺 体检专用通道';
const HOSTS = ['speed.cloudflare.com','ipinfo.io','api.ip.sb','api.ipapi.is'];
const PROBE_DOMAINS = new Set([...HOSTS,'ip-api.com']);
const localPort = n=>Number.isInteger(n)&&n>0&&n<=65535;
const checkBinding = ok=>{if(!ok)throw Error('probe binding changed')};

async function controlRead(c,route,ms=2200) {
  const r=await fetch(c.base+route,{headers:c.headers,signal:AbortSignal.timeout(ms),redirect:'error'});
  checkBinding(r.ok);
  return r.json();
}
// A secret configured for one listener must never be offered to a fallback listener.
async function probeControllers(cfg={},ms=1500) {
  const raw=String(cfg?.controllerUrl||'').trim();
  if(raw&&!/^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}\/?$/i.test(raw))return [];
  let configured='';
  if(raw) {
    try {
      const url=new URL(raw.includes('://')?raw:'http://'+raw);
      if(url.hostname==='localhost')url.hostname='127.0.0.1';
      configured=url.origin;
    }catch{return []}
  }
  const fallbacks=[9090,9097,53411].map(p=>'http://127.0.0.1:'+p);
  const bases=[...new Set([configured,...fallbacks].filter(Boolean))];
  return (await Promise.all(bases.map(async base=>{
    const c={base,headers:base===configured?buildMihomoAuthHeaders(cfg):{}};
    try {
      const {proxies}=await controlRead(c,'/proxies',ms);
      if(proxies && typeof proxies==='object'&&!Array.isArray(proxies))return {...c,proxies};
    }catch{}
  }))).filter(Boolean);
}

// Combined work profiles put their rules before the probe. Build a finite set of
// disjoint rules from the same business scopes as the generator. Do not evaluate
// arbitrary expressions here. The probe opens TCP CONNECT from the Node executable.
const nodeExecutable=basename(process.execPath).toLowerCase();
const workProcesses=new Map(),workTcpExclusions=new Set();
for(const [id,[domains,apps]] of Object.entries(workScopes)){
  for(const domain of domains){
    workTcpExclusions.add('((network,udp) && (domainsuffix,'+domain+'))');
  }
  for(const name of apps){
    const app=name.toLowerCase();
    workTcpExclusions.add('((network,udp) && (processname,'+app+'))');
    if(!/^node(?:js)?(?:\.exe)?$/.test(nodeExecutable)||nodeExecutable===app)continue;
    workProcesses.set(app,id);
    for(const [other,[otherDomains]] of Object.entries(workScopes))if(other!==id){
      for(const d of otherDomains)if(!HOSTS.some(h=>h===d||h.endsWith('.'+d))){
        workTcpExclusions.add('((processname,'+app+') && (domainsuffix,'+d+'))');
      }
    }
  }
}
function disjointWorkRule(rule,type){
  if(typeof rule.proxy!=='string')return false;
  if(type==='and')return rule.proxy==='REJECT'&&workTcpExclusions.has(rule.payload.toLowerCase());
  if(type!=='processname')return false;
  const id=workProcesses.get(rule.payload.toLowerCase());
  return !!id&&(rule.proxy==='REJECT'||/^AM-Work-([a-z]+)-[a-f0-9]{16}$/.exec(rule.proxy)?.[1]===id);
}

// Rule order matters. Only skip predecessors that provably cannot match this hostname.
// Unknown rule-sets, processes, expressions, wildcard matches and disabled target rules fail closed.
function effectiveDomains(rules) {
  checkBinding(Array.isArray(rules));
  const allowed=new Set();
  for(const host of HOSTS){
    for(const r of rules){
      if(r?.extra?.disabled===true||r?.disabled===true)continue;
      if(!r||typeof r.type!=='string'||typeof r.payload!=='string')break;
      const t=r.type.toLowerCase(),d=r.payload.toLowerCase().replace(/\.$/,'');
      if(!d)break;
      if(t==='domain'&&d!==host)continue;
      if(t==='domainsuffix'&&/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(d)&&host!==d&&!host.endsWith('.'+d))continue;
      if(t==='domainkeyword'&&!host.includes(d))continue;
      if(disjointWorkRule(r,t))continue;
      if(t==='domain'&&r.payload===host&&r.proxy===PROBE&&!r.extra?.disabled&&!r.disabled)allowed.add(host);
      break;
    }
  }
  checkBinding(allowed.size>0);
  for(const r of rules)if(r?.proxy===PROBE)checkBinding(r.type==='Domain'&&PROBE_DOMAINS.has(r.payload));
  return allowed;
}

function markerStatus(proxies,marker) {
  const marks=Object.keys(proxies).filter(n=>n.startsWith('AM-Source-'));
  if(!marks.length)return 'legacy';
  const g=proxies[marker];
  return marks.length===1&&marks[0]===marker&&/^AM-Source-[a-f0-9]{24}$/.test(marker)&&
    g?.type==='Selector'&&g.now==='REJECT'&&Array.isArray(g.all)&&g.all.length===1&&g.all[0]==='REJECT'
    ?'verified':'mismatch';
}

function probeIdentity(proxies,expected,marker) {
  const proof=markerStatus(proxies,marker), group=proxies[PROBE];
  checkBinding(proof!=='mismatch'&&group?.type==='Selector'&&Array.isArray(group.all)&&
    expected.size>0&&group.all.length===expected.size&&new Set(group.all).size===expected.size&&expected.has(group.now));
  const members=group.all.map(n=>{
    const leaf=proxies[n];
    checkBinding(expected.has(n)&&typeof n==='string'&&leaf&&!leaf.all&&
      typeof leaf.type==='string'&&!/^(?:Selector|URLTest|Fallback|LoadBalance|Direct|Reject|Compatible|Pass|Relay|RejectDrop)$/i.test(leaf.type));
    return [n,leaf.type,leaf.id];
  });
  for(const [name,p] of Object.entries(proxies))if(name!=='GLOBAL')checkBinding(!p?.all?.includes(PROBE));
  return {proof,now:group.now,id:JSON.stringify([proof,group.id,members,proxies[marker]?.id])};
}

function httpPorts(config) {
  return [...new Set([config?.['mixed-port'],config?.port].filter(localPort))];
}

async function inspectBinding(ctx) {
  const {controller,marker,expected,port}=ctx;
  const [{proxies},config,{rules}]=await Promise.all(['/proxies','/configs','/rules'].map(r=>controlRead(controller,r)));
  const current=probeIdentity(proxies,expected,marker);
  checkBinding(current.id===ctx.selectorId&&config.mode?.toLowerCase()==='rule'&&httpPorts(config).includes(port));
  const allowed=effectiveDomains(rules);
  const signed=current.proof==='verified'&&allowed.size===HOSTS.length;
  const identity=JSON.stringify([httpPorts(config),[...allowed]]);
  checkBinding(current.now===ctx.now&&identity===(ctx.identity??identity));
  ctx.identity=identity;
  ctx.signed=signed;
  ctx.allowed=allowed;
}

async function bindProbe(state,marker,expected,detectPort) {
  const controllers=await probeControllers(state.settings?.mihomoApi);
  const marked=controllers.filter(c=>markerStatus(c.proxies,marker)==='verified');
  checkBinding(marked.length===1||(!marked.length&&controllers.length===1));
  const controller=marked[0]||controllers[0];
  const initial=probeIdentity(controller.proxies,expected,marker);
  const configs=await Promise.all(controllers.map(c=>controlRead(c,'/configs')));
  const config=configs[controllers.indexOf(controller)];
  checkBinding(config.mode?.toLowerCase()==='rule');
  const configured=state.settings?.localProxyPorts;
  const ports=httpPorts(config).filter(p=>!Array.isArray(configured)||configured.includes(p));
  checkBinding(ports.length>0);
  const port=await detectPort([...ports]);
  checkBinding(ports.includes(port)&&!configs.some(other=>other!==config&&httpPorts(other).includes(port)));
  const ctx={controller,marker,expected,port,selectorId:initial.id,now:initial.now,original:initial.now};
  await inspectBinding(ctx);
  return ctx;
}

async function selectProbe(ctx,name) {
  await inspectBinding(ctx);
  checkBinding(ctx.expected.has(name));
  if(ctx.now===name)return;
  const {base,headers}=ctx.controller;
  const res=await fetch(base+'/proxies/'+encodeURIComponent(PROBE),{
    method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({name}),
    signal:AbortSignal.timeout(2400),redirect:'error'
  });
  checkBinding(res.ok);
  ctx.now=name;
  await inspectBinding(ctx);
}

async function probeDelay(c,name,url,timeout) {
  return probeNodeDelay(c.base,c.headers,name,url,'200-299',timeout);
}

async function confirmTunnel(ctx,nodeName,host,sourcePort) {
  if(!localPort(sourcePort))return false;
  const {connections}=await controlRead(ctx.controller,'/connections',1100);
  if(!Array.isArray(connections))return false;
  const matches=connections.filter(c=>String(c?.metadata?.sourcePort)===String(sourcePort));
  if(matches.length!==1)return false;
  const {metadata:m,chains}=matches[0];
  return ['127.0.0.1','::ffff:127.0.0.1'].includes(m.sourceIP)&&m.network?.toLowerCase()==='tcp'&&
    m.host===host&&String(m.destinationPort)==='443'&&String(m.inboundPort)===String(ctx.port)&&
    Array.isArray(chains)&&chains.length===2&&chains[0]===nodeName&&chains[1]===PROBE;
}

async function queryMultiSourceIpViaIsolatedProbe(ctx, nodeName, signExit) {
  await selectProbe(ctx,nodeName);
  const verified=new Set();
  const attest=ctx.signed&&typeof signExit==='function'?async (host,sourcePort)=>{
    if(await confirmTunnel(ctx,nodeName,host,sourcePort).catch(()=>false))verified.add(host);
  }:null;
  const read=(host,path)=>ctx.allowed.has(host)?httpsGetViaLocalProxy(ctx.port,host,path,attest):null;
  const [trace,rInfo,rSb,rIs]=await Promise.all([
    read('speed.cloudflare.com','/cdn-cgi/trace'),read('ipinfo.io','/json'),
    read('api.ip.sb','/geoip'),read('api.ipapi.is','/')
  ]);
  await inspectBinding(ctx);
  const bound=ctx.signed&&[trace,rInfo,rSb,rIs].every((r,i)=>!r||verified.has(HOSTS[i]));
  const ipInfo=rInfo?.country?rInfo:null;
  const ipSb=rSb?.country_code?rSb:null;
  const ipApiIs=rIs?.location?.country_code?rIs:null;
  const countries = [
    trace?.exitCountry,
    ipApiIs?.location?.country_code,
    ipInfo?.country,
    ipSb?.country_code,
  ].map((c) => String(c || '').toUpperCase()).filter(c => /^[A-Z]{2}$/.test(c));
  if (!countries.length) return null;
  const exitCountry = [...new Set(countries)].sort((a,b)=>countries.filter(x=>x===b).length-countries.filter(x=>x===a).length)[0];
  const companyType = String(ipApiIs?.company?.type || '').toLowerCase();
  const asnType = String(ipApiIs?.asn?.type || '').toLowerCase();
  const orgCombined = [
    ipApiIs?.company?.name,
    ipApiIs?.asn?.org,
    ipInfo?.org,
    ipSb?.asn_organization,
    ipSb?.organization,
    ipSb?.isp,
  ].filter(Boolean).join(' | ');
  const sourcesHit = (trace?.exitCountry ? 1 : 0) + (ipInfo ? 1 : 0) + (ipSb ? 1 : 0) + (ipApiIs ? 1 : 0);

  const isDcByOrg = Boolean(orgCombined && DATACENTER_ORG_RE.test(orgCombined));
  const isResByOrg = Boolean(orgCombined && RESIDENTIAL_ISP_RE.test(orgCombined) && !isDcByOrg);

  let resVotes = 0;
  let dcVotes = 0;
  if (ipApiIs) {
    const isIsDc = Boolean(ipApiIs.is_datacenter || companyType === 'hosting' || asnType === 'hosting');
    const isIsIsp = Boolean((companyType === 'isp' || asnType === 'isp') && !isIsDc && !ipApiIs.is_vpn);
    if (isIsIsp) resVotes += 1;
    if (isIsDc) dcVotes += 1;
  }
  if (isResByOrg) resVotes += 1;
  if (isDcByOrg) dcVotes += 1;

  const abuserScore = Math.max(
    parseAbuserScoreNum(ipApiIs?.company?.abuser_score),
    parseAbuserScoreNum(ipApiIs?.asn?.abuser_score)
  );
  const isAbuser = Boolean(ipApiIs?.is_abuser || abuserScore >= 0.05);
  const isResidential = Boolean((resVotes >= 1 && dcVotes === 0) || (resVotes >= 2 && !isDcByOrg));
  const org = String(ipApiIs?.company?.name || ipInfo?.org || ipSb?.isp || '');

  return {
    ...collectExitEvidence({ trace, ipInfo: rInfo, ipSb: rSb, ipApiIs: rIs }, bound?signExit:undefined),
    ...collectHomeEvidence({ trace, ipInfo: rInfo, ipSb: rSb, ipApiIs: rIs }),
    countries: [...new Set(countries)],
    exitCountry,
    isp: /(?:\d{1,3}\.){3}\d{1,3}|:[\da-f]*:/i.test(org) ? '' : org.slice(0, 44),
    isResidential,
    isDcByOrg,
    resVotes,
    dcVotes,
    companyType,
    asnType,
    isAbuser,
    abuserScore,
    sourcesHit,
    countryConsistent: countries.length <= 1 || new Set(countries).size === 1,
    ipApiBlocked: countries.includes('CN'),
  };
}

export function scoreSingleNodePurity({
  nodeName = '',
  isResidentialRole = false,
  exitInfo = null,
  geminiDelay = 0,
  chatgptDelay = 0,
  claudeDelay = 0,
  cfDelay = 0,
}) {
  const strippedName = String(nodeName || '').replace(/^\[[^\]]+\]\s*/, '');
  const ec = String(exitInfo?.exitCountry || '').toUpperCase();
  const isBlockedCountry = Boolean(ec && BLOCKED_PURITY_COUNTRIES.has(ec)) || Boolean(exitInfo?.ipApiBlocked);
  const claimedByName = RESIDENTIAL_NAME_HINT_REGEX.test(strippedName);
  const claimedResidential = Boolean(isResidentialRole || claimedByName);

  const resVotes = Number(exitInfo?.resVotes ?? (exitInfo?.isResidential ? 1 : 0));
  const dcVotes = Number(exitInfo?.dcVotes ?? (exitInfo?.isDcByOrg ? 1 : 0));
  const isDcByOrg = Boolean(exitInfo?.isDcByOrg);
  const isAbuser = Boolean(exitInfo?.isAbuser);
  const abuserScore = Number(exitInfo?.abuserScore || 0);

  let residentialVerdict = 'unknown';
  if (exitInfo) {
    if (!isBlockedCountry && ((resVotes >= 1 && dcVotes === 0) || (resVotes >= 2 && !isDcByOrg))) {
      residentialVerdict = 'verified_residential';
    } else if (claimedResidential && (dcVotes >= 2 || (dcVotes >= 1 && isDcByOrg && resVotes === 0))) {
      residentialVerdict = 'fake_residential';
    } else if (claimedResidential && resVotes >= 1 && dcVotes >= 1) {
      residentialVerdict = 'contested';
    } else {
      residentialVerdict = 'datacenter';
    }
  }
  const isResidentialIp = residentialVerdict === 'verified_residential';
  const isFakeResidential = residentialVerdict === 'fake_residential';
  const isHiddenResidential = Boolean(isResidentialIp && !claimedResidential);

  const geminiOk = geminiDelay > 0;
  const chatgptOk = chatgptDelay > 0;
  const claudeOk = claudeDelay > 0;
  const cfOk = cfDelay > 0;
  const aiPassCnt = (geminiOk ? 1 : 0) + (chatgptOk ? 1 : 0) + (claudeOk ? 1 : 0);
  const validDelays = [geminiDelay, chatgptDelay, claudeDelay, cfDelay].filter((d) => d > 0);
  const avgDelay = validDelays.length > 0 ? Math.round(validDelays.reduce((a, b) => a + b, 0) / validDelays.length) : 0;

  // 1. 真实落地国家 (30分；送中/港澳/俄锁区一票否决)
  let countryScore = 18;
  if (isBlockedCountry) countryScore = -40;
  else if (ec) countryScore = exitInfo?.countryConsistent === false ? 24 : 30;

  // 2. 多源权威 IP 住宅/机房交叉属性 (30分；真家宽进 T1 >=80，伪家宽归零且禁入 T1，干净机房最高进 T2)
  let ipAttrScore = 8;
  if (exitInfo) {
    if (isResidentialIp) ipAttrScore = 30;
    else if (isFakeResidential) ipAttrScore = 0;
    else if (residentialVerdict === 'contested') ipAttrScore = 16;
    else if (isResidentialRole && !isDcByOrg && dcVotes === 0) ipAttrScore = 24;
    else if (isDcByOrg || DATACENTER_ORG_RE.test(strippedName) || LOW_RATE_DIRTY_AI_REGEX.test(strippedName)) ipAttrScore = 2;
    else ipAttrScore = 8;
  } else if (isResidentialRole) {
    ipAttrScore = 24;
  } else if (LOW_RATE_DIRTY_AI_REGEX.test(strippedName)) {
    ipAttrScore = 2;
  }

  // 3. AI 与反机器人目标站实时直通 (25分)
  let liveScore = 0;
  if (geminiOk) liveScore += 9;
  if (chatgptOk) liveScore += 7;
  if (claudeOk) liveScore += 5;
  if (cfOk) liveScore += 4;

  // 4. 延迟稳态 (15分)
  let delayScore = 0;
  if (avgDelay > 0) {
    if (avgDelay <= 200) delayScore = 15;
    else if (avgDelay <= 380) delayScore = 11;
    else if (avgDelay <= 650) delayScore = 7;
    else delayScore = 3;
  }

  let total = Math.round(countryScore + ipAttrScore + liveScore + delayScore);
  const sharedAbusePenalty = Boolean(isResidentialIp && isAbuser && aiPassCnt < 2);
  if (sharedAbusePenalty) {
    total = Math.min(total - 12, PURITY_THRESHOLDS.T1_MIN - 2);
  }
  const isHealthyResidential = (isResidentialIp || (isResidentialRole && !isFakeResidential && !isDcByOrg && dcVotes === 0))
    && !sharedAbusePenalty
    && !isBlockedCountry
    && (geminiOk || chatgptOk || claudeOk || cfOk);
  if (isHealthyResidential && total < PURITY_THRESHOLDS.T1_MIN) {
    total = Math.min(86, PURITY_THRESHOLDS.T1_MIN + aiPassCnt * 2);
  }
  if (isFakeResidential) total = Math.min(total, 68);
  if (isBlockedCountry) total = Math.min(total, 28);
  if (!geminiOk && !chatgptOk && !claudeOk && !cfOk) total = Math.min(total, 15);
  total = Math.max(0, Math.min(100, total));

  const tier = classifyPurityTier(total);
  const tags = [];
  if (isBlockedCountry) tags.push(`锁区落地(${ec})`);
  else if (isFakeResidential) tags.push(`伪家宽·实为机房ASN(${ec || '--'})`);
  else if (isHiddenResidential) tags.push(`隐藏真家宽(${ec})`);
  else if (isResidentialIp) tags.push(`实测真家宽(${ec})`);
  else if (residentialVerdict === 'contested') tags.push(`家宽待复核(${ec || '--'})`);
  else if (ec) tags.push(isResidentialRole ? `${ec} 家宽专线` : `${ec} 机房`);
  else if (isResidentialRole) tags.push('家宽专线');
  if (sharedAbusePenalty) tags.push('高共享滥用降T2');
  if (exitInfo?.isp) tags.push(exitInfo.isp);
  if (aiPassCnt === 3) tags.push('AI全通');
  else if (aiPassCnt > 0) tags.push(`AI通${aiPassCnt}/3`);
  if (exitInfo?.sourcesHit >= 2) tags.push(`${exitInfo.sourcesHit}源核验`);
  if (avgDelay > 0) tags.push(`${avgDelay}ms`);
  else tags.push('超时');

  const sources = exitInfo?.exitSources;
  const exitSources = Number.isInteger(sources) && sources > 0 && sources <= 4 ? sources : 0;
  const homeSources = exitInfo?.homeConflict===false&&Array.isArray(exitInfo?.homeSources)
    ? HOME_PROVIDERS.filter(id=>exitInfo.homeSources.includes(id)) : [];
  return {
    nodeName,
    homeSources,
    homeConflict: exitInfo?.homeConflict===true,
    exitProof: exitSources >= 2 && exitInfo?.exitConflict === false && validProof(exitInfo?.exitProof)
      ? exitInfo.exitProof : '',
    exitConflict: exitInfo?.exitConflict === true,
    exitSources,
    score: total,
    tier,
    country: ec || '--',
    countries: exitInfo?.countries || (ec ? [ec] : []),
    countryConflict: exitInfo?.countryConsistent === false,
    isResidential: isFakeResidential ? false : (isResidentialIp || (isResidentialRole && !isDcByOrg)),
    isResidentialVerified: isResidentialIp,
    isHiddenResidential,
    isFakeResidential,
    claimedResidential,
    residentialVerdict,
    resVotes,
    dcVotes,
    isAbuser,
    abuserScore,
    isp: exitInfo?.isp || '',
    sourcesHit: exitInfo?.sourcesHit || 0,
    delayMs: avgDelay,
    geminiOk,
    chatgptOk,
    claudeOk,
    cfOk,
    isBlockedCountry,
    summary: tags.join(' / '),
    checkedAt: new Date().toISOString(),
  };
}

export function purityDue(record,hours=24,now=Date.now()){
  const age=now-Date.parse(record?.checkedAt);
  const interval=Math.min(72,Math.max(6,Number(hours)||24));
  return !Number.isFinite(age)||age<0||age>=interval*3600000;
}

export function countUntestedPurityNodes(state) {
  const purityMap = state?.nodePurityMap && typeof state.nodePurityMap === 'object' ? state.nodePurityMap : {};
  const hours = state.settings?.routing?.purityRouting?.autoScanHours || 24;
  let untested = 0;
  const seen = new Set();
  for (const ap of (Array.isArray(state?.lastAggregation?.nodesByAirport) ? state.lastAggregation.nodesByAirport : [])) {
    for (const rawName of (Array.isArray(ap?.nodes) ? ap.nodes : [])) {
      const n = String(rawName || '').trim();
      const stripped = n.replace(/^\[[^\]]+\]\s*/, '');
      if (!n || seen.has(n) || INFO_NODE_REGEX.test(stripped)) continue;
      seen.add(n);
      if (purityDue(purityMap[n],hours)) untested++;
    }
  }
  return untested;
}

export async function runPurityNodeScan(state, {
  detectActiveProxyPort,
  resolveEffectiveAirportRoles,
  signExit,
  marker='',
  forceFull = true,
  targetAirport = '',
  log = () => {},
} = {}) {
  if (_purityScanState.running) {
    return { ok: false, busy: true, reason: '纯净度全池扫描正在进行中，请稍候', progress: getPurityScanProgress() };
  }
  const expected=new Set((state.lastAggregation?.nodesByAirport||[]).flatMap(a=>a.nodes||[]));
  let ctx;
  try {ctx=await bindProbe(state,marker,expected,detectActiveProxyPort)}
  catch {return {ok:false,skipped:true,reason:'无法确认本机体检通道。请检查规则模式、代理端口和客户端订阅是否一致。'}}
  const {controller}=ctx,proxiesData=controller.proxies;

  const explicitPref = Array.isArray(state.settings?.routing?.aiPreferredAirports)
    ? state.settings.routing.aiPreferredAirports
    : [];
  const resApSet = new Set();
  const enabledAirports = (state.airports || []).filter((ap) => ap && ap.enabled);
  const enabledPrefixes = enabledAirports.map((ap) => `[${ap.name}] `);
  for (const ap of enabledAirports) {
    const rs = typeof resolveEffectiveAirportRoles === 'function'
      ? resolveEffectiveAirportRoles(ap, ap.quota, explicitPref)
      : (Array.isArray(ap.roles) ? ap.roles : [ap.role || 'monthly_main']);
    if (rs.includes('residential_ai_only') || rs.includes('residential_all')) {
      resApSet.add(ap.name);
    }
  }

  // 全量扫描：所有参与聚合的已启用机场节点（仅对去掉 [机场名] 后的节点名过滤假节点，绝不误杀带 .top/.net/.fo 域名的机场！）
  const allAggregatedNodes = Object.keys(proxiesData).filter((k) => {
    if (!enabledPrefixes.length || (expected.size && !expected.has(k))) return false;
    const p = proxiesData[k];
    if (!p || !p.type) return false;
    if (['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject', 'Compatible', 'Pass', 'Relay'].includes(p.type)) return false;
    const stripped = k.replace(/^\[[^\]]+\]\s*/, '');
    if (INFO_NODE_REGEX.test(stripped)) return false;
    if (enabledPrefixes.length > 0 && !enabledPrefixes.some((pf) => k.startsWith(pf))) return false;
    return true;
  });

  const prevMap = state.nodePurityMap && typeof state.nodePurityMap === 'object' ? { ...state.nodePurityMap } : {};
  const hours = state.settings?.routing?.purityRouting?.autoScanHours || 24;
  const targetPrefix = targetAirport ? `[${String(targetAirport).trim()}] ` : '';
  const scopedNodes = targetPrefix
    ? allAggregatedNodes.filter((n) => n.startsWith(targetPrefix))
    : allAggregatedNodes;
  const targets = forceFull
    ? scopedNodes
    : scopedNodes.filter((n) => {
        return purityDue(prevMap[n],hours);
      });

  // 检测已聚合但尚未被客户端拉取的新机场与新节点数（例如 FlClash 尚未点「更新订阅」）
  const gap = computePuritySyncGapFromProxies(state, proxiesData, targetAirport);
  const unloadedNewCount = gap.unloadedNewCount;
  const unloadedAirports = gap.unloadedAirports;
  const unloadedNamesText = unloadedAirports.map((a) => `${a.name}(${a.unloadedCount})`).join('、');

  if (targetAirport && scopedNodes.length === 0) {
    const msg = unloadedNewCount > 0
      ? `「${targetAirport}」的 ${unloadedNewCount} 个节点尚未载入代理客户端，请先去 FlClash 等客户端点一次「更新订阅」再测此机场`
      : `「${targetAirport}」当前没有可测有效节点（请先确认该机场已启用并完成同步）`;
    _purityScanState.unloadedNewCount = unloadedNewCount;
    _purityScanState.unloadedAirports = unloadedAirports;
    _purityScanState.lastMessage = msg;
    log(`⚠️ 定向纯净度扫描：${msg}`);
    return {
      ok: false,
      needClientSync: unloadedNewCount > 0,
      unloadedNewCount,
      unloadedAirports,
      reason: msg,
    };
  }

  if (targets.length === 0) {
    prunePurityHistory(prevMap, allAggregatedNodes, targetPrefix);
    const summary = summarizePurityMap(prevMap);
    const msg = unloadedNewCount > 0
      ? `检测到 ${unloadedAirports.length} 个新机场（${unloadedNamesText}，共 ${unloadedNewCount} 节点）尚未载入代理客户端，请先去 FlClash 点一次「更新订阅」再点「仅测新增」`
      : '全部已载入节点均在设定有效期内，已直接保留最新排序（无需重复耗流扫描）';
    _purityScanState.unloadedNewCount = unloadedNewCount;
    _purityScanState.unloadedAirports = unloadedAirports;
    _purityScanState.lastMessage = msg;
    log(`ℹ️ 增量纯净度扫描：${msg}`);
    return {
      ok: true,
      skippedAllFresh: true,
      needClientSync: unloadedNewCount > 0,
      unloadedNewCount,
      unloadedAirports,
      message: msg,
      scannedAt: new Date().toISOString(),
      scannedCount: 0,
      totalAggregated: allAggregatedNodes.length,
      nodePurityMap: prevMap,
      results: Object.values(prevMap),
      summary,
    };
  }

  if (_purityScanState.running) return {ok:false,busy:true,reason:'已有扫描任务'};
  _purityScanState = {
    running: true,
    phase: forceFull ? '阶段 1/2: 并发全池 AI 与反风控直通探测' : `阶段 1/2: 增量快速探测 ${targets.length} 个新增节点`,
    done: 0,
    total: targets.length,
    currentNode: '',
    startedAt: new Date().toISOString(),
    unloadedNewCount,
    unloadedAirports,
    lastMessage: '',
  };

  try {
    // 阶段 1: 4 节点并发快速摸排全部参与聚合节点的 AI / Cloudflare 直通性（不切策略组，0 断流）
    const stage1 = new Map();
    const CONC = 4;
    for (let i = 0; i < targets.length; i += CONC) {
      const batch = targets.slice(i, i + CONC);
      await Promise.all(batch.map(async (nodeName) => {
        const [geminiDelay, chatgptDelay, claudeDelay, cfDelay] = await Promise.all([
          probeDelay(controller,nodeName,'https://gemini.google.com/app',4500),
          probeDelay(controller,nodeName,'https://chatgpt.com',4500),
          probeDelay(controller,nodeName,'https://claude.ai',4500),
          probeDelay(controller,nodeName,'https://challenges.cloudflare.com/cdn-cgi/trace',2200),
        ]);
        stage1.set(nodeName, { geminiDelay, chatgptDelay, claudeDelay, cfDelay });
      }));
      _purityScanState.done = Math.min(targets.length, i + batch.length);
    }

    // 阶段 2: 对所有存活节点通过隐藏隔离通道做权威 IP 核验（高潜节点自动触发 Cloudflare + ipinfo + ip.sb + ipapi.is 三源交叉核验！）
    _purityScanState.phase = '阶段 2/2: 0断流多源权威 IP 纯净度交叉核验';
    _purityScanState.done = 0;

    const scanned = [];
    for (let idx = 0; idx < targets.length; idx++) {
      const nodeName = targets[idx];
      _purityScanState.currentNode = nodeName;
      _purityScanState.done = idx + 1;

      const apMatch = String(nodeName).match(/^\[([^\]]+)\]\s/);
      const apName = apMatch ? apMatch[1] : '';
      const isResidentialRole = Boolean(apName && resApSet.has(apName));
      const s1 = stage1.get(nodeName) || { geminiDelay: 0, chatgptDelay: 0, claudeDelay: 0, cfDelay: 0 };
      // Do not attribute the previous selector's exit to a missing or rejected node.
      const exitInfo = await queryMultiSourceIpViaIsolatedProbe(ctx,nodeName,signExit);

      const rec = scoreSingleNodePurity({
        nodeName,
        isResidentialRole,
        exitInfo,
        geminiDelay: s1.geminiDelay,
        chatgptDelay: s1.chatgptDelay,
        claudeDelay: s1.claudeDelay,
        cfDelay: s1.cfDelay,
      });
      rec.airportName = apName;
      prevMap[nodeName] = rec;
      scanned.push(rec);
    }

    // 清理已下线/不再参与聚合或超过 7 天的过期记录
    prunePurityHistory(prevMap, allAggregatedNodes, targetPrefix);

    scanned.sort((a, b) => b.score - a.score || (a.delayMs || 9999) - (b.delayMs || 9999));
    await inspectBinding(ctx);
    const sourceConfirmed=ctx.signed&&scanned.some(n=>validProof(n.exitProof));
    const summary = summarizePurityMap(prevMap);
    const gapNote = unloadedNewCount > 0
      ? `（注意：另有 ${unloadedAirports.length} 个新增机场 ${unloadedNamesText} 共 ${unloadedNewCount} 节点尚未载入客户端，请先去 FlClash 点一次「更新订阅」再点「仅测新增」）`
      : '';
    _purityScanState.lastMessage = gapNote ? `本次已测 ${scanned.length} 节点${gapNote}` : '';
    _syncGapCache = { ts: 0, data: null };
    log(`全池多源纯净度扫描完成: 共测 ${scanned.length}/${allAggregatedNodes.length} 个已载入节点 (T1极净 ${summary.t1Count} / T2洁净 ${summary.t2Count} / T3高速 ${summary.t3Count})${gapNote}`);
    return {
      ok: true,
      scannedAt: new Date().toISOString(),
      sourceConfirmed,
      scannedCount: scanned.length,
      totalAggregated: allAggregatedNodes.length,
      unloadedNewCount,
      unloadedAirports,
      message: _purityScanState.lastMessage,
      nodePurityMap: prevMap,
      results: scanned,
      summary,
    };
  } catch {
    ctx.interrupted=true;
    return {ok:false,skipped:true,reason:'无法继续核对体检通道，已停止扫描，本次结果未写入。'};
  } finally {
    if(!ctx.interrupted&&ctx.now!==ctx.original) {
      try{await selectProbe(ctx,ctx.original)}
      catch{log('体检通道无法确认，已停止操作，请检查客户端。')}
    }
    _purityScanState.running = false;
    _purityScanState.phase = '';
    _purityScanState.currentNode = '';
  }
}

// A single-airport scan cannot determine whether a different subscription went offline.
export function prunePurityHistory(records, activeNames, targetPrefix = '', now = Date.now()) {
  const active = new Set(activeNames);
  for (const key of Object.keys(records)) {
    if (targetPrefix && !key.startsWith(targetPrefix)) continue;
    const checked = Date.parse(records[key]?.checkedAt || '');
    if (!active.has(key) || !Number.isFinite(checked) || now - checked >= 7 * 86400000) delete records[key];
  }
}

export function activePuritySnapshot(state, now = Date.now()) {
  const groups = state.lastAggregation?.nodesByAirport;
  const available = Array.isArray(groups);
  const byAirport = new Map();
  const records = Object.create(null);
  const hours = state.settings?.routing?.purityRouting?.autoScanHours || 24;
  const seen = new Set();
  let due = 0;
  for (const ap of state.airports || []) {
    if (ap?.enabled && ap.name) byAirport.set(String(ap.name).trim(), {
      activeCount: 0, untestedCount: 0, expiredCount: 0, stale: 0,
    });
  }
  for (const group of available ? groups : []) {
    const stats = byAirport.get(String(group?.name || '').trim());
    if (!stats) continue;
    for (const raw of Array.isArray(group.nodes) ? group.nodes : []) {
      const name = String(raw || '').trim();
      if (!name || seen.has(name) || INFO_NODE_REGEX.test(name.replace(/^\[[^\]]+\]\s*/, ''))) continue;
      seen.add(name);
      stats.activeCount++;
      const rec = state.nodePurityMap?.[name];
      if (rec && rec.nodeName === name) records[name] = rec;
      const current = records[name];
      if (!purityDue(current, hours, now)) continue;
      const at = Date.parse(current?.checkedAt);
      if (Number.isFinite(at) && at <= now) stats.expiredCount++;
      else stats.untestedCount++;
      stats.stale++;
      due++;
    }
  }
  return { available, byAirport, records, due };
}

export function summarizePurityMap(nodePurityMap = {}, { fullDetails = false } = {}) {
  const list = Object.values(nodePurityMap || {})
    .filter((x) => x && x.nodeName)
    .map(({exitProof, ...x}) => {
      x.exitVerified = validProof(exitProof) && x.exitConflict === false && x.exitSources >= 2;
      if (x.residentialVerdict) return x;
      // 兼容旧版缓存记录：尚未做四源重扫时，根据已存的实测住宅/机房结论与节点名推断真伪标签
      const stripped = String(x.nodeName || '').replace(/^\[[^\]]+\]\s*/, '');
      const claimedByName = RESIDENTIAL_NAME_HINT_REGEX.test(stripped);
      const isVer = Boolean(x.isResidentialVerified);
      const looksDc = /机房|疑似机房ASN/i.test(String(x.summary || ''));
      const inferredFake = Boolean(!isVer && claimedByName && looksDc);
      const inferredHidden = Boolean(isVer && !claimedByName);
      const inferredVerdict = isVer
        ? 'verified_residential'
        : (inferredFake ? 'fake_residential' : (looksDc ? 'datacenter' : 'unknown'));
      return {
        ...x,
        residentialVerdict: inferredVerdict,
        isFakeResidential: inferredFake,
        isHiddenResidential: inferredHidden,
      };
    })
    .sort((a, b) => b.score - a.score || (a.delayMs || 9999) - (b.delayMs || 9999));
  const t1 = list.filter((x) => x.tier === 'T1');
  const t2 = list.filter((x) => x.tier === 'T2');
  const t3 = list.filter((x) => x.tier === 'T3');

  // 同步汇总按机场维度评分，直接供 AI 洁净池复用（一次扫描、双端受益，不再重复测！）
  const byAp = new Map();
  for (const n of list) {
    const ap = n.airportName || (String(n.nodeName).match(/^\[([^\]]+)\]\s/)?.[1] || '');
    if (!ap) continue;
    if (!byAp.has(ap)) byAp.set(ap, []);
    byAp.get(ap).push(n);
  }
  const airportSummary = [...byAp.entries()].map(([airport, arr]) => {
    const topNodes = arr.slice(0, 3);
    const bestScore = topNodes[0]?.score || 0;
    const avgTop = Math.round(topNodes.reduce((s, x) => s + x.score, 0) / topNodes.length);
    const grade = bestScore >= 85 ? 'S' : bestScore >= 70 ? 'A' : bestScore >= 50 ? 'B' : 'C';
    return {
      airport,
      nodeCount: arr.length,
      t1Count: arr.filter((x) => x.tier === 'T1').length,
      t2Count: arr.filter((x) => x.tier === 'T2').length,
      verifiedResCount: arr.filter((x) => x.residentialVerdict === 'verified_residential' || x.isResidentialVerified).length,
      fakeResCount: arr.filter((x) => x.residentialVerdict === 'fake_residential' || x.isFakeResidential).length,
      bestScore,
      avgTop,
      grade,
      bestNode: topNodes[0]?.nodeName || '',
    };
  }).sort((a, b) => b.bestScore - a.bestScore || b.avgTop - a.avgTop);

  const verifiedResidentialCount = list.filter((x) => x.residentialVerdict === 'verified_residential' || x.isResidentialVerified).length;
  const hiddenResidentialCount = list.filter((x) => x.isHiddenResidential).length;
  const fakeResidentialCount = list.filter((x) => x.residentialVerdict === 'fake_residential' || x.isFakeResidential).length;
  const cleanDatacenterCount = list.filter((x) => x.tier === 'T2' && !x.isResidentialVerified && !x.isFakeResidential).length;

  return {
    total: list.length,
    t1Count: t1.length,
    t2Count: t2.length,
    t3Count: t3.length,
    verifiedResidentialCount,
    hiddenResidentialCount,
    fakeResidentialCount,
    cleanDatacenterCount,
    topT1: t1[0] || null,
    topT2: t2[0] || null,
    lastCheckedAt: list.reduce((acc, x) => (x.checkedAt && x.checkedAt > acc ? x.checkedAt : acc), ''),
    airportSummary,
    nodes: fullDetails ? list : list.slice(0, 180),
  };
}
