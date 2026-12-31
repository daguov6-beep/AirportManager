import http from 'node:http';
import tls from 'node:tls';
import {
  detectMihomoController,
  probeNodeDelay,
  queryNodeExitViaIsolatedProbe,
} from './mihomo.mjs';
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

// 24h 按出口 IP 去重缓存：多节点共用同一出口 IP 时直接复用四源验真结果，提速并防止免费源 429 限流
const _exitIpIntelCache = new Map();
const EXIT_IP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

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
    loadedTotal: loadedSet.size,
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
    const { ctrlBase, proxiesData } = await detectMihomoController(state?.settings?.mihomoApi, 900);
    if (!ctrlBase || !proxiesData) {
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

function httpsGetViaLocalProxy(proxyPort, host, reqPath, timeoutMs = 2400) {
  return new Promise((resolve) => {
    if (!proxyPort) return resolve(null);
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const req = http.request({
      host: '127.0.0.1',
      port: proxyPort,
      method: 'CONNECT',
      path: `${host}:443`,
      timeout: timeoutMs,
    });
    req.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        clearTimeout(timer);
        return finish(null);
      }
      const tlsSock = tls.connect({ socket, servername: host, rejectUnauthorized: false }, () => {
        tlsSock.write(`GET ${reqPath} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: AirportManager-Purity/3.3\r\nAccept: application/json\r\nConnection: close\r\n\r\n`);
      });
      let raw = '';
      tlsSock.on('data', (c) => { raw += c.toString('utf8'); });
      tlsSock.on('end', () => {
        clearTimeout(timer);
        const idx = raw.indexOf('\r\n\r\n');
        const body = idx >= 0 ? raw.slice(idx + 4) : raw;
        const jsonStart = body.indexOf('{');
        const jsonEnd = body.lastIndexOf('}');
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          try { return finish(JSON.parse(body.slice(jsonStart, jsonEnd + 1))); } catch {}
        }
        finish(null);
      });
      tlsSock.on('error', () => { clearTimeout(timer); finish(null); });
    });
    req.on('error', () => { clearTimeout(timer); finish(null); });
    req.on('timeout', () => { req.destroy(); clearTimeout(timer); finish(null); });
    req.end();
  });
}

