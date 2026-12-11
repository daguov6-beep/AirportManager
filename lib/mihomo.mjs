import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { REPO_OR_APP_ROOT } from './rules-loader.mjs';

export function buildMihomoAuthHeaders(mihomoApiCfg = {}) {
  const secret = String(mihomoApiCfg?.secret || '').trim();
  return secret ? { Authorization: `Bearer ${secret}` } : {};
}

/**
 * 统一探测本机运行中的 Clash / Mihomo 外部控制器（FlClash / Clash Verge / Mihomo Party / Karing）。
 * 替代此前散落在 server.mjs 各处的重复探测代码。
 */
export async function detectMihomoController(mihomoApiCfg = {}, timeoutMs = 1800) {
  const configuredCtrl = String(mihomoApiCfg?.controllerUrl || '').trim().replace(/\/+$/, '');
  const authHeaders = buildMihomoAuthHeaders(mihomoApiCfg);
  const candidateCtrls = [
    configuredCtrl,
    'http://127.0.0.1:9090',
    'http://127.0.0.1:9097',
    'http://127.0.0.1:53411',
  ].filter(Boolean);

  for (const base of candidateCtrls) {
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      const pr = await fetch(`${base}/proxies`, { headers: authHeaders, signal: ac.signal });
      clearTimeout(timer);
      if (pr.ok) {
        const j = await pr.json();
        if (j && j.proxies) {
          return { ctrlBase: base, proxiesData: j.proxies, authHeaders };
        }
      }
    } catch {}
  }
  return { ctrlBase: '', proxiesData: null, authHeaders };
}

/**
 * 单节点 0 断流延迟与状态码探测（直接调用 Mihomo /proxies/:name/delay，绝不切换用户正在用的策略组）。
 */
export async function probeNodeDelay(ctrlBase, authHeaders, nodeName, targetUrl, expected = '200-399', timeoutMs = 3000) {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs + 500);
    const exp = expected ? `&expected=${encodeURIComponent(expected)}` : '';
    const u = `${ctrlBase}/proxies/${encodeURIComponent(nodeName)}/delay?timeout=${timeoutMs}&url=${encodeURIComponent(targetUrl)}${exp}`;
    const r = await fetch(u, { signal: ac.signal, headers: authHeaders });
    clearTimeout(timer);
    if (!r.ok) return 0;
    const j = await r.json().catch(() => ({}));
    return Number(j.delay || 0);
  } catch {
    return 0;
  }
}

/**
 * 通过隐藏隔离通道「🩺 体检专用通道」0 断流查询单节点的真实出口国家与住宅/机房属性。
 */
