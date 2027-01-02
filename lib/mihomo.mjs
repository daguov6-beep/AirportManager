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
  const configuredHeaders = buildMihomoAuthHeaders(mihomoApiCfg);
  const candidateCtrls = [
    configuredCtrl,
    'http://127.0.0.1:9090',
    'http://127.0.0.1:9097',
    'http://127.0.0.1:53411',
  ].filter(Boolean);

  for (const base of new Set(candidateCtrls)) {
    const authHeaders=base===configuredCtrl?configuredHeaders:{};
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      const pr = await fetch(`${base}/proxies`, { headers: authHeaders, signal: ac.signal, redirect:'error' });
      clearTimeout(timer);
      if (pr.ok) {
        const j = await pr.json();
        if (j && j.proxies) {
          return { ctrlBase: base, proxiesData: j.proxies, authHeaders };
        }
      }
    } catch {}
  }
  return { ctrlBase: '', proxiesData: null, authHeaders:{} };
}

// Mihomo's /delay and the leaf's overall history report transport timing even
// for HTTP errors. Only the per-URL queue applies the requested status range.
const delayQueue = new Map();
function leafIdentity(p,name) {
  if (!p || p.name!==name || !p.type || typeof p.type!=='string' || p.all!=null ||
      /^(?:Selector|URLTest|Fallback|LoadBalance|Direct|Reject|RejectDrop|Compatible|Pass|Relay|Global|Group)$/i.test(p.type)) return '';
  return JSON.stringify([p.name,p.type,p.id,p['provider-name'],p['dialer-proxy'],p.interface,p['routing-mark']]);
}
function sampleStamp(row) {
  if (typeof row?.time!=='string') return null;
  const m=row.time.match(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.(\d{1,9}))?(?:Z|[+-]\d\d:\d\d)$/);
  const ms=Date.parse(row.time);
  if (!m || !Number.isFinite(ms)) return null;
  return {ms,sub:Number((m[1]||'').padEnd(9,'0').slice(3))};
}
function verifiedDelay(previous,receipt,delay,start,end) {
  const history=receipt?.history;
  if (receipt?.alive!==true || !Array.isArray(history) || !history.length || !Array.isArray(previous)) return false;
  const entry=history.at(-1),stamp=sampleStamp(entry);
  if (!stamp || stamp.ms<start || stamp.ms>end || entry.delay!==delay) return false;
  // One append, allowing the oldest entry to roll off a full queue. Two
  // appends during the same request cannot be attributed to this caller.
  const dropped=previous.length+1-history.length;
  if (dropped!==0 && dropped!==1) return false;
  if (!previous.length) return true;
  const old=sampleStamp(previous.at(-1));
  if (!old || stamp.ms<old.ms || (stamp.ms===old.ms && stamp.sub<old.sub)) return false;
  if (dropped && stamp.ms===old.ms && stamp.sub===old.sub) return false;
  return history.slice(0,-1).every((row,i)=>row?.time===previous[i+dropped]?.time &&
    row?.delay===previous[i+dropped]?.delay);
}
async function requestDelay(base,headers,name,url,expected,timeout) {
  const leaf=base+'/proxies/'+encodeURIComponent(name);
  const read=async (endpoint,ms)=>{
    const r=await fetch(endpoint,{headers,signal:AbortSignal.timeout(ms),redirect:'error',cache:'no-store'});
    if (!r.ok || r.redirected) throw Error('controller read failed');
    return r.json();
  };
  const query=new URLSearchParams({timeout,url});
  let identity,previous;
  if (expected) {
    query.set('expected',expected);
    const before=await read(leaf,1500);
    identity=leafIdentity(before,name);
    if (!identity) return 0;
    previous=before.extra?.[url]?.history ?? [];
  }
  const start=Date.now();
  const {delay}=await read(leaf+'/delay?'+query,timeout+500);
  if (!Number.isInteger(delay) || delay<1 || delay>65535) return 0;
  if (!expected) return delay;
  const after=await read(leaf,1500);
  return identity===leafIdentity(after,name) && verifiedDelay(previous,after.extra?.[url],delay,start,Date.now()) ? delay : 0;
}

