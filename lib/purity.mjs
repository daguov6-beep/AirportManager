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
const DATACENTER_ORG_RE = /(amazon|aws|google\s*cloud|microsoft|azure|oracle|digitalocean|linode|akamai|vultr|hetzner|ovh|racknerd|colocrossing|choopa|zenlayer|cogent|cloudflare|fastly|alibaba|tencent|huawei|ucloud|hostinger|contabo|kamatera|leaseweb|datacamp|m247|g-core|buyvm|frantech|server|hosting|cloud\s*inc|vps)/i;
const RESIDENTIAL_ISP_RE = /(comcast|xfinity|at&t|verizon|spectrum|charter|cox|t-mobile|frontier|centurylink|lumen|ntt|kddi|softbank|sonet|singtel|starhub|m1\s*limited|bt\s*group|virgin\s*media|sky\s*uk|vodafone|deutsche\s*telekom|orange|free\s*sas|chunghwa|hinet|kt\s*corp|sk\s*broadband|lg\s*uplus|rogers|bell\s*canada|telus|telstra|optus|residential|broadband|telecom|cable)/i;

let _purityScanState = {
  running: false,
  phase: '',
  done: 0,
  total: 0,
  currentNode: '',
  startedAt: '',
};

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
  let ipInfo = null;
  let ipSb = null;
  if (deepCrossCheck) {
    // 复用刚刚已切换好的隐藏体检通道，并发交叉查询 ipinfo.io 与 api.ip.sb 权威 ASN/ISP
    const [rInfo, rSb] = await Promise.all([
      httpsGetViaLocalProxy(proxyPort, 'ipinfo.io', '/json', 2200),
      httpsGetViaLocalProxy(proxyPort, 'api.ip.sb', '/geoip', 2200),
    ]);
    ipInfo = rInfo && rInfo.country ? rInfo : null;
    ipSb = rSb && (rSb.country_code || rSb.isp) ? rSb : null;
  }

  const countries = [
    ipApi?.exitCountry,
    ipInfo?.country,
    ipSb?.country_code,
  ].map((c) => String(c || '').toUpperCase()).filter(Boolean);
  const exitCountry = countries[0] || '';
  const orgCombined = [ipApi?.isp, ipInfo?.org, ipSb?.asn_organization, ipSb?.organization, ipSb?.isp].filter(Boolean).join(' | ');
  const sourcesHit = (ipApi ? 1 : 0) + (ipInfo ? 1 : 0) + (ipSb ? 1 : 0);
  const isDcByOrg = Boolean(orgCombined && DATACENTER_ORG_RE.test(orgCombined));
  const isResByOrg = Boolean(orgCombined && RESIDENTIAL_ISP_RE.test(orgCombined) && !isDcByOrg);
  // 多源共识判定：ip-api 非机房/非代理，且交叉校验的 ASN/ORG 不属于云服务器商
  const isResidential = Boolean((ipApi?.isResidential && !isDcByOrg) || (isResByOrg && !ipApi?.isBlocked));

  return {
    exitCountry,
    isp: String(ipInfo?.org || ipSb?.isp || ipApi?.isp || '').slice(0, 40),
    isResidential,
    isDcByOrg,
    sourcesHit,
    countryConsistent: countries.length <= 1 || new Set(countries).size === 1,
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
  const ec = String(exitInfo?.exitCountry || '').toUpperCase();
  const isBlockedCountry = Boolean(ec && BLOCKED_PURITY_COUNTRIES.has(ec));
  const isResidentialIp = Boolean(exitInfo?.isResidential);
  const geminiOk = geminiDelay > 0;
  const chatgptOk = chatgptDelay > 0;
  const claudeOk = claudeDelay > 0;
  const cfOk = cfDelay > 0;
  const validDelays = [geminiDelay, chatgptDelay, claudeDelay, cfDelay].filter((d) => d > 0);
  const avgDelay = validDelays.length > 0 ? Math.round(validDelays.reduce((a, b) => a + b, 0) / validDelays.length) : 0;

  // 1. 真实落地国家 (30分；送中/港澳/俄锁区一票否决)
  let countryScore = 18;
  if (isBlockedCountry) countryScore = -40;
  else if (ec) countryScore = exitInfo?.countryConsistent === false ? 24 : 30;

  // 2. 多源权威 IP 住宅/机房交叉属性 (30分；原生住宅/家宽可进 T1 >=80，普通干净机房最高 78 归入 T2，不稀释家宽)
  let ipAttrScore = 8;
  if (exitInfo) {
    if (isResidentialIp) ipAttrScore = 30;
    else if (isResidentialRole && !exitInfo.isDcByOrg) ipAttrScore = 24;
    else if (exitInfo.isDcByOrg || DATACENTER_ORG_RE.test(nodeName) || LOW_RATE_DIRTY_AI_REGEX.test(nodeName)) ipAttrScore = 2;
    else ipAttrScore = 8;
  } else if (isResidentialRole) {
    ipAttrScore = 24;
  } else if (LOW_RATE_DIRTY_AI_REGEX.test(nodeName)) {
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
  // 真实家宽保底原则（消除歧义）：只要未送中/未锁区、非假机房ASN且连通存活，全部保留在 T1 极净梯队（>=80），内部再按 AI 全通数与延迟高低自然排序
  const isHealthyResidential = (isResidentialIp || (isResidentialRole && !exitInfo?.isDcByOrg))
    && !isBlockedCountry
    && (geminiOk || chatgptOk || claudeOk || cfOk);
  if (isHealthyResidential && total < PURITY_THRESHOLDS.T1_MIN) {
    const aiPassCnt = (geminiOk ? 1 : 0) + (chatgptOk ? 1 : 0) + (claudeOk ? 1 : 0);
    total = Math.min(86, PURITY_THRESHOLDS.T1_MIN + aiPassCnt * 2);
  }
  if (isBlockedCountry) total = Math.min(total, 28);
  if (!geminiOk && !chatgptOk && !claudeOk && !cfOk) total = Math.min(total, 15);
  total = Math.max(0, Math.min(100, total));

  const tier = classifyPurityTier(total);
  const tags = [];
  if (isBlockedCountry) tags.push(`锁区落地(${ec})`);
  else if (isResidentialRole && exitInfo?.isDcByOrg) tags.push(`疑似机房ASN(${ec || '--'})`);
  else if (ec) tags.push(isResidentialIp ? `${ec} 多源原生住宅` : (isResidentialRole ? `${ec} 家宽专线` : `${ec} 机房`));
  else if (isResidentialRole) tags.push('家宽专线');
  const aiPassCnt = (geminiOk ? 1 : 0) + (chatgptOk ? 1 : 0) + (claudeOk ? 1 : 0);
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
    isResidential: isResidentialIp || isResidentialRole,
    isResidentialVerified: isResidentialIp,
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

  // 检测已聚合但尚未被客户端拉取的新节点数（例如 FlClash 尚未点「更新订阅」）
  const loadedSet = new Set(allAggregatedNodes);
  let unloadedNewCount = 0;
  for (const ap of (Array.isArray(state.lastAggregation?.nodesByAirport) ? state.lastAggregation.nodesByAirport : [])) {
    if (targetAirport && ap.name !== targetAirport) continue;
    for (const n of (Array.isArray(ap.nodes) ? ap.nodes : [])) {
      if (n && !INFO_NODE_REGEX.test(n) && !loadedSet.has(n)) unloadedNewCount++;
    }
  }

  if (targets.length === 0) {
    const activeSet = new Set(allAggregatedNodes);
    const expireBefore = Date.now() - 7 * 86400 * 1000;
    for (const k of Object.keys(prevMap)) {
      const ts = Date.parse(prevMap[k]?.checkedAt || '') || 0;
      if (!activeSet.has(k) || (ts && ts < expireBefore)) delete prevMap[k];
    }
    const summary = summarizePurityMap(prevMap);
    const msg = unloadedNewCount > 0
      ? `检测到 ${unloadedNewCount} 个新导入节点尚未载入代理客户端，请先在 FlClash 点一次「更新订阅」再点「仅测新增」`
      : '全部已载入节点均在 7 天有效期内，已直接保留最新排序（无需重复耗流扫描）';
    log(`ℹ️ 增量纯净度扫描：${msg}`);
    return {
      ok: true,
      skippedAllFresh: true,
      unloadedNewCount,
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
    const activeSet = new Set(allAggregatedNodes);
    const expireBefore = Date.now() - 7 * 86400 * 1000;
    for (const k of Object.keys(prevMap)) {
      const ts = Date.parse(prevMap[k]?.checkedAt || '') || 0;
      if (!activeSet.has(k) || (ts && ts < expireBefore)) delete prevMap[k];
    }

    scanned.sort((a, b) => b.score - a.score || (a.delayMs || 9999) - (b.delayMs || 9999));
    const summary = summarizePurityMap(prevMap);
    log(`全池多源纯净度扫描完成: 共测 ${scanned.length}/${allAggregatedNodes.length} 个参与聚合节点 (T1极净 ${summary.t1Count} / T2洁净 ${summary.t2Count} / T3高速 ${summary.t3Count})`);
    return {
      ok: true,
      scannedAt: new Date().toISOString(),
      scannedCount: scanned.length,
      totalAggregated: allAggregatedNodes.length,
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

export function summarizePurityMap(nodePurityMap = {}) {
  const list = Object.values(nodePurityMap || {})
    .filter((x) => x && x.nodeName)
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
      bestScore,
      avgTop,
      grade,
      bestNode: topNodes[0]?.nodeName || '',
    };
  }).sort((a, b) => b.bestScore - a.bestScore || b.avgTop - a.avgTop);

  return {
    total: list.length,
    t1Count: t1.length,
    t2Count: t2.length,
    t3Count: t3.length,
    topT1: t1[0] || null,
    topT2: t2[0] || null,
    lastCheckedAt: list.reduce((acc, x) => (x.checkedAt && x.checkedAt > acc ? x.checkedAt : acc), ''),
    airportSummary,
    nodes: list.slice(0, 150),
  };
}
