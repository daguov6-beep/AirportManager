import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { INFO_NODE_REGEX } from './rules-loader.mjs';
import { detectMihomoController, probeNodeDelay } from './mihomo.mjs';

export const GEO_COUNTRIES = [
  { code: 'HK', name: '中国香港', lat: 22.32, lon: 114.17, re: /香港|🇭🇰|\bHK\b|\bHKG\b|Hong\s*Kong/i },
  { code: 'TW', name: '中国台湾', lat: 25.03, lon: 121.56, re: /台湾|台灣|台北|🇹🇼|\bTW\b|\bTPE\b|Taiwan|Taipei/i },
  { code: 'MO', name: '中国澳门', lat: 22.20, lon: 113.54, re: /澳门|澳門|🇲🇴|\bMO\b|Macau|Macao/i },
  { code: 'JP', name: '日本', lat: 35.68, lon: 139.69, re: /日本|东京|大阪|🇯🇵|\bJP\b|\bNRT\b|\bKIX\b|Japan|Tokyo|Osaka/i },
  { code: 'SG', name: '新加坡', lat: 1.35, lon: 103.82, re: /新加坡|狮城|🇸🇬|\bSG\b|\bSIN\b|Singapore/i },
  { code: 'KR', name: '韩国', lat: 37.57, lon: 126.98, re: /韩国|韓國|首尔|🇰🇷|\bKR\b|\bICN\b|Korea|Seoul/i },
  { code: 'US', name: '美国', lat: 37.77, lon: -122.42, re: /美国|美國|洛杉矶|硅谷|圣何塞|西雅图|纽约|芝加哥|达拉斯|🇺🇸|\bUS\b|\bUSA\b|\bLAX\b|\bSJC\b|\bSEA\b|\bNYC\b|United\s*States|America/i },
  { code: 'CA', name: '加拿大', lat: 45.42, lon: -75.69, re: /加拿大|多伦多|温哥华|🇨🇦|\bCA\b|\bCAN\b|Canada|Toronto|Vancouver/i },
  { code: 'GB', name: '英国', lat: 51.51, lon: -0.13, re: /英国|英國|伦敦|🇬🇧|\bUK\b|\bGB\b|\bLHR\b|United\s*Kingdom|Britain|London/i },
  { code: 'DE', name: '德国', lat: 50.11, lon: 8.68, re: /德国|德國|法兰克福|🇩🇪|\bDE\b|\bFRA\b|Germany|Frankfurt/i },
  { code: 'FR', name: '法国', lat: 48.86, lon: 2.35, re: /法国|法國|巴黎|🇫🇷|\bFR\b|\bCDG\b|France|Paris/i },
  { code: 'NL', name: '荷兰', lat: 52.37, lon: 4.90, re: /荷兰|荷蘭|阿姆斯特丹|🇳🇱|\bNL\b|\bAMS\b|Netherlands|Amsterdam/i },
  { code: 'AU', name: '澳大利亚', lat: -33.87, lon: 151.21, re: /澳洲|澳大利亚|悉尼|墨尔本|🇦🇺|\bAU\b|\bSYD\b|Australia|Sydney/i },
  { code: 'NZ', name: '新西兰', lat: -36.85, lon: 174.76, re: /新西兰|奥克兰|🇳🇿|\bNZ\b|New\s*Zealand|Auckland/i },
  { code: 'IN', name: '印度', lat: 19.08, lon: 72.88, re: /印度|孟买|班加罗尔|🇮🇳|\bIN\b|\bBOM\b|India|Mumbai/i },
  { code: 'MY', name: '马来西亚', lat: 3.14, lon: 101.69, re: /马来|馬來|吉隆坡|🇲🇾|\bMY\b|Malaysia/i },
  { code: 'TH', name: '泰国', lat: 13.76, lon: 100.50, re: /泰国|泰國|曼谷|🇹🇭|\bTH\b|Thailand|Bangkok/i },
  { code: 'VN', name: '越南', lat: 10.82, lon: 106.63, re: /越南|胡志明|河内|🇻🇳|\bVN\b|Vietnam/i },
  { code: 'PH', name: '菲律宾', lat: 14.60, lon: 120.98, re: /菲律宾|馬尼拉|马尼拉|🇵🇭|\bPH\b|Philippines|Manila/i },
  { code: 'ID', name: '印度尼西亚', lat: -6.21, lon: 106.85, re: /印尼|印度尼西亚|雅加达|🇮🇩|\bID\b|Indonesia|Jakarta/i },
  { code: 'RU', name: '俄罗斯', lat: 55.76, lon: 37.62, re: /俄罗斯|俄羅斯|莫斯科|🇷🇺|\bRU\b|Russia|Moscow/i },
  { code: 'TR', name: '土耳其', lat: 41.01, lon: 28.98, re: /土耳其|伊斯坦布尔|🇹🇷|\bTR\b|Turkey|Istanbul/i },
  { code: 'AE', name: '阿联酋', lat: 25.20, lon: 55.27, re: /阿联酋|迪拜|🇦🇪|\bAE\b|Dubai|UAE/i },
  { code: 'IL', name: '以色列', lat: 32.09, lon: 34.78, re: /以色列|特拉维夫|🇮🇱|\bIL\b|Israel/i },
  { code: 'CH', name: '瑞士', lat: 47.37, lon: 8.54, re: /瑞士|苏黎世|🇨🇭|\bCH\b|Switzerland|Zurich/i },
  { code: 'IT', name: '意大利', lat: 45.46, lon: 9.19, re: /意大利|米兰|罗马|🇮🇹|\bIT\b|Italy|Milan/i },
  { code: 'ES', name: '西班牙', lat: 40.42, lon: -3.70, re: /西班牙|马德里|🇪🇸|\bES\b|Spain|Madrid/i },
  { code: 'PT', name: '葡萄牙', lat: 38.72, lon: -9.14, re: /葡萄牙|里斯本|🇵🇹|\bPT\b|Portugal/i },
  { code: 'SE', name: '瑞典', lat: 59.33, lon: 18.07, re: /瑞典|斯德哥尔摩|🇸🇪|\bSE\b|Sweden/i },
  { code: 'NO', name: '挪威', lat: 59.91, lon: 10.75, re: /挪威|奥斯陆|🇳🇴|\bNO\b|Norway/i },
  { code: 'FI', name: '芬兰', lat: 60.17, lon: 24.94, re: /芬兰|赫尔辛基|🇫🇮|\bFI\b|Finland/i },
  { code: 'DK', name: '丹麦', lat: 55.68, lon: 12.57, re: /丹麦|哥本哈根|🇩🇰|\bDK\b|Denmark/i },
  { code: 'IE', name: '爱尔兰', lat: 53.35, lon: -6.26, re: /爱尔兰|都柏林|🇮🇪|\bIE\b|Ireland/i },
  { code: 'PL', name: '波兰', lat: 52.23, lon: 21.01, re: /波兰|华沙|🇵🇱|\bPL\b|Poland/i },
  { code: 'AT', name: '奥地利', lat: 48.21, lon: 16.37, re: /奥地利|维也纳|🇦🇹|\bAT\b|Austria/i },
  { code: 'BE', name: '比利时', lat: 50.85, lon: 4.35, re: /比利时|布鲁塞尔|🇧🇪|\bBE\b|Belgium/i },
  { code: 'CZ', name: '捷克', lat: 50.08, lon: 14.44, re: /捷克|布拉格|🇨🇿|\bCZ\b|Czech/i },
  { code: 'UA', name: '乌克兰', lat: 50.45, lon: 30.52, re: /乌克兰|基辅|🇺🇦|\bUA\b|Ukraine/i },
  { code: 'IS', name: '冰岛', lat: 64.15, lon: -21.94, re: /冰岛|雷克雅未克|🇮🇸|\bIS\b|Iceland/i },
  { code: 'GL', name: '格陵兰', lat: 64.18, lon: -51.72, re: /格陵兰|🇬🇱|\bGL\b|Greenland/i },
  { code: 'MX', name: '墨西哥', lat: 19.43, lon: -99.13, re: /墨西哥|🇲🇽|\bMX\b|Mexico/i },
  { code: 'BR', name: '巴西', lat: -23.55, lon: -46.63, re: /巴西|圣保罗|🇧🇷|\bBR\b|Brazil/i },
  { code: 'AR', name: '阿根廷', lat: -34.60, lon: -58.38, re: /阿根廷|布宜诺斯艾利斯|🇦🇷|\bAR\b|Argentina/i },
  { code: 'CL', name: '智利', lat: -33.45, lon: -70.67, re: /智利|圣地亚哥|🇨🇱|\bCL\b|Chile/i },
  { code: 'ZA', name: '南非', lat: -26.20, lon: 28.05, re: /南非|约翰内斯堡|🇿🇦|\bZA\b|South\s*Africa/i },
  { code: 'NG', name: '尼日利亚', lat: 6.52, lon: 3.38, re: /尼日利亚|🇳🇬|\bNG\b|Nigeria/i },
  { code: 'PK', name: '巴基斯坦', lat: 24.86, lon: 67.01, re: /巴基斯坦|🇵🇰|\bPK\b|Pakistan/i },
  { code: 'MN', name: '蒙古', lat: 47.92, lon: 106.92, re: /蒙古|🇲🇳|\bMN\b|Mongolia/i },
  { code: 'RO', name: '罗马尼亚', lat: 44.43, lon: 26.10, re: /罗马尼亚|布加勒斯特|🇷🇴|\bRO\b|Romania|Bucharest/i },
  { code: 'HU', name: '匈牙利', lat: 47.50, lon: 19.04, re: /匈牙利|布达佩斯|🇭🇺|\bHU\b|Hungary|Budapest/i },
  { code: 'GR', name: '希腊', lat: 37.98, lon: 23.73, re: /希腊|雅典|🇬🇷|\bGR\b|Greece|Athens/i },
  { code: 'LU', name: '卢森堡', lat: 49.61, lon: 6.13, re: /卢森堡|🇱🇺|\bLU\b|Luxembourg/i },
  { code: 'BG', name: '保加利亚', lat: 42.70, lon: 23.32, re: /保加利亚|索菲亚|🇧🇬|\bBG\b|Bulgaria|Sofia/i },
  { code: 'SK', name: '斯洛伐克', lat: 48.15, lon: 17.11, re: /斯洛伐克|🇸🇰|\bSK\b|Slovakia/i },
  { code: 'SI', name: '斯洛文尼亚', lat: 46.06, lon: 14.51, re: /斯洛文尼亚|🇸🇮|\bSI\b|Slovenia/i },
  { code: 'HR', name: '克罗地亚', lat: 45.81, lon: 15.98, re: /克罗地亚|🇭🇷|\bHR\b|Croatia/i },
  { code: 'RS', name: '塞尔维亚', lat: 44.79, lon: 20.45, re: /塞尔维亚|贝尔格莱德|🇷🇸|\bRS\b|Serbia/i },
  { code: 'EE', name: '爱沙尼亚', lat: 59.44, lon: 24.75, re: /爱沙尼亚|塔林|🇪🇪|\bEE\b|Estonia/i },
  { code: 'LV', name: '拉脱维亚', lat: 56.95, lon: 24.11, re: /拉脱维亚|里加|🇱🇻|\bLV\b|Latvia/i },
  { code: 'LT', name: '立陶宛', lat: 54.69, lon: 25.28, re: /立陶宛|维尔纽斯|🇱🇹|\bLT\b|Lithuania/i },
  { code: 'MD', name: '摩尔多瓦', lat: 47.01, lon: 28.86, re: /摩尔多瓦|🇲🇩|\bMD\b|Moldova/i },
  { code: 'CY', name: '塞浦路斯', lat: 35.19, lon: 33.38, re: /塞浦路斯|🇨🇾|\bCY\b|Cyprus/i },
  { code: 'MT', name: '马耳他', lat: 35.90, lon: 14.51, re: /马耳他|🇲🇹|\bMT\b|Malta/i },
  { code: 'AL', name: '阿尔巴尼亚', lat: 41.33, lon: 19.82, re: /阿尔巴尼亚|🇦🇱|\bAL\b|Albania/i },
  { code: 'BY', name: '白俄罗斯', lat: 53.90, lon: 27.57, re: /白俄罗斯|明斯克|🇧🇾|\bBY\b|Belarus/i },
  { code: 'KZ', name: '哈萨克斯坦', lat: 51.17, lon: 71.47, re: /哈萨克|阿拉木图|🇰🇿|\bKZ\b|Kazakhstan/i },
  { code: 'GE', name: '格鲁吉亚', lat: 41.72, lon: 44.83, re: /格鲁吉亚|第比利斯|🇬🇪|\bGE\b|Georgia/i },
  { code: 'AM', name: '亚美尼亚', lat: 40.18, lon: 44.51, re: /亚美尼亚|🇦🇲|\bAM\b|Armenia/i },
  { code: 'SA', name: '沙特阿拉伯', lat: 24.71, lon: 46.68, re: /沙特|利雅得|🇸🇦|\bSA\b|Saudi/i },
  { code: 'QA', name: '卡塔尔', lat: 25.29, lon: 51.53, re: /卡塔尔|多哈|🇶🇦|\bQA\b|Qatar/i },
  { code: 'EG', name: '埃及', lat: 30.04, lon: 31.24, re: /埃及|开罗|🇪🇬|\bEG\b|Egypt|Cairo/i },
  { code: 'KE', name: '肯尼亚', lat: -1.29, lon: 36.82, re: /肯尼亚|🇰🇪|\bKE\b|Kenya/i },
  { code: 'CO', name: '哥伦比亚', lat: 4.71, lon: -74.07, re: /哥伦比亚|🇨🇴|\bCO\b|Colombia/i },
  { code: 'PE', name: '秘鲁', lat: -12.05, lon: -77.04, re: /秘鲁|🇵🇪|\bPE\b|Peru/i },
  { code: 'PA', name: '巴拿马', lat: 8.98, lon: -79.52, re: /巴拿马|🇵🇦|\bPA\b|Panama/i },
  { code: 'KH', name: '柬埔寨', lat: 11.56, lon: 104.92, re: /柬埔寨|金边|🇰🇭|\bKH\b|Cambodia/i },
  { code: 'BD', name: '孟加拉国', lat: 23.81, lon: 90.41, re: /孟加拉|🇧🇩|\bBD\b|Bangladesh/i },
  { code: 'LK', name: '斯里兰卡', lat: 6.93, lon: 79.86, re: /斯里兰卡|🇱🇰|\bLK\b|Sri\s*Lanka/i },
  { code: 'NP', name: '尼泊尔', lat: 27.72, lon: 85.32, re: /尼泊尔|🇳🇵|\bNP\b|Nepal/i },
  { code: 'EU', name: '欧洲节点', lat: 50.11, lon: 10.45, re: /欧洲|歐洲|🇪🇺|\bEU\b|Europe/i },
  { code: 'CN', name: '中国', lat: 31.23, lon: 121.47, re: /中国|中國|上海|北京|广州|深圳|🇨🇳|\bCN\b|China/i },
];

