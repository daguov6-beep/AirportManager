/**
 * AirportManager Web Edition (Cloudflare Worker — 100% Stateless, Zero-Storage, Open Source)
 * - 零数据库、不落盘、不记录日志：所有机场订阅链接仅存在于用户客户端本地保存的 URL 参数中
 * - 支持多机场聚合 + 纯粘性防断流 (fallback) / 均衡测速 (url-test) 双档可选
 * - 支持地区优先级预设（默认港澳台新日亚太极速优先，不误杀香港好节点！）
 * - 可选 AI 独立分流避开锁区（日常照跑香港，且香港自带解锁的用户可一键关闭隔离）
 */

const INFO_NODE_REGEX =
  /剩余流量|套餐到期|距离下次重置|到期时间|流量重置|官网|发布页|网址|防失联|群组|频道|客服|工单|购买|续费|充值|邀请|返利|过滤掉\s*\d+\s*条|过期|耗尽|流量不足|\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|xyz|top|icu|cc|me|io|vip|shop|club|online|site|cyou|work|lat|sbs)\b/i;

const LOW_RATE_REGEX = /(?:0\.[0-8]\s*(?:倍|x)|低倍率|下载专用|大流量|不限流)/i;
const HIGH_BW_REGEX = /IEPL|IPLC|专线|BGP|CN2|GIA|AWS|GCP|Azure|高速|极速|精品|主力/i;
const MEDIA_HIGH_BW_REGEX = /流媒体|专线|IEPL|IPLC|BGP|CN2|GIA|9929|10G|大带宽|极速|高速|精品|主力|NF|Netflix/i;
const MEDIA_SLOW_PENALTY_REGEX = /0\.[0-5]\s*(?:倍|x)|限速|低速|测试|实验|公益|备/i;
const ASIA_MEDIA_REGEX = /香港|澳门|台湾|新加坡|日本|韩国|🇭🇰|🇲🇴|🇹🇼|🇸🇬|🇯🇵|🇰🇷|\b(?:HK|MO|TW|SG|JP|KR)\b/i;

const REGION_MAP = {
  HK: { code: 'HK', name: '🇭🇰 港澳高速组', regex: /香港|深港|沪港|广港|九龙|新界|澳门|🇭🇰|🇲🇴|\bHK\b|\bHKG\b|\bMO\b|Hong\s*Kong|Macau/i },
  TW: { code: 'TW', name: '🇹🇼 台湾稳态组', regex: /台湾|台北|新北|彰化|台中|高雄|🇹🇼|\bTW\b|\bTWN\b|Taiwan|Taipei/i },
  SG: { code: 'SG', name: '🇸🇬 新加坡稳态组', regex: /新加坡|狮城|坡县|🇸🇬|\bSG\b|\bSGP\b|Singapore/i },
  JP: { code: 'JP', name: '🇯🇵 日本稳态组', regex: /日本|东京|大阪|埼玉|名古屋|🇯🇵|\bJP\b|\bJPN\b|Japan|Tokyo|Osaka/i },
  KR: { code: 'KR', name: '🇰🇷 韩国稳态组', regex: /韩国|首尔|春川|🇰🇷|\bKR\b|\bKOR\b|Korea|Seoul/i },
  US: { code: 'US', name: '🇺🇸 美国稳态组', regex: /美国|美西|美东|洛杉矶|硅谷|圣何塞|纽约|西雅图|芝加哥|达拉斯|🇺🇸|\bUS\b|\bUSA\b|United\s*States|Los\s*Angeles|San\s*Jose|Seattle/i },
  DE: { code: 'DE', name: '🇩🇪 德国稳态组', regex: /德国|法兰克福|慕尼黑|🇩🇪|\bDE\b|\bDEU\b|Germany|Frankfurt/i },
  GB: { code: 'GB', name: '🇬🇧 英国稳态组', regex: /英国|伦敦|🇬🇧|\bUK\b|\bGB\b|United\s*Kingdom|London/i },
};

const PRESET_ORDERS = {
  asia_fast: ['HK', 'TW', 'SG', 'JP', 'KR', 'US', 'DE', 'GB'],
  streaming: ['SG', 'TW', 'JP', 'HK', 'US', 'KR', 'DE', 'GB'],
  ai_first: ['US', 'JP', 'SG', 'DE', 'GB', 'KR', 'TW', 'HK'],
};

function buildKeywordRegex(csvStr, fallbackRegex) {
  const parts = String(csvStr || '')
    .split(/[,，|]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!parts.length) return fallbackRegex;
  return new RegExp(parts.join('|'), 'i');
}

const AI_BLOCKED_DEFAULT_REGEX = /香港|港线|深港|沪港|广港|九龙|新界|澳门|🇭🇰|🇲🇴|\bHK\d*\b|\bHKG\d*\b|\bMO\d*\b|Hong\s*Kong|HongKong|Macau|Macao|俄罗斯|莫斯科|🇷🇺|\bRU\d*\b|Russia|白俄罗斯|中国|回国|\bCN\d*\b/i;

function matchIspFilter(nodeName, ispMode) {
  if (!ispMode || ispMode === 'all') return true;
  const hasCT = /电信|CN2|\bCT\b|Chinanet/i.test(nodeName);
  const hasCU = /联通|9929|10099|\bCU\b|Unicom/i.test(nodeName);
  const hasCM = /移动|CMI|\bCM\b|\bCMCC\b|Mobile/i.test(nodeName);
  const isTri = /三网|BGP|多线|全网/i.test(nodeName) || (Number(hasCT) + Number(hasCU) + Number(hasCM) >= 2);
  const isSingleCarrier = !isTri && (hasCT || hasCU || hasCM);
  if (ispMode === 'tri_net') return !isSingleCarrier;
  if (ispMode === 'ct') return !isSingleCarrier || hasCT;
  if (ispMode === 'cu') return !isSingleCarrier || hasCU;
  if (ispMode === 'cm') return !isSingleCarrier || hasCM;
  return true;
}

