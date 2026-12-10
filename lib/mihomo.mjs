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