const COUNTRY_BY_CODE = new Map(GEO_COUNTRIES.map((c) => [c.code, c]));

export function detectCountryFromNodeName(name = '') {
  const s = String(name || '');
  for (const c of GEO_COUNTRIES) {
    if (c.re.test(s)) return c;
  }
  return null;
}

function parseProxyLinesFromYaml(yamlText) {
  const lines = String(yamlText || '').split(/\r?\n/);
  const nodes = [];
  let inProxies = false;
  let curBlock = null;
  const flushBlock = () => {
    if (curBlock && curBlock.name) nodes.push(curBlock);
    curBlock = null;
  };

  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (/^[a-zA-Z0-9_-]+:/.test(line)) {
      flushBlock();
      inProxies = line.startsWith('proxies:');
      continue;
    }
    if (!inProxies) continue;

    // Inline flow style: - { name: "...", type: ss, server: ..., port: ... }
    if (/^\s*-\s*\{/.test(line)) {
      flushBlock();
      const nm = line.match(/["']?name["']?\s*:\s*(?:"([^"]+)"|'([^']+)'|([^,}]+))/);
      const tp = line.match(/["']?type["']?\s*:\s*(?:"([^"]+)"|'([^']+)'|([^,}\s]+))/);
      const sv = line.match(/["']?server["']?\s*:\s*(?:"([^"]+)"|'([^']+)'|([^,}\s]+))/);
      const pt = line.match(/["']?port["']?\s*:\s*(\d+)/);
      const name = (nm && (nm[1] || nm[2] || nm[3] || '')).trim();
      if (name) {
        nodes.push({
          name,
          type: (tp && (tp[1] || tp[2] || tp[3] || 'proxy')).trim(),
          server: (sv && (sv[1] || sv[2] || sv[3] || '')).trim(),
          port: pt ? Number(pt[1]) : 443,
        });
      }
      continue;
    }

    // Block style
    if (/^\s*-\s+name:\s*/.test(line)) {
      flushBlock();
      const m = line.match(/^\s*-\s+name:\s*(?:"([^"]+)"|'([^']+)'|(.+))$/);
      curBlock = { name: (m && (m[1] || m[2] || m[3] || '')).trim(), type: 'proxy', server: '', port: 443 };
      continue;
    }
    if (curBlock) {
      const mType = line.match(/^\s+type:\s*(?:"([^"]+)"|'([^']+)'|(\S+))/);
      if (mType) curBlock.type = (mType[1] || mType[2] || mType[3] || 'proxy').trim();
      const mSrv = line.match(/^\s+server:\s*(?:"([^"]+)"|'([^']+)'|(\S+))/);
      if (mSrv) curBlock.server = (mSrv[1] || mSrv[2] || mSrv[3] || '').trim();
      const mPort = line.match(/^\s+port:\s*(\d+)/);
      if (mPort) curBlock.port = Number(mPort[1]);
    }
  }
  flushBlock();
  return nodes;
}

// In-memory latency cache per full node name: { ms, testedAt }
const globeLatencyCache = new Map();

export function getGlobeNodesSnapshot(state, cacheDir) {
  const airports = [];
  const nodes = [];
  const countryStats = new Map();
  let unlocatedCount = 0;

  const probeLatencies = {};
  if (Array.isArray(state?.lastProbeReport?.nodes)) {
    for (const r of state.lastProbeReport.nodes) {
      if (r?.name && Number.isFinite(r.delayMs)) probeLatencies[r.name] = r.delayMs;
    }
  }

  for (const ap of state.airports || []) {
    if (!ap.enabled) continue;
    const cacheFile = path.join(cacheDir, `${ap.id}.yaml`);
    if (!fs.existsSync(cacheFile)) continue;
    let rawYaml = '';
    try { rawYaml = fs.readFileSync(cacheFile, 'utf8'); } catch { continue; }
    const parsed = parseProxyLinesFromYaml(rawYaml);
    let apValidCount = 0;

    for (const p of parsed) {
      if (!p.name || INFO_NODE_REGEX.test(p.name)) continue;
      apValidCount += 1;
      const fullName = `[${ap.name}] ${p.name}`;
      const geo = detectCountryFromNodeName(p.name);
      const cached = globeLatencyCache.get(fullName);
      const latencyMs = cached ? cached.ms : (probeLatencies[fullName] ?? null);

      const item = {
        airportId: ap.id,
        airportName: ap.name,
        rawName: p.name,
        fullName,
        type: p.type || 'proxy',
        server: p.server || '',
        port: p.port || 443,
        countryCode: geo ? geo.code : '',
        countryName: geo ? geo.name : '未定位',
        lat: geo ? geo.lat : null,
        lon: geo ? geo.lon : null,
        latencyMs,
        testedAt: cached?.testedAt || '',
      };
      nodes.push(item);

      if (geo) {
        if (!countryStats.has(geo.code)) {
          countryStats.set(geo.code, {
            code: geo.code,
            name: geo.name,
            lat: geo.lat,
            lon: geo.lon,
            count: 0,
            bestLatencyMs: null,
            airportIds: new Set(),
          });
        }
        const st = countryStats.get(geo.code);
        st.count += 1;
        st.airportIds.add(ap.id);
        if (typeof latencyMs === 'number' && latencyMs > 0) {
          st.bestLatencyMs = st.bestLatencyMs === null ? latencyMs : Math.min(st.bestLatencyMs, latencyMs);
        }
      } else {
        unlocatedCount += 1;
      }
    }

    airports.push({
      id: ap.id,
      name: ap.name,
      nodeCount: apValidCount,
      enabled: true,
    });
  }

  const countries = [...countryStats.values()]
    .map((c) => ({ ...c, airportIds: [...c.airportIds] }))
    .sort((a, b) => b.count - a.count);

  return {
    ok: true,
    home: { code: 'CN', name: '本机', lat: 34.2, lon: 108.9 },
    airports,
    countries,
    nodes,
    totalNodes: nodes.length,
    countryCount: countries.length,
    unlocatedCount,
  };
}

function classifyConnectionCategory(host = '', chains = []) {
  const h = String(host || '').toLowerCase();
  const cStr = chains.join(' ');
  if (/ai专属|ai洁净|claude|gemini|chatgpt|openai|anthropic|cloudcode|antigravity|perplexity|grok|cursor|copilot/i.test(cStr) ||
      /(openai|chatgpt|claude|anthropic|gemini|aistudio|cloudcode-pa|antigravity|perplexity|x\.ai)/i.test(h)) {
    return 'ai';
  }
  if (/视频|流媒体|美区电视|youtube|netflix|disney|hulu|tiktok|twitch|spotify/i.test(cStr) ||
      /(youtube|googlevideo|netflix|nflxvideo|disney|hulu|max\.com|tiktok|twitch|spotify)/i.test(h)) {
    return 'media';
  }
  if (/github/i.test(cStr) || /(github\.com|githubusercontent\.com)/i.test(h)) {
    return 'github';
  }
  if (chains.includes('DIRECT')) return 'direct';
  return 'proxy';
}

export async function getLiveGlobeFlows(mihomoApiCfg = {}) {
  const ctrl = await detectMihomoController(mihomoApiCfg);
  if (!ctrl || !ctrl.ctrlBase) {
    return { ok: true, connected: false, flows: [], activeCount: 0 };
  }
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 1400);
    const resp = await fetch(`${ctrl.ctrlBase}/connections`, { headers: ctrl.authHeaders, signal: ac.signal });
    clearTimeout(t);
    if (!resp.ok) return { ok: true, connected: false, flows: [], activeCount: 0 };
    const data = await resp.json();
    const conns = Array.isArray(data?.connections) ? data.connections : [];

    // Aggregate by (countryCode + category + nodeName) so globe arcs stay crisp and clean
    const seen = new Map();
    const flows = [];
    for (const c of conns) {
      const chains = Array.isArray(c.chains) ? c.chains : [];
      if (!chains.length) continue;
      const exitHop = String(chains[0] || '');
      if (exitHop === 'DIRECT' || exitHop === 'REJECT') continue;
      const geo = detectCountryFromNodeName(exitHop);
      if (!geo) continue;

      const host = String(c?.metadata?.host || c?.metadata?.destinationIP || '').trim();
      if (!host) continue;
      const category = classifyConnectionCategory(host, chains);
      const apMatch = exitHop.match(/^\[([^\]]+)\]\s*(.*)$/);
      const airportName = apMatch ? apMatch[1] : '';
      const key = `${geo.code}|${category}|${exitHop}`;
      const traffic = Number(c.upload || 0) + Number(c.download || 0);

      if (!seen.has(key)) {
        const entry = {
          id: key,
          host,
          hosts: [host],
          nodeName: exitHop,
          airportName,
          group: String(chains[chains.length - 1] || ''),
          category,
          countryCode: geo.code,
          countryName: geo.name,
          lat: geo.lat,
          lon: geo.lon,
          bytes: traffic,
          connCount: 1,
        };
        seen.set(key, entry);
        flows.push(entry);
      } else {
        const entry = seen.get(key);
        entry.bytes += traffic;
        entry.connCount += 1;
        if (entry.hosts.length < 3 && !entry.hosts.includes(host)) entry.hosts.push(host);
      }
    }

    flows.sort((a, b) => b.bytes - a.bytes);
    return {
      ok: true,
      connected: true,
      activeCount: conns.length,
      flows: flows.slice(0, 18),
      timestamp: Date.now(),
    };
  } catch {
    return { ok: true, connected: false, flows: [], activeCount: 0 };
  }
}

function tcpPingHost(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    if (!host || !port) return resolve(-1);
    const start = Date.now();
    const sock = net.createConnection({ host, port: Number(port) });
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch {}
      resolve(val);
    };
    sock.setTimeout(timeoutMs);
    sock.on('connect', () => finish(Math.max(1, Date.now() - start)));
    sock.on('timeout', () => finish(-1));
    sock.on('error', () => finish(-1));
  });
}

