import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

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
      const port = Number(u.port);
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
      byId.set(parsed.id, {
        ...prev,
        ...parsed,
        country: prev.lastProbe?.country || prev.country || geoHint.country || '',
        countryName: prev.lastProbe?.countryName || prev.countryName || geoHint.countryName || '',
        city: prev.lastProbe?.city || prev.city || geoHint.city || '',
        name: parsed.name && !parsed.name.startsWith('家宽-') ? parsed.name : prev.name,
        enabled: Boolean(prev.enabled),
        lastProbe: prev.lastProbe || null,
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

function readSocketChunkWithTimeout(sock, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const onData = (buf) => {
      cleanup();
      resolve(buf);
    };
    const onErr = (err) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('socket closed'));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('timeout'));
    }, timeoutMs);
    function cleanup() {
      clearTimeout(timer);
      sock.off('data', onData);
      sock.off('error', onErr);
      sock.off('close', onClose);
    }
    sock.once('data', onData);
    sock.once('error', onErr);
    sock.once('close', onClose);
  });
}

/**
 * 零断流、免重载直接通过本机前置代理端口 (127.0.0.1:7890 等) 隧道连接家宽 Socks5 / HTTP 落地节点并实测出口 IP 与纯净住宅属性！
 */
export async function probeSingleChainNodeViaLocalProxy(node, localProxyPort, timeoutMs = 5500) {
  const startedAt = Date.now();
  if (!node || !node.server || !node.port) {
    return { ok: false, error: '节点参数缺失' };
  }
  if (!['socks5', 'http'].includes(node.type)) {
    return {
      ok: true,
      protocolOnly: true,
      delayMs: 0,
      country: '--',
      isp: `${node.type.toUpperCase()} 加密节点（保存聚合后由内核接管）`,
      isResidential: true,
      checkedAt: new Date().toISOString(),
    };
  }

  let sock = null;
  try {
    // 1) 若检测到本机代理端口在线，走 HTTP CONNECT 穿过前置高速机场连接家宽 IP；否则尝试直连
    if (localProxyPort && Number(localProxyPort) > 0) {
      sock = await new Promise((resolve, reject) => {
        const s = net.connect({ host: '127.0.0.1', port: Number(localProxyPort) });
        const t = setTimeout(() => {
          s.destroy();
          reject(new Error('连接本机前置代理超时'));
        }, timeoutMs);
        s.once('error', (e) => {
          clearTimeout(t);
          reject(e);
        });
        s.once('connect', () => {
          clearTimeout(t);
          resolve(s);
        });
      });
      const connectReq = `CONNECT ${node.server}:${node.port} HTTP/1.1\r\nHost: ${node.server}:${node.port}\r\nProxy-Connection: Keep-Alive\r\n\r\n`;
      sock.write(connectReq);
      const respBuf = await readSocketChunkWithTimeout(sock, timeoutMs);
      const respHead = respBuf.toString('utf8');
      if (!/^HTTP\/1\.[01]\s+200\b/i.test(respHead)) {
        throw new Error('前置机场无法连通该家宽 IP/端口');
      }
    } else {
      sock = await new Promise((resolve, reject) => {
        const s = net.connect({ host: node.server, port: Number(node.port) });
        const t = setTimeout(() => {
          s.destroy();
          reject(new Error('直连家宽超时（请先启动代理软件提供前置跳板）'));
        }, timeoutMs);
        s.once('error', (e) => {
          clearTimeout(t);
          reject(e);
        });
        s.once('connect', () => {
          clearTimeout(t);
          resolve(s);
        });
      });
    }

    if (node.type === 'http' && node.tls) {
      sock = await new Promise((resolve, reject) => {
        const ts = tls.connect({ socket: sock, servername: node.server, rejectUnauthorized: false }, () => resolve(ts));
        ts.once('error', reject);
      });
    }

    // 2) 在隧道内执行 SOCKS5 或 HTTP 代理握手，查询出口 IP + 精确国家 + 州/省 + 城市 + ISP 住宅属性
    const targetHost = 'ip-api.com';
    const targetPort = 80;
    const targetPath = '/json/?fields=status,country,countryCode,regionName,city,isp,org,as,hosting,proxy,query';

    if (node.type === 'socks5') {
      const hasAuth = Boolean(node.username || node.password);
      sock.write(hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]));
      const greet = await readSocketChunkWithTimeout(sock, timeoutMs);
      if (greet.length < 2 || greet[0] !== 0x05) throw new Error('非有效 SOCKS5 端口');
      if (greet[1] === 0x02) {
        const uBuf = Buffer.from(String(node.username || ''), 'utf8');
        const pBuf = Buffer.from(String(node.password || ''), 'utf8');
        if (uBuf.length > 255 || pBuf.length > 255) throw new Error('SOCKS5 账号密码超长');
        sock.write(Buffer.concat([Buffer.from([0x01, uBuf.length]), uBuf, Buffer.from([pBuf.length]), pBuf]));
        const authResp = await readSocketChunkWithTimeout(sock, timeoutMs);
        if (authResp.length < 2 || authResp[1] !== 0x00) throw new Error('家宽账号或密码错误');
      } else if (greet[1] !== 0x00) {
        throw new Error('家宽需要账号密码认证');
      }

      const hostBuf = Buffer.from(targetHost, 'utf8');
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(targetPort, 0);
      sock.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]), hostBuf, portBuf]));
      const connResp = await readSocketChunkWithTimeout(sock, timeoutMs);
      if (connResp.length < 2 || connResp[1] !== 0x00) throw new Error(`家宽出口无法访问外网 (code=${connResp[1]})`);

      sock.write(`GET ${targetPath} HTTP/1.1\r\nHost: ${targetHost}\r\nUser-Agent: curl/8.5.0\r\nConnection: close\r\n\r\n`);
    } else {
      // HTTP 代理落地
      const authHeader = (node.username || node.password)
        ? `Proxy-Authorization: Basic ${Buffer.from(`${node.username || ''}:${node.password || ''}`).toString('base64')}\r\n`
        : '';
      sock.write(
        `GET http://${targetHost}${targetPath} HTTP/1.1\r\nHost: ${targetHost}\r\n${authHeader}User-Agent: curl/8.5.0\r\nConnection: close\r\n\r\n`
      );
    }

    const chunks = [];
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => resolve(), timeoutMs);
      sock.on('data', (c) => chunks.push(c));
      sock.once('end', () => { clearTimeout(t); resolve(); });
      sock.once('close', () => { clearTimeout(t); resolve(); });
      sock.once('error', (e) => { clearTimeout(t); reject(e); });
    });

    const rawHttp = Buffer.concat(chunks).toString('utf8');
    if (/^HTTP\/1\.[01]\s+407\b/i.test(rawHttp)) {
      throw new Error('HTTP 家宽账号或密码错误 (407)');
    }
    const bodyIdx = rawHttp.indexOf('\r\n\r\n');
    const bodyStr = bodyIdx >= 0 ? rawHttp.slice(bodyIdx + 4).trim() : '';
    const jsonMatch = bodyStr.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('落地返回异常');
    const info = JSON.parse(jsonMatch[0]);
    const delayMs = Math.max(15, Date.now() - startedAt);
    const asnText = `${info.isp || ''} ${info.org || ''} ${info.as || ''}`.trim();
    const isDc = Boolean(info.hosting) || DATACENTER_ASN_RE.test(asnText);
    const isResidential = !isDc;
    const cc = String(info.countryCode || node.country || 'US').toUpperCase();
    const cityStr = String(info.city || info.regionName || node.city || '').trim().slice(0, 32);
    return {
      ok: true,
      delayMs,
      exitIp: info.query || node.server,
      country: cc,
      countryName: COUNTRY_CN_MAP[cc] || String(info.country || cc),
      regionName: String(info.regionName || '').trim().slice(0, 32),
      city: cityStr,
      isp: (info.isp || info.org || 'ISP').slice(0, 36),
      isResidential,
      isProxyFlag: Boolean(info.proxy),
      checkedAt: new Date().toISOString(),
    };
  } catch (e) {
    return {
      ok: false,
      error: e.message || '连接失败',
      checkedAt: new Date().toISOString(),
    };
  } finally {
    if (sock && !sock.destroyed) sock.destroy();
  }
}

