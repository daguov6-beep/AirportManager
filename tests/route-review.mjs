// Run with node --test tests/route-review.mjs. Synthetic subscriptions only.
import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {activePuritySnapshot} from '../lib/purity.mjs';
import {auditRouteOrder as audit, parseRoutePlan, compareRouteRules, reviewLocalRoutes, summarizeOrder, automaticChecks, enableChecks} from '../lib/route-review.mjs';
// Compare only the public fields, independent of other diagnostics and order.
function scenario(name, rules, expected = []) {
  test(name, () => {
    const input = rules.slice();
    const { shadows } = audit(input);
    assert.deepEqual(input, rules, 'the audit must preserve the original rule list');
    assert.ok(Array.isArray(shadows), 'shadows must be an array');
    const rows = Array.from(shadows, ({ first, later, sameTarget }) => [first, later, sameTarget]);
    rows.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    assert.deepEqual(rows, expected);
  });
}

scenario('empty input', []);
scenario('an exact duplicate suffix can select a different policy', [
  'DOMAIN-SUFFIX,claude.ai,🔒 Claude已验专线',
  'DOMAIN-SUFFIX,claude.ai,AI · Claude',
  'PROCESS-NAME,Claude.exe,AI · Claude',
], [[1, 2, false]]);

scenario('a parent suffix includes its apex, child suffix and deeper exact hosts', [
  'DOMAIN-SUFFIX,example.org,Residential',
  'DOMAIN,example.org,Residential',
  'DOMAIN-SUFFIX,shop.example.org,Shop',
  'DOMAIN,login.shop.example.org,Shop',
], [[1, 2, true], [1, 3, false], [1, 4, false]]);

scenario('domain comparison ignores case, target identity is kept', [
  'DOMAIN-SUFFIX,EXAMPLE.org,West',
  'DOMAIN,Api.ExAmPle.ORG,West',
  'DOMAIN-SUFFIX,example.ORG,East',
], [[1, 2, true], [1, 3, false]]);

scenario('suffix boundaries must fall on a label separator', [
  'DOMAIN-SUFFIX,example.org,Residential',
  'DOMAIN,notexample.org,Other',
  'DOMAIN-SUFFIX,badexample.org,Other',
  'DOMAIN,example.org.test,Other',
]);

scenario('exact matches cover only the same host and cannot consume a suffix', [
  'DOMAIN,shop.example.org,Shop',
  'DOMAIN,login.shop.example.org,Auth',
  'DOMAIN,SHOP.EXAMPLE.ORG,Shop',
  'DOMAIN-SUFFIX,shop.example.org,Default',
], [[1, 3, true]]);

scenario('a more specific earlier suffix cannot consume a broader suffix', [
  'DOMAIN-SUFFIX,media.example.org,Media',
  'DOMAIN-SUFFIX,example.org,Shop',
  'DOMAIN,login.example.org,Shop',
], [[2, 3, true]]);

scenario('unknown sets do not imply domain membership or stop the audit', [
  'RULE-SET,cloud,Proxy',
  'DOMAIN,cloud,Local',
  'RULE-SET,example.org,Proxy',
  'DOMAIN-SUFFIX,example.org,Local',
  'DOMAIN,cdn.example.org,Proxy',
], [[4, 5, false]]);

scenario('process and domain criteria remain separate in both directions', [
  'PROCESS-NAME,shop.example.org,Client',
  'DOMAIN,shop.example.org,Web',
  'DOMAIN-SUFFIX,example.net,Web',
  'PROCESS-NAME,app.example.net,Client',
]);

scenario('malformed rows never become catch-alls and original positions survive', [
  '',
  'DOMAIN-SUFFIX,example.org',
  'DOMAIN-SUFFIX,,Invalid',
  'MATCH',
  'DOMAIN-SUFFIX,example.org,Shop',
  'IP-CIDR,192.0.2.0/24,DIRECT,no-resolve',
  'DOMAIN,api.example.org,Other',
], [[5, 7, false]]);

