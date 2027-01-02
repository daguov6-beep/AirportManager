import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import {once} from 'node:events';
import {collectExitEvidence,collectHomeEvidence} from './purity.mjs';

export const CHAIN_FRONT_GROUP = '⚡ 链式前置高速跳板';
export const CHAIN_EXIT_GROUP = '🏠 链式家宽最终出口';

export const COUNTRY_CN_MAP = {
  US: '美国', GB: '英国', UK: '英国', JP: '日本', SG: '新加坡', TW: '中国台湾', HK: '中国香港',
  KR: '韩国', DE: '德国', FR: '法国', NL: '荷兰', CA: '加拿大', AU: '澳大利亚', IT: '意大利',
  ES: '西班牙', SE: '瑞典', CH: '瑞士', AT: '奥地利', IE: '爱尔兰', MY: '马来西亚', TH: '泰国',
  VN: '越南', PH: '菲律宾', ID: '印尼', IN: '印度', BR: '巴西', MX: '墨西哥', TR: '土耳其',
  AE: '阿联酋', PL: '波兰', FI: '芬兰', NO: '挪威', DK: '丹麦',
};

export const CHAIN_SITE_CATALOG = [
  {
    catId: 'ai',
    label: 'AI 平台',
    legacyKey: 'includeAi',
    sites: [
      { id: 'chatgpt', label: 'ChatGPT / OpenAI', domains: ['openai.com', 'chatgpt.com', 'oaistatic.com', 'oaiusercontent.com', 'sora.com'] },
      { id: 'claude', label: 'Claude', domains: ['anthropic.com', 'claude.ai', 'claude.com'] },
      { id: 'gemini', label: 'Gemini / AI Studio', domains: ['gemini.google.com', 'geminiweb-pa.clients6.google.com', 'geminiweb-pa.googleapis.com', 'aistudio.google.com', 'generativelanguage.googleapis.com'] },
      { id: 'antigravity', label: 'Antigravity', domains: ['antigravity.google', 'antigravity-unleash.goog', 'cloudcode-pa.googleapis.com', 'daily-cloudcode-pa.googleapis.com'] },
      { id: 'cursor', label: 'Cursor', domains: ['cursor.com', 'cursor.sh', 'cursor-cdn.com'] },
      { id: 'perplexity', label: 'Perplexity', domains: ['perplexity.ai'] },
      { id: 'grok', label: 'Grok / xAI', domains: ['grok.com', 'x.ai'] },
      { id: 'copilot', label: 'GitHub Copilot', domains: ['copilot.github.com', 'githubcopilot.com'] },
    ],
  },
  {
    catId: 'payment',
    label: '支付与银行',
    legacyKey: 'payment',
    sites: [
      { id: 'paypal', label: 'PayPal / Venmo', domains: ['paypal.com', 'paypalobjects.com', 'venmo.com'] },
      { id: 'stripe', label: 'Stripe', domains: ['stripe.com', 'stripe.network'] },
      { id: 'wise', label: 'Wise', domains: ['wise.com'] },
      { id: 'revolut', label: 'Revolut', domains: ['revolut.com'] },
      { id: 'payoneer', label: 'Payoneer / Airwallex', domains: ['payoneer.com', 'airwallex.com'] },
      { id: 'us_banks', label: 'Chase / Citi / Amex / Mercury', domains: ['chase.com', 'citi.com', 'capitalone.com', 'americanexpress.com', 'mercury.com'] },
    ],
  },
  {
    catId: 'ecommerce',
    label: '跨境电商',
    legacyKey: 'ecommerce',
    sites: [
      { id: 'amazon', label: 'Amazon / 卖家后台', domains: ['sellercentral.amazon.com', 'amazon.com', 'amazon.co.uk', 'amazon.de', 'amazon.co.jp'] },
      { id: 'tiktok_shop', label: 'TikTok Shop 商家后台', domains: ['seller.tiktokglobalshop.com', 'seller-us.tiktok.com', 'tiktokshop.com'] },
      { id: 'shopify', label: 'Shopify', domains: ['shopify.com', 'myshopify.com'] },
      { id: 'ebay', label: 'eBay', domains: ['ebay.com'] },
      { id: 'etsy', label: 'Etsy', domains: ['etsy.com'] },
      { id: 'shopee', label: 'Shopee / Walmart / Temu', domains: ['shopee.com', 'walmart.com', 'temu.com'] },
    ],
  },
  {
    catId: 'accounts',
    label: '账号与交易所',
    legacyKey: 'accounts',
    sites: [
      { id: 'google_acc', label: 'Google 账号登录', domains: ['accounts.google.com', 'myaccount.google.com'] },
      { id: 'apple_ms', label: 'Apple ID / Microsoft', domains: ['appleid.apple.com', 'login.live.com', 'account.microsoft.com'] },
      { id: 'crypto_ex', label: 'Binance / Coinbase / OKX / Bybit', domains: ['binance.com', 'coinbase.com', 'kraken.com', 'okx.com', 'bybit.com'] },
      { id: 'work_plat', label: 'Appen / Outlier / Upwork / Fiverr', domains: ['appen.com', 'outlier.ai', 'remotasks.com', 'upwork.com', 'fiverr.com'] },
    ],
  },
  {
    catId: 'social',
    label: '社媒与视频',
    legacyKey: 'platforms',
    sites: [
      { id: 'tiktok', label: 'TikTok', domains: ['tiktok.com', 'tiktokv.com', 'tiktokcdn.com', 'tiktokcdn-us.com', 'byteoversea.com', 'musical.ly'] },
      { id: 'x', label: 'X (Twitter)', domains: ['x.com', 'twitter.com', 'twimg.com', 't.co'] },
      { id: 'reddit', label: 'Reddit', domains: ['reddit.com', 'redd.it', 'redditmedia.com'] },
      { id: 'instagram', label: 'Instagram / Threads', domains: ['instagram.com', 'cdninstagram.com', 'threads.net'] },
      { id: 'facebook', label: 'Facebook', domains: ['facebook.com', 'fbcdn.net', 'messenger.com'] },
      { id: 'linkedin', label: 'LinkedIn', domains: ['linkedin.com', 'licdn.com'] },
      { id: 'discord', label: 'Discord', domains: ['discord.com', 'discord.gg', 'discordapp.com'] },
      { id: 'youtube', label: 'YouTube', highDrain: true, domains: ['youtube.com', 'googlevideo.com', 'ytimg.com', 'youtu.be'] },
      { id: 'netflix', label: 'Netflix', highDrain: true, domains: ['netflix.com', 'nflxvideo.net', 'nflximg.net'] },
      { id: 'disney', label: 'Disney+', highDrain: true, domains: ['disneyplus.com', 'bamgrid.com', 'dssott.com'] },
    ],
  },
];