export async function batchProbeChainNodes(nodes = [], localProxyPort = 0, { onlyUnchecked = false, targetIds = null, maxBatch = 60, concurrency = 6 } = {}) {
  const list = Array.isArray(nodes) ? nodes : [];
  const idSet = Array.isArray(targetIds) && targetIds.length > 0 ? new Set(targetIds.map(String)) : null;
  let targets = list.filter((n) => (!idSet || idSet.has(n.id)) && (!onlyUnchecked || !n.lastProbe));
  if (maxBatch > 0 && targets.length > maxBatch) {
    targets = targets.slice(0, maxBatch);
  }
  let cursor = 0;
  const results = new Map();

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, targets.length)) }, async () => {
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
      country: pr.country || n.country || '',
      countryName: pr.countryName || n.countryName || '',
      city: pr.city || n.city || '',
      lastProbe: pr,
    };
  });
}

function formatChainProxyYamlItem(node, frontGroupName) {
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
      lines.push(`    skip-cert-verify: true`);
    }
  } else if (node.extraProxyFields && typeof node.extraProxyFields === 'object') {
    for (const [k, v] of Object.entries(node.extraProxyFields)) {
      if (k === 'name' || k === 'dialer-proxy' || v === undefined || v === null) continue;
      if (typeof v === 'object') {
        lines.push(`    ${k}: ${JSON.stringify(v)}`);
      } else if (typeof v === 'string') {
        lines.push(`    ${k}: ${JSON.stringify(v)}`);
      } else {
        lines.push(`    ${k}: ${v}`);
      }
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