export async function queryNodeExitViaIsolatedProbe(ctrlBase, authHeaders, proxyPort, nodeName, probeGroupName = '🩺 体检专用通道', timeoutMs = 2800) {
  if (!ctrlBase || !proxyPort || !nodeName) return null;
  try {
    await fetch(`${ctrlBase}/proxies/${encodeURIComponent(probeGroupName)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({ name: nodeName }),
    });
    const ipJson = await new Promise((resolve) => {
      const reqHttp = http.request({
        host: '127.0.0.1',
        port: proxyPort,
        method: 'GET',
        path: 'http://ip-api.com/json/?fields=status,countryCode,isp,org,hosting,proxy',
        headers: { Host: 'ip-api.com', 'User-Agent': 'AirportManager-Probe/3.2' },
        timeout: timeoutMs,
      }, (resp) => {
        let data = '';
        resp.on('data', (c) => { data += c; });
        resp.on('end', () => {
          try { resolve(JSON.parse(data)); } catch { resolve(null); }
        });
      });
      reqHttp.on('error', () => resolve(null));
      reqHttp.on('timeout', () => { reqHttp.destroy(); resolve(null); });
      reqHttp.end();
    });
    if (ipJson && ipJson.status === 'success') {
      return {
        exitCountry: String(ipJson.countryCode || '').toUpperCase(),
        isp: String(ipJson.isp || ipJson.org || '').slice(0, 32),
        isResidential: ipJson.hosting === false && ipJson.proxy === false,
      };
    }
  } catch {}
  return null;
}

// 严格只读检测本地 Chrome / Edge Local State 的 variations_country（绝不修改或关闭用户浏览器）
export function readChromeVariationsCountry() {
  try {
    let candidates = [];
    if (process.platform === 'win32') {
      const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      candidates = [
        path.join(localApp, 'Google', 'Chrome', 'User Data', 'Local State'),
        path.join(localApp, 'Microsoft', 'Edge', 'User Data', 'Local State'),
      ];
    } else if (process.platform === 'darwin') {
      candidates = [
        path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome', 'Local State'),
      ];
    } else {
      candidates = [
        path.join(os.homedir(), '.config', 'google-chrome', 'Local State'),
        path.join(os.homedir(), '.config', 'chromium', 'Local State'),
      ];
    }
    for (const p of candidates) {
      if (!fs.existsSync(p)) continue;
      const raw = fs.readFileSync(p, 'utf8');
      const json = JSON.parse(raw);
      const vc = String(json.variations_country || '').trim().toLowerCase();
      const vpcArr = Array.isArray(json.variations_permanent_consistency_country)
        ? json.variations_permanent_consistency_country
        : [];
      const vpc = String(vpcArr[vpcArr.length - 1] || '').trim().toLowerCase();
      const eff = vc || vpc || '';
      const blockedSet = new Set(['hk', 'cn', 'mo', 'ru', 'by']);
      return {
        detected: true,
        browser: p.includes('Edge') ? 'Edge' : 'Chrome',
        filePath: p,
        variationsCountry: vc,
        permanentCountry: vpc,
        effectiveCountry: eff.toUpperCase(),
        lockedToBlockedRegion: blockedSet.has(vc) || blockedSet.has(vpc),
      };
    }
  } catch {}
  return { detected: false, lockedToBlockedRegion: false, effectiveCountry: '' };
}

let cachedRegionPolicy = { fetchedAt: 0, data: null };

export async function getRegionPolicyData(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedRegionPolicy.data && (now - cachedRegionPolicy.fetchedAt) < 6 * 3600 * 1000) {
    return cachedRegionPolicy.data;
  }
  const urls = [
    'https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/region_policy.json',
    'https://raw.githubusercontent.com/daguov6-beep/AirportManager/main/rules/region_policy.json',
  ];
  for (const u of urls) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 5000);
      const r = await fetch(u, { signal: ac.signal, headers: { 'Cache-Control': 'no-cache' } });
      clearTimeout(t);
      if (r.ok) {
        const parsed = await r.json();
        if (parsed && Array.isArray(parsed.changes)) {
          cachedRegionPolicy = { fetchedAt: now, data: parsed };
          return parsed;
        }
      }
    } catch {}
  }
  const localPaths = [
    path.join(REPO_OR_APP_ROOT, 'rules', 'region_policy.json'),
    path.join(REPO_OR_APP_ROOT, '..', 'rules', 'region_policy.json'),
  ];
  for (const lp of localPaths) {
    try {
      if (fs.existsSync(lp)) {
        const parsed = JSON.parse(fs.readFileSync(lp, 'utf8'));
        cachedRegionPolicy = { fetchedAt: now, data: parsed };
        return parsed;
      }
    } catch {}
  }
  return { version: 'local', updatedAt: '', summary: '暂无地区政策缓存', changes: [], matrix: [] };
}

/**
 * 0 断流秒级热刷本地 Mihomo 规则集（PUT /providers/rules/:name），无需重新导入订阅或等待 30 分钟轮询。
 */
export async function refreshMihomoRuleProviders(mihomoApiCfg = {}, prefixFilter = /^(am_|community_)/i) {
  const { ctrlBase, authHeaders } = await detectMihomoController(mihomoApiCfg, 1600);
  if (!ctrlBase) return { ok: false, refreshed: [] };
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 2200);
    const r = await fetch(`${ctrlBase}/providers/rules`, { headers: authHeaders, signal: ac.signal });
    clearTimeout(t);
    if (!r.ok) return { ok: false, refreshed: [] };
    const j = await r.json().catch(() => ({}));
    const providers = Object.keys(j?.providers || {}).filter((name) => prefixFilter.test(name));
    if (providers.length === 0) return { ok: true, refreshed: [] };
    const refreshed = [];
    await Promise.all(providers.map(async (name) => {
      try {
        const ac2 = new AbortController();
        const t2 = setTimeout(() => ac2.abort(), 4500);
        const ur = await fetch(`${ctrlBase}/providers/rules/${encodeURIComponent(name)}`, {
          method: 'PUT',
          headers: authHeaders,
          signal: ac2.signal,
        });
        clearTimeout(t2);
        if (ur.ok || ur.status === 204) refreshed.push(name);
      } catch {}
    }));
    return { ok: true, refreshed };
  } catch {
    return { ok: false, refreshed: [] };
  }
}

const VIRTUAL_NIC_RE =
  /^(?:vEthernet|WSL|Hyper-V|VMware|VirtualBox|vboxnet|docker\d*|br-|veth|Tailscale|WireGuard|wg\d*|ZeroTier|FlClash|Mihomo|Clash|Meta|SingBox|sing-box|Karing|Loopback|lo\d*|Teredo|isatap|Bluetooth|Npcap|TAP-|utun\d*|tun\d*|tap\d*|bridge\d*|awdl\d*|llw\d*|ap\d*)/i;

function detectCnIpv6Isp(addr = '') {
  const s = String(addr || '').toLowerCase();
  if (/^2409:/.test(s)) return '中国移动 IPv6';
  if (/^240e:/.test(s)) return '中国电信 IPv6';
  if (/^2408:/.test(s)) return '中国联通 IPv6';
  if (/^2400:da00:|^2402:|^240a:|^2001:da8:/.test(s)) return '国内运营商/教育网 IPv6';
  return '公网 IPv6';
}

function isGlobalUnicastIpv6(addr = '') {
  const s = String(addr || '').split('%')[0].trim().toLowerCase();
  return /^[23][0-9a-f]{3}:/.test(s);
}

/**
 * 零子进程（0ms、零黑框闪烁）本机物理网卡 IPv6 & 运营商 IPv6 DNS 泄露体检。
 * 严格排除虚拟/隧道网卡（vEthernet / WSL / Docker / Tailscale / FlClash 等）防止误报。
 */
export function inspectLocalIpv6LeakRisk(customInterfaces = null, customDnsServers = null) {
  const nics = customInterfaces || os.networkInterfaces();
  const dnsServers = Array.isArray(customDnsServers) ? customDnsServers : (() => {
    try { return dns.getServers(); } catch { return []; }
  })();

  const affectedNics = [];
  let hasTunAdapter = false;

  for (const [nicName, addrs] of Object.entries(nics || {})) {
    const list = Array.isArray(addrs) ? addrs : [];
    if (/flclash|mihomo|clash|meta|karing|sing-box|utun/i.test(nicName) ||
        list.some((a) => a.family === 'IPv4' && /^198\.18\./.test(String(a.address || '')))) {
      hasTunAdapter = true;
    }
    if (VIRTUAL_NIC_RE.test(nicName)) continue;

    const globalV6 = [];
    let hasIpv4 = false;
    for (const a of list) {
      if (a.internal) continue;
      if (a.family === 'IPv4') hasIpv4 = true;
      if (a.family === 'IPv6' && isGlobalUnicastIpv6(a.address)) {
        globalV6.push({
          address: String(a.address).split('%')[0],
          isp: detectCnIpv6Isp(a.address),
        });
      }
    }
    if (globalV6.length > 0 && (hasIpv4 || /wi-?fi|wlan|ethernet|以太网|^en\d+|^eth\d+/i.test(nicName))) {
      affectedNics.push({
        name: nicName,
        ispLabels: [...new Set(globalV6.map((x) => x.isp))],
        addresses: globalV6.slice(0, 3).map((x) => x.address),
      });
    }
  }

  // 检测系统活跃 DNS 列表里混入的 IPv6 DNS（如光猫下发的 fe80::2:1、fec0:...、运营商 2409::/240e::/2408::，排除本机回环 ::1）
  const ipv6DnsServers = dnsServers
    .map((s) => String(s || '').trim())
    .filter((s) => {
      if (!s || !s.includes(':')) return false;
      const clean = s.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
      return clean !== '::1' && clean !== '0:0:0:0:0:0:0:1';
    });

  const hasRisk = affectedNics.length > 0 || ipv6DnsServers.length > 0;
  const parts = [];
  if (affectedNics.length > 0) {
    const desc = affectedNics.map((n) => `「${n.name}」(${n.ispLabels.join('/')})`).join('、');
    parts.push(`物理网卡 ${desc} 开启了公网 IPv6`);
  }
  if (ipv6DnsServers.length > 0) {
    parts.push(`系统 DNS 混入了 IPv6 DNS (${ipv6DnsServers.slice(0, 2).join(', ')})`);
  }

  return {
    ok: true,
    hasRisk,
    severity: hasRisk ? 'high' : 'none',
    affectedNics,
    ipv6DnsServers,
    hasTunAdapter,
    platform: process.platform,
    summary: hasRisk
      ? `${parts.join('，且')} —— IPv6 流量会绕过代理直连运营商，导致 Chrome 反复把地区刷回 cn、Gemini 弹出 (1060)！`
      : '本机物理网卡未检出公网 IPv6 或 IPv6 DNS 泄露风险',
    checkedAt: new Date().toISOString(),
  };
}