export function extractGeoHintFromRaw(remark = '', username = '', server = '') {
  const combined = `${remark} ${username} ${server}`;
  let country = '';
  let city = '';

  // 1) 动态/静态住宅代理常见账号参数：-country-us-city-losangeles / _cc-gb_city-london / -region-ca
  const uCountry = String(username).match(/(?:^|[-_.:])(?:country|cc|zone)[-_:=]([a-zA-Z]{2})(?:$|[-_.:])/i);
  if (uCountry) country = uCountry[1].toUpperCase();
  const uCity = String(username).match(/(?:^|[-_.:])city[-_:=]([a-zA-Z_]{2,24})(?:$|[-_.:])/i);
  if (uCity) {
    city = uCity[1].replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  // 2) 备注中的常见国家与城市关键词
  const cnCountryPairs = [
    ['US', /美国|美西|美东|\bUS\b|\bUSA\b/i],
    ['GB', /英国|\bUK\b|\bGB\b/i],
    ['JP', /日本|\bJP\b|\bJPN\b/i],
    ['SG', /新加坡|狮城|\bSG\b|\bSGP\b/i],
    ['DE', /德国|\bDE\b|\bDEU\b/i],
    ['KR', /韩国|\bKR\b|\bKOR\b/i],
    ['TW', /台湾|\bTW\b|\bTWN\b/i],
    ['HK', /香港|\bHK\b|\bHKG\b/i],
    ['CA', /加拿大|\bCA\b|\bCAN\b/i],
    ['AU', /澳洲|澳大利亚|\bAU\b|\bAUS\b/i],
    ['FR', /法国|\bFR\b|\bFRA\b/i],
    ['NL', /荷兰|\bNL\b|\bNLD\b/i],
  ];
  if (!country) {
    for (const [code, re] of cnCountryPairs) {
      if (re.test(remark)) {
        country = code;
        break;
      }
    }
  }
  if (country === 'UK') country = 'GB';

  const cityPairs = [
    ['Los Angeles', /洛杉矶|los\s*angeles|\bLA\b|losangeles/i, 'US'],
    ['New York', /纽约|new\s*york|\bNYC?\b|newyork/i, 'US'],
    ['San Jose', /圣何塞|硅谷|san\s*jose|sanjose/i, 'US'],
    ['Seattle', /西雅图|seattle/i, 'US'],
    ['Dallas', /达拉斯|dallas/i, 'US'],
    ['Chicago', /芝加哥|chicago/i, 'US'],
    ['Miami', /迈阿密|miami/i, 'US'],
    ['Ashburn', /阿什本|弗吉尼亚|ashburn|virginia/i, 'US'],
    ['London', /伦敦|london/i, 'GB'],
    ['Manchester', /曼彻斯特|manchester/i, 'GB'],
    ['Tokyo', /东京|tokyo/i, 'JP'],
    ['Osaka', /大阪|osaka/i, 'JP'],
    ['Singapore', /新加坡|singapore/i, 'SG'],
    ['Frankfurt', /法兰克福|frankfurt/i, 'DE'],
    ['Berlin', /柏林|berlin/i, 'DE'],
    ['Seoul', /首尔|seoul/i, 'KR'],
    ['Taipei', /台北|taipei/i, 'TW'],
    ['Hong Kong', /香港|九龙|hong\s*kong/i, 'HK'],
    ['Toronto', /多伦多|toronto/i, 'CA'],
    ['Vancouver', /温哥华|vancouver/i, 'CA'],
    ['Sydney', /悉尼|sydney/i, 'AU'],
    ['Paris', /巴黎|paris/i, 'FR'],
    ['Amsterdam', /阿姆斯特丹|amsterdam/i, 'NL'],
  ];
  if (!city) {
    for (const [cName, re, fallbackCc] of cityPairs) {
      if (re.test(combined)) {
        city = cName;
        if (!country) country = fallbackCc;
        break;
      }
    }
  }
  return {
    country: country || '',
    countryName: country ? (COUNTRY_CN_MAP[country] || country) : '',
    city: city || '',
  };
}

const DATACENTER_ASN_RE =
  /\b(amazon|aws|google\s*cloud|gcp|microsoft|azure|digitalocean|linode|akamai|vultr|choopa|hetzner|ovh|contabo|oracle|alibaba|aliyun|tencent|huawei|cloudflare|fastly|leaseweb|quadranet|psychz|zenlayer|m247|datacamp|cdn77|hostinger|ionos|kamatera|racknerd|bandwagon|dmit|搬瓦工)\b/i;

const HIGH_RATE_NODE_RE = /(?:[1-9]\d*(?:\.\d+)?|[1-9]\.\d+)\s*(?:x|X|倍)/;
const LOW_OR_ONE_RATE_RE = /^(?:0\.\d+|1(?:\.0+)?)\s*(?:x|X|倍)$/;

function isHighMultiplierName(name = '') {
  const m = String(name).match(/(\d+(?:\.\d+)?)\s*(?:x|X|倍)/);
  if (!m) return false;
  if (LOW_OR_ONE_RATE_RE.test(m[0])) return false;
  return Number.parseFloat(m[1]) > 1.05;
}

export function defaultChainResidentialConfig() {
  return {
    enabled: false,
    billingMode: 'monthly', // 'monthly' | 'traffic'
    frontMode: 'auto', // 'auto' | 'airport' | 'node'
    frontTarget: '', // airport name or node name
    maxActiveCount: 3,
    allOverseas: true, // 默认开启：全部海外业务默认走家宽出口（国内仍直连）
    trafficProtectHighDrain: true, // 按流量计费时默认避开长视频与大下载防烧钱
    includeAi: true,
    payment: true,
    ecommerce: true,
    accounts: true,
    platforms: [],
    siteIds: null, // null 表示按大类/默认勾法，数组表示精细到具体单网站勾选
    customDomains: '',
    nodes: [], // [{ id, name, type, server, port, username, password, country, city, rawUri, enabled, lastProbe }]
  };
}

function makeNodeId(type, server, port, username = '') {
  return crypto
    .createHash('sha1')
    .update(`${type}|${String(server).toLowerCase()}|${port}|${username}`)
    .digest('hex')
    .slice(0, 12);
}

/**
 * 解析单行家宽落地节点，通吃商家常见发货格式：
 * 1) ip:port:user:pass[#备注] 或 host:port:user:pass
 * 2) ip:port[#备注]
 * 3) user:pass@ip:port[#备注]
 * 4) socks5://user:pass@ip:port#备注 / socks://... / http://... / https://...
 * 5) vless:// / trojan:// / ss:// / vmess:// (可选调用外部 parseShareUri)
 */
export function parseSingleResidentialLine(rawLine, defaultProto = 'socks5', indexHint = 1, parseShareUriFn = null) {
  let line = String(rawLine || '').trim();
  if (!line || line.startsWith('#') || line.startsWith('//')) return null;

  let remark = '';
  const hashPos = line.indexOf('#');
  if (hashPos >= 0 && !/^vmess:\/\//i.test(line)) {
    try {
      remark = decodeURIComponent(line.slice(hashPos + 1).trim());
    } catch {
      remark = line.slice(hashPos + 1).trim();
    }
    line = line.slice(0, hashPos).trim();
  }

  // vless / trojan / ss / vmess / hy2
  if (/^(?:vless|trojan|ss|vmess|hy2|hysteria2):\/\//i.test(line)) {
    if (typeof parseShareUriFn === 'function') {
      const full = remark ? `${rawLine}` : line;
      const parsed = parseShareUriFn(full);
      if (parsed && parsed.server && parsed.port) {
        const id = makeNodeId(parsed.type, parsed.server, parsed.port, parsed.uuid || parsed.password || '');
        return {
          id,
          name: parsed.name || remark || `家宽落地-${String(indexHint).padStart(2, '0')}`,
          type: parsed.type,
          server: parsed.server,
          port: Number(parsed.port),
          username: '',
          password: '',
          extraProxyFields: parsed,
          rawUri: String(rawLine).trim(),
        };
      }
    }
    return null;
  }

  // socks5:// or http(s)://
  if (/^(?:socks5h?|socks|https?):\/\//i.test(line)) {
    try {
      const norm = line.replace(/^socks5h?:\/\//i, 'http://').replace(/^socks:\/\//i, 'http://');
      const isHttp = /^https?:\/\//i.test(line);
      const isTls = /^https:\/\//i.test(line);
      const u = new URL(norm);
      const port = Number(u.port || (isHttp ? (isTls ? 443 : 80) : /:80(?:[/?#]|$)/.test(line) ? 80 : 0));
      if (!u.hostname || !Number.isFinite(port) || port <= 0 || port > 65535) return null;
      const username = decodeURIComponent(u.username || '');
      const password = decodeURIComponent(u.password || '');
      const type = isHttp ? 'http' : 'socks5';
      const id = makeNodeId(type, u.hostname, port, username);
      return {
        id,
        name: remark || `家宽-${u.hostname}`,
        type,
        server: u.hostname,
        port,
        username,
        password,
        tls: isTls,
        rawUri: String(rawLine).trim(),
      };
    } catch {
      return null;
    }
  }

  // user:pass@host:port
  if (line.includes('@')) {
    const at = line.lastIndexOf('@');
    const auth = line.slice(0, at);
    const hostPart = line.slice(at + 1);
    const hp = hostPart.split(':');
    if (hp.length === 2) {
      const [server, portStr] = hp;
      const port = Number(portStr);
      const colon = auth.indexOf(':');
      const username = colon >= 0 ? auth.slice(0, colon) : auth;
      const password = colon >= 0 ? auth.slice(colon + 1) : '';
      if (server && Number.isFinite(port) && port > 0 && port <= 65535) {
        const type = defaultProto === 'http' ? 'http' : 'socks5';
        return {
          id: makeNodeId(type, server, port, username),
          name: remark || `家宽-${server}`,
          type,
          server,
          port,
          username,
          password,
          tls: false,
          rawUri: String(rawLine).trim(),
        };
      }
    }
  }

  // host:port:user:pass OR host:port (静态/动态住宅 IP 商家最常见的发货格式，含密码带冒号容错)
  const parts = line.split(':');
  if (parts.length >= 2) {
    const server = parts[0].trim();
    const port = Number(parts[1].trim());
    if (server && /^[a-zA-Z0-9.-]+$/.test(server) && Number.isFinite(port) && port > 0 && port <= 65535) {
      const username = parts.length >= 3 ? parts[2].trim() : '';
      const password = parts.length >= 4 ? parts.slice(3).join(':').trim() : '';
      const type = defaultProto === 'http' ? 'http' : 'socks5';
      return {
        id: makeNodeId(type, server, port, username),
        name: remark || `家宽-${server}`,
        type,
        server,
        port,
        username,
        password,
        tls: false,
        rawUri: String(rawLine).trim(),
      };
    }
  }

  return null;
}

/**
 * 批量解析不限量家宽 IP 列表，自动去重、预提取备注/账号中的国家与城市，并保留已有探测结果与勾选状态
 */
export function mergeResidentialBatch(existingNodes = [], rawBatchText = '', options = {}) {
  const defaultProto = options.defaultProto === 'http' ? 'http' : 'socks5';
  const autoEnableLimit = Math.max(1, Math.min(20, Number(options.maxActiveCount || 3)));
  const parseShareUriFn = options.parseShareUriFn || null;

  const byId = new Map();
  for (const n of (Array.isArray(existingNodes) ? existingNodes : [])) {
    if (n && n.id && n.server && n.port) byId.set(n.id, { ...n });
  }
  let currentActiveCount = [...byId.values()].filter((n) => n.enabled).length;

  const lines = String(rawBatchText || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

  let added = 0;
  let skipped = 0;
  let idx = byId.size + 1;

  for (const l of lines) {
    if (byId.size >= 50000) {
      skipped += 1;
      continue;
    }
    const parsed = parseSingleResidentialLine(l, defaultProto, idx, parseShareUriFn);
    if (!parsed) {
      skipped += 1;
      continue;
    }
    const geoHint = extractGeoHintFromRaw(parsed.name || '', parsed.username || '', parsed.server || '');
    if (byId.has(parsed.id)) {
      const prev = byId.get(parsed.id);
      const lastProbe=prev.lastProbe?.verificationVersion===PROBE_VERSION&&prev.password===parsed.password&&
        prev.tls===parsed.tls&&prev.rawUri===parsed.rawUri?prev.lastProbe:null;
      byId.set(parsed.id, {
        ...prev,
        ...parsed,
        country: lastProbe?.country || geoHint.country || '',
        countryName: lastProbe?.countryName || geoHint.countryName || '',
        city: lastProbe?.city || geoHint.city || '',
        name: parsed.name && !parsed.name.startsWith('家宽-') ? parsed.name : prev.name,
        enabled: Boolean(prev.enabled),
        lastProbe,
      });
      continue;
    }
    const shouldEnable = currentActiveCount < autoEnableLimit;
    if (shouldEnable) currentActiveCount += 1;
    const seq = String(idx++).padStart(2, '0');
    const finalName = parsed.name.startsWith('家宽-') ? `家宽#${seq} ${parsed.server}` : parsed.name;
    byId.set(parsed.id, {
      ...parsed,
      name: finalName,
      country: geoHint.country || '',
      countryName: geoHint.countryName || '',
      city: geoHint.city || '',
      enabled: shouldEnable,
      lastProbe: null,
    });
    added += 1;
  }

  return {
    nodes: [...byId.values()],
    added,
    skipped,
    total: byId.size,
  };
}

const EXIT_HOST='api.ipapi.is';
const PROBE_VERSION=2;
const MAX_BODY=65536;
const validPort=n=>Number.isInteger(n)&&n>0&&n<=65535;

function proxyHost(value) {
  const host=typeof value==='string'?value.replace(/^\[([a-fA-F0-9:]+)\]$/,'$1'):'';
  if(!host||host.length>253||host.includes('%'))return '';
  return net.isIP(host)||host.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p))?host:'';
}

// A single HTTPS observation can identify a hosting/proxy warning or an ISP
// clue. It cannot establish that a line is a residential connection.
function exitSummary(info) {
  if(collectExitEvidence({ipApiIs:info}).exitSources!==1)throw Error('invalid response');
  const clean=(s,max)=>{
    if(typeof s!=='string'||/[\x00-\x1f<>@]|(?:\d{1,3}\.){3}\d{1,3}|:[a-f0-9]*:/i.test(s))return '';
    return s.trim().slice(0,max);
  };
  const raw=clean(info.location?.country_code,8).toUpperCase();
  const country=/^[A-Z]{2}$/.test(raw)&&!['ZZ','XX','EU','AP'].includes(raw)?raw:'--';
  const isp=clean(info.company?.name,42)||clean(info.asn?.org,42);
  const isProxyFlag=!!(info.is_proxy||info.is_vpn||info.is_tor);
  const dc=!!(info.is_datacenter||[info.company?.type,info.asn?.type].some(x=>/^hosting$/i.test(x))||
    DATACENTER_ASN_RE.test([info.company?.name,info.asn?.org].join(' ')));
  const hint=collectHomeEvidence({ipApiIs:info}).homeSources.length===1;
  return {
    country,countryName:COUNTRY_CN_MAP[country]||country,city:clean(info.location?.city,32),
    regionName:clean(info.location?.state,32),isp,isProxyFlag,
    isResidential:dc||isProxyFlag?false:null,isResidentialVerified:false,
    residentialVerdict:isProxyFlag?'proxy':dc?'datacenter':hint?'isp_hint':'unknown',
  };
}

// Every layer runs within one deadline. No redirect, network fallback, or
// credential is permitted on the final request to the IP information service.
export async function probeSingleChainNodeViaLocalProxy(node,localProxyPort,timeoutMs=5500) {
  const start=Date.now();
  const result=(data)=>({ok:false,country:'--',countryName:'',city:'',isp:'',isResidential:null,
    isResidentialVerified:false,residentialVerdict:'unknown',verificationVersion:PROBE_VERSION,
    checkedAt:new Date().toISOString(),...data});
  const host=proxyHost(node?.server),port=Number(node?.port),local=Number(localProxyPort??0);
  if(!host||!validPort(port)||(local!==0&&!validPort(local)))return result({error:'节点地址或端口无效'});
  const auth=!!(node.username||node.password);
  if(!['socks5','http'].includes(node.type))return result({
    ok:null,protocolOnly:true,isp:'该协议需由内核核验，未检测出口属性',
  });
  if(auth&&node.tls!==true)return result({
    ok:null,protocolOnly:true,isp:'未启用 TLS，未发送认证信息',
  });
  const resources=new Set(),abort=new AbortController(),signal=abort.signal;
  let phase='连接未成功',timer;
  function keep(stream){
    resources.add(stream);
    stream.on('error',()=>{}); // A late failure after cleanup can include connection details.
    return stream;
  }
  async function secure(socket,hostname){
    const stream=keep(tls.connect({socket,host:hostname,
      ...(net.isIP(hostname)?{}:{servername:hostname}),rejectUnauthorized:true,
      checkServerIdentity:(_,cert)=>tls.checkServerIdentity(hostname,cert)}));
    await once(stream,'secureConnect',{signal});
    if(stream.authorized!==true)throw Error('unverified TLS');
    return stream;
  }
  async function tunnel(socket,authority,basic=''){
    const req=keep(http.request({method:'CONNECT',path:authority,createConnection:()=>socket,signal,
      maxHeaderSize:8192,headers:{Host:authority,'Proxy-Connection':'keep-alive',
        ...(basic?{'Proxy-Authorization':'Basic '+basic}:{})}}));
    const connected=once(req,'connect',{signal});
    req.end();
    const [res,stream,head]=await connected;
    keep(stream);
    if(res.statusCode!==200||head?.length)throw Error('bad connect');
    return stream;
  }
  async function socks(socket){
    let pending=Buffer.alloc(0);
    async function read(size){
      if(!size)throw Error('bad length');
      while(pending.length<size){
        signal.throwIfAborted();
        const bytes=socket.read();
        if(bytes){
          if(!bytes.length||pending.length+bytes.length>262)throw Error('bad frame');
          pending=Buffer.concat([pending,bytes]);
        }else{
          if(!socket.readable||socket.readableEnded)throw Error('bad frame');
          await once(socket,'readable',{signal});
        }
      }
      const out=pending.subarray(0,size);
      pending=pending.subarray(size);
      return out;
    }
    const method=auth?2:0;
    socket.write(Buffer.from([5,1,method]));
    const greeting=await read(2);
    if(greeting[0]!==5||greeting[1]!==method)throw Error('bad method');
    if(auth){
      const u=Buffer.from(String(node.username||'')),p=Buffer.from(String(node.password||''));
      if(!u.length||!p.length||u.length>255||p.length>255)throw Error('invalid auth');
      socket.write(Buffer.concat([Buffer.from([1,u.length]),u,Buffer.from([p.length]),p]));
      const ack=await read(2);
      if(ack[0]!==1||ack[1]!==0)throw Error('bad auth');
    }
    const dest=Buffer.from(EXIT_HOST);
    socket.write(Buffer.concat([Buffer.from([5,1,0,3,dest.length]),dest,Buffer.from([1,187])]));
    const h=await read(4);
    if(h[0]!==5||h[1]!==0||h[2]!==0)throw Error('bad response');
    const len=h[3]===1?4:h[3]===4?16:h[3]===3?(await read(1))[0]:0;
    if(!len)throw Error('invalid address');
    await read(len+2);
    if(pending.length)throw Error('unexpected bytes');
  }
  async function run(){
    let socket=keep(net.connect({host:local?'127.0.0.1':host,port:local||port,signal}));
    await once(socket,'connect',{signal});
    if(local){
      phase='前置代理连接失败';
      const authority=(net.isIPv6(host)?'['+host+']':host)+':'+port;
      socket=await tunnel(socket,authority);
    }
    if(node.tls===true){
      phase='代理 TLS 连接或证书校验失败';
      socket=await secure(socket,host);
    }
    phase='出口代理握手或认证失败';
    if(node.type==='socks5')await socks(socket);
    else{
      const basic=auth?Buffer.from(String(node.username||'')+':'+String(node.password||'')).toString('base64'):'';
      socket=await tunnel(socket,EXIT_HOST+':443',basic);
    }
    phase='检测源 TLS 连接或证书校验失败';
    const target=await secure(socket,EXIT_HOST);
    phase='未取得有效的出口检测结果';
    const req=keep(http.request({method:'GET',host:EXIT_HOST,path:'/',port:443,
      headers:{Host:EXIT_HOST,Accept:'application/json','Accept-Encoding':'identity',Connection:'close'},
      signal,maxHeaderSize:8192,createConnection:()=>target}));
    const incoming=once(req,'response',{signal});
    req.end();
    const [res]=await incoming;
    keep(res);
    if(res.statusCode!==200||!/^application\/json(?:\s*;|$)/i.test(res.headers['content-type']||'')||
       Number(res.headers['content-length'])>MAX_BODY)throw Error('invalid response');
    const parts=[];
    let size=0;
    for await(const data of res){
      size+=data.length;
      if(size>MAX_BODY)throw Error('oversized response');
      parts.push(data);
    }
    if(!res.complete)throw Error('incomplete response');
    const info=JSON.parse(Buffer.concat(parts).toString('utf8'));
    return result({ok:true,delayMs:Math.max(1,Date.now()-start),...exitSummary(info)});
  }
  try{
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>{phase='出口检测超时';reject(Error('timeout'))},
        Math.min(15000,Math.max(1,Number(timeoutMs)||5500)));
    });
    return await Promise.race([run(),timeout]);
  }catch{
    return result({error:phase});
  }finally{
    clearTimeout(timer);
    abort.abort();
    for(const stream of resources)if(!stream.destroyed)stream.destroy();
  }
}

export async function batchProbeChainNodes(nodes = [], localProxyPort = 0, { onlyUnchecked = false, targetIds = null, maxBatch = 60, concurrency = 6 } = {}) {
  const list = Array.isArray(nodes) ? nodes : [];
  const idSet = Array.isArray(targetIds) && targetIds.length > 0 ? new Set(targetIds.map(String)) : null;
  let targets = list.filter((n) => (!idSet || idSet.has(n.id)) &&
    (!onlyUnchecked || n.lastProbe?.verificationVersion!==PROBE_VERSION));
  if (maxBatch > 0 && targets.length > maxBatch) {
    targets = targets.slice(0, maxBatch);
  }
  let cursor = 0;
  const results = new Map();

  const workers = Array.from({ length: Math.min(12,Math.max(1,Number(concurrency)||1),targets.length) }, async () => {
    while (cursor < targets.length) {
      const item = targets[cursor++];
      const res = await probeSingleChainNodeViaLocalProxy(item, localProxyPort, 5500);
      results.set(item.id, res);
    }
  });
  await Promise.all(workers);

  return list.map((n) => {
    if (!results.has(n.id)) return n;
    const pr = results.get(n.id);
    return {
      ...n,
      country: pr.country,
      countryName: pr.countryName,
      city: pr.city,
      lastProbe: pr,
    };
  });
}

function checkedField(key,value){
  const field=key.toLowerCase().replace(/[-_]/g,'');
  return ['insecure','allowinsecure','skipcertverify','insecureskipverify','tlsinsecureskipverify'].includes(field)
    ? false : value;
}
function formatChainProxyYamlItem(node, frontGroupName) {
  if(!proxyHost(node.server)||!validPort(Number(node.port)))return null;
  const displayName = `[链式家宽] ${String(node.name || node.server).replace(/[\r\n"\\]/g, '').trim()}`;
  const lines = [`  - name: ${JSON.stringify(displayName)}`];

  if (node.type === 'socks5' || node.type === 'http') {
    lines.push(`    type: ${node.type}`);
    lines.push(`    server: ${JSON.stringify(String(node.server))}`);
    lines.push(`    port: ${Number(node.port)}`);
    if (node.username) lines.push(`    username: ${JSON.stringify(String(node.username))}`);
    if (node.password) lines.push(`    password: ${JSON.stringify(String(node.password))}`);
    if (node.type === 'socks5') lines.push(`    udp: true`);
    if (node.tls) {
      lines.push(`    tls: true`);
      lines.push(`    skip-cert-verify: false`);
    }
  } else if (node.extraProxyFields && typeof node.extraProxyFields === 'object') {
    for (const [k, v] of Object.entries(node.extraProxyFields)) {
      if (!/^[A-Za-z0-9_-]+$/.test(k)||/^(name|dialer-proxy)$/i.test(k)||v===undefined||v===null) continue;
      lines.push('    '+k+': '+JSON.stringify(checkedField(k,v),checkedField));
    }
  } else {
    return null;
  }

  lines.push(`    dialer-proxy: ${JSON.stringify(frontGroupName)}`);
  return { proxyName: displayName, yaml: lines.join('\n') };
}

/**
 * 生成 Mihomo 标准 dialer-proxy 链式代理 YAML 片段（前置高速跳板组 + 活跃落地节点 + 计费模式自适应出口组 + 业务规则）
 */
export function compileChainResidentialYaml(chainCfg, ctx) {
  const out = {
    active: false,
    allOverseas: false,
    protectHighDrain: false,
    extraProxyBlocks: [],
    extraGroupBlocks: [],
    ruleLines: [],
    chainProxyNames: [],
    aiPrependNames: [],
  };
  if (!chainCfg || !chainCfg.enabled) return out;

  const rawNodes = Array.isArray(chainCfg.nodes) ? chainCfg.nodes : [];
  const enabledNodes = rawNodes.filter((n) => n && n.enabled && n.server && n.port).slice(0, 25);
  if (enabledNodes.length === 0) return out;

  const {
    allNodes = [],
    testUrl = 'https://www.gstatic.com/generate_204',
    AI_GOOGLE_TEST_URL = 'https://www.gstatic.com/generate_204',
    AI_MASTER_GROUP,
    DAILY_FAST_GROUP,
    RES_PAYMENT_DOMAINS = [],
    RES_ECOMMERCE_DOMAINS = [],
    RES_ACCOUNTS_DOMAINS = [],
    RES_PLATFORM_DOMAINS = {},
  } = ctx;

  // 1) 挑选安全前置跳板节点（强制剔除 >1x 高倍率、备用0消耗、贵价省流机场，物理杜绝死循环）
  const lowRateFastCandidates = allNodes.filter(
    (n) =>
      n.airportRole !== 'backup_never_expire' &&
      n.airportRole !== 'residential_ai_only' &&
      !n.costProtect &&
      !isHighMultiplierName(n.rawName || n.name) &&
      !HIGH_RATE_NODE_RE.test(n.rawName || '')
  );
  const safePool = lowRateFastCandidates.length > 0 ? lowRateFastCandidates : allNodes;
  if (safePool.length === 0) return out;

  let frontMembers = [];
  if (chainCfg.frontMode === 'airport' && chainCfg.frontTarget) {
    frontMembers = safePool.filter((n) => n.airportTag === chainCfg.frontTarget).map((n) => n.name);
  } else if (chainCfg.frontMode === 'node' && chainCfg.frontTarget) {
    const exact = allNodes.find((n) => n.name === chainCfg.frontTarget);
    if (exact) frontMembers = [exact.name];
  }
  const defaultFastNames = safePool.slice(0, 18).map((n) => n.name);
  frontMembers = [...new Set([...frontMembers, ...defaultFastNames])].slice(0, 20);
  if (frontMembers.length === 0) return out;

  // 2) 编译每个活跃家宽落地节点（带 dialer-proxy: CHAIN_FRONT_GROUP，去重命名）
  const usedNames = new Set(allNodes.map((n) => n.name));
  const compiledProxies = [];
  for (const n of enabledNodes) {
    let candidate = { ...n };
    let attempt = 1;
    while (usedNames.has(`[链式家宽] ${String(candidate.name || candidate.server).trim()}`)) {
      attempt += 1;
      candidate.name = `${n.name || n.server}#${attempt}`;
    }
    const built = formatChainProxyYamlItem(candidate, CHAIN_FRONT_GROUP);
    if (built) {
      usedNames.add(built.proxyName);
      compiledProxies.push(built);
    }
  }
  if (compiledProxies.length === 0) return out;

  out.active = true;
  out.extraProxyBlocks = compiledProxies.map((x) => x.yaml);
  out.chainProxyNames = compiledProxies.map((x) => x.proxyName);

  // 3) 前置高速跳板策略组（指定单节点时用 fallback 锁首选+高速池兜底；自动时用 url-test 挑最快跳板）
  const isPinnedFront = chainCfg.frontMode === 'node' && chainCfg.frontTarget;
  out.extraGroupBlocks.push(
    [
      `  - name: ${JSON.stringify(CHAIN_FRONT_GROUP)}`,
      `    type: ${isPinnedFront ? 'fallback' : 'url-test'}`,
      `    url: ${JSON.stringify(testUrl)}`,
      `    interval: 300`,
      ...(isPinnedFront ? [] : [`    tolerance: 80`]),
      `    proxies:`,
      ...frontMembers.map((m) => `      - ${JSON.stringify(m)}`),
    ].join('\n')
  );

  // 4) 链式家宽最终出口组（按流量计费时开启 lazy: true + 1800s 超低频防偷跑流量；包月模式正常 600s 粘性保活）
  const isTrafficBilled = chainCfg.billingMode === 'traffic';
  out.extraGroupBlocks.push(
    [
      `  - name: ${JSON.stringify(CHAIN_EXIT_GROUP)}`,
      `    type: fallback`,
      `    url: ${JSON.stringify(AI_GOOGLE_TEST_URL)}`,
      `    interval: ${isTrafficBilled ? 1800 : 600}`,
      `    timeout: 2500`,
      `    lazy: ${isTrafficBilled ? 'true' : 'false'}`,
      `    proxies:`,
      ...out.chainProxyNames.map((m) => `      - ${JSON.stringify(m)}`),
      `      - ${JSON.stringify(AI_MASTER_GROUP || DAILY_FAST_GROUP)}`,
    ].join('\n')
  );

  // 5) 业务生效范围：默认 allOverseas = true（全部海外业务默认走家宽出口，国内仍直连；按流量计费默认保护排除长视频与大下载）；
  //    取消「全部海外」后，支持按大类或精细到每个具体网站 (siteIds) 勾选！
  const HIGH_DRAIN_VIDEO_PLATFORMS = new Set(['youtube', 'netflix', 'disney', 'hbomax', 'hulu', 'twitch', 'primevideo', 'appletv']);
  const isAllOverseas = chainCfg.allOverseas === true;
  const protectHighDrain = isTrafficBilled && chainCfg.trafficProtectHighDrain !== false;
  out.allOverseas = isAllOverseas;
  out.protectHighDrain = protectHighDrain;

  const seenDom = new Set();
  const addDom = (d) => {
    const clean = String(d || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/[\/?#].*$/, '')
      .replace(/:\d+$/, '')
      .replace(/^\.+|\.+$/g, '');
    if (!clean || clean.includes('*') || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean) || seenDom.has(clean)) return;
    seenDom.add(clean);
    out.ruleLines.push(`  - DOMAIN-SUFFIX,${clean},${CHAIN_EXIT_GROUP}`);
  };

  if (isAllOverseas) {
    out.aiPrependNames = [...out.chainProxyNames];
    RES_PAYMENT_DOMAINS.forEach(addDom);
    RES_ECOMMERCE_DOMAINS.forEach(addDom);
    RES_ACCOUNTS_DOMAINS.forEach(addDom);
  } else if (Array.isArray(chainCfg.siteIds)) {
    const siteSet = new Set(chainCfg.siteIds.map(String));
    let anyAi = false;
    for (const cat of CHAIN_SITE_CATALOG) {
      for (const s of cat.sites) {
        if (!siteSet.has(s.id)) continue;
        if (isTrafficBilled && s.highDrain) continue;
        if (cat.catId === 'ai') anyAi = true;
        s.domains.forEach(addDom);
      }
    }
    if (anyAi) out.aiPrependNames = [...out.chainProxyNames];
  } else {
    if (chainCfg.includeAi !== false) {
      out.aiPrependNames = [...out.chainProxyNames];
      [
        'openai.com', 'chatgpt.com', 'oaistatic.com', 'oaiusercontent.com',
        'anthropic.com', 'claude.ai', 'claude.com',
        'gemini.google.com', 'geminiweb-pa.clients6.google.com', 'aistudio.google.com',
        'antigravity.google', 'cloudcode-pa.googleapis.com', 'daily-cloudcode-pa.googleapis.com',
        'cursor.com', 'cursor.sh', 'perplexity.ai', 'grok.com',
      ].forEach(addDom);
    }
    if (chainCfg.payment) RES_PAYMENT_DOMAINS.forEach(addDom);
    if (chainCfg.ecommerce) RES_ECOMMERCE_DOMAINS.forEach(addDom);
    if (chainCfg.accounts) RES_ACCOUNTS_DOMAINS.forEach(addDom);
    if (Array.isArray(chainCfg.platforms)) {
      for (const pid of chainCfg.platforms) {
        if (isTrafficBilled && HIGH_DRAIN_VIDEO_PLATFORMS.has(pid)) continue;
        const dList = RES_PLATFORM_DOMAINS[pid];
        if (Array.isArray(dList)) dList.forEach(addDom);
      }
    }
  }
  if (chainCfg.customDomains) {
    String(chainCfg.customDomains).split(/[\n,，;；\s]+/).forEach(addDom);
  }

  return out;
}