function b64DecodeUtf8(str) {
  try {
    const clean = str.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 === 0 ? clean : clean + '='.repeat(4 - (clean.length % 4));
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function parseShareUri(line) {
  const s = line.trim();
  if (!s) return null;
  try {
    if (s.startsWith('hy2://') || s.startsWith('hysteria2://')) {
      const u = new URL(s.replace(/^hy2:\/\//i, 'hysteria2://'));
      const name = decodeURIComponent(u.hash.slice(1) || u.hostname);
      const p = u.searchParams;
      const obj = {
        name,
        type: 'hysteria2',
        server: u.hostname,
        port: Number(u.port || 443),
        password: decodeURIComponent(u.username),
        'skip-cert-verify': p.get('insecure') === '1' || p.get('allowInsecure') === '1',
      };
      if (p.get('sni')) obj.sni = p.get('sni');
      if (p.get('obfs')) {
        obj.obfs = p.get('obfs');
        if (p.get('obfs-password')) obj['obfs-password'] = p.get('obfs-password');
      }
      return obj;
    }
    if (s.startsWith('trojan://')) {
      const u = new URL(s);
      const name = decodeURIComponent(u.hash.slice(1) || u.hostname);
      const p = u.searchParams;
      const obj = {
        name,
        type: 'trojan',
        server: u.hostname,
        port: Number(u.port || 443),
        password: decodeURIComponent(u.username),
        udp: true,
        'skip-cert-verify': p.get('allowInsecure') === '1' || p.get('insecure') === '1',
      };
      if (p.get('sni') || p.get('peer')) obj.sni = p.get('sni') || p.get('peer');
      if (p.get('type') === 'ws') {
        obj.network = 'ws';
        obj['ws-opts'] = { path: p.get('path') || '/', headers: p.get('host') ? { Host: p.get('host') } : {} };
      }
      return obj;
    }
    if (s.startsWith('vless://')) {
      const u = new URL(s);
      const name = decodeURIComponent(u.hash.slice(1) || u.hostname);
      const p = u.searchParams;
      const obj = {
        name,
        type: 'vless',
        server: u.hostname,
        port: Number(u.port || 443),
        uuid: decodeURIComponent(u.username),
        udp: true,
        tls: p.get('security') === 'tls' || p.get('security') === 'reality',
        'skip-cert-verify': p.get('allowInsecure') === '1',
      };
      if (p.get('flow')) obj.flow = p.get('flow');
      if (p.get('sni')) obj.servername = p.get('sni');
      if (p.get('fp')) obj['client-fingerprint'] = p.get('fp');
      if (p.get('security') === 'reality') {
        obj['reality-opts'] = { 'public-key': p.get('pbk') || '', 'short-id': p.get('sid') || '' };
      }
      if (p.get('type') === 'ws') {
        obj.network = 'ws';
        obj['ws-opts'] = { path: p.get('path') || '/', headers: p.get('host') ? { Host: p.get('host') } : {} };
      } else if (p.get('type') === 'grpc') {
        obj.network = 'grpc';
        obj['grpc-opts'] = { 'grpc-service-name': p.get('serviceName') || '' };
      }
      return obj;
    }
    if (s.startsWith('vmess://')) {
      const raw = JSON.parse(b64DecodeUtf8(s.slice(8)));
      const obj = {
        name: raw.ps || raw.add,
        type: 'vmess',
        server: raw.add,
        port: Number(raw.port || 443),
        uuid: raw.id,
        alterId: Number(raw.aid || 0),
        cipher: raw.scy || 'auto',
        udp: true,
        tls: raw.tls === 'tls',
      };
      if (raw.sni || raw.host) obj.servername = raw.sni || raw.host;
      if (raw.net === 'ws') {
        obj.network = 'ws';
        obj['ws-opts'] = { path: raw.path || '/', headers: raw.host ? { Host: raw.host } : {} };
      }
      return obj;
    }
    if (s.startsWith('ss://')) {
      const hashIdx = s.indexOf('#');
      const name = hashIdx >= 0 ? decodeURIComponent(s.slice(hashIdx + 1)) : 'SS-Node';
      const mainPart = (hashIdx >= 0 ? s.slice(5, hashIdx) : s.slice(5)).split('?')[0];
      let userPass = '';
      let hostPort = '';
      if (mainPart.includes('@')) {
        const [left, right] = mainPart.split('@');
        userPass = left.includes(':') ? decodeURIComponent(left) : b64DecodeUtf8(left);
        hostPort = right;
      } else {
        const dec = b64DecodeUtf8(mainPart);
        const at = dec.lastIndexOf('@');
        userPass = dec.slice(0, at);
        hostPort = dec.slice(at + 1);
      }
      const colon = userPass.indexOf(':');
      const lastColon = hostPort.lastIndexOf(':');
      if (colon > 0 && lastColon > 0) {
        return {
          name,
          type: 'ss',
          server: hostPort.slice(0, lastColon),
          port: Number(hostPort.slice(lastColon + 1)),
          cipher: userPass.slice(0, colon),
          password: userPass.slice(colon + 1),
          udp: true,
        };
      }
    }
  } catch {}
  return null;
}

export function extractProxiesFromContent(rawText, tagPrefix) {
  const out = [];
  const text = String(rawText || '').trim();
  if (!text) return out;

  if (/^proxies\s*:/m.test(text)) {
    const lines = text.split(/\r?\n/);
    let inProxies = false;
    let currentBlock = [];
    const flushBlock = () => {
      if (!currentBlock.length) return;
      const joined = currentBlock.join('\n').trim();
      currentBlock = [];
      if (joined.startsWith('- {') || joined.startsWith('-{')) {
        const body = joined.replace(/^-\s*/, '');
        const nameMatch = body.match(/(?:^|[,{\s])name\s*:\s*(?:"([^"]+)"|'([^']+)'|([^,}]+))/);
        const rawName = (nameMatch?.[1] || nameMatch?.[2] || nameMatch?.[3] || '').trim();
        if (rawName) out.push({ rawName, flowLine: body, isYamlBlock: false });
      } else {
        const nameMatch = joined.match(/name\s*:\s*(?:"([^"]+)"|'([^']+)'|([^\r\n#]+))/);
        const rawName = (nameMatch?.[1] || nameMatch?.[2] || nameMatch?.[3] || '').trim();
        if (rawName) out.push({ rawName, rawBlock: joined, isYamlBlock: true });
      }
    };

    for (const line of lines) {
      if (/^proxies\s*:/.test(line)) {
        inProxies = true;
        continue;
      }
      if (inProxies && /^[a-zA-Z0-9_-]+\s*:/.test(line)) {
        flushBlock();
        break;
      }
      if (!inProxies) continue;
      if (/^\s*#/.test(line) || !line.trim()) continue;
      if (/^\s*-\s/.test(line)) {
        flushBlock();
        currentBlock.push(line);
      } else if (currentBlock.length) {
        currentBlock.push(line);
      }
    }
    flushBlock();
  }

  if (out.length === 0) {
    const candidateText = /^(?:vmess|vless|trojan|ss|hy2|hysteria2):\/\//im.test(text) ? text : b64DecodeUtf8(text);
    for (const line of candidateText.split(/\r?\n/)) {
      const p = parseShareUri(line);
      if (p && p.name) {
        out.push({ rawName: p.name, obj: p });
      }
    }
  }

  return out.map((item, idx) => {
    const finalName = tagPrefix ? `[${tagPrefix}] ${item.rawName}` : item.rawName;
    return { ...item, finalName, orderIdx: idx };
  });
}

function serializeProxyEntry(item, finalName) {
  const safeJsonName = JSON.stringify(finalName);
  if (item.obj) {
    return '  - ' + JSON.stringify({ ...item.obj, name: finalName });
  }
  if (!item.isYamlBlock && item.flowLine) {
    const replaced = item.flowLine.replace(
      /(^|[,{\s])name\s*:\s*(?:"[^"]*"|'[^']*'|[^,}]+)/,
      `$1name: ${safeJsonName}`
    );
    return `  - ${replaced}`;
  }
  if (item.rawBlock) {
    const indented = item.rawBlock
      .replace(/name\s*:\s*(?:"[^"]*"|'[^']*'|[^\r\n#]+)/, `name: ${safeJsonName}`)
      .split(/\r?\n/)
      .map((l, i) => (i === 0 ? '  ' + l.trimStart() : '    ' + l.trimStart()))
      .join('\n');
    return indented;
  }
  return '';
}

function parseSubLineWithRole(line) {
  const m = String(line || '').trim().match(/^(https?:\/\/\S+)(?:\s+#(ai|monthly|dl|backup))?$/i);
  if (!m) return null;
  const map = { ai: 'ai_vip', monthly: 'monthly_main', dl: 'bulk_download', backup: 'backup_never_expire' };
  return { url: m[1], role: m[2] ? map[m[2].toLowerCase()] : 'auto' };
}

function workerRoleSceneBonus(role, priority, scene, rescueBonus = 0) {
  const pBonus = priority <= 1 ? 15 : priority === 2 ? 8 : priority === 3 ? 2 : -4;
  if (scene === 'ai') return (role === 'ai_vip' ? 35 + rescueBonus : role === 'bulk_download' ? -35 : role === 'backup_never_expire' ? -12 : 6 + Math.round(rescueBonus * 0.5)) + pBonus;
  if (scene === 'media') return role === 'bulk_download' ? 22 + rescueBonus + pBonus : role === 'monthly_main' ? 14 + rescueBonus + pBonus : role === 'ai_vip' ? -18 : -45;
  if (scene === 'download') return role === 'bulk_download' ? 40 + rescueBonus + pBonus : role === 'monthly_main' ? 15 + rescueBonus + pBonus : role === 'ai_vip' ? -30 : -50;
  return role === 'monthly_main' ? 12 + rescueBonus + pBonus : role === 'bulk_download' ? 4 + rescueBonus + pBonus : role === 'ai_vip' ? -6 + pBonus : -40;
}

export function compileAggregatedYaml(sources, opts = {}) {
  const filterAds = opts.filterAds !== false;
  const isp = opts.isp || 'all';
  const presetKey = PRESET_ORDERS[opts.preset] ? opts.preset : 'asia_fast';
  const stabilityMode = opts.stability === 'balanced' ? 'balanced' : 'sticky';
  const aiIsolation = Boolean(opts.aiIsolation);
  const aiBlockedRegex = buildKeywordRegex(opts.aiBlockedStr, AI_BLOCKED_DEFAULT_REGEX);
  const customExcludeRegex = opts.excludeStr ? buildKeywordRegex(opts.excludeStr, null) : null;
  const dlSplit = opts.dlSplit !== false;
  const adReject = Boolean(opts.adReject);
  const amRuleInterval = Math.max(600, Math.min(86400, Number(opts.amRuleInterval) || 1800));
  const roleIcons = { ai_vip: '💎', monthly_main: '📅', bulk_download: '⬇️', backup_never_expire: '🔋' };

  const usedNames = new Set();
  const validNodes = [];
  const perSourceGroups = [];

  sources.forEach((src, sIdx) => {
    const label = src.label || `机场${sIdx + 1}`;
    const priority = sIdx + 1;
    let role = src.role && src.role !== 'auto' ? src.role : 'monthly_main';
    let badge = '';
    let rescueBonus = 0;
    if (src.userInfo) {
      const up = Number((src.userInfo.match(/upload=(\d+)/i) || [])[1] || 0);
      const dl = Number((src.userInfo.match(/download=(\d+)/i) || [])[1] || 0);
      const tot = Number((src.userInfo.match(/total=(\d+)/i) || [])[1] || 0);
      const exp = Number((src.userInfo.match(/expire=(\d+)/i) || [])[1] || 0);
      if (tot > 0) {
        const remGbNum = Math.max(0, (tot - up - dl) / 1073741824);
        const remGb = remGbNum.toFixed(1);
        const expTxt = exp > 0 ? `至${new Date(exp * 1000).toISOString().slice(0, 7)}` : '不限时';
        badge = `剩${remGb}G·${expTxt}`;
        if ((!src.role || src.role === 'auto') && exp === 0) role = 'backup_never_expire';
        if (exp > 0 && role !== 'backup_never_expire') {
          const daysLeft = Math.ceil((exp * 1000 - Date.now()) / 86400000);
          const remainPct = (remGbNum / (tot / 1073741824)) * 100;
          if (daysLeft > 0 && daysLeft <= 7 && (remGbNum >= 10 || remainPct >= 15)) rescueBonus = 30;
          else if (daysLeft > 0 && daysLeft <= 14 && (remGbNum >= 20 || remainPct >= 25)) rescueBonus = 18;
        }
      }
    }
    const prefix = sources.length > 1 ? label : '';
    const parsed = extractProxiesFromContent(src.content, prefix);
    const srcNodeNames = [];
    for (const p of parsed) {
      if (filterAds && INFO_NODE_REGEX.test(p.rawName)) continue;
      if (customExcludeRegex && customExcludeRegex.test(p.rawName)) continue;
      if (!matchIspFilter(p.rawName, isp)) continue;
      let uniq = p.finalName;
      let n = 2;
      while (usedNames.has(uniq)) {
        uniq = `${p.finalName} #${n++}`;
      }
      usedNames.add(uniq);
      srcNodeNames.push(uniq);
      const baseScore = (HIGH_BW_REGEX.test(p.rawName) ? 20 : 0) - (LOW_RATE_REGEX.test(p.rawName) ? 25 : 0);
      const score = baseScore + workerRoleSceneBonus(role, priority, 'daily', rescueBonus);
      validNodes.push({ ...p, uniqName: uniq, role, priority, rescueBonus, baseScore, score });
    }
    if (srcNodeNames.length > 0) {
      perSourceGroups.push({
        name: `📦 [P${priority}·${roleIcons[role] || '📅'}] ${label} (${badge || `${srcNodeNames.length}节点`})`,
        proxies: srcNodeNames,
        role,
      });
    }
  });

  if (validNodes.length === 0) {
    throw new Error('过滤后未找到可用代理节点，请检查订阅内容或放宽筛选条件');
  }

  validNodes.sort((a, b) => b.score - a.score || a.orderIdx - b.orderIdx);

  const primaryNodes = validNodes.filter((n) => n.role !== 'backup_never_expire');
  const backupNodes = validNodes.filter((n) => n.role === 'backup_never_expire');
  const hasBackupSplit = primaryNodes.length > 0 && backupNodes.length > 0;
  const activePool = hasBackupSplit ? primaryNodes : validNodes;
  const BACKUP_GROUP = '🔋 不限时备用兜底池';

  const proxyLines = validNodes.map((n) => serializeProxyEntry(n, n.uniqName)).filter(Boolean);
  const allNames = activePool.map((n) => n.uniqName);
  const aiVipNodes = validNodes.filter((n) => n.role === 'ai_vip');
  const aiVipSafe = aiIsolation ? aiVipNodes.filter((n) => !aiBlockedRegex.test(n.rawName)) : aiVipNodes;
  const aiSourcePool = aiVipSafe.length > 0 ? aiVipSafe : (aiIsolation ? activePool.filter((n) => !aiBlockedRegex.test(n.rawName)) : activePool);
  const aiFinalPool = aiSourcePool.length > 0 ? aiSourcePool : (aiIsolation ? validNodes.filter((n) => !aiBlockedRegex.test(n.rawName)) : validNodes);
  const effectiveAiNames = [...(aiFinalPool.length > 0 ? aiFinalPool : validNodes)]
    .sort((a, b) => (b.baseScore + workerRoleSceneBonus(b.role, b.priority, 'ai')) - (a.baseScore + workerRoleSceneBonus(a.role, a.priority, 'ai')))
    .map((n) => n.uniqName);

  const bulkNodes = activePool.filter((n) => n.role === 'bulk_download');
  const dlPool = bulkNodes.length > 0 ? bulkNodes : activePool;
  const lowRateNames = dlPool.filter((n) => LOW_RATE_REGEX.test(n.rawName)).map((n) => n.uniqName);
  const effectiveDlNames = lowRateNames.length > 0
    ? lowRateNames
    : [...dlPool]
        .sort((a, b) => (b.baseScore + workerRoleSceneBonus(b.role, b.priority, 'download')) - (a.baseScore + workerRoleSceneBonus(a.role, a.priority, 'download')))
        .map((n) => n.uniqName);

  const regionOrderCodes = PRESET_ORDERS[presetKey];
  const regionGroups = [];
  const dailyRegionOrder = [];
  const aiRegionOrder = [];

  for (const code of regionOrderCodes) {
    const r = REGION_MAP[code];
    if (!r) continue;
    const matched = allNames.filter((n) => r.regex.test(n));
    if (matched.length === 0) continue;
    regionGroups.push({ name: r.name, code: r.code, proxies: matched });
    dailyRegionOrder.push(r.name);
    const aiMatched = matched.filter((n) => !aiBlockedRegex.test(n));
    if (!aiIsolation || aiMatched.length > 0) {
      aiRegionOrder.push(r.name);
    }
  }
  if (hasBackupSplit) dailyRegionOrder.push(BACKUP_GROUP);

  const fmtList = (arr) => [...new Set((arr || []).filter(Boolean))].map((x) => `      - ${JSON.stringify(x)}`).join('\n');
  const buildAutoGroup = (name, proxiesArr, lazy = true, interval = 60) => {
    const keepSticky = stabilityMode !== 'balanced' && /AI/i.test(name);
    if (!keepSticky) {
      return [
        `  - name: ${JSON.stringify(name)}`,
        `    type: url-test`,
        `    url: "https://www.gstatic.com/generate_204"`,
        `    interval: 180`,
        `    tolerance: ${stabilityMode === 'balanced' ? 120 : 150}`,
        `    timeout: 2500`,
        `    lazy: ${lazy}`,
        `    proxies:`,
        fmtList(proxiesArr),
      ].join('\n');
    }
    return [
      `  - name: ${JSON.stringify(name)}`,
      `    type: fallback`,
      `    url: "https://www.gstatic.com/generate_204"`,
      `    interval: ${interval}`,
      `    timeout: 2500`,
      `    lazy: ${lazy}`,
      `    proxies:`,
      fmtList(proxiesArr),
    ].join('\n');
  };

  const autoLabel = stabilityMode === 'balanced' ? '⚖️ 均衡低延迟自动优选' : '🧊 纯粘性自动防断流 (推荐)';
  const aiGroupName = aiIsolation ? '🤖 AI专属通道 (已按需隔离指定地区)' : '🤖 AI专属通道 (全节点含香港直通)';
  const mediaGroupName = '🎬 视频流媒体大带宽';
  const usMediaGroupName = '🇺🇸 美区电视/流媒体';
  const mediaSortedNames = [...activePool]
    .sort((a, b) => {
      const sa = workerRoleSceneBonus(a.role, a.priority, 'media') + (ASIA_MEDIA_REGEX.test(a.rawName) ? 18 : 0) + (MEDIA_HIGH_BW_REGEX.test(a.rawName) ? 26 : 0) - (MEDIA_SLOW_PENALTY_REGEX.test(a.rawName) ? 22 : 0);
      const sb = workerRoleSceneBonus(b.role, b.priority, 'media') + (ASIA_MEDIA_REGEX.test(b.rawName) ? 18 : 0) + (MEDIA_HIGH_BW_REGEX.test(b.rawName) ? 26 : 0) - (MEDIA_SLOW_PENALTY_REGEX.test(b.rawName) ? 22 : 0);
      return sb - sa || a.orderIdx - b.orderIdx;
    })
    .map((n) => n.uniqName);
  let usPool = activePool.filter((n) => REGION_MAP.US.regex.test(n.rawName));
  if (!usPool.length) usPool = validNodes.filter((n) => REGION_MAP.US.regex.test(n.rawName));
  if (!usPool.length) usPool = activePool.filter((n) => !aiBlockedRegex.test(n.rawName));
  if (!usPool.length) usPool = activePool;
  const usMediaSortedNames = [...usPool]
    .sort((a, b) => {
      const sa = workerRoleSceneBonus(a.role, a.priority, 'media') + (MEDIA_HIGH_BW_REGEX.test(a.rawName) ? 26 : 0) - (MEDIA_SLOW_PENALTY_REGEX.test(a.rawName) ? 22 : 0);
      const sb = workerRoleSceneBonus(b.role, b.priority, 'media') + (MEDIA_HIGH_BW_REGEX.test(b.rawName) ? 26 : 0) - (MEDIA_SLOW_PENALTY_REGEX.test(b.rawName) ? 22 : 0);
      return sb - sa || a.orderIdx - b.orderIdx;
    })
    .map((n) => n.uniqName);

  const groupChunks = [
    [
      `  - name: "🚀 日常上网主选"`,
      `    type: select`,
      `    proxies:`,
      `      - ${JSON.stringify(autoLabel)}`,
      `      - ${JSON.stringify(mediaGroupName)}`,
      `      - ${JSON.stringify(usMediaGroupName)}`,
      ...(hasBackupSplit ? [`      - ${JSON.stringify(BACKUP_GROUP)}`] : []),
      ...dailyRegionOrder.filter((g) => g !== BACKUP_GROUP).map((g) => `      - ${JSON.stringify(g)}`),
      ...perSourceGroups.map((sg) => `      - ${JSON.stringify(sg.name)}`),
      `      - "DIRECT"`,
    ].join('\n'),
    buildAutoGroup(autoLabel, dailyRegionOrder.length ? dailyRegionOrder : allNames, false, 60),
    buildAutoGroup(aiGroupName, (aiIsolation || aiVipNodes.length > 0) ? effectiveAiNames : (aiRegionOrder.length ? aiRegionOrder : allNames), true, 60),
    buildAutoGroup(mediaGroupName, mediaSortedNames, true, 60),
    buildAutoGroup(usMediaGroupName, usMediaSortedNames, true, 60),
  ];

  if (dlSplit) {
    groupChunks.push(buildAutoGroup('⬇️ 大文件下载专用', effectiveDlNames, true, 90));
  }
  if (hasBackupSplit) {
    groupChunks.push(buildAutoGroup(BACKUP_GROUP, backupNodes.map((n) => n.uniqName), true, 90));
  }
  for (const rg of regionGroups) {
    groupChunks.push(buildAutoGroup(rg.name, rg.proxies, true, 60));
  }
  for (const sg of perSourceGroups) {
    groupChunks.push(buildAutoGroup(sg.name, sg.proxies, true, 60));
  }

  const ruleProvidersYaml = [
    `rule-providers:`,
    `  am_us_streaming:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/us_streaming.yaml"`,
    `    path: ./ruleset/am_us_streaming.yaml`,
    `    interval: ${amRuleInterval}`,
    `  am_daily_fast:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/daily_fast.yaml"`,
    `    path: ./ruleset/am_daily_fast.yaml`,
    `    interval: ${amRuleInterval}`,
    `  am_ai_extra:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/ai_extra.yaml"`,
    `    path: ./ruleset/am_ai_extra.yaml`,
    `    interval: ${amRuleInterval}`,
    `  am_media:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/media.yaml"`,
    `    path: ./ruleset/am_media.yaml`,
    `    interval: ${amRuleInterval}`,
    `  am_download:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/download.yaml"`,
    `    path: ./ruleset/am_download.yaml`,
    `    interval: ${amRuleInterval}`,
    `  community_us:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_us.yaml"`,
    `    path: ./ruleset/community_us.yaml`,
    `    interval: ${amRuleInterval}`,
    `  community_jp:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_jp.yaml"`,
    `    path: ./ruleset/community_jp.yaml`,
    `    interval: ${amRuleInterval}`,
    `  community_sg:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_sg.yaml"`,
    `    path: ./ruleset/community_sg.yaml`,
    `    interval: ${amRuleInterval}`,
    `  community_ai:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_ai.yaml"`,
    `    path: ./ruleset/community_ai.yaml`,
    `    interval: ${amRuleInterval}`,
    `  community_direct:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_direct.yaml"`,
    `    path: ./ruleset/community_direct.yaml`,
    `    interval: ${amRuleInterval}`,
    `  ai_openai:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/OpenAI/OpenAI.yaml"`,
    `    path: ./ruleset/ai_openai.yaml`,
    `    interval: 86400`,
    `  ai_claude:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Claude/Claude.yaml"`,
    `    path: ./ruleset/ai_claude.yaml`,
    `    interval: 86400`,
    `  ai_gemini:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Gemini/Gemini.yaml"`,
    `    path: ./ruleset/ai_gemini.yaml`,
    `    interval: 86400`,
    `  ai_copilot:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Copilot/Copilot.yaml"`,
    `    path: ./ruleset/ai_copilot.yaml`,
    `    interval: 86400`,
    `  cn_private:`,
    `    type: http`,
    `    behavior: domain`,
    `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/private.txt"`,
    `    path: ./ruleset/cn_private.yaml`,
    `    interval: 86400`,
    `  cn_lancidr:`,
    `    type: http`,
    `    behavior: ipcidr`,
    `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/lancidr.txt"`,
    `    path: ./ruleset/cn_lancidr.yaml`,
    `    interval: 86400`,
    `  cn_apple:`,
    `    type: http`,
    `    behavior: domain`,
    `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/apple.txt"`,
    `    path: ./ruleset/cn_apple.yaml`,
    `    interval: 86400`,
    `  cn_icloud:`,
    `    type: http`,
    `    behavior: domain`,
    `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/icloud.txt"`,
    `    path: ./ruleset/cn_icloud.yaml`,
    `    interval: 86400`,
    `  cn_direct:`,
    `    type: http`,
    `    behavior: domain`,
    `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/direct.txt"`,
    `    path: ./ruleset/cn_direct.yaml`,
    `    interval: 86400`,
    `  cn_cncidr:`,
    `    type: http`,
    `    behavior: ipcidr`,
    `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/cncidr.txt"`,
    `    path: ./ruleset/cn_cncidr.yaml`,
    `    interval: 86400`,
    ...(adReject
      ? [
          `  AWAvenue-Ads:`,
          `    type: http`,
          `    behavior: domain`,
          `    format: yaml`,
          `    url: "https://raw.githubusercontent.com/TG-Twilight/AWAvenue-Ads-Rule/main/Filters/AWAvenue-Ads-Rule-Clash.yaml"`,
          `    path: ./ruleset/AWAvenue-Ads.yaml`,
          `    interval: 86400`,
        ]
      : []),
  ].join('\n') + '\n';

  const rules = [
    `  - RULE-SET,community_direct,DIRECT`,
    `  - RULE-SET,community_ai,${aiGroupName}`,
    `  - RULE-SET,community_us,${usMediaGroupName}`,
    `  - RULE-SET,community_jp,${regionGroups.some((x) => x.code === 'JP') ? REGION_MAP.JP.name : autoLabel}`,
    `  - RULE-SET,community_sg,${regionGroups.some((x) => x.code === 'SG') ? REGION_MAP.SG.name : autoLabel}`,
    `  - RULE-SET,am_us_streaming,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,samsungcloud.tv,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,internetat.tv,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,roku.com,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,sling.com,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,xumo.com,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,pluto.tv,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,tubitv.com,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,tiktok.com,${usMediaGroupName}`,
    `  - DOMAIN-SUFFIX,tiktokcdn.com,${usMediaGroupName}`,
    ...(adReject ? ['  - RULE-SET,AWAvenue-Ads,REJECT'] : []),
    `  - RULE-SET,ai_openai,${aiGroupName}`,
    `  - RULE-SET,ai_claude,${aiGroupName}`,
    `  - RULE-SET,ai_gemini,${aiGroupName}`,
    `  - RULE-SET,ai_copilot,${aiGroupName}`,
    `  - RULE-SET,am_ai_extra,${aiGroupName}`,
    `  - RULE-SET,am_daily_fast,${autoLabel}`,
    `  - DOMAIN-SUFFIX,play.google.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,play-fe.googleapis.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,play.googleapis.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,android.clients.google.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,dl.google.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,xn--ngstr-lra8j.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,mtalk.google.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,gvt1.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,gvt2.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,gvt3.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,googleapis.cn,${autoLabel}`,
    `  - DOMAIN-SUFFIX,googleusercontent.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,ggpht.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,android.com,${autoLabel}`,
    `  - DOMAIN-SUFFIX,scholar.google.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,openai.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,chatgpt.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,oaistatic.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,anthropic.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,claude.ai,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,gemini.google.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,aistudio.google.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,ai.google.dev,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,antigravity.google,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,notebooklm.google.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,labs.google,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,deepmind.google,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,optimizationguide-pa.googleapis.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,generativelanguage.googleapis.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,cloudcode-pa.googleapis.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,daily-cloudcode-pa.sandbox.googleapis.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,geller-pa.googleapis.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,clients6.google.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,ogs.google.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,accounts.google.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,googleapis.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,cursor.sh,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,cursor.com,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,x.ai,${aiGroupName}`,
    `  - DOMAIN-SUFFIX,grok.com,${aiGroupName}`,
    `  - RULE-SET,am_media,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,googlevideo.com,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,youtube.com,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,youtu.be,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,ytimg.com,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,netflix.com,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,nflxvideo.net,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,disneyplus.com,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,twitch.tv,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,ttvnw.net,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,tiktok.com,${mediaGroupName}`,
    `  - DOMAIN-SUFFIX,tiktokcdn.com,${mediaGroupName}`,
    ...(dlSplit
      ? [
          '  - RULE-SET,am_download,⬇️ 大文件下载专用',
          '  - DOMAIN-SUFFIX,huggingface.co,⬇️ 大文件下载专用',
          '  - DOMAIN-SUFFIX,hf.co,⬇️ 大文件下载专用',
          '  - DOMAIN-SUFFIX,civitai.com,⬇️ 大文件下载专用',
          '  - DOMAIN-SUFFIX,steamcontent.com,⬇️ 大文件下载专用',
          '  - DOMAIN-SUFFIX,objects.githubusercontent.com,⬇️ 大文件下载专用',
        ]
      : []),
    '  - DOMAIN-SUFFIX,ts.net,DIRECT',
    '  - DOMAIN-SUFFIX,cn,DIRECT',
    '  - DOMAIN-SUFFIX,qq.com,DIRECT',
    '  - DOMAIN-SUFFIX,wechat.com,DIRECT',
    '  - DOMAIN-SUFFIX,qpic.cn,DIRECT',
    '  - DOMAIN-SUFFIX,gtimg.cn,DIRECT',
    '  - DOMAIN-SUFFIX,taobao.com,DIRECT',
    '  - DOMAIN-SUFFIX,tmall.com,DIRECT',
    '  - DOMAIN-SUFFIX,alicdn.com,DIRECT',
    '  - DOMAIN-SUFFIX,alipay.com,DIRECT',
    '  - DOMAIN-SUFFIX,amap.com,DIRECT',
    '  - DOMAIN-SUFFIX,jd.com,DIRECT',
    '  - DOMAIN-SUFFIX,pinduoduo.com,DIRECT',
    '  - DOMAIN-SUFFIX,yangkeduo.com,DIRECT',
    '  - DOMAIN-SUFFIX,meituan.com,DIRECT',
    '  - DOMAIN-SUFFIX,meituan.net,DIRECT',
    '  - DOMAIN-SUFFIX,xiaohongshu.com,DIRECT',
    '  - DOMAIN-SUFFIX,xhscdn.com,DIRECT',
    '  - DOMAIN-SUFFIX,douyin.com,DIRECT',
    '  - DOMAIN-SUFFIX,bytedance.com,DIRECT',
    '  - DOMAIN-SUFFIX,byteimg.com,DIRECT',
    '  - DOMAIN-SUFFIX,snssdk.com,DIRECT',
    '  - DOMAIN-SUFFIX,bilibili.com,DIRECT',
    '  - DOMAIN-SUFFIX,hdslb.com,DIRECT',
    '  - DOMAIN-SUFFIX,baidu.com,DIRECT',
    '  - DOMAIN-SUFFIX,163.com,DIRECT',
    '  - DOMAIN-SUFFIX,126.net,DIRECT',
    '  - DOMAIN-SUFFIX,weibo.com,DIRECT',
    '  - DOMAIN-SUFFIX,zhihu.com,DIRECT',
    '  - DOMAIN-SUFFIX,xiaomi.com,DIRECT',
    '  - DOMAIN-SUFFIX,mi.com,DIRECT',
    '  - DOMAIN-SUFFIX,huawei.com,DIRECT',
    '  - DOMAIN-SUFFIX,apple.com,DIRECT',
    '  - DOMAIN-SUFFIX,icloud.com,DIRECT',
    '  - RULE-SET,cn_private,DIRECT',
    '  - RULE-SET,cn_lancidr,DIRECT,no-resolve',
    '  - RULE-SET,cn_apple,DIRECT',
    '  - RULE-SET,cn_icloud,DIRECT',
    '  - DOMAIN-KEYWORD,-cn,DIRECT',
    '  - RULE-SET,cn_direct,DIRECT',
    '  - RULE-SET,cn_cncidr,DIRECT,no-resolve',
    '  - GEOIP,LAN,DIRECT,no-resolve',
    '  - GEOIP,CN,DIRECT,no-resolve',
    '  - AND,((NETWORK,UDP),(DST-PORT,443)),REJECT',
    '  - MATCH,🚀 日常上网主选',
  ].join('\n');

  return [
    `# AirportManager Stateless Web Aggregated Subscription (https://github.com/daguov6-beep/AirportManager | GNU AGPL-3.0)`,
    `mixed-port: 7890`,
    `allow-lan: false`,
    `ipv6: false`,
    `mode: rule`,
    `log-level: info`,
    `find-process-mode: off`,
    `unified-delay: true`,
    `tcp-concurrent: true`,
    `global-client-fingerprint: chrome`,
    `keep-alive-interval: 30`,
    `keep-alive-idle: 120`,
    `profile:`,
    `  store-selected: true`,
    `  store-fake-ip: true`,
    `dns:`,
    `  enable: true`,
    `  cache-algorithm: arc`,
    `  prefer-h3: false`,
    `  direct-nameserver-follow-policy: false`,
    `  ipv6: false`,
    `  enhanced-mode: fake-ip`,
    `  fake-ip-range: 198.18.0.1/16`,
    `  fake-ip-filter:`,
    `    - "rule-set:cn_private,cn_apple,cn_icloud,cn_direct"`,
    `    - "*.lan"`,
    `    - "*.local"`,
    `    - "*.home.arpa"`,
    `    - "*.ts.net"`,
    `    - "controlplane.tailscale.com"`,
    `    - "log.tailscale.io"`,
    `    - "login.tailscale.com"`,
    `    - "time.*.com"`,
    `    - "time.apple.com"`,
    `    - "time.windows.com"`,
    `    - "ntp.*.com"`,
    `    - "*.ntp.org"`,
    `    - "+.pool.ntp.org"`,
    `    - "+.stun.*.*"`,
    `    - "+.msftconnecttest.com"`,
    `    - "+.msftncsi.com"`,
    `    - "captive.apple.com"`,
    `    - "connectivitycheck.gstatic.com"`,
    `    - "localhost.ptlogin2.qq.com"`,
    `    - "localhost.work.weixin.qq.com"`,
    `    - "szshort.weixin.qq.com"`,
    `    - "long.weixin.qq.com"`,
    `    - "ping.tencent.com"`,
    `    - "*.update.microsoft.com"`,
    `    - "delivery.mp.microsoft.com"`,
    `    - "*.download.windowsupdate.com"`,
    `    - "lancache.steamcontent.com"`,
    `    - "+.battlenet.com.cn"`,
    `    - "+.srv.nintendo.net"`,
    `    - "+.stun.playstation.net"`,
    `    - "xbox.*.microsoft.com"`,
    `    - "*.music.163.com"`,
    `    - "*.y.qq.com"`,
    `  respect-rules: true`,
    `  default-nameserver:`,
    `    - 223.5.5.5`,
    `    - 119.29.29.29`,
    `  proxy-server-nameserver:`,
    `    - 223.5.5.5`,
    `    - 119.29.29.29`,
    `    - https://223.5.5.5/dns-query`,
    `  direct-nameserver:`,
    `    - 223.5.5.5`,
    `    - 119.29.29.29`,
    `    - https://223.5.5.5/dns-query`,
    `  nameserver:`,
    `    - https://1.1.1.1/dns-query`,
    `    - https://8.8.8.8/dns-query`,
    `  nameserver-policy:`,
    ...(adReject ? [`    "rule-set:AWAvenue-Ads": rcode://success`] : []),
    `    "rule-set:cn_private,cn_direct,cn_apple,cn_icloud":`,
    `      - 223.5.5.5`,
    `      - 119.29.29.29`,
    `      - https://223.5.5.5/dns-query`,
    `    "+.cn,+.com.cn,+.net.cn,+.org.cn,+.edu.cn,+.gov.cn,+.qq.com,+.weixin.qq.com,+.baidu.com,+.taobao.com,+.jd.com,+.bilibili.com,+.douyin.com,+.xiaohongshu.com,+.163.com,+.mi.com,+.huawei.com,+.aliyuncs.com,+.myqcloud.com":`,
    `      - 223.5.5.5`,
    `      - 119.29.29.29`,
    `      - https://223.5.5.5/dns-query`,
    `sniffer:`,
    `  enable: true`,
    `  force-dns-mapping: true`,
    `  parse-pure-ip: true`,
    `  override-destination: true`,
    `  sniff:`,
    `    HTTP:`,
    `      ports: [80, 8080-8880]`,
    `      override-destination: true`,
    `    TLS:`,
    `      ports: [443, 8443]`,
    `    QUIC:`,
    `      ports: [443, 8443]`,
    `  skip-domain:`,
    `    - "Mijia Cloud"`,
    `    - "+.push.apple.com"`,
    `    - "+.apple.com"`,
    `    - "+.stun.*.*"`,
    `proxies:`,
    ...proxyLines,
    `proxy-groups:`,
    groupChunks.join('\n'),
    ruleProvidersYaml + `rules:`,
    rules,
    '',
  ].join('\n');
}

const WEB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <title>AirportManager 在线网页版 — 零存储无后门 · 断网自动换稳节点</title>
  <style>
    :root { --bg:#0b1220; --card:#1e293b; --border:#334155; --blue:#38bdf8; --green:#22c55e; --text:#f1f5f9; --muted:#94a3b8; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:"Microsoft YaHei UI","PingFang SC",system-ui,sans-serif; background:var(--bg); color:var(--text); line-height:1.5; padding:16px; }
    .wrap { max-width:800px; margin:0 auto; display:flex; flex-direction:column; gap:14px; }
    .card { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:16px; }
    h1 { margin:0 0 6px; font-size:1.28rem; color:var(--blue); }
    .badge { display:inline-block; font-size:0.74rem; padding:2px 8px; border-radius:999px; background:rgba(34,197,94,0.18); color:#4ade80; border:1px solid rgba(34,197,94,0.4); }
    textarea, select, input[type="text"] { width:100%; background:#0f172a; color:var(--text); border:1px solid var(--border); border-radius:9px; padding:9px 11px; font-size:0.88rem; font-family:inherit; }
    .row { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:10px; margin-top:10px; }
    .btn { border:none; border-radius:9px; padding:10px 15px; font-size:0.88rem; font-weight:700; cursor:pointer; text-decoration:none; display:inline-flex; align-items:center; justify-content:center; gap:6px; }
    .btn-blue { background:var(--blue); color:#082f49; }
    .btn-green { background:var(--green); color:#052e16; }
    .btn-gray { background:#334155; color:var(--text); }
    .btns { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
    .sub-box { background:#020617; border:1px solid rgba(56,189,248,0.45); border-radius:9px; padding:10px 12px; word-break:break-all; font-family:Consolas,monospace; color:#7dd3fc; font-size:0.82rem; margin-top:10px; }
    .chk { display:flex; align-items:center; gap:7px; font-size:0.85rem; cursor:pointer; }
    .chk input { width:auto; }
  </style>
</head>
<body>
  <main class="wrap">
    <section class="card">
      <h1>🛡️ AirportManager 在线网页版 <span class="badge">零数据库 · 绝不存订阅 · 开源无后门</span></h1>
      <div style="font-size:0.84rem;color:var(--muted);">
        默认保留香港等亚太极速节点！支持自由选择 <b>防断流稳态档位、地区顺延偏好、三网筛选、以及是否需要对 AI 单独避开香港</b>。
      </div>
    </section>

    <section class="card">
      <label for="urls" style="font-weight:700;font-size:0.92rem;display:block;margin-bottom:6px;">1️⃣ 粘贴你的机场订阅链接（支持多家聚合，每行一条）：</label>
      <textarea id="urls" rows="4" placeholder="https://example1.com/api/v1/client/subscribe?token=xxx&#10;https://example2.com/sub/yyy"></textarea>

      <div class="row">
        <div>
          <label for="stability" style="font-size:0.8rem;color:var(--muted);">自动换节点模式：</label>
          <select id="stability">
            <option value="sticky">🧊 纯粘性·仅断线才换 (推荐·不重连)</option>
            <option value="balanced">⚖️ 均衡测速·自动选低延迟</option>
          </select>
        </div>
        <div>
          <label for="preset" style="font-size:0.8rem;color:var(--muted);">主力地区优先顺序：</label>
          <select id="preset">
            <option value="asia_fast">⚡ 港澳台新日极速优先 (日常推荐)</option>
            <option value="streaming">🎬 新台日港流媒体优先</option>
            <option value="ai_first">🤖 美新日欧美优先</option>
          </select>
        </div>
        <div>
          <label for="isp" style="font-size:0.8rem;color:var(--muted);">运营商线路筛选：</label>
          <select id="isp">
            <option value="all">🌐 全部线路</option>
            <option value="tri_net">⚡ 仅三网通用 (剔除单网绕路)</option>
            <option value="ct">🔵 中国电信 (CT)</option>
            <option value="cu">🟠 中国联通 (CU)</option>
            <option value="cm">🟢 中国移动 (CM)</option>
          </select>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
        <label class="chk"><input type="checkbox" id="filterAds" checked /> 🧹 自动过滤「剩余流量/到期/官网」假节点</label>
        <label class="chk"><input type="checkbox" id="dlSplit" checked /> ⬇️ 开启大文件下载专用通道 (自动优选 0.1x-0.5x 低倍率节点)</label>
        <label class="chk"><input type="checkbox" id="aiIso" /> 🤖 仅对 ChatGPT/Claude 避开香港等锁区（日常上网照用香港！香港自带解锁的用户无需勾选）</label>
        <div id="aiBox" hidden style="padding-left:22px;">
          <input type="text" id="aiWords" value="香港,澳门,HK,Hong Kong,Macau,俄罗斯,RU" placeholder="AI 需避开的地区关键词，逗号分隔" />
        </div>
        <label class="chk"><input type="checkbox" id="adReject" /> 🛡️ 开启代理层去广告 (AWAvenue 秋风规则)</label>
        <div>
          <input type="text" id="excludeWords" placeholder="可选：自定义全局屏蔽节点词（例如：高倍率,实验,测试，不需要可留空）" />
        </div>
      </div>

      <div class="btns">
        <button type="button" id="btnGen" class="btn btn-blue">⚡ 生成我的专属防断流订阅链接</button>
      </div>

      <div id="resultArea" hidden>
        <div style="font-size:0.82rem;color:#4ade80;margin-top:12px;font-weight:700;">2️⃣ 生成成功！复制下方链接粘贴进你的手机/电脑代理软件即可：</div>
        <div id="outUrl" class="sub-box"></div>
        <div class="btns">
          <button type="button" id="btnCopy" class="btn btn-blue">📋 复制通用订阅链接 (Bettbox / 小火箭等通用)</button>
          <a id="impShadow" class="btn btn-green" href="#">🚀 一键导入小火箭</a>
          <a id="impKaring" class="btn btn-gray" href="#">🦋 导入 Karing</a>
          <a id="impFlClash" class="btn btn-gray" href="#">⚡ 导入 FlClash</a>
          <a id="impClash" class="btn btn-gray" href="#">🔥 导入 Clash Verge</a>
        </div>
      </div>
    </section>
  </main>
  <script>
    document.getElementById('aiIso').addEventListener('change', (e) => {
      document.getElementById('aiBox').hidden = !e.target.checked;
    });
    function b64UrlEncode(str) {
      const bytes = new TextEncoder().encode(str);
      let bin = '';
      bytes.forEach((b) => (bin += String.fromCharCode(b)));
      return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    }
    document.getElementById('btnGen').addEventListener('click', () => {
      const lines = document.getElementById('urls').value.split(/\\r?\\n/).map((s) => s.trim()).filter((s) => /^https?:\\/\\//i.test(s));
      if (!lines.length) { alert('请至少粘贴一条以 http:// 或 https:// 开头的机场订阅链接！'); return; }
      const p = new URLSearchParams({
        u: b64UrlEncode(lines.join('\\n')),
        st: document.getElementById('stability').value,
        pr: document.getElementById('preset').value,
        isp: document.getElementById('isp').value,
        ai: document.getElementById('aiIso').checked ? '1' : '0',
        dl: document.getElementById('dlSplit').checked ? '1' : '0',
        clean: document.getElementById('filterAds').checked ? '1' : '0',
        ad: document.getElementById('adReject').checked ? '1' : '0',
      });
      if (document.getElementById('aiIso').checked) p.set('aiw', document.getElementById('aiWords').value.trim());
      if (document.getElementById('excludeWords').value.trim()) p.set('ex', document.getElementById('excludeWords').value.trim());
      const subUrl = location.origin + '/sub?' + p.toString();
      document.getElementById('outUrl').textContent = subUrl;
      const enc = encodeURIComponent(subUrl);
      document.getElementById('impShadow').href = 'shadowrocket://add/sub://' + b64UrlEncode(subUrl) + '?remark=AirportManager';
      document.getElementById('impKaring').href = 'karing://install-config?url=' + enc + '&name=AirportManager';
      document.getElementById('impFlClash').href = 'flclash://install-config?url=' + enc;
      document.getElementById('impClash').href = 'clash://install-config?url=' + enc + '&name=AirportManager';
      document.getElementById('resultArea').hidden = false;
    });
    document.getElementById('btnCopy').addEventListener('click', async () => {
      await navigator.clipboard.writeText(document.getElementById('outUrl').textContent);
      document.getElementById('btnCopy').textContent = '✅ 已复制！';
      setTimeout(() => { document.getElementById('btnCopy').textContent = '📋 复制通用订阅链接 (Bettbox / 小火箭等通用)'; }, 2200);
    });
  </script>
</body>
</html>`;

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return new Response('ok', { status: 200 });
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return new Response(WEB_HTML, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    if (url.pathname === '/sub') {
      try {
        const uParam = url.searchParams.get('u') || '';
        const decoded = b64DecodeUtf8(uParam);
        const subEntries = decoded
          .split(/\r?\n|\|/)
          .map(parseSubLineWithRole)
          .filter(Boolean)
          .slice(0, 10);
        if (!subEntries.length) return new Response('Missing valid subscription URLs in parameter u', { status: 400 });

        const fetched = await Promise.allSettled(
          subEntries.map(async (entry, idx) => {
            const resp = await fetch(entry.url, {
              headers: { 'User-Agent': 'clash.meta/1.18.0 AirportManager-Web/1.4' },
              redirect: 'follow',
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const text = await resp.text();
            const uInfo = resp.headers.get('subscription-userinfo') || '';
            return { label: `机场${idx + 1}`, role: entry.role, content: text, userInfo: uInfo };
          })
        );

        const okSources = fetched.filter((r) => r.status === 'fulfilled').map((r) => r.value);
        if (!okSources.length) return new Response('All upstream subscription URLs failed to fetch.', { status: 502 });

        let amRuleInterval = 1800;
        try {
          const cfgResp = await fetch('https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/config.json', { cf: { cacheTtl: 600 } });
          if (cfgResp.ok) {
            const cfgJson = await cfgResp.json();
            const val = Number(cfgJson?.ruleSyncInterval);
            if (Number.isFinite(val) && val >= 600 && val <= 86400) amRuleInterval = Math.round(val);
          }
        } catch {}

        const yaml = compileAggregatedYaml(okSources, {
          stability: url.searchParams.get('st') || 'sticky',
          preset: url.searchParams.get('pr') || 'asia_fast',
          isp: url.searchParams.get('isp') || 'all',
          aiIsolation: url.searchParams.get('ai') === '1',
          aiBlockedStr: url.searchParams.get('aiw') || '',
          dlSplit: url.searchParams.get('dl') !== '0',
          filterAds: url.searchParams.get('clean') !== '0',
          adReject: url.searchParams.get('ad') === '1',
          excludeStr: url.searchParams.get('ex') || '',
          amRuleInterval,
        });

        const headers = {
          'Content-Type': 'text/yaml; charset=utf-8',
          'Content-Disposition': 'attachment; filename="AirportManager.yaml"',
          'Profile-Update-Interval': '1',
          'Cache-Control': 'no-store',
        };
        const firstInfo = okSources.find((s) => s.userInfo)?.userInfo;
        if (firstInfo) headers['Subscription-Userinfo'] = firstInfo;
        return new Response(yaml, { status: 200, headers });
      } catch (err) {
        return new Response('Aggregation Error: ' + err.message, { status: 500 });
      }
    }
    return new Response('Not Found', { status: 404 });
  },
};