// 同一节点对同一网址的请求排队，避免并发复测互相读取对方的回执。
export async function probeNodeDelay(ctrlBase,authHeaders,nodeName,targetUrl,expected='200-399',timeoutMs=3000) {
  try {
    const controller=new URL(ctrlBase);
    if (!['http:','https:'].includes(controller.protocol)||controller.username||controller.password||
        controller.search||controller.hash||typeof nodeName!=='string'||!nodeName||/^\.{1,2}$/.test(nodeName)||
        typeof targetUrl!=='string'||!/^https?:\/\//i.test(targetUrl)) return 0;
    const base=controller.href.replace(/\/+$/,'');
    const timeout=Number(timeoutMs);
    if (!Number.isInteger(timeout)||timeout<1||timeout>32767) return 0;
    const key=JSON.stringify([base,nodeName,targetUrl]);
    const job=(delayQueue.get(key)||Promise.resolve())
      .then(()=>requestDelay(base,authHeaders,nodeName,targetUrl,expected,timeout)).catch(()=>0);
    delayQueue.set(key,job);
    try{return await job}finally{if(delayQueue.get(key)===job)delayQueue.delete(key)}
  } catch {
    return 0;
  }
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

/**
 * 0 断流秒级热刷本地 Mihomo 全部规则集（含 AirportManager 云端规则 + Loyalsoldier / GFWList / v2ray-rules-dat / blackmatrix7 上游开源规则库），
 * 可选同步触发 GeoIP/GeoSite 热更新，无需重启客户端或重新导入订阅。
 */
export async function refreshMihomoRuleProviders(
  mihomoApiCfg = {},
  prefixFilter = /^(am_|community_|cn_|loyal_|bm7_|adblock_|games_)/i,
  options = {}
) {
  const unavailable = reason => ({ ok: false, reason, refreshed: [], failed: [], geoRefreshed: false, geoAttempted: false });
  try {
    const { ctrlBase, authHeaders } = await detectMihomoController(mihomoApiCfg, 1600);
    if (!ctrlBase) return unavailable('未连接到代理内核');
    const url = ctrlBase + '/providers/rules';
    const list = await fetch(url, { headers: authHeaders, signal: AbortSignal.timeout(2200) });
    if (!list.ok) return unavailable('读取内核规则源失败');
    const data = await list.json();
    if (!data?.providers || typeof data.providers !== 'object' || Array.isArray(data.providers)) {
      return unavailable('无法识别内核规则源清单');
    }
    const available = new Set(Object.keys(data.providers).filter(name => prefixFilter.test(name)));
    const names = Array.isArray(options?.only) ? [...new Set(options.only)] : [...available];
    const updated = await Promise.all(names.map(async name => {
      if (!available.has(name)) return false;
      try {
        const r = await fetch(url + '/' + encodeURIComponent(name), {
          method: 'PUT', headers: authHeaders, signal: AbortSignal.timeout(6500),
        });
        return r.ok || r.status === 204;
      } catch { return false; }
    }));
    const refreshed = names.filter((_, i) => updated[i]);
    const failed = names.filter((_, i) => !updated[i]);
    const geoAttempted = !!options?.refreshGeo;
    let geoRefreshed = false;
    if (geoAttempted) {
      try {
        const r = await fetch(ctrlBase + '/configs/geo', {
          method: 'POST', headers: authHeaders, signal: AbortSignal.timeout(12000),
        });
        geoRefreshed = r.ok || r.status === 204;
      } catch {}
    }
    const reason = failed.length ? '有规则源未刷新' : !names.length ? '未找到匹配的规则源' : '';
    return { ok: !reason, reason, refreshed, failed, geoRefreshed, geoAttempted };
  } catch {
    return unavailable('无法获取内核规则源清单');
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

let _lastSpeedSample = { ts: 0, up: 0, down: 0, ctrlBase: '' };

/**
 * 极轻量单次快照测算本机 Mihomo 实时上下行速率（基于 /connections 总字节差值，零长连接句柄泄露）。
 */
export async function getLiveMihomoSpeed(mihomoApiCfg = {}) {
  const { ctrlBase, authHeaders } = await detectMihomoController(mihomoApiCfg, 1200);
  if (!ctrlBase) {
    return { ok: true, connected: false, upBytesPerSec: 0, downBytesPerSec: 0, uploadTotal: 0, downloadTotal: 0, activeConnections: 0 };
  }
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 1400);
    const r = await fetch(`${ctrlBase}/connections`, { headers: authHeaders, signal: ac.signal });
    clearTimeout(timer);
    if (!r.ok) return { ok: true, connected: false, upBytesPerSec: 0, downBytesPerSec: 0, uploadTotal: 0, downloadTotal: 0, activeConnections: 0 };
    const j = await r.json();
    const now = Date.now();
    const up = Number(j?.uploadTotal || 0);
    const down = Number(j?.downloadTotal || 0);
    const activeConnections = Array.isArray(j?.connections) ? j.connections.length : 0;
    let upBytesPerSec = 0;
    let downBytesPerSec = 0;
    if (_lastSpeedSample.ts > 0 && _lastSpeedSample.ctrlBase === ctrlBase) {
      const dt = (now - _lastSpeedSample.ts) / 1000;
      if (dt > 0.25 && dt < 20 && up >= _lastSpeedSample.up && down >= _lastSpeedSample.down) {
        upBytesPerSec = Math.round((up - _lastSpeedSample.up) / dt);
        downBytesPerSec = Math.round((down - _lastSpeedSample.down) / dt);
      }
    }
    _lastSpeedSample = { ts: now, up, down, ctrlBase };
    return { ok: true, connected: true, ctrlBase, upBytesPerSec, downBytesPerSec, uploadTotal: up, downloadTotal: down, activeConnections };
  } catch {
    return { ok: true, connected: false, upBytesPerSec: 0, downBytesPerSec: 0, uploadTotal: 0, downloadTotal: 0, activeConnections: 0 };
  }
}

/**
 * 读取本机 Mihomo 全部策略组与叶子节点（供 FlClash 风格 3 列节点卡片网格展示与测速/切换）。
 */
export async function getLiveMihomoProxyGroups(mihomoApiCfg = {}) {
  const { ctrlBase, proxiesData, authHeaders } = await detectMihomoController(mihomoApiCfg, 1600);
  if (!ctrlBase || !proxiesData) {
    return { ok: true, connected: false, groups: [] };
  }
  const groupTypes = new Set(['Selector', 'URLTest', 'Fallback', 'LoadBalance']);
  const priorityOrder = [
    '🤖 AI专属解锁 (隔离港澳锁区)',
    '🇺🇸 美国AI洁净优选',
    '🚀 日常上网主选',
    '⚡ 日常极速优选 (含港澳全节点)',
    '🎬 全球流媒体',
    '🇺🇸 美区电视/流媒体',
    '⬇️ 大文件下载专用',
  ];
  const groups = [];
  for (const [name, info] of Object.entries(proxiesData)) {
    if (!info || !groupTypes.has(info.type) || !Array.isArray(info.all)) continue;
    if (name === 'GLOBAL' || name.includes('🩺 体检专用通道')) continue;
    const members = info.all.map((mName) => {
      const mInfo = proxiesData[mName] || {};
      const hist = Array.isArray(mInfo.history) ? mInfo.history : [];
      const lastDelay = hist.length ? Number(hist[hist.length - 1]?.delay || 0) : 0;
      return {
        name: mName,
        type: String(mInfo.type || 'Direct'),
        delay: lastDelay,
        now: mInfo.now || '',
        isGroup: groupTypes.has(mInfo.type),
      };
    });
    groups.push({
      name,
      type: info.type,
      now: String(info.now || ''),
      canSelect: info.type === 'Selector',
      members,
    });
  }
  groups.sort((a, b) => {
    const ia = priorityOrder.indexOf(a.name);
    const ib = priorityOrder.indexOf(b.name);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
  return { ok: true, connected: true, ctrlBase, groups, hasAuth: Boolean(authHeaders.Authorization) };
}

export async function selectMihomoProxyNode(mihomoApiCfg = {}, groupName = '', nodeName = '') {
  const g = String(groupName || '').trim();
  const n = String(nodeName || '').trim();
  if (!g || !n) return { ok: false, error: '缺少策略组或节点名' };
  const { ctrlBase, authHeaders } = await detectMihomoController(mihomoApiCfg, 1600);
  if (!ctrlBase) return { ok: false, error: '未检测到运行中的 FlClash / Mihomo 内核' };
  try {
    const r = await fetch(`${ctrlBase}/proxies/${encodeURIComponent(g)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({ name: n }),
    });
    if (!r.ok && r.status !== 204) {
      const txt = await r.text().catch(() => '');
      return { ok: false, error: `内核拒绝切换 (${r.status}): ${txt.slice(0, 120)}` };
    }
    return { ok: true, group: g, now: n };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

export async function testMihomoGroupDelay(mihomoApiCfg = {}, groupName = '') {
  const g = String(groupName || '').trim();
  if (!g) return { ok: false, error: '缺少策略组名称' };
  const { ctrlBase, authHeaders } = await detectMihomoController(mihomoApiCfg, 1600);
  if (!ctrlBase) return { ok: false, error: '未检测到运行中的 FlClash / Mihomo 内核' };
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    const testUrl = g.includes('AI') ? 'https://www.google.com/generate_204' : 'http://cp.cloudflare.com/generate_204';
    const r = await fetch(`${ctrlBase}/group/${encodeURIComponent(g)}/delay?timeout=3500&url=${encodeURIComponent(testUrl)}`, {
      headers: authHeaders,
      signal: ac.signal,
    });
    clearTimeout(timer);
    if (!r.ok) return { ok: false, error: `测速请求返回 ${r.status}` };
    const delays = await r.json().catch(() => ({}));
    return { ok: true, group: g, delays };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