export async function runGlobeLatencySpeedtest(state, cacheDir, { airportIds = [], countryCode = '', limit = 450 } = {}) {
  const snap = getGlobeNodesSnapshot(state, cacheDir);
  const apSet = Array.isArray(airportIds) && airportIds.length > 0 ? new Set(airportIds) : null;
  let targets = snap.nodes.filter((n) => {
    if (apSet && !apSet.has(n.airportId)) return false;
    if (countryCode && n.countryCode !== countryCode) return false;
    return true;
  });
  targets = targets.slice(0, Math.max(1, Math.min(600, Number(limit) || 450)));

  const ctrl = await detectMihomoController(state.settings?.mihomoApi || {});
  const hasCtrl = Boolean(ctrl && ctrl.ctrlBase);
  const results = {};
  const concurrency = 12;
  let idx = 0;
  let okCount = 0;
  let failCount = 0;

  async function worker() {
    while (idx < targets.length) {
      const cur = targets[idx++];
      let ms = -1;
      if (hasCtrl) {
        ms = await probeNodeDelay(ctrl.ctrlBase, ctrl.authHeaders, cur.fullName, 'http://cp.cloudflare.com/generate_204', '200-399', 2400);
      }
      if (ms <= 0 && cur.server && cur.port) {
        ms = await tcpPingHost(cur.server, cur.port, 1800);
      }
      const val = ms > 0 ? Math.round(ms) : -1;
      results[cur.fullName] = val;
      globeLatencyCache.set(cur.fullName, { ms: val, testedAt: new Date().toISOString() });
      if (val > 0) okCount += 1;
      else failCount += 1;
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, targets.length || 1) }, () => worker());
  await Promise.all(workers);

  const validDelays = Object.values(results).filter((v) => v > 0).sort((a, b) => a - b);
  return {
    ok: true,
    method: hasCtrl ? 'mihomo_http204' : 'tcp_handshake',
    testedCount: targets.length,
    okCount,
    failCount,
    bestMs: validDelays[0] || null,
    medianMs: validDelays.length ? validDelays[Math.floor(validDelays.length / 2)] : null,
    latencies: results,
    testedAt: new Date().toISOString(),
  };
}