async function queryMultiSourceIpViaIsolatedProbe(ctrlBase, authHeaders, proxyPort, nodeName, deepCrossCheck = false) {
  if (!ctrlBase || !proxyPort || !nodeName) return null;
  const ipApi = await queryNodeExitViaIsolatedProbe(ctrlBase, authHeaders, proxyPort, nodeName, '🩺 体检专用通道', 2200).catch(() => null);
  const exitIp = String(ipApi?.exitIp || ipApi?.ip || '').trim();
  let ipInfo = null;
  let ipSb = null;
  let ipApiIs = null;
  if (deepCrossCheck) {
    const cached = exitIp ? _exitIpIntelCache.get(exitIp) : null;
    if (cached && (Date.now() - cached.ts) < EXIT_IP_CACHE_TTL_MS) {
      ipInfo = cached.ipInfo;
      ipSb = cached.ipSb;
      ipApiIs = cached.ipApiIs;
    } else {
      // 复用刚刚已切换好的隐藏体检通道，并发交叉查询 ipinfo.io + api.ip.sb + api.ipapi.is（4 源权威 ASN/ISP/滥用分核验）
      const [rInfo, rSb, rIs] = await Promise.all([
        httpsGetViaLocalProxy(proxyPort, 'ipinfo.io', '/json', 2200),
        httpsGetViaLocalProxy(proxyPort, 'api.ip.sb', '/geoip', 2200),
        httpsGetViaLocalProxy(proxyPort, 'api.ipapi.is', '/', 2200),
      ]);
      ipInfo = rInfo && rInfo.country ? rInfo : null;
      ipSb = rSb && (rSb.country_code || rSb.isp) ? rSb : null;
      ipApiIs = rIs && (rIs.ip || rIs.asn || rIs.company || rIs.location) ? rIs : null;
      if (exitIp && (ipInfo || ipSb || ipApiIs)) {
        if (_exitIpIntelCache.size > 500) {
          const oldestKey = _exitIpIntelCache.keys().next().value;
          if (oldestKey) _exitIpIntelCache.delete(oldestKey);
        }
        _exitIpIntelCache.set(exitIp, { ts: Date.now(), ipInfo, ipSb, ipApiIs });
      }
    }
  }

  const countries = [
    ipApi?.exitCountry,
    ipApiIs?.location?.country_code,
    ipInfo?.country,
    ipSb?.country_code,
  ].map((c) => String(c || '').toUpperCase()).filter(Boolean);
  const exitCountry = countries[0] || '';
  const companyType = String(ipApiIs?.company?.type || '').toLowerCase();
  const asnType = String(ipApiIs?.asn?.type || '').toLowerCase();
  const orgCombined = [
    ipApi?.isp,
    ipApiIs?.company?.name,
    ipApiIs?.asn?.org,
    ipInfo?.org,
    ipSb?.asn_organization,
    ipSb?.organization,
    ipSb?.isp,
  ].filter(Boolean).join(' | ');
  const sourcesHit = (ipApi ? 1 : 0) + (ipInfo ? 1 : 0) + (ipSb ? 1 : 0) + (ipApiIs ? 1 : 0);

  const isDcByOrg = Boolean(orgCombined && DATACENTER_ORG_RE.test(orgCombined));
  const isResByOrg = Boolean(orgCombined && RESIDENTIAL_ISP_RE.test(orgCombined) && !isDcByOrg);

  let resVotes = 0;
  let dcVotes = 0;
  if (ipApi) {
    if (ipApi.isResidential && !ipApi.isBlocked) resVotes += 1;
    else if (ipApi.exitCountry && ipApi.isResidential === false) dcVotes += 1;
  }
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

  return {
    exitIp: exitIp || String(ipApiIs?.ip || ipInfo?.ip || ipSb?.ip || ''),
    exitCountry,
    isp: String(ipApiIs?.company?.name || ipInfo?.org || ipSb?.isp || ipApi?.isp || '').slice(0, 44),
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
    ipApiBlocked: Boolean(ipApi?.isBlocked),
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

  return {
    nodeName,
    score: total,
    tier,
    country: ec || '--',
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

export function countUntestedPurityNodes(state) {
  const purityMap = state?.nodePurityMap && typeof state.nodePurityMap === 'object' ? state.nodePurityMap : {};
  const freshCutoff = Date.now() - 7 * 86400 * 1000;
  let untested = 0;
  const seen = new Set();
  for (const ap of (Array.isArray(state?.lastAggregation?.nodesByAirport) ? state.lastAggregation.nodesByAirport : [])) {
    for (const rawName of (Array.isArray(ap?.nodes) ? ap.nodes : [])) {
      const n = String(rawName || '').trim();
      const stripped = n.replace(/^\[[^\]]+\]\s*/, '');
      if (!n || seen.has(n) || INFO_NODE_REGEX.test(stripped)) continue;
      seen.add(n);
      const ts = Date.parse(purityMap[n]?.checkedAt || '') || 0;
      if (!ts || ts < freshCutoff) untested++;
    }
  }
  return untested;
}

export async function runPurityNodeScan(state, {
  detectActiveProxyPort,
  resolveEffectiveAirportRoles,
  forceFull = true,
  targetAirport = '',
  log = () => {},
} = {}) {
  if (_purityScanState.running) {
    return { ok: false, busy: true, reason: '纯净度全池扫描正在进行中，请稍候', progress: getPurityScanProgress() };
  }
  const { ctrlBase, proxiesData, authHeaders } = await detectMihomoController(state.settings?.mihomoApi, 1800);
  if (!ctrlBase || !proxiesData) {
    return { ok: false, skipped: true, reason: '未检测到运行中的本机代理客户端，跳过纯净度扫描' };
  }
  const proxyPort = typeof detectActiveProxyPort === 'function'
    ? await detectActiveProxyPort(state.settings?.localProxyPorts || [7890, 7897, 7891, 10809])
    : 0;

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
    const p = proxiesData[k];
    if (!p || !p.type) return false;
    if (['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject', 'Compatible', 'Pass', 'Relay'].includes(p.type)) return false;
    const stripped = k.replace(/^\[[^\]]+\]\s*/, '');
    if (INFO_NODE_REGEX.test(stripped)) return false;
    if (enabledPrefixes.length > 0 && !enabledPrefixes.some((pf) => k.startsWith(pf))) return false;
    return true;
  });

  const prevMap = state.nodePurityMap && typeof state.nodePurityMap === 'object' ? { ...state.nodePurityMap } : {};
  const freshCutoff = Date.now() - 7 * 86400 * 1000;
  const targetPrefix = targetAirport ? `[${String(targetAirport).trim()}] ` : '';
  const scopedNodes = targetPrefix
    ? allAggregatedNodes.filter((n) => n.startsWith(targetPrefix))
    : allAggregatedNodes;
  const targets = forceFull
    ? scopedNodes
    : scopedNodes.filter((n) => {
        const ts = Date.parse(prevMap[n]?.checkedAt || '') || 0;
        return !ts || ts < freshCutoff;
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
      : '全部已载入节点均在 7 天有效期内，已直接保留最新排序（无需重复耗流扫描）';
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
    // 阶段 1: 12 并发快速摸排全部参与聚合节点的 AI / Cloudflare 直通性（不切策略组，0 断流）
    const stage1 = new Map();
    const CONC = 12;
    for (let i = 0; i < targets.length; i += CONC) {
      const batch = targets.slice(i, i + CONC);
      await Promise.all(batch.map(async (nodeName) => {
        const [geminiDelay, chatgptDelay, claudeDelay, cfDelay] = await Promise.all([
          probeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://gemini.google.com/app', '200-399', 2400),
          probeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://chatgpt.com', '200-403', 2400),
          probeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://claude.ai', '200-403', 2400),
          probeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://challenges.cloudflare.com/cdn-cgi/trace', '200-399', 2200),
        ]);
        stage1.set(nodeName, { geminiDelay, chatgptDelay, claudeDelay, cfDelay });
      }));
      _purityScanState.done = Math.min(targets.length, i + batch.length);
    }

    // 阶段 2: 对所有存活节点通过隐藏隔离通道做权威 IP 核验（高潜节点自动触发 ip-api + ipinfo + ip.sb 三源交叉核验！）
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
      const isReachable = (s1.geminiDelay > 0 || s1.chatgptDelay > 0 || s1.claudeDelay > 0 || s1.cfDelay > 0);
      const looksBlockedName = /香港|澳门|\bHK\b|\bMO\b|俄罗斯|\bRU\b/i.test(nodeName);
      const looksLowPriorityNode = /(?:10x|5x|3x|0\.[0-5]\s*(?:倍|x)|避免晚高峰|下载专用)/i.test(nodeName);
      // 仅对存活且非明显港澳锁区/高倍率/下载专用节点做三源交叉核验，大幅提速 3 倍以上！
      const deepCrossCheck = Boolean(proxyPort && isReachable && !looksBlockedName && !looksLowPriorityNode);
      const exitInfo = (proxyPort && isReachable && !looksLowPriorityNode)
        ? await queryMultiSourceIpViaIsolatedProbe(ctrlBase, authHeaders, proxyPort, nodeName, deepCrossCheck).catch(() => null)
        : null;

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
      scannedCount: scanned.length,
      totalAggregated: allAggregatedNodes.length,
      unloadedNewCount,
      unloadedAirports,
      message: _purityScanState.lastMessage,
      nodePurityMap: prevMap,
      results: scanned,
      summary,
    };
  } finally {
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

export function summarizePurityMap(nodePurityMap = {}) {
  const list = Object.values(nodePurityMap || {})
    .filter((x) => x && x.nodeName)
    .map((x) => {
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
    nodes: list.slice(0, 180),
  };
}