scenario('the first covering rule wins over the closest parent and exact duplicate', [
  'DOMAIN-SUFFIX,example.org,A',
  'DOMAIN-SUFFIX,api.example.org,B',
  'DOMAIN,login.api.example.org,C',
  'DOMAIN,login.api.example.org,A',
], [[1, 2, false], [1, 3, false], [1, 4, true]]);

scenario('a previous MATCH consumes subsequent rules across criteria', [
  'MATCH,DIRECT',
  'DOMAIN,example.org,DIRECT',
  'DOMAIN-SUFFIX,example.net,Proxy',
  'PROCESS-NAME,Client.exe,Proxy',
], [[1, 2, true], [1, 3, false], [1, 4, false]]);

scenario('MATCH neither applies retroactively nor outranks an earlier full match', [
  'DOMAIN-SUFFIX,example.org,Specific',
  'MATCH,Default',
  'DOMAIN,api.example.org,Default',
  'DOMAIN,example.net,Default',
], [[1, 3, false], [2, 4, true]]);

const lock = '🔒 Claude已验专线', home = '🏠 家庭宽带专享';
const service = 'AI · Claude', tier = 'T1-普通', probe = '🩺 体检专用通道';
const groups = [
  [lock, ['One', service]], [service, ['Two', 'Three']], [home, ['One']],
  [tier, ['Two']], [probe, ['Three']],
];
const sources = [
  ['raw', 'https://raw.githubusercontent.com/Owner/Rules/main/one.yaml'],
  ['cdn', 'https://cdn.jsdelivr.net/gh/Owner/Rules@v1.0/two.list'],
  ['fastly', 'https://fastly.jsdelivr.net/gh/Owner/Rules@release/sub/three.txt'],
  ['sukka', 'https://ruleset.skk.moe/Clash/domainset/sample.txt'],
  ['unused', 'https://raw.githubusercontent.com/Owner/Rules/main/unused.yaml'],
];
const rules = [
  'DOMAIN-SUFFIX,claude.ai,' + lock,
  'DOMAIN-SUFFIX,claude.ai,' + service,
  'PROCESS-NAME,Claude.exe,' + service,
  'DOMAIN-SUFFIX,amazon.com,' + home,
  'DOMAIN-SUFFIX,sellercentral.amazon.com,' + tier,
  'RULE-SET,raw,DIRECT',
  'RULE-SET,raw,' + lock,
  'RULE-SET,cdn,DIRECT,no-resolve',
  'RULE-SET,fastly,DIRECT',
  'RULE-SET,sukka,DIRECT',
  'MATCH,DIRECT',
];
function render(sourceList = sources, rows = rules) {
  return [
    'proxy-groups:',
    ...groups.flatMap(([name, members]) => [
      '  - name: ' + JSON.stringify(name),
      '    type: fallback',
      '    proxies:',
      ...members.map(m => '      - ' + JSON.stringify(m)),
    ]),
    'rule-providers:',
    ...sourceList.flatMap(([name, link]) => [
      '  ' + name + ':', '    type: http', '    url: ' + JSON.stringify(link), '    interval: 28800',
    ]),
    'rules:',
    '  # illustrative generated comment',
    ...rows.map(value => '  - ' + value),
    '',
  ].join('\r\n');
}
const yaml = render();
const settings = { mihomoApi: { controllerUrl: 'http://127.0.0.1:9090', secret: ' synthetic-token ' } };
const toCore = (values = rules) => values.map((rule, index) => {
  const tokens = rule.replace(/,no-resolve$/, '').split(',');
  const type = tokens.shift(), proxy = tokens.pop();
  return { index, type, payload: tokens.join(','), proxy };
});
function fixture() {
  const proxies = Object.fromEntries(groups.slice(0, -1).map(([name, members]) =>
    [name, { type: 'Fallback', all: [...members], now: name === lock ? service : members[0] }]));
  const providers = Object.fromEntries(sources.map(([name]) =>
    [name, { ruleCount: 45, updatedAt: '2027-01-01T00:00:00Z' }]));
  return { '/proxies': { proxies }, '/rules': { rules: toCore() }, '/providers/rules': { providers } };
}
function fakeRead(data, calls = []) {
  return async (link, options) => {
    calls.push({ link, options });
    const body = data[new URL(link).pathname];
    if (body instanceof Error) throw body;
    return { ok: body !== undefined, json: async () => body };
  };
}
test('core comparison normalizes supported equivalent representations', () => {
  const expected = [
    'DOMAIN-SUFFIX,example.org,DIRECT',
    'IP-CIDR,192.0.2.0/24,DIRECT,no-resolve',
    'GEOIP,CN,DIRECT,no-resolve',
    'AND,((DOMAIN-SUFFIX,example.org),(DST-PORT,443)),Proxy',
    'MATCH,DIRECT',
  ];
  const core = [
    { index: 0, type: 'DomainSuffix', payload: 'example.org', proxy: 'DIRECT' },
    { index: 1, type: 'IP_CIDR', payload: '192.0.2.0/24', proxy: 'DIRECT' },
    { index: 2, type: 'GeoIP', payload: 'cn', proxy: 'DIRECT' },
    { index: 3, type: 'AND', payload: '((DomainSuffix,example.org) && (DstPort,443))', proxy: 'Proxy' },
    { index: 4, type: 'Match', payload: '', proxy: 'DIRECT' },
  ];
  assert.equal(compareRouteRules(expected, core), 0);
  assert.equal(compareRouteRules(expected, null), null);
  assert.equal(compareRouteRules(expected, {}), null);
  assert.equal(compareRouteRules(expected, []), expected.length);
  assert.equal(compareRouteRules(expected, core.slice(0, -1)), 1);
  assert.equal(compareRouteRules(expected, [...core, core[0]]), 1);
});
test('core comparison detects type, payload, target, index, disabled rules and row order', () => {
  for (const mutation of [{ type: 'Domain' }, { payload: 'other.example.org' }, { proxy: 'DIRECT' }, { index: 2 }, { extra: { disabled: true } }]) {
    const core = toCore();
    Object.assign(core[0], mutation);
    assert.equal(compareRouteRules(rules, core), 1);
  }
  const core = toCore();
  [core[0], core[1]] = [core[1], core[0]];
  assert.equal(compareRouteRules(rules, core), 2);
});
test('legacy core without /rules and /providers/rules retains unknown status', async () => {
  const data = fixture();
  delete data['/rules'];
  data['/providers/rules'] = new Error('not available');
  const result = await reviewLocalRoutes(yaml, settings, fakeRead(data));
  assert.equal(result.drift, 0);
  assert.equal(result.groupCount, 4);
  assert.equal(result.mismatches, null);
  assert.equal(result.loaded, null);
  assert(result.sources.every(s => s.count === null && s.at === null));
  const offline = await reviewLocalRoutes(yaml, settings, fakeRead({}));
  assert.equal(offline.drift, null);
  assert.equal(offline.loaded, null);
  assert.equal(offline.mismatches, null);
});
test('aligned local core, concealed probe, fallback chain, references and deduplication', async () => {
  const calls = [];
  const result = await reviewLocalRoutes(yaml, settings, fakeRead(fixture(), calls));
  assert.deepEqual(calls.map(c => c.link).sort(), ['/proxies', '/rules', '/providers/rules'].map(path => settings.mihomoApi.controllerUrl + path).sort());
  for (const { options } of calls) {
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.method ?? 'GET', 'GET');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    assert(options.signal instanceof AbortSignal);
  }
  assert(!JSON.stringify(result).includes('synthetic-token'));
  assert.equal(result.drift, 0);
  assert.equal(result.mismatches, 0);
  assert.equal(result.loaded, 4);
  assert.deepEqual(summarizeOrder(yaml), { rules: rules.length, sources: 4, locked: 1, residential: 1 });
  assert.deepEqual(result.sources.map(s => s.name), ['raw', 'cdn', 'fastly', 'sukka']);
  assert(result.sources.every(s => s.count === 45 && s.at === Date.parse('2027-01-01T00:00:00Z') && s.interval === 28800));
  assert.deepEqual(result.sources.map(s => s.origin.link), [
    'https://github.com/Owner/Rules/blob/main/one.yaml',
    'https://github.com/Owner/Rules/blob/v1.0/two.list',
    'https://github.com/Owner/Rules/blob/release/sub/three.txt',
    sources[3][1],
  ]);
  const route = result.routes.find(r => r.label === 'Claude');
  assert.equal(route.number, 1);
  assert.equal(route.otherNumber, 2);
  assert.equal(route.backup, true);
  assert.deepEqual(route.chain, [service, 'Two']);
  assert.equal(result.routes.find(r => r.host === 'paypal.com').selected, false);
});
test('modern core reports member order drift, missing group, rule and incomplete provider loads', async () => {
  const data = fixture();
  const proxies = data['/proxies'].proxies;
  proxies[service].all.reverse();
  delete proxies[home];
  proxies[probe] = { all: ['Three'], type: 'Selector', now: 'Three' };
  data['/rules'].rules[1].proxy = 'DIRECT';
  const providers = data['/providers/rules'].providers;
  delete providers.cdn;
  providers.raw = { ruleCount: 0, updatedAt: 'bad date' };
  const result = await reviewLocalRoutes(yaml, settings, fakeRead(data));
  assert.equal(result.groupCount, 5);
  assert.equal(result.drift, 2);
  assert.equal(result.mismatches, 1);
  assert.equal(result.loaded, 2);
  assert.equal(result.sources[0].at, null);
  assert.equal(result.sources[1].count, 0);
});
test('invalid controller addresses never receive a request, including forged hosts and embedded secrets', async () => {
  for (const controllerUrl of [
    undefined, 'file:///tmp/dummy', 'https://127.0.0.1.example.org/', 'http://localhost.example.org/',
    'https://user:dummy@localhost:9090', 'https://localhost@other.example.org:9090',
    'http://192.0.2.1/', 'http://[2001:db8::1]/', 'http://localhost:9090/path', 'http://localhost/?key=dummy',
    'http://localhost/#secret', 'ftp://127.0.0.1', 'http://0.0.0.0:9090',
  ]) {
    const calls = [];
    const report = await reviewLocalRoutes(yaml, { mihomoApi: { controllerUrl, secret: 'not-a-real-token' } }, fakeRead({}, calls));
    assert.equal(calls.length, 0);
    assert.equal(report.mismatches, null);
    assert.equal(report.drift, null);
    assert(!JSON.stringify(report).includes('not-a-real-token'));
  }
});
test('explicit loopback forms are accepted without auth when no token is set', async () => {
  for (const controllerUrl of ['http://localhost:9090/', 'https://[::1]:9443/']) {
    const calls = [];
    await reviewLocalRoutes(yaml, { mihomoApi: { controllerUrl } }, fakeRead({}, calls));
    assert.equal(calls.length, 3);
    assert(calls.every(c => new URL(c.link).origin === new URL(controllerUrl).origin && !c.options.headers.Authorization));
  }
});
test('forged or sensitive provider links stay redacted; absent declarations remain visible', async () => {
  const bad = [
    'https://raw.githubusercontent.com.example.org/a/b/main/dummy.txt',
    'https://cdn.jsdelivr.net.example.org/gh/a/b@main/dummy.txt',
    'https://ruleset.skk.moe.example.org/Clash/domainset/dummy.txt',
    'https://raw.githubusercontent.com@invalid.example.org/a/b/main/dummy.txt',
    'https://user:dummy@cdn.jsdelivr.net/gh/a/b@main/set.txt',
    'http://raw.githubusercontent.com/a/b/main/dummy.txt',
    'https://raw.githubusercontent.com/a/b/main/file.txt?key=dummy',
    'https://raw.githubusercontent.com/a/b/main/file.txt#dummy',
    'https://raw.githubusercontent.com:9443/a/b/main/dummy.txt',
    'https://cdn.jsdelivr.net/npm/a/b@main/dummy.txt',
    'https://ruleset.skk.moe/private/dummy.txt',
    'file:///tmp/dummy.txt',
    'javascript:dummy()',
  ].map((link, i) => ['set' + i, link]);
  const payload = render(bad, [...bad.map(([key]) => 'RULE-SET,' + key + ',DIRECT'), 'RULE-SET,missing,DIRECT']);
  const result = await reviewLocalRoutes(payload, {}, fakeRead({}));
  assert.equal(result.sources.length, bad.length + 1);
  assert(result.sources.slice(0, -1).every(s => s.declared && s.origin === null));
  assert.equal(result.sources.at(-1).declared, false);
  assert(!JSON.stringify(result).includes('dummy'));
});
test('enabling only disabled tasks sets confirmed defaults and preserves unrelated routing', () => {
  for (const enabled of [false, true]) for (const purity of [false, true]) {
    const state = { settings: {
      autoSync: { enabled, intervalMinutes: 150, custom: 7 },
      routing: { lockedRegion: 'JP', purityRouting: { autoScanEnabled: purity, autoScanHours: 48, categories: { ai: 'T1' } } },
    } };
    const copy = structuredClone(state);
    automaticChecks(state);
    assert.deepEqual(state, copy);
    const expected = { enabled: true, interval: enabled ? 150 : 30, autoPurity: true, hours: purity ? 48 : 24 };
    assert.deepEqual(enableChecks(state), expected);
    assert.deepEqual(enableChecks(state), expected);
    Object.assign(copy.settings.autoSync, { enabled: true, intervalMinutes: expected.interval });
    Object.assign(copy.settings.routing.purityRouting, { autoScanEnabled: true, autoScanHours: expected.hours });
    assert.deepEqual(state, copy);
  }
  assert.deepEqual(enableChecks({ settings: {} }), { enabled: true, interval: 30, autoPurity: true, hours: 24 });
});
test('truncated and malformed subscriptions do not yield a completed review', () => {
  assert.throws(() => parseRoutePlan('proxy-groups:\n'), /No generated rules/);
  assert.throws(() => parseRoutePlan('rules:\n  - MATCH,DIRECT\n'), /Missing groups/);
  assert.throws(() => parseRoutePlan(yaml.replace('  - name: ' + JSON.stringify(lock), '  - name: BAD')), /Unknown group format/);
});


test('count active subscription nodes once and respect their configured expiry',()=>{
 const now=Date.parse('2027-01-02T10:00:00Z');
 const nodeName='[Example] One';
 const state={settings:{routing:{purityRouting:{autoScanHours:12}}},airports:[{name:'Example',enabled:true},{name:'Paused',enabled:false}],
   lastAggregation:{nodesByAirport:[{name:'Example',nodes:[nodeName,nodeName,'[Example] Two']},{name:'Paused',nodes:['[Paused] Three']}]},
   nodePurityMap:{[nodeName]:{nodeName,checkedAt:new Date(now-12*3600000).toISOString()}}};
 const r=activePuritySnapshot(state,now);
 assert.deepEqual(r.byAirport.get('Example'),{activeCount:2,untestedCount:1,expiredCount:1,stale:2});
 assert.equal(r.due,2);assert.equal(r.byAirport.has('Paused'),false);
});