export async function runSingleNodeBandwidthTest(state, nodeName) {
  const ctrl = await detectMihomoController(state.settings?.mihomoApi || {});
  if (!ctrl || !ctrl.ctrlBase) {
    return { ok: false, error: '未检测到运行中的 FlClash / Mihomo 控制器，无法执行单节点精细测速' };
  }
  // 对该指定节点进行 4 轮独立 HTTP 204 延迟与抖动体检（100% 精准隔离到该节点，总流量 < 10KB）
  const rounds = [];
  for (let i = 0; i < 4; i++) {
    const ms = await probeNodeDelay(ctrl.ctrlBase, ctrl.authHeaders, nodeName, 'http://cp.cloudflare.com/generate_204', '200-399', 2800);
    rounds.push(ms > 0 ? Math.round(ms) : -1);
  }
  const okRounds = rounds.filter((v) => v > 0).sort((a, b) => a - b);
  if (okRounds.length === 0) {
    return { ok: false, nodeName, rounds, error: '该节点 4 轮探测均无响应或超时' };
  }
  const minMs = okRounds[0];
  const maxMs = okRounds[okRounds.length - 1];
  const medianMs = okRounds[Math.floor(okRounds.length / 2)];
  const jitterMs = maxMs - minMs;
  globeLatencyCache.set(nodeName, { ms: medianMs, testedAt: new Date().toISOString() });

  return {
    ok: true,
    nodeName,
    rounds,
    passCount: okRounds.length,
    totalRounds: 4,
    minMs,
    medianMs,
    maxMs,
    jitterMs,
    note: `4 轮实测 ${okRounds.length}/4 通 · 中位 ${medianMs}ms · 抖动 ±${jitterMs}ms`,
  };
}

export { COUNTRY_BY_CODE };
