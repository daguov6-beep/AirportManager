// Pure policy and presentation helpers. No controller writes or filesystem access.
export function lineKind(rec) {
  if (rec?.isFakeResidential || rec?.residentialVerdict === 'fake_residential') return '疑似伪家宽';
  if (rec?.isResidentialVerified || rec?.residentialVerdict === 'verified_residential') return '已验家宽';
  return rec?.residentialVerdict === 'datacenter' ? '机房' : '未确认';
}

export function freshAt(at, hours, now = Date.now()) {
  const elapsed = now - Date.parse(at);
  return elapsed >= 0 && elapsed < hours * 3600000;
}

export function preferMeasured(names, records, blocked, minimum, service) {
  const safe = names.filter(name => !blocked.has(name) && !records[name]?.isBlockedCountry
    && lineKind(records[name]) !== '疑似伪家宽');
  // A failed probe ages out. An undated negative result is not proof of an outage.
  const candidates = safe.filter(n => !service || records[n]?.[service] !== false || !freshAt(records[n]?.checkedAt, 24));
  const passing = candidates.filter(n => records[n]?.score >= minimum);
  const recent = passing.filter(n => freshAt(records[n]?.checkedAt, 24));
  const pool = recent.length ? recent : passing.length ? passing : candidates;
  const tested = service && pool.filter(n => records[n]?.[service] === true && freshAt(records[n]?.checkedAt, 24));
  return tested?.length ? tested : pool;
}

export function groupDrift(yaml, proxies) {
  const drift = [];
  const tracked = /^(?:T[12]-|⚡ 主力极速直测|⚡ 日常极速|🇺🇸 美区电视|⚡ AI洁净极速|🤖 AI专属|▶️ YouTube自动|🎬 视频流媒体|⬇️ 大文件|AI · )/u;
  for (const block of yaml.split(/^  - name: /m).slice(1)) {
    const head = block.split(/\r?\n/, 1)[0].trim();
    if (!head.startsWith('"')) continue;
    const name = JSON.parse(head);
    if (!tracked.test(name)) continue;
    const members = [...block.matchAll(/^      - (".*")\r?$/gm)].map(m => JSON.parse(m[1]));
    const actual = proxies[name]?.all;
    if (members.length && (!actual || actual.length !== members.length || members.some((x,i) => actual[i] !== x))) drift.push(name);
  }
  return drift;
}

export function redactLog(value) {
  return String(value).replace(/(?:https?|ss|ssr|trojan|vless|vmess|hysteria2|tuic|socks5?):\/\/[^\s"'<>]+/gi,'[已隐藏地址]')
    .replace(/((?:authorization|cookie|password|passwd|token|api[_-]?key|secret|密码|密钥)["']?\s*[:=：]\s*).*/gi,'$1[已隐藏]')
    .replace(/[\r\n]+/g,' ').slice(0, 600);
}

export function routeRows(connections, proxies, state) {
  const rows = new Map();
  const bw = new Map((state.lastBandwidthAudit?.results || []).map(x => [x.name,x]));
  for (const c of connections) {
    const node = c.chains?.[0];
    if (!node) continue;
    const app = String(c.metadata?.process || '').split(/[\\/]/).pop() || '未识别进程';
    const group = c.chains.at(-1);
    const key = JSON.stringify([app,group,node]);
    const rec = state.nodePurityMap?.[node];
    const audit = bw.get(node);
    const row = rows.get(key) || {
      app, group, node, kind: ['DIRECT','REJECT'].includes(node) ? node : lineKind(rec),
      score: rec?.score ?? null, checked: rec?.checkedAt || null,
      stale: !freshAt(rec?.checkedAt,24), delay: proxies[node]?.history?.at(-1)?.delay || null,
      mbps: freshAt(audit?.testedAt || state.lastBandwidthAudit?.auditedAt,168) ? audit?.mbps || null : null,
      count: 0, bytes: 0
    };
    row.count++;
    row.bytes += Number(c.upload || 0) + Number(c.download || 0);
    rows.set(key,row);
  }
  return [...rows.values()].sort((a,b) => b.bytes-a.bytes).slice(0,300);
}
