import { lineKind, freshAt, groupDrift, routeRows, redactLog, preferMeasured } from '../lib/route-health.mjs';
import {compareNodes,skipsVerification,clearMeasurements,trend,rateLabel} from '../lib/subscription-changes.mjs';
import { purityDue, prunePurityHistory } from '../lib/purity.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAggregatedClashYaml, buildSmartPoolStrategyAdvisor, evaluateCostTier, recordOfficialTrafficSnapshot } from '../server.mjs';
import { compareHotfixVersion, isAllowedHotfixFilePath } from '../lib/hotfix.mjs';
import {
  inspectLocalIpv6LeakRisk,
  refreshMihomoRuleProviders,
  getLiveMihomoSpeed,
  getLiveMihomoProxyGroups,
  selectMihomoProxyNode,
  testMihomoGroupDelay,
} from '../lib/mihomo.mjs';
import { detectCountryFromNodeName, GEO_COUNTRIES } from '../lib/globe.mjs';
import { computePuritySyncGapFromProxies, scoreSingleNodePurity, summarizePurityMap } from '../lib/purity.mjs';
import {
  CHAIN_FRONT_GROUP,
  CHAIN_EXIT_GROUP,
  parseSingleResidentialLine,
  mergeResidentialBatch,
} from '../lib/chain-residential.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    console.error(`  ❌ ${name}\n     ${err.stack || err.message}`);
    process.exitCode = 1;
  }
}

function parseYamlStructure(yamlText) {
  const lines = yamlText.split(/\r?\n/);
  const proxyNames = new Set();
  const groupNames = new Set(['DIRECT', 'REJECT', 'PASS', 'COMPATIBLE']);
  const groupMembers = new Map();
  const rules = [];
  let section = '';
  let curGrp = '';

  for (const l of lines) {
    if (/^[a-zA-Z0-9_-]+:/.test(l)) {
      section = l.split(':')[0];
      curGrp = '';
      continue;
    }
    if (section === 'proxies') {
      const m = l.match(/^\s*-\s*\{\s*"?name"?:\s*"([^"]+)"/)
        || l.match(/^\s*-\s*\{\s*"?name"?:\s*'([^']+)'/)
        || l.match(/^\s*(?:-\s*)?name:\s*"([^"]+)"/)
        || l.match(/^\s*(?:-\s*)?name:\s*'([^']+)'/);
      if (m) proxyNames.add(m[1].trim());
    } else if (section === 'proxy-groups') {
      const gm = l.match(/^\s*-\s*name:\s*"([^"]+)"/);
      if (gm) {
        curGrp = gm[1];
        groupNames.add(curGrp);
        groupMembers.set(curGrp, { url: '', type: '', members: [] });
        continue;
      }
      if (curGrp) {
        const um = l.match(/^\s*url:\s*"([^"]+)"/);
        if (um) groupMembers.get(curGrp).url = um[1];
        const tm = l.match(/^\s*type:\s*(\S+)/);
        if (tm) groupMembers.get(curGrp).type = tm[1];
        const pm = l.match(/^\s*-\s*"([^"]+)"/);
        if (pm) groupMembers.get(curGrp).members.push(pm[1]);
      }
    } else if (section === 'rules') {
      const rm = l.match(/^\s*-\s*(.+)$/);
      if (rm) rules.push(rm[1].trim());
    }
  }
  return { proxyNames, groupNames, groupMembers, rules };
}

function loadLocalRuleset(relPath) {
  const full = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(full)) return [];
  return fs.readFileSync(full, 'utf8')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x.startsWith('- '))
    .map((x) => x.slice(2).trim());
}

const LOCAL_RULESETS = {
  am_ai_extra: loadLocalRuleset('rules/ai_extra.yaml'),
  am_daily_fast: loadLocalRuleset('rules/daily_fast.yaml'),
  am_media: loadLocalRuleset('rules/media.yaml'),
  am_us_streaming: loadLocalRuleset('rules/us_streaming.yaml'),
};

function matchDomainAgainstRules(rules, domain) {
  const dom = domain.toLowerCase();
  for (const rl of rules) {
    const p = rl.split(',');
    const type = p[0];
    const val = (p[1] || '').toLowerCase();
    const tgt = p[2] || '';
    if (type === 'DOMAIN' && dom === val) return tgt;
    if (type === 'DOMAIN-SUFFIX' && (dom === val || dom.endsWith('.' + val))) return tgt;
    if (type === 'RULE-SET' && LOCAL_RULESETS[p[1]]) {
      for (const sub of LOCAL_RULESETS[p[1]]) {
        const sp = sub.split(',');
        const st = sp[0];
        const sv = (sp[1] || '').toLowerCase();
        if (st === 'DOMAIN' && dom === sv) return tgt;
        if (st === 'DOMAIN-SUFFIX' && (dom === sv || dom.endsWith('.' + sv))) return tgt;
      }
    }
    if (type === 'MATCH') return p[1];
  }
  return null;
}

function buildMockAirportYaml(entries) {
  return [
    'proxies:',
    ...entries.map((e, i) => `  - { name: ${JSON.stringify(e.name)}, type: ss, server: 10.0.${e.net || 1}.${i + 1}, port: ${443 + i}, cipher: aes-128-gcm, password: test }`),
  ].join('\n');
}

const MOCK_INPUTS = [
  {
    name: 'CleanVIP',
    priority: 1,
    effectiveRole: 'ai_vip',
    effectiveRoles: ['ai_vip'],
    yamlContent: buildMockAirportYaml([
      { name: '🇺🇸 美国洁净 01', net: 1 },
      { name: '🇯🇵 日本洁净 01', net: 1 },
      { name: '🇸🇬 新加坡洁净 01', net: 1 },
      { name: '🇭🇰 香港专线 01', net: 1 },
      { name: '🇦🇱 每月流量：不限量', net: 1 },
    ]),
  },
  {
    name: 'MainPool',
    priority: 2,
    effectiveRole: 'monthly_main',
    effectiveRoles: ['monthly_main'],
    yamlContent: buildMockAirportYaml([
      { name: '🇭🇰 香港高速 01', net: 2 },
      { name: '🇺🇸 美国普通 01', net: 2 },
      { name: '🇯🇵 日本普通 01', net: 2 },
      { name: '🇯🇵 日本 0.1倍 机房', net: 2 },
      { name: '🇬🇧 英国 01', net: 2 },
      { name: '🇩🇪 德国 01', net: 2 },
      { name: '剩余流量：88GB', net: 2 },
    ]),
  },
  {
    name: 'BackupPool',
    priority: 4,
    effectiveRole: 'backup_never_expire',
    effectiveRoles: ['backup_never_expire'],
    yamlContent: buildMockAirportYaml([
      { name: '🇺🇸 备用美国 01', net: 3 },
    ]),
  },
];

console.log('🧪 AirportManager 自动化回归测试开始...\n');

test('1. 配置文件 JSON 与前后端脚本语法全部合法', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'rules/config.json'), 'utf8'));
  assert.ok(cfg.broadcast && typeof cfg.broadcast.id === 'string' && cfg.broadcast.id.length > 0);
  const pol = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'rules/region_policy.json'), 'utf8'));
  assert.equal(pol.schema,2);
  assert.ok(pol.sources.length && pol.products.length && pol.products.every(p=>p.regions&&p.url.startsWith('https://')));
  assert.deepEqual(new Set(pol.products.map(p=>p.category)),new Set(['ai','store','pay','social']));

  for (const rel of ['public/index.html', 'web/index.html']) {
    const html = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    let blocks = 0;
    for (const m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
      if (!m[1].trim()) continue;
      new Function(m[1]);
      blocks += 1;
    }
    assert.ok(blocks >= 1, `${rel} should contain valid script blocks`);
  }
});

test('2. 桌面端 / 网页端 / 云端规则核心 Antigravity & Chrome Gemini 域名同步一致', () => {
  const aiExtra = fs.readFileSync(path.join(REPO_ROOT, 'rules/ai_extra.yaml'), 'utf8');
  const srv = fs.readFileSync(path.join(REPO_ROOT, 'server.mjs'), 'utf8');
  const web = fs.readFileSync(path.join(REPO_ROOT, 'web/index.html'), 'utf8');
  const mustSync = [
    'daily-cloudcode-pa.googleapis.com',
    'daily-cloudcode-pa.sandbox.googleapis.com',
    'autopush-cloudcode-pa.googleapis.com',
    'antigravity-unleash.goog',
    'oauth2.googleapis.com',
    'accounts.google.com',
    'clientservices.googleapis.com',
    'assistant-s3-pa.googleapis.com',
    'scone-pa.clients6.google.com',
    'robinfrontend-pa.clients6.google.com',
    'play.googleapis.com',
    'signaler-pa.clients6.google.com',
    'signaler-pa.googleapis.com',
    'aicode.googleapis.com',
    'jnn-pa.googleapis.com',
    'ogads-pa.clients6.google.com',
  ];
  for (const dom of mustSync) {
    assert.ok(aiExtra.includes(dom), `rules/ai_extra.yaml missing ${dom}`);
    assert.ok(srv.includes(dom), `server.mjs missing ${dom}`);
    assert.ok(web.includes(dom), `web/index.html missing ${dom}`);
  }
});

const aggPro = buildAggregatedClashYaml(MOCK_INPUTS, { useAiIsolation: true, excludeHighRateNodes: true });
const parsedPro = parseYamlStructure(aggPro.yaml);

test('3. 聚合配置零悬空引用，且彻底过滤伪节点（每月流量 / 剩余流量）', () => {
  assert.ok(parsedPro.proxyNames.size >= 8);
  for (const pName of parsedPro.proxyNames) {
    assert.ok(!/每月流量|剩余流量/.test(pName), `Fake info node leaked: ${pName}`);
  }
  const dangling = [];
  for (const [grp, info] of parsedPro.groupMembers) {
    for (const m of info.members) {
      if (!parsedPro.proxyNames.has(m) && !parsedPro.groupNames.has(m)) {
        dangling.push(`${grp} -> ${m}`);
      }
    }
  }
  for (const rl of parsedPro.rules) {
    const p = rl.split(',');
    const tgt = p[0] === 'MATCH' ? p[1] : ((p[0] === 'AND' || p[0] === 'OR' || p[0] === 'NOT') ? p[p.length - 1] : p[2]);
    if (tgt && !parsedPro.proxyNames.has(tgt) && !parsedPro.groupNames.has(tgt)) {
      dangling.push(`RULE ${rl} -> ${tgt}`);
    }
  }
  assert.equal(dangling.length, 0, `Dangling refs: ${dangling.join('; ')}`);
});

test('4. AI 策略组全用 Google 探针且严格隔离港澳与 0.1倍低价脏池', () => {
  const aiFast = parsedPro.groupMembers.get('⚡ AI洁净极速直测');
  const aiMaster = parsedPro.groupMembers.get('🤖 AI专属解锁 (隔离港澳锁区)');
  assert.ok(aiFast && aiMaster, 'AI groups must exist');
  assert.equal(aiFast.url, 'https://www.gstatic.com/generate_204');
  assert.equal(aiMaster.url, 'https://www.gstatic.com/generate_204');
  for (const m of aiFast.members) {
    assert.ok(!/香港|🇭🇰|\bHK\b/i.test(m), `HK leaked into AI_FAST: ${m}`);
  }
  // VIP Clean node must outrank 0.1x node in AI_FAST
  const firstMember = aiFast.members[0] || '';
  assert.ok(!/0\.1倍/.test(firstMember), `0.1x dirty node took #1 in AI_FAST: ${firstMember}`);
});

test('5. 19 个 AI/Antigravity/OAuth/Gemini 域名同出口零分裂，且零误伤国内/视频/TikTok', () => {
  const aiTarget = '🤖 AI专属解锁 (隔离港澳锁区)';
  const aiDomains = [
    'antigravity.google', 'antigravity-unleash.goog', 'cloudcode-pa.googleapis.com',
    'daily-cloudcode-pa.googleapis.com', 'daily-cloudcode-pa.sandbox.googleapis.com',
    'autopush-cloudcode-pa.googleapis.com', 'autopush-cloudcode-pa.sandbox.googleapis.com',
    'oauth2.googleapis.com', 'accounts.google.com', 'gemini.google.com', 'aistudio.google.com',
    'generativelanguage.googleapis.com', 'assistant-s3-pa.googleapis.com',
    'scone-pa.clients6.google.com', 'peoplestack-pa.googleapis.com',
    'robinfrontend-pa.clients6.google.com',
    'play.googleapis.com', 'signaler-pa.clients6.google.com', 'signaler-pa.googleapis.com',
    'aicode.googleapis.com', 'jnn-pa.googleapis.com', 'ogads-pa.clients6.google.com',
    'chatgpt.com', 'claude.ai',
  ];
  for (const d of aiDomains) {
    assert.equal(matchDomainAgainstRules(parsedPro.rules, d), aiTarget, `Domain ${d} split out of AI group`);
  }
  // Chrome Finch / Variations 国家码域名在默认自动分流且存在美区 AI 洁净组时，必须精准命中「🇺🇸 美国AI洁净优选」（绝不退化到普通测速组）
  assert.equal(matchDomainAgainstRules(parsedPro.rules, 'clientservices.googleapis.com'), '🇺🇸 美国AI洁净优选');
  assert.equal(matchDomainAgainstRules(parsedPro.rules, 'weixin.qq.com'), 'DIRECT');
  assert.equal(matchDomainAgainstRules(parsedPro.rules, 'www.youtube.com'), '▶️ YouTube防拦截专线');
  assert.equal(matchDomainAgainstRules(parsedPro.rules, 'rr1---sn-abc.googlevideo.com'), '▶️ YouTube防拦截专线');
  assert.equal(matchDomainAgainstRules(parsedPro.rules, 'www.tiktok.com'), '🇺🇸 美区电视/流媒体');
  assert.equal(matchDomainAgainstRules(parsedPro.rules, 'play.google.com'), '⚡ 日常极速优选 (含港澳全节点)');
  assert.equal(matchDomainAgainstRules(parsedPro.rules, 'r1.gvt1.com'), '⚡ 日常极速优选 (含港澳全节点)');
});

test('6. 🔒 已实测锁定专线优先级高于全局锁区与流媒体，且主节点失联时自动容灾零悬空', () => {
  const aggLocked = buildAggregatedClashYaml(MOCK_INPUTS, {
    useAiIsolation: true,
    lockedRegion: 'JP', // 即使全局锁日本，已验美国 Gemini 专线也绝不被覆盖！
    unlockFixOverrides: {
      gemini: {
        id: 'gemini',
        cat: 'ai',
        name: 'Gemini',
        domains: ['gemini.google.com', 'daily-cloudcode-pa.googleapis.com', 'oauth2.googleapis.com'],
        nodeName: '[CleanVIP] 🇺🇸 美国洁净 01',
        fallbackGroup: '🇺🇸 美国测速组',
        locked: true,
      },
      deleted_primary_test: {
        id: 'deleted_primary_test',
        cat: 'video',
        name: 'HBO Max',
        domains: ['max.com'],
        nodeName: '[DeletedAirport] 🇺🇸 已下线节点',
        fallbackGroup: '🇺🇸 美区电视/流媒体',
        locked: true,
      },
    },
  });
  const pLock = parseYamlStructure(aggLocked.yaml);
  const gemGrp = pLock.groupMembers.get('🔒 Gemini已验专线');
  assert.ok(gemGrp && gemGrp.type === 'fallback');
  assert.equal(gemGrp.url, 'https://www.gstatic.com/generate_204');
  assert.equal(gemGrp.members[0], '[CleanVIP] 🇺🇸 美国洁净 01');
  assert.equal(matchDomainAgainstRules(pLock.rules, 'gemini.google.com'), '🔒 Gemini已验专线');
  assert.equal(matchDomainAgainstRules(pLock.rules, 'daily-cloudcode-pa.googleapis.com'), '🔒 Gemini已验专线');
  assert.equal(matchDomainAgainstRules(pLock.rules, 'oauth2.googleapis.com'), '🔒 Gemini已验专线');
  // 手动全局锁日本时尊重用户锁区意图，不强抢 clientservices.googleapis.com
  assert.equal(matchDomainAgainstRules(pLock.rules, 'clientservices.googleapis.com'), '🎯 全局锁定·🇯🇵 日本');

  // 已下线主节点被自动跳过，顺延容灾组，绝不生成悬空引用！
  const hboGrp = pLock.groupMembers.get('🔒 HBO Max已验专线');
  assert.ok(hboGrp && !hboGrp.members.includes('[DeletedAirport] 🇺🇸 已下线节点'));
  assert.ok(hboGrp.members.includes('🇺🇸 美区电视/流媒体'));
});

test('7. 🧠 AI 记忆库防掏空熔断保护（全节点标为 blocked 时仍保留安全 AI 池）', () => {
  const allBlockedMem = { nodes: {} };
  for (const name of parsedPro.proxyNames) {
    allBlockedMem.nodes[name] = { status: 'blocked', lastTestedAt: new Date().toISOString() };
  }
  const aggFuse = buildAggregatedClashYaml(MOCK_INPUTS, { useAiIsolation: true, _aiNodeMemory: allBlockedMem });
  const pFuse = parseYamlStructure(aggFuse.yaml);
  const aiFast = pFuse.groupMembers.get('⚡ AI洁净极速直测');
  assert.ok(aiFast && aiFast.members.length >= 2, 'Safety fuse must preserve >=2 AI nodes');
});

test('8. 📦 模块化目录 (lib/ 与 rules/) 在 release.yml 与 Dockerfile 中全部打包对齐', () => {
  for (const f of ['lib/rules-loader.mjs', 'lib/mihomo.mjs', 'lib/ai-memory.mjs', 'lib/hotfix.mjs']) {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, f)), `Missing module ${f}`);
  }
  const relYml = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/release.yml'), 'utf8');
  assert.ok(relYml.includes('node tests/regression.mjs'), 'release.yml must run regression test gate');
  assert.ok(relYml.includes('"lib", "rules"'), 'release.yml Windows bundle must copy lib & rules');
  assert.ok(relYml.includes('cp -R lib rules public docs'), 'release.yml macOS bundle must copy lib & rules');
  const docker = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
  assert.ok(docker.includes('COPY lib ./lib') && docker.includes('COPY rules ./rules'), 'Dockerfile must copy lib & rules');
});

test('9. ⚡ 全栈安全热更新白名单、版本排序、右侧无打扰小方块与双端启动器引导校验', () => {
  assert.equal(typeof refreshMihomoRuleProviders, 'function');
  assert.equal(compareHotfixVersion('3.2.3+hot1', '3.2.3'), 1);
  assert.equal(compareHotfixVersion('3.2.3+hot2', '3.2.3+hot1'), 1);
  assert.equal(compareHotfixVersion('3.2.4', '3.2.3+hot9'), 1);
  assert.equal(compareHotfixVersion('3.2.3+hot1', '3.2.3+hot1'), 0);

  // 安全白名单必须允许核心应用文件，物理级禁止触碰 data/vault 与 runtime/
  assert.equal(isAllowedHotfixFilePath('public/index.html'), true);
  assert.equal(isAllowedHotfixFilePath('server.mjs'), true);
  assert.equal(isAllowedHotfixFilePath('lib/hotfix.mjs'), true);
  assert.equal(isAllowedHotfixFilePath('rules/ai_extra.yaml'), true);
  assert.equal(isAllowedHotfixFilePath('data/vault.enc.json'), false);
  assert.equal(isAllowedHotfixFilePath('runtime/node.exe'), false);
  assert.equal(isAllowedHotfixFilePath('../evil.mjs'), false);
  assert.equal(isAllowedHotfixFilePath('rules/hotfix-manifest.json'), false);

  const pubHtml = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  assert.ok(pubHtml.includes('id="btn-rail-update"'), 'Missing right-rail update tile');
  assert.ok(pubHtml.includes('id="card-update-drawer"'), 'Missing update drawer card');
  assert.ok(pubHtml.includes('id="btn-apply-hotfix"'), 'Missing 1-click hotfix button');
  assert.ok(!pubHtml.includes("localStorage.getItem('am_seen_whats_new')"), 'Auto whats-new popup must be disabled');

  const cs = fs.readFileSync(path.join(REPO_ROOT, 'launcher/AirportManager.cs'), 'utf8');
  assert.ok(cs.includes('hotfix-active.json') && cs.includes('AIRPORT_MANAGER_DATA_DIR'), 'Windows launcher missing hotfix boot pointer');
  const sw = fs.readFileSync(path.join(REPO_ROOT, 'launcher/macos/AirportManagerMac.swift'), 'utf8');
  assert.ok(sw.includes('hotfix-active.json') && sw.includes('AIRPORT_MANAGER_BASE_DIR'), 'macOS launcher missing hotfix boot pointer');
});

test('10. 🌐 3D 旋转地球多国地理定位引擎与双端前端画布对齐校验', () => {
  assert.ok(GEO_COUNTRIES.length >= 40, 'Should cover 40+ countries/regions');
  assert.equal(detectCountryFromNodeName('🇺🇸 美国 洛杉矶 01')?.code, 'US');
  assert.equal(detectCountryFromNodeName('🇯🇵 日本东京专线')?.code, 'JP');
  assert.equal(detectCountryFromNodeName('🇭🇰 香港 HKG 02')?.code, 'HK');
  assert.equal(detectCountryFromNodeName('🇸🇬 新加坡狮城')?.code, 'SG');
  assert.equal(detectCountryFromNodeName('🇬🇧 英国伦敦')?.code, 'GB');
  assert.equal(detectCountryFromNodeName('🇩🇪 德国法兰克福')?.code, 'DE');
  assert.equal(detectCountryFromNodeName('未知神秘节点 007'), null);

  const pubHtml = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  assert.ok(pubHtml.includes('id="am-globe-webgl"') && pubHtml.includes('id="btn-globe-speedtest"'));
  assert.ok(pubHtml.includes('.am-rail-btn[hidden]') && pubHtml.includes('earth-blue-marble.jpg') && pubHtml.includes('earth-night.jpg'));
  const webHtml = fs.readFileSync(path.join(REPO_ROOT, 'web/index.html'), 'utf8');
  assert.ok(webHtml.includes('id="web-globe-webgl"') && webHtml.includes('data-wglobe-skin') && webHtml.includes('earth-blue-marble.jpg'));

  // 防后台弹黑框铁律：server.mjs 所有 Windows 子进程调用必须显式带 windowsHide: true
  const srvCode = fs.readFileSync(path.join(REPO_ROOT, 'server.mjs'), 'utf8');
  assert.ok(!srvCode.includes("execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 3000 },"), 'tasklist.exe must set windowsHide: true');
  assert.ok(srvCode.includes("execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 3000, windowsHide: true },"));
});

test('11. 🚨 物理网卡 IPv6 & 运营商 IPv6 DNS 泄露检测（精准抓移动/电信/联通 IPv6，严格过滤虚拟网卡零误报）', () => {
  // 高危场景：Wi-Fi 带中国移动公网 IPv6 + 光猫 fe80::2:1 DNS
  const risky = inspectLocalIpv6LeakRisk(
    {
      'Wi-Fi': [
        { address: '192.168.1.3', family: 'IPv4', internal: false },
        { address: '2409:8a00:1234:5678::88', family: 'IPv6', internal: false },
      ],
      'FlClash': [{ address: '198.18.0.1', family: 'IPv4', internal: false }],
    },
    ['192.168.1.1', 'fe80::2:1']
  );
  assert.equal(risky.hasRisk, true);
  assert.equal(risky.affectedNics.length, 1);
  assert.equal(risky.affectedNics[0].name, 'Wi-Fi');
  assert.ok(risky.affectedNics[0].ispLabels.includes('中国移动 IPv6'));
  assert.ok(risky.ipv6DnsServers.includes('fe80::2:1'));

  // 洁净场景：仅虚拟网卡 vEthernet 带 fe80::，物理 Wi-Fi 无 IPv6，DNS 为 127.0.0.1 -> 必须 0 误报！
  const clean = inspectLocalIpv6LeakRisk(
    {
      'Wi-Fi': [{ address: '192.168.1.3', family: 'IPv4', internal: false }],
      'FlClash': [{ address: '198.18.0.1', family: 'IPv4', internal: false }],
      'vEthernet (Default Switch)': [
        { address: '172.25.128.1', family: 'IPv4', internal: false },
        { address: 'fe80::1ede:1ad9:532c:5a7f', family: 'IPv6', internal: false },
      ],
    },
    ['127.0.0.1', '::1']
  );
  assert.equal(clean.hasRisk, false);
  assert.equal(clean.affectedNics.length, 0);
  assert.equal(clean.ipv6DnsServers.length, 0);

  const pubHtml = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  assert.ok(pubHtml.includes('id="ipv6-leak-alert-bar"') && pubHtml.includes('id="ipv6-leak-guide-box"'));
});

test('12. 📚 四大开源规则库（Loyalsoldier / GFWList / v2ray-rules-dat / blackmatrix7）双端零冲突融合校验', () => {
  const extractRuleProviders = (yamlText) => {
    const names = new Set();
    let inRp = false;
    for (const line of yamlText.split(/\r?\n/)) {
      if (/^[a-zA-Z0-9_-]+:/.test(line)) {
        inRp = line.startsWith('rule-providers:');
        continue;
      }
      if (inRp) {
        const m = line.match(/^  ([A-Za-z0-9_-]+):$/);
        if (m) names.add(m[1]);
      }
    }
    return names;
  };
  const assertZeroDangling = (yamlText, label) => {
    const parsed = parseYamlStructure(yamlText);
    const providers = extractRuleProviders(yamlText);
    for (const rl of parsed.rules) {
      const p = rl.split(',');
      if (p[0] === 'RULE-SET') {
        assert.ok(providers.has(p[1]), `[${label}] 悬空 RULE-SET 引用: ${p[1]}`);
        assert.ok(parsed.groupNames.has(p[2]), `[${label}] 悬空策略组引用: ${p[2]} (rule: ${rl})`);
      } else if (p[0] === 'MATCH') {
        assert.ok(parsed.groupNames.has(p[1]), `[${label}] 悬空 MATCH 引用: ${p[1]}`);
      }
    }
    return { parsed, providers };
  };

  // 默认模式：开启 BT/迅雷/内网穿透直连 + Telegram CIDR 秒连，不开启黑名单/Geox/可选场景包
  const defRes = buildAggregatedClashYaml(MOCK_INPUTS, {});
  const defCheck = assertZeroDangling(defRes.yaml, 'default-4repos');
  assert.ok(defRes.yaml.includes('find-process-mode: strict'), 'Default mode with directBypassApps must enable find-process-mode: strict');
  assert.ok(defCheck.providers.has('cn_applications'), 'Missing cn_applications provider by default');
  assert.ok(defCheck.providers.has('cn_telegramcidr'), 'Missing cn_telegramcidr provider by default');
  assert.ok(!defCheck.providers.has('loyal_gfw'), 'loyal_gfw must be OFF by default');
  assert.ok(!defRes.yaml.includes('geox-url:'), 'geox-url must be OFF by default');
  assert.equal(matchDomainAgainstRules(defCheck.parsed.rules, 'clientservices.googleapis.com'), '🇺🇸 美国AI洁净优选');
  assert.ok(matchDomainAgainstRules(defCheck.parsed.rules, 'gemini.google.com')?.includes('AI专属解锁'));
  // YouTube 手机端伴生域名同出口防分裂校验（且不误伤 Google Play）
  for (const ytDom of ['youtubei.googleapis.com', 'youtube.com', 'googlevideo.com', 'ytimg.com', 'yt3.ggpht.com', 'youtube-nocookie.com']) {
    assert.equal(matchDomainAgainstRules(defCheck.parsed.rules, ytDom), '▶️ YouTube防拦截专线', `YouTube companion split-IP leak: ${ytDom}`);
  }
  for (const mediaComp of ['nflxext.com', 'dssott.com', 'jtvnw.net', 'live-video.net', 'spotifycdn.com', 'aiv-cdn.net']) {
    assert.equal(matchDomainAgainstRules(defCheck.parsed.rules, mediaComp), '🎬 视频流媒体大带宽', `Streaming companion split-IP leak: ${mediaComp}`);
  }
  // TikTok 评论/搜索伴生域置顶防分裂 & 防去广告误杀（且不误伤国内抖音）
  for (const ttDom of ['tiktok.com', 'tiktokv.eu', 'tiktokw.com', 'bytegecko-i18n.com', 'byteintl.com', 'byteoversea.net', 'ttlivecdn.com']) {
    assert.equal(matchDomainAgainstRules(defCheck.parsed.rules, ttDom), '🇺🇸 美区电视/流媒体', `TikTok comment/search companion leak: ${ttDom}`);
  }
  assert.equal(matchDomainAgainstRules(defCheck.parsed.rules, 'douyin.com'), 'DIRECT', 'Douyin must stay DIRECT');
  for (const driveDom of ['drive.google.com', 'www.googleapis.com', 'content.googleapis.com', 'drive.usercontent.google.com', 'dropbox.com', 'mega.co.nz', 'uploads.github.com', 'xethub.hf.co']) {
    assert.equal(matchDomainAgainstRules(defCheck.parsed.rules, driveDom), '⬇️ 大文件下载专用', `Cloud transfer split leak: ${driveDom}`);
  }
  // 下载策略设为 direct 时，海外网盘上传域绝不误走 DIRECT
  const directDlRes = buildAggregatedClashYaml(MOCK_INPUTS, { download: { enabled: true, strategy: 'direct' } });
  const directDlCheck = assertZeroDangling(directDlRes.yaml, 'direct-dl-cloud-guard');
  assert.ok(matchDomainAgainstRules(directDlCheck.parsed.rules, 'drive.google.com')?.includes('日常极速优选'), 'Google Drive must not route to DIRECT when download strategy is direct');
  assert.ok(matchDomainAgainstRules(defCheck.parsed.rules, 'play.google.com')?.includes('日常极速优选'), 'Google Play must stay on daily fast group');

  // 全量可选扩展压力测试：GFWList 黑名单极省流 + v2ray-rules-dat geox + win-spy(text) + 全部 4 个 blackmatrix7 场景包
  const fullRes = buildAggregatedClashYaml(MOCK_INPUTS, {
    directBypassApps: true,
    telegramCidrFast: true,
    blacklistGfwMode: true,
    useLoyalsoldierGeox: true,
    extraRulePacks: ['paypal', 'game', 'bahamut', 'microsoft'],
    adBlock: { enabled: true, source: 'loyalsoldier_winspy' },
  });
  const fullCheck = assertZeroDangling(fullRes.yaml, 'full-4repos');
  assert.ok(fullRes.yaml.includes('geox-url:') && fullRes.yaml.includes('Loyalsoldier/v2ray-rules-dat@release/geoip.dat'), 'Missing Loyalsoldier geox-url');
  assert.ok(fullRes.yaml.includes('win-spy.txt') && fullRes.yaml.includes('format: text'), 'win-spy.txt must declare format: text');
  for (const reqProv of ['cn_applications', 'cn_telegramcidr', 'loyal_gfw', 'loyal_proxy', 'loyal_tld_not_cn', 'bm7_paypal', 'bm7_game', 'bm7_bahamut', 'bm7_microsoft']) {
    assert.ok(fullCheck.providers.has(reqProv), `Missing expected provider: ${reqProv}`);
  }
  assert.ok(fullCheck.parsed.rules.includes('MATCH,DIRECT'), 'GFWList blacklist mode must end with MATCH,DIRECT');
  assert.equal(matchDomainAgainstRules(fullCheck.parsed.rules, 'clientservices.googleapis.com'), '🇺🇸 美国AI洁净优选');
  assert.ok(matchDomainAgainstRules(fullCheck.parsed.rules, 'gemini.google.com')?.includes('AI专属解锁'));
  assert.equal(matchDomainAgainstRules(fullCheck.parsed.rules, 'qq.com'), 'DIRECT');
  assert.equal(matchDomainAgainstRules(fullCheck.parsed.rules, 'youdao.com'), 'DIRECT');
  assert.equal(matchDomainAgainstRules(fullCheck.parsed.rules, 'dict.youdao.com'), 'DIRECT');
  assert.equal(matchDomainAgainstRules(fullCheck.parsed.rules, 'ydstatic.com'), 'DIRECT');
  // 🛡️ 去广告规则必须严格排在 Cloudflare Turnstile 与 AI 规则之后（防误杀），且排在 cn_direct 之前（保持去广告有效）
  const adRuleIdx = fullCheck.parsed.rules.findIndex((r) => r.includes('adblock_rules'));
  const cfIdx = fullCheck.parsed.rules.findIndex((r) => r.includes('challenges.cloudflare.com'));
  const turnstileIdx = fullCheck.parsed.rules.findIndex((r) => r.includes('turnstile.cloudflare.com'));
  const cursorCdnIdx = fullCheck.parsed.rules.findIndex((r) => r.includes('cursor-cdn.com'));
  const copilotGhIdx = fullCheck.parsed.rules.findIndex((r) => r.includes('copilot.github.com'));
  const geminiIdx = fullCheck.parsed.rules.findIndex((r) => r.includes('gemini.google.com'));
  const cnDirectIdx = fullCheck.parsed.rules.findIndex((r) => r.includes('RULE-SET,cn_direct'));
  assert.ok(
    adRuleIdx > cfIdx && adRuleIdx > turnstileIdx && adRuleIdx > cursorCdnIdx && adRuleIdx > copilotGhIdx && adRuleIdx > geminiIdx && adRuleIdx < cnDirectIdx,
    `adblock_rules order unsafe: ad=${adRuleIdx}, cf=${cfIdx}, turnstile=${turnstileIdx}, cursorCdn=${cursorCdnIdx}, copilotGh=${copilotGhIdx}, gemini=${geminiIdx}, cn=${cnDirectIdx}`
  );
  // 🛡️ 防跳 IP 校验：AI 测速组 interval >= 600 且 tolerance >= 350
  const aiFastGroup = (fullCheck.parsed['proxy-groups'] || []).find((g) => g.name === '⚡ AI洁净极速直测');
  if (aiFastGroup) {
    assert.ok(Number(aiFastGroup.interval) >= 600 && Number(aiFastGroup.tolerance) >= 350, `AI fast group anti-hop guard failed: ${JSON.stringify(aiFastGroup)}`);
  }

  // 桌面端与在线网页版同步校验（网页版彻底移除旧 blackmatrix7 AI 劫持源）
  const pubHtml = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  assert.ok(pubHtml.includes('id="chk-direct-bypass-apps"') && pubHtml.includes('id="chk-telegram-cidr"') && pubHtml.includes('id="chk-blacklist-gfw"') && pubHtml.includes('id="chk-loyalsoldier-geox"') && pubHtml.includes('id="chk-sec-winspy"'));
  assert.ok(pubHtml.includes('id="res-routing-modal"') && pubHtml.includes('btn-res-accounts') && pubHtml.includes('btn-res-preset-pro'), 'Residential detail modal missing in public/index.html');
  assert.ok(pubHtml.includes('id="card-purity-center"') && pubHtml.includes('id="am-purity-coach"') && pubHtml.includes('id="btn-purity-scan"'), 'Purity tiering center or arrow coachmark missing in public/index.html');
  const webHtml = fs.readFileSync(path.join(REPO_ROOT, 'web/index.html'), 'utf8');
  assert.ok(!webHtml.includes('OpenAI/OpenAI.yaml') && !webHtml.includes('Claude/Claude.yaml') && !webHtml.includes('Gemini/Gemini.yaml') && !webHtml.includes('Copilot/Copilot.yaml'), 'web/index.html must not keep legacy blackmatrix7 AI providers');
  assert.ok(webHtml.includes('applications.txt') && webHtml.includes('telegramcidr.txt') && webHtml.includes('gfw.txt') && webHtml.includes('v2ray-rules-dat@release/geoip.dat'));
});

// 13) v3.3.0 原生独立窗口 + 实时昼夜地球 + Mihomo 实况接口 + 双端纯净文案回归验证
test('13. v3.3.0 原生 WebView2 窗口、实时昼夜 3D 地球、Mihomo 实况与双端纯净文案校验', () => {
  for (const [name, fn] of Object.entries({ getLiveMihomoSpeed, getLiveMihomoProxyGroups, selectMihomoProxyNode, testMihomoGroupDelay })) {
    assert.equal(typeof fn, 'function', `lib/mihomo.mjs missing export: ${name}`);
  }

  const pubHtml = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  const webHtml = fs.readFileSync(path.join(REPO_ROOT, 'web/index.html'), 'utf8');
  const launcherCs = fs.readFileSync(path.join(REPO_ROOT, 'launcher/AirportManager.cs'), 'utf8');

  for (const token of ['daynight', 'data-fl-mode', 'data-fl-glass', 'fl-dashboard-bento', 'fl-proxies-section', 'fl-launch-mode-seg', 'formatLabelWithFlagSvg']) {
    assert.ok(pubHtml.includes(token), `public/index.html missing v3.3.0 token: ${token}`);
  }
  for (const token of ['daynight', 'data-fl-mode', 'data-fl-glass']) {
    assert.ok(webHtml.includes(token), `web/index.html missing synced v3.3.0 token: ${token}`);
  }

  // 严禁在主题/界面文案中出现第三方客户端风格比喻词汇
  const forbiddenBrandRe = /(FlClash\s*(?:清透|配色|原生|风格|外观|浅色)|Apple\s*Liquid\s*Glass)/i;
  assert.ok(!forbiddenBrandRe.test(pubHtml), 'public/index.html still contains forbidden third-party UI brand reference');
  assert.ok(!forbiddenBrandRe.test(webHtml), 'web/index.html still contains forbidden third-party UI brand reference');

  // 原生 WebView2 独立窗口与热更新引导完整性校验
  for (const token of ['Microsoft.Web.WebView2', 'ui-launch-mode.txt', 'hotfix-active.json', 'AIRPORT_MANAGER_DATA_DIR', 'DWMWA_USE_IMMERSIVE_DARK_MODE', 'SetProcessDpiAwareness']) {
    assert.ok(launcherCs.includes(token), `launcher/AirportManager.cs missing token: ${token}`);
  }
});

// 14) 独立「指定单节点 / 指定机场+地区」解耦校验 + AI 零分裂置顶 + 小眼睛极简模式 UI 校验
test('14. 独立指定单节点/机场地区锁定（未开纯净度分级也生效）、AI零分裂防1060与小眼睛模式校验', () => {
  const res = buildAggregatedClashYaml(MOCK_INPUTS, {
    useAiIsolation: true,
    purityRouting: {
      enabled: false, // 未开启 T1/T2/T3 分级时，PIN 也必须独立生效！
      categories: { ai: 'PIN', netflix: 'PIN' },
      categoryPins: { ai: 'AP_REGION:MainPool::US', netflix: '[MainPool] DELETED_NODE_999' },
      customRules: [
        { type: 'domain', value: 'cheap-site.example', tier: 'PIN', pinNode: '[MainPool] 🇯🇵 日本 0.1倍 机房' },
      ],
    },
  });
  const parsed = parseYamlStructure(res.yaml);
  const validTargets = new Set([...parsed.proxyNames, ...parsed.groupNames, 'DIRECT', 'REJECT']);
  for (const [gName, gInfo] of parsed.groupMembers.entries()) {
    for (const m of gInfo.members) {
      assert.ok(validTargets.has(m), `Dangling proxy ref in ${gName}: ${m}`);
    }
  }
  assert.equal(matchDomainAgainstRules(parsed.rules, 'openai.com'), '指定节点:MainPool-美国', 'AI PIN by airport+region must route openai.com');
  assert.equal(matchDomainAgainstRules(parsed.rules, 'cheap-site.example'), '指定节点:[MainPool] 🇯🇵 日本 0.1倍 机房', 'Custom PIN to low-score/cheap node must be honored');
  assert.ok(!res.yaml.includes('DELETED_NODE_999'), 'Missing pinned node must gracefully fall back with zero dangling ref');
  const aiMaster = parsed.groupMembers.get('🤖 AI专属解锁 (隔离港澳锁区)');
  assert.ok(aiMaster && aiMaster.type === 'fallback', 'AI master group must switch to fallback when AI is explicitly pinned');
  assert.equal(aiMaster.members[0], '[MainPool] 🇺🇸 美国普通 01', 'AI pinned node must sit at index 0 of AI master group for zero exit split');

  const pubHtml = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  for (const token of ['fl-btn-eye-mode', 'am-simple-mode', 'sel-gp-ai-pin', 'sel-gp-pin-target', 'am-hidden-cards-bar']) {
    assert.ok(pubHtml.includes(token), `public/index.html missing UI token: ${token}`);
  }
});

// 15) 链式家宽最终出口 (dialer-proxy) 不限量导入、国家城市识别、默认全部海外/具体网站勾选、按流量省流铁锁与7国零闪烁i18n校验
test('15. 链式家宽最终出口(dialer-proxy)不限量导入、国家城市筛选、默认全部海外与具体网站勾选校验', () => {
  const rawLines = [];
  rawLines.push('198.51.100.11:10801:res_user-country-us-city-losangeles:pass:with:colon#AT&T美国家宽');
  rawLines.push('socks5://u2:p2@198.51.100.12:10802#英国-伦敦住宅');
  rawLines.push('http://u3:p3@198.51.100.13:8080#日本-东京家庭宽带');
  rawLines.push('198.51.100.11:10801:res_user-country-us-city-losangeles:pass:with:colon#重复项测试'); // duplicate
  for (let i = 4; i <= 520; i++) {
    const oct3 = Math.floor(i / 250);
    const oct4 = (i % 250) + 1;
    rawLines.push(`203.0.${100 + oct3}.${oct4}:20000:user${i}:pwd${i}`);
  }
  const batch = mergeResidentialBatch([], rawLines.join('\n'), { defaultProto: 'socks5', maxActiveCount: 3 });
  assert.equal(batch.total, 520, 'Batch parser must support >500 unlimited lines and deduplicate');
  assert.equal(batch.nodes.filter((n) => n.enabled).length, 3, 'Only top 3 nodes should be active by default; remaining stay in 0-cost cold standby');
  assert.equal(batch.nodes[0].password, 'pass:with:colon', 'Colon inside residential password must be preserved');
  assert.equal(batch.nodes[0].country, 'US', 'Country hint must be extracted from username/remark');
  assert.equal(batch.nodes[0].city, 'Losangeles', 'City hint must be extracted from username');
  assert.equal(batch.nodes[1].country, 'GB', 'GB country hint must be extracted from Chinese remark');
  assert.equal(batch.nodes[1].city, 'London', 'London city hint must be extracted from Chinese remark');

  const inputsWith3x = [
    ...MOCK_INPUTS,
    {
      name: 'ExpensivePool',
      priority: 3,
      effectiveRole: 'monthly_main',
      effectiveRoles: ['monthly_main'],
      yamlContent: buildMockAirportYaml([{ name: '🇺🇸 美国 IPLC 3x 专线', net: 4 }]),
    },
  ];

  // 15A) 默认 allOverseas=true + 按流量计费省流保护（海外全部走家宽，国内直连，长视频避开家宽）
  const resAllTraffic = buildAggregatedClashYaml(inputsWith3x, {
    useAiIsolation: true,
    excludeHighRateNodes: false,
    chainResidential: {
      enabled: true,
      billingMode: 'traffic',
      allOverseas: true,
      trafficProtectHighDrain: true,
      frontMode: 'auto',
      frontTarget: '',
      nodes: batch.nodes,
    },
  });
  const parsedAll = parseYamlStructure(resAllTraffic.yaml);
  const validAll = new Set([...parsedAll.proxyNames, ...parsedAll.groupNames, 'DIRECT', 'REJECT']);
  for (const [gName, gInfo] of parsedAll.groupMembers.entries()) {
    for (const m of gInfo.members) assert.ok(validAll.has(m), `Dangling proxy ref in ${gName}: ${m}`);
  }
  assert.equal([...parsedAll.proxyNames].filter((n) => n.startsWith('[链式家宽]')).length, 3, 'Only 3 enabled chain proxies may enter Clash YAML');
  assert.ok(resAllTraffic.yaml.includes(`dialer-proxy: ${JSON.stringify(CHAIN_FRONT_GROUP)}`), 'Chain proxies must wire dialer-proxy to front hop group');
  assert.ok(!parsedAll.groupMembers.get(CHAIN_FRONT_GROUP).members.some((m) => /3x/i.test(m)), 'Front hop group must exclude >1x high-multiplier airport nodes');
  assert.ok(resAllTraffic.yaml.includes('interval: 1800\n    timeout: 2500\n    lazy: true'), 'Traffic billing mode must enforce lazy: true and 1800s interval');
  assert.equal(matchDomainAgainstRules(parsedAll.rules, 'openai.com'), CHAIN_EXIT_GROUP, 'allOverseas must route openai.com to chain exit');
  assert.equal(matchDomainAgainstRules(parsedAll.rules, 'x.com'), CHAIN_EXIT_GROUP, 'allOverseas must route x.com to chain exit');
  assert.equal(matchDomainAgainstRules(parsedAll.rules, 'qq.com'), 'DIRECT', 'allOverseas must NEVER route domestic qq.com through residential IP');
  assert.notEqual(matchDomainAgainstRules(parsedAll.rules, 'youtube.com'), CHAIN_EXIT_GROUP, 'Traffic billing protection must keep youtube.com off residential quota');

  // 15B) 精细到单个具体网站勾选模式（allOverseas=false + siteIds=['chatgpt', 'paypal']）
  const resGranular = buildAggregatedClashYaml(inputsWith3x, {
    useAiIsolation: true,
    chainResidential: {
      enabled: true,
      billingMode: 'monthly',
      allOverseas: false,
      siteIds: ['chatgpt', 'paypal'],
      customDomains: 'my-bank-portal.example',
      nodes: batch.nodes,
    },
  });
  const parsedG = parseYamlStructure(resGranular.yaml);
  assert.equal(matchDomainAgainstRules(parsedG.rules, 'chatgpt.com'), CHAIN_EXIT_GROUP, 'Selected site chatgpt.com must route to chain exit');
  assert.equal(matchDomainAgainstRules(parsedG.rules, 'paypal.com'), CHAIN_EXIT_GROUP, 'Selected site paypal.com must route to chain exit');
  assert.equal(matchDomainAgainstRules(parsedG.rules, 'my-bank-portal.example'), CHAIN_EXIT_GROUP, 'Custom domain must route to chain exit');
  assert.notEqual(matchDomainAgainstRules(parsedG.rules, 'amazon.com'), CHAIN_EXIT_GROUP, 'Unselected site amazon.com must NOT route to chain exit');

  const pubHtml = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  const webHtml = fs.readFileSync(path.join(REPO_ROOT, 'web/index.html'), 'utf8');
  const pubI18n = fs.readFileSync(path.join(REPO_ROOT, 'public/i18n.js'), 'utf8');
  assert.ok(!pubHtml.includes('display=swap') && !webHtml.includes('display=swap'), 'Google Fonts display=swap FOUT flicker trigger must be removed from both desktop and web');
  assert.ok(!pubI18n.includes("root.setAttribute('lang'"), 'i18n.js must not mutate html[lang]');
  for (const token of ['chain-res-modal', 'fl-btn-top-chain', 'btn-pool-sync-status', 'sel-chain-country', 'sel-chain-city', 'btn-chain-all-overseas', 'chain-granular-sites-box', 'chain-failover-alert', '/i18n.js']) {
    assert.ok(pubHtml.includes(token), `public/index.html missing token: ${token}`);
  }
  assert.ok(webHtml.includes('webChainResDetails') && webHtml.includes('./i18n.js'), 'web/index.html missing synced chain residential or i18n');
});

// 16) 新导入已用大流量订阅/换链不误算今日突增 + 独立「规则与净网」4卡片页校验
test('16. 新导入订阅历史已用流量不误算今日用量（换链自动重建基线）+ 独立「规则与净网」页校验', () => {
  const GB = 1073741824;
  const mockHist = { version: 1, updatedAt: '', baselines: {}, daily: {} };
  const ap = {
    id: 'ap_import_test',
    name: 'Test300G',
    manualSubUrl: 'https://sub-a.example/link1',
    status: { userInfoHeader: '' },
  };
  // 1) 新建机场尚未拉取订阅头 -> 建立空基线 (hasOfficialCounter=false)
  recordOfficialTrafficSnapshot(ap, { used: 0, upload: 0, download: 0, total: 0 }, mockHist);
  assert.equal(mockHist.baselines.ap_import_test.hasOfficialCounter, false);

  // 2) 首次拉取到真实流量头：套餐 300GB，历史已用 120GB -> 严禁把 120GB 误算为今日用量！
  ap.status.userInfoHeader = `upload=${20 * GB}; download=${100 * GB}; total=${300 * GB}`;
  recordOfficialTrafficSnapshot(ap, { used: 120 * GB, upload: 20 * GB, download: 100 * GB, total: 300 * GB }, mockHist);
  const todayKeys1 = Object.keys(mockHist.daily);
  const todayUsed1 = todayKeys1.length ? (mockHist.daily[todayKeys1[0]]?.ap_import_test?.used || 0) : 0;
  assert.equal(todayUsed1, 0, 'First official header with pre-existing 120GB used MUST NOT count as today usage');
  assert.equal(mockHist.baselines.ap_import_test.hasOfficialCounter, true);

  // 3) 真实跑了 2GB 后再次同步 -> 精确累计今日 2GB
  ap.status.userInfoHeader = `upload=${20 * GB}; download=${102 * GB}; total=${300 * GB}`;
  recordOfficialTrafficSnapshot(ap, { used: 122 * GB, upload: 20 * GB, download: 102 * GB, total: 300 * GB }, mockHist);
  const todayKey = Object.keys(mockHist.daily)[0];
  assert.equal(mockHist.daily[todayKey].ap_import_test.used, 2 * GB, 'Subsequent real +2GB delta must be counted accurately');

  // 4) 用户在同卡片里换了一条新订阅链接（历史已用 180GB / 500GB）-> 自动重建基线，今日仍保持 2GB 不突增
  ap.manualSubUrl = 'https://sub-b.example/link2';
  ap.status.userInfoHeader = `upload=${30 * GB}; download=${150 * GB}; total=${500 * GB}`;
  recordOfficialTrafficSnapshot(ap, { used: 180 * GB, upload: 30 * GB, download: 150 * GB, total: 500 * GB }, mockHist);
  assert.equal(mockHist.daily[todayKey].ap_import_test.used, 2 * GB, 'Replacing subscription URL must reset baseline without inflating today usage');

  const pubHtml = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  for (const token of ['data-fl-view="rules"', '规则与净网中心', '全局锁区与节点净化', '精选场景加速包', '内核与上游开源规则库']) {
    assert.ok(pubHtml.includes(token), `public/index.html missing split rules-page token: ${token}`);
  }
});

// 17) YouTube 防「开启VPN或代理无法播放」粘性专线 + 脏机房拉黑排除校验
test('17. YouTube 防代理拦截粘性专线（fallback 单出口不跳 IP + 剔除已知被拦脏机房节点）校验', () => {
  const res = buildAggregatedClashYaml(MOCK_INPUTS, {
    useAiIsolation: true,
    ytAntiVpnBadNodes: ['[MainPool] 🇭🇰 香港高速 01'],
    _nodePurityMap: {
      '[MainPool] 🇺🇸 美国普通 01': { score: 82 },
      '[MainPool] 🇭🇰 香港高速 01': { score: 35 },
    },
  });
  const parsed = parseYamlStructure(res.yaml);
  const ytGrp = parsed.groupMembers.get('▶️ YouTube防拦截专线');
  const ytFb = parsed.groupMembers.get('▶️ YouTube自动容灾');
  assert.ok(ytGrp && ytGrp.type === 'select' && ytGrp.members[0] === '▶️ YouTube自动容灾', 'YouTube dedicated group must default to sticky fallback');
  assert.ok(ytFb && ytFb.type === 'fallback', 'YouTube auto-failover group must use sticky fallback');
  assert.equal(ytFb.members[0], '[MainPool] 🇺🇸 美国普通 01', 'High-purity non-expensive node must rank #1 in YouTube sticky fallback');
  assert.ok(!ytFb.members.includes('[MainPool] 🇭🇰 香港高速 01'), 'Known VPN-flagged YouTube node must be excluded from YouTube fallback');
  assert.equal(matchDomainAgainstRules(parsed.rules, 'youtube.com'), '▶️ YouTube防拦截专线');
  assert.equal(matchDomainAgainstRules(parsed.rules, 'googlevideo.com'), '▶️ YouTube防拦截专线');
  assert.equal(matchDomainAgainstRules(parsed.rules, 'youtubei.googleapis.com'), '▶️ YouTube防拦截专线');
});

// 18) 全用户通用安全无痛防坑校验：防旧机房专线劫持 AI 家宽、防 10x 漏进 T1/T2/家宽/地区组、防 IPv6/避晚高峰占首位、已验专线懒探测防测速风暴
test('18. 全用户通用防坑（防旧专线劫持AI家宽 / 禁10x漏入T1-T2与地区组 / 降权IPv6与避晚高峰 / 已验专线lazy防卡顿）校验', () => {
  const mixedInputs = [
    {
      name: 'MainPool',
      priority: 1,
      role: 'main_daily',
      roles: ['main_daily'],
      yamlContent: `proxies:
  - { name: "🇭🇰 香港 - 三网 - 极速02", type: vless, server: 1.1.1.1, port: 443, uuid: 11111111-1111-1111-1111-111111111111 }
  - { name: "🇸🇬 新加坡 1 10x", type: vless, server: 1.1.1.2, port: 443, uuid: 11111111-1111-1111-1111-111111111112 }
  - { name: "🇸🇬 新加坡 正常01", type: vless, server: 1.1.1.3, port: 443, uuid: 11111111-1111-1111-1111-111111111113 }
  - { name: "🇹🇼 台湾 避免晚高峰使用", type: vless, server: 1.1.1.4, port: 443, uuid: 11111111-1111-1111-1111-111111111114 }
  - { name: "🇹🇼 台湾 高速01", type: vless, server: 1.1.1.5, port: 443, uuid: 11111111-1111-1111-1111-111111111115 }
  - { name: "🇺🇸 美国 下载专用", type: vless, server: 1.1.1.6, port: 443, uuid: 11111111-1111-1111-1111-111111111116 }
  - { name: "🇯🇵 日本 机房01", type: vless, server: 1.1.1.7, port: 443, uuid: 11111111-1111-1111-1111-111111111117 }
`,
    },
    {
      name: 'ResAI',
      priority: 2,
      effectiveRole: 'residential_ai_only',
      effectiveRoles: ['residential_ai_only'],
      yamlContent: `proxies:
  - { name: "🇺🇸 美国 IPv6 家宽", type: vless, server: 2.2.2.1, port: 443, uuid: 22222222-2222-2222-2222-222222222221 }
  - { name: "🇺🇸 美国 1 家宽", type: vless, server: 2.2.2.2, port: 443, uuid: 22222222-2222-2222-2222-222222222222 }
  - { name: "🇸🇬 新加坡 1 家宽 10x", type: vless, server: 2.2.2.3, port: 443, uuid: 22222222-2222-2222-2222-222222222223 }
  - { name: "🇯🇵 日本 1 家宽", type: vless, server: 2.2.2.4, port: 443, uuid: 22222222-2222-2222-2222-222222222224 }
`,
    },
  ];
  const res = buildAggregatedClashYaml(mixedInputs, {
    useAiIsolation: true,
    excludeHighRateNodes: true,
    purityRouting: { enabled: true, categories: { payment: 'T1', streaming: 'T2' } },
    unlockFixOverrides: {
      gemini: {
        id: 'gemini',
        cat: 'ai',
        name: 'Gemini',
        domains: ['gemini.google.com'],
        nodeName: '[MainPool] 🇯🇵 日本 机房01',
        fallbackGroup: '🇯🇵 日本测速组',
        locked: true,
      },
      mgmplus: {
        id: 'mgmplus',
        cat: 'video',
        name: 'MGM+',
        domains: ['mgmplus.com'],
        nodeName: '[MainPool] 🇺🇸 美国 下载专用',
        fallbackGroup: '🇺🇸 美区电视/流媒体',
        locked: true,
      },
    },
  });
  const p = parseYamlStructure(res.yaml);
  // 1) Stale datacenter Gemini lock MUST NOT hijack ResAI residential pool
  assert.ok(!p.groupMembers.has('🔒 Gemini已验专线'), 'Stale datacenter AI lock must be skipped when residential AI pool exists');
  assert.equal(matchDomainAgainstRules(p.rules, 'gemini.google.com'), '🤖 AI专属解锁 (隔离港澳锁区)');
  // 2) 10x high-rate nodes MUST NOT leak into T1, T2, Residential, or SG region group
  for (const grpName of ['T1-极净防风控池', 'T2-洁净解锁池', '🏠 家庭宽带专享', '🇸🇬 新加坡测速组']) {
    const g = p.groupMembers.get(grpName);
    assert.ok(g, `Group ${grpName} should exist`);
    assert.ok(!g.members.some((m) => /10x/i.test(m)), `10x high-rate node leaked into ${grpName}: ${g.members.join(', ')}`);
  }
  // 3) IPv6 node MUST NOT rank #1 ahead of IPv4 node in AI Fast Direct or Residential
  assert.ok(!/ipv6/i.test(p.groupMembers.get('⚡ AI洁净极速直测').members[0]), 'IPv6 node must not rank #1 in AI Fast Direct');
  assert.ok(!/ipv6/i.test(p.groupMembers.get('🏠 家庭宽带专享').members[0]), 'IPv6 node must not rank #1 in Residential group');
  // 4) Slow/peak-avoid and download-only nodes MUST NOT enter TW region group or MGM+ locked primary
  assert.ok(!p.groupMembers.get('🇹🇼 台湾测速组').members.some((m) => /避免晚高峰/.test(m)), 'Slow peak-avoid node leaked into TW region group');
  assert.ok(!p.groupMembers.get('🔒 MGM+已验专线').members.some((m) => /下载专用/.test(m)), 'Download-only node leaked into MGM+ locked group');
  // 5) YouTube sticky fallback puts fast ordinary native ISP node #1 and excludes slow/expensive nodes
  assert.equal(p.groupMembers.get('▶️ YouTube自动容灾').members[0], '[MainPool] 🇭🇰 香港 - 三网 - 极速02');
  // 6) Locked platform groups MUST use lazy: true to prevent background probe storms
  assert.ok(/name: "🔒 MGM\+已验专线"[\s\S]*?lazy: true/.test(res.yaml), 'Locked platform group must use lazy: true');
});

// 19) 全球顶级日更规则源（HaGeZi PRO / OISD Big / Pi-hole StevenBlack / Sukka / MetaCubeX .mrs）+ HTTPDNS/防钓鱼/PCDN 安全净网 8h 自动同步校验
test('19. 全球日更净网规则源（HaGeZi / OISD / Pi-hole / Sukka / MetaCubeX .mrs）与安全防护 8h 实时同步校验', () => {
  for (const srcKey of ['adguard_lite', 'awavenue', 'hagezi_pro', 'oisd_big', 'pihole_stevenblack', 'sukka_reject', 'metacubex_ads']) {
    const out = buildAggregatedClashYaml(MOCK_INPUTS, {
      useMrsRules: true,
      adBlock: { enabled: true, source: srcKey, httpdnsBlock: true, phishingBlock: true, pcdnBlock: true },
    });
    const parsed = parseYamlStructure(out.yaml);
    assert.ok(out.yaml.includes('adblock_rules:') && out.yaml.includes('RULE-SET,adblock_rules,REJECT'), `Missing adblock_rules for ${srcKey}`);
    assert.ok(out.yaml.includes('sec_httpdns:') && out.yaml.includes('RULE-SET,sec_httpdns,REJECT'), `Missing sec_httpdns for ${srcKey}`);
    assert.ok(out.yaml.includes('sec_phishing:') && out.yaml.includes('RULE-SET,sec_phishing,REJECT'), `Missing sec_phishing for ${srcKey}`);
    assert.ok(out.yaml.includes('sec_pcdn:') && out.yaml.includes('RULE-SET,sec_pcdn,REJECT'), `Missing sec_pcdn for ${srcKey}`);
    assert.ok(out.yaml.includes('interval: 28800') && parsed.rules.length > 20, `8h auto-sync interval missing for ${srcKey}`);
  }
  const mrsOut = buildAggregatedClashYaml(MOCK_INPUTS, {
    useMrsRules: true,
    adBlock: { enabled: true, source: 'hagezi_pro', httpdnsBlock: true, cnMobileBoost: true, winSpyBlock: true },
  });
  assert.ok(mrsOut.yaml.includes('HageziPro.mrs') && mrsOut.yaml.includes('category-httpdns-cn.mrs'), 'MRS binary upgrade must activate when useMrsRules=true');
  assert.ok(mrsOut.yaml.includes('adblock_cn_mobile:') && mrsOut.yaml.includes('adblock_winspy:'), 'Multi-select complementary add-ons must stack cleanly');
  assert.ok(!mrsOut.yaml.includes('"rule-set:adblock_rules": rcode://success'), 'Must not emit DNS rcode://success for adblock_rules to avoid stalling YouTube Shorts');
  assert.ok(mrsOut.yaml.includes('AND,((NETWORK,UDP),(DST-PORT,443),(DOMAIN-SUFFIX,googlevideo.com)),REJECT'), 'Must reject YouTube QUIC UDP 443 to prevent mobile Shorts stalls');
  assert.ok(mrsOut.yaml.includes('DOMAIN,youtube.googleapis.com,') && mrsOut.yaml.includes('DOMAIN-SUFFIX,yt3.googleusercontent.com,'), 'YouTube Shorts companion domains must route together');
  // Auto-dedup cnMobileBoost when main engine is already awavenue
  const dedupOut = buildAggregatedClashYaml(MOCK_INPUTS, {
    useMrsRules: true,
    adBlock: { enabled: true, source: 'awavenue', cnMobileBoost: true },
  });
  assert.ok(!dedupOut.yaml.includes('adblock_cn_mobile:'), 'cnMobileBoost must auto-deduplicate when main source is awavenue');
});

// 20) 家庭宽带倍率与速率自动匹配（纯10x高倍率地区组绝不混入AI主组 + 家宽大容差自动选快1x）+ 有道等国产Chromium软件直连防误烧家宽校验
test('20. 家宽倍率与速率自动匹配（纯10x地区组禁入AI主组）+ 有道/WPS/网盘进程前置直连防误烧家宽校验', () => {
  const resInputs = [
    {
      name: 'MainPool',
      priority: 1,
      effectiveRole: 'main_daily',
      effectiveRoles: ['main_daily'],
      yamlContent: `proxies:
  - { name: "🇭🇰 香港 - 三网 - 极速02", type: vless, server: 1.1.1.1, port: 443, uuid: 11111111-1111-1111-1111-111111111111 }
`,
    },
    {
      name: 'ResAI',
      priority: 2,
      effectiveRole: 'residential_ai_only',
      effectiveRoles: ['residential_ai_only'],
      yamlContent: `proxies:
  - { name: "🇸🇬 新加坡 1 家宽 10x", type: vless, server: 2.2.2.1, port: 443, uuid: 22222222-2222-2222-2222-222222222221 }
  - { name: "🇸🇬 新加坡 2 家宽 10x", type: vless, server: 2.2.2.2, port: 443, uuid: 22222222-2222-2222-2222-222222222222 }
  - { name: "🇯🇵 日本 1 家宽", type: vless, server: 2.2.2.3, port: 443, uuid: 22222222-2222-2222-2222-222222222223 }
  - { name: "🇺🇸 美国 1 家宽", type: vless, server: 2.2.2.4, port: 443, uuid: 22222222-2222-2222-2222-222222222224 }
`,
    },
  ];
  const out = buildAggregatedClashYaml(resInputs, { useAiIsolation: true, excludeHighRateNodes: true, directBypassApps: true });
  const p = parseYamlStructure(out.yaml);
  const aiMaster = p.groupMembers.get('🤖 AI专属解锁 (隔离港澳锁区)');
  const resGrp = p.groupMembers.get('🏠 家庭宽带专享');
  assert.ok(aiMaster && !aiMaster.members.includes('🇸🇬 新加坡AI洁净优选'), 'Pure-10x SG AI group must NOT be auto-included in AI master fallback when 1x regions exist');
  assert.ok(aiMaster.members.includes('🇯🇵 日本AI洁净优选') && aiMaster.members.includes('🇺🇸 美国AI洁净优选'), '1x JP/US AI regions must remain in AI master');
  assert.ok(resGrp && resGrp.type === 'url-test', 'Residential group must auto-match fastest 1x node via high-tolerance url-test');
  assert.ok(!resGrp.members.some((m) => /10x/i.test(m)), 'Residential group must exclude 10x nodes when 1x nodes exist');
  // YoudaoDictHelper.exe must appear BEFORE optimizationguide-pa.googleapis.com and route DIRECT
  const idxYoudao = p.rules.findIndex((r) => r === 'PROCESS-NAME,YoudaoDictHelper.exe,DIRECT');
  const idxOptGuide = p.rules.findIndex((r) => r.includes('optimizationguide-pa.googleapis.com'));
  assert.ok(idxYoudao >= 0 && idxOptGuide > idxYoudao, 'YoudaoDictHelper.exe DIRECT rule must precede optimizationguide-pa.googleapis.com AI rule');
});

// 21) 增量只测新增节点计数 + 失效/离线节点流媒体与主力绑定 0 断流自动让位校验
test('21. 增量纯净度只测新增节点计数 + 失效/离线节点流媒体与主力绑定自动让位自愈校验', async () => {
  const { countUntestedPurityNodes } = await import('../lib/purity.mjs');
  const freshIso = new Date().toISOString();
  const oldIso = new Date(Date.now() - 10 * 86400 * 1000).toISOString();
  const mockState = {
    nodePurityMap: {
      '[OldAp] 🇺🇸 美国 01': { score: 85, checkedAt: freshIso },
      '[OldAp] 🇯🇵 日本 01': { score: 65, checkedAt: oldIso },
    },
    lastAggregation: {
      nodesByAirport: [
        { name: 'OldAp', nodes: ['[OldAp] 🇺🇸 美国 01', '[OldAp] 🇯🇵 日本 01'] },
        { name: 'NewAp', nodes: ['[NewAp] 🇸🇬 新加坡 01', '[NewAp] 🇹🇼 台湾 01'] },
      ],
    },
  };
  // Only expired old node + 2 new nodes = 3 untested (fresh OldAp US 01 skipped!)
  assert.equal(countUntestedPurityNodes(mockState), 3, 'Incremental counter must skip 7d-fresh nodes and count only new/expired nodes');

  // Dead pinned node in generalPrimary & unlockFixOverrides must gracefully step aside to healthy fallback!
  const deadRes = buildAggregatedClashYaml(MOCK_INPUTS, {
    useAiIsolation: true,
    _deadNodeNames: ['[MainPool] 🇺🇸 美国普通 01'],
    generalPrimary: {
      youtubeTarget: 'NODE:[MainPool] 🇺🇸 美国普通 01',
      mediaTarget: 'NODE:[DeletedAirport] 🇺🇸 已下线',
    },
    unlockFixOverrides: {
      netflix: {
        id: 'netflix',
        cat: 'video',
        name: 'Netflix',
        domains: ['netflix.com'],
        nodeName: '[MainPool] 🇺🇸 美国普通 01',
        fallbackGroup: '🎬 视频流媒体大带宽',
        locked: true,
      },
    },
  });
  const dp = parseYamlStructure(deadRes.yaml);
  const ytFb = dp.groupMembers.get('▶️ YouTube自动容灾');
  const nfGrp = dp.groupMembers.get('🔒 Netflix已验专线');
  assert.ok(ytFb && ytFb.members[0] !== '[MainPool] 🇺🇸 美国普通 01', 'Dead pinned YouTube node must step aside automatically');
  assert.ok(nfGrp && !nfGrp.members.includes('[MainPool] 🇺🇸 美国普通 01') && nfGrp.members.includes('🎬 视频流媒体大带宽'), 'Dead pinned Netflix node must auto-failover to healthy fallback group');
});

// 22) 微信分享小红书短链/唤端防误杀 + xiaohongshu.com 与 rednote.com 严格同出口防 302 死循环校验
test('22. 微信分享小红书短链直连防误杀 + xiaohongshu/rednote 同出口防 302 死循环校验', () => {
  // 场景 A：开启社交属地海外出口时，rednote.com/rednote.app 必须与 xiaohongshu.com 走完全相同出口（杜绝日本->中国 302 死循环），短链保持 DIRECT
  const resProxy = buildAggregatedClashYaml(MOCK_INPUTS, {
    useMrsRules: true,
    adBlock: { enabled: true, source: 'hagezi_pro', httpdnsBlock: true, phishingBlock: true, cnMobileBoost: true },
    socialIp: { saveTrafficMode: true, globalDomesticTarget: 'MAIN', platforms: { xiaohongshu: 'DIRECT' } },
  });
  const pp = parseYamlStructure(resProxy.yaml);
  const xhsOut = matchDomainAgainstRules(pp.rules, 'www.xiaohongshu.com');
  assert.notEqual(xhsOut, 'DIRECT', 'xiaohongshu.com should follow globalDomesticTarget=MAIN');
  assert.equal(matchDomainAgainstRules(pp.rules, 'www.rednote.com'), xhsOut, 'rednote.com must share exact same exit as xiaohongshu.com to prevent 302 loop');
  assert.equal(matchDomainAgainstRules(pp.rules, 'rednote.app'), xhsOut, 'rednote.app must share exact same exit as xiaohongshu.com');
  for (const dom of ['xhslink.com', 'ulink.xiaohongshu.com', 'short.weixin.qq.com', 'weixin110.qq.com', 'open.weixin.qq.com', 'servicewechat.com']) {
    assert.equal(matchDomainAgainstRules(pp.rules, dom), 'DIRECT', `Share/jump domain ${dom} must stay DIRECT`);
  }

  // 场景 B：未开启社交海外代理（默认直连）时，xiaohongshu/rednote/短链全部 DIRECT 且严格排在 REJECT 之前
  const resDirect = buildAggregatedClashYaml(MOCK_INPUTS, {
    useMrsRules: true,
    adBlock: { enabled: true, source: 'hagezi_pro', httpdnsBlock: true, phishingBlock: true, cnMobileBoost: true },
    socialIp: { saveTrafficMode: true, globalDomesticTarget: 'DIRECT', platforms: { xiaohongshu: 'DIRECT' } },
  });
  const pd = parseYamlStructure(resDirect.yaml);
  const idxReject = pd.rules.findIndex((r) => r.includes('RULE-SET,adblock_rules,REJECT'));
  assert.ok(idxReject > 0, 'adblock_rules REJECT rule must exist');
  for (const dom of ['xhslink.com', 'ulink.xiaohongshu.com', 'rednote.com', 'rednote.app', 'short.weixin.qq.com', 'weixin110.qq.com']) {
    assert.equal(matchDomainAgainstRules(pd.rules, dom), 'DIRECT', `Direct-mode domain ${dom} must stay DIRECT`);
    const idxDom = pd.rules.findIndex((r) => r.includes(`,${dom},DIRECT`));
    assert.ok(idxDom >= 0 && idxDom < idxReject, `${dom} DIRECT whitelist must precede REJECT rules`);
  }
});

// 23) 新增机场未载入代理客户端（如 FlClash 尚未点「更新订阅」）时的纯净度缺口识别 + 全球测速不截断 + 导入弹窗正确跳转校验
test('23. 新增机场同步缺口精准识别（含域名型机场）+ 全球测速上限扩容 + 导入弹窗跳转修复校验', () => {
  const fakeState = {
    airports: [
      { id: 'a1', name: '旧机场', enabled: true },
      { id: 'a2', name: 'example-new.fit', enabled: true },
      { id: 'a3', name: '停用机场', enabled: false },
    ],
    lastAggregation: {
      nodesByAirport: [
        { name: '旧机场', nodes: ['[旧机场] 🇺🇸 美国 01'] },
        { name: 'example-new.fit', nodes: ['[example-new.fit] 🇯🇵 日本 01', '[example-new.fit] 🇸🇬 新加坡 02', '[example-new.fit] 剩余流量：100GB'] },
        { name: '停用机场', nodes: ['[停用机场] 🇺🇸 停用 01'] },
      ],
    },
  };
  const staleMihomoProxies = {
    '[旧机场] 🇺🇸 美国 01': { type: 'Shadowsocks' },
  };
  const gap = computePuritySyncGapFromProxies(fakeState, staleMihomoProxies);
  assert.equal(gap.mihomoOnline, true);
  assert.equal(gap.unloadedNewCount, 2, 'Should count exact 2 valid nodes of domain-named new airport while ignoring info node and disabled airport');
  assert.equal(gap.unloadedAirports.length, 1);
  assert.equal(gap.unloadedAirports[0].name, 'example-new.fit');
  assert.equal(gap.unloadedAirports[0].unloadedCount, 2);

  const uiHtml = fs.readFileSync(path.join(REPO_ROOT, 'public', 'index.html'), 'utf8');
  assert.ok(!uiHtml.includes('window.flSwitchView'), 'Broken window.flSwitchView call must be replaced with window.switchFlView');
  assert.ok(uiHtml.includes('purity-sync-gap-banner'), 'Purity card must include sync-gap guidance banner');
  assert.ok(uiHtml.includes('window.amReloadGlobeNodes'), 'Globe airport chips must auto-refresh when new airports are added');
  const globeJs = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'globe.mjs'), 'utf8');
  assert.ok(globeJs.includes('limit = 450'), 'Globe latency speedtest limit must cover 200+ multi-airport nodes without truncating new airports');
});

// 24) 混装订阅单节点四源真/假/隐藏家宽验真 + 跨订阅收录 1x 真家宽并自动剔除伪家宽（含高倍率保护与防掏空兜底）校验
test('24. 混装订阅四源真/假/隐藏家宽验真 + 跨订阅 1x 真家宽收录与伪家宽踢出（防高倍率/防掏空）校验', () => {
  // 1. 隐藏真家宽：普通机场节点名未标家宽，但 4 源一致判定为住宅 ISP -> verified_residential + isHiddenResidential + T1
  const hiddenRes = scoreSingleNodePurity({
    nodeName: '[OrdinaryPool] 🇺🇸 美国普通 01',
    isResidentialRole: false,
    exitInfo: { exitCountry: 'US', isResidential: true, isDcByOrg: false, resVotes: 2, dcVotes: 0, sourcesHit: 4, isp: 'Comcast Cable' },
    geminiDelay: 180,
    chatgptDelay: 190,
    claudeDelay: 200,
    cfDelay: 160,
  });
  assert.equal(hiddenRes.residentialVerdict, 'verified_residential');
  assert.equal(hiddenRes.isHiddenResidential, true);
  assert.equal(hiddenRes.tier, 'T1');
  assert.ok(hiddenRes.score >= 80);

  // 2. 伪家宽：标称双ISP家宽，但 >=2 源判定为机房 hosting -> fake_residential + 封顶 <=68 禁入 T1
  const fakeRes = scoreSingleNodePurity({
    nodeName: '[ResPool] 🇺🇸 美国 双ISP 家宽',
    isResidentialRole: true,
    exitInfo: { exitCountry: 'US', isResidential: false, isDcByOrg: true, resVotes: 0, dcVotes: 2, sourcesHit: 4, isp: 'M247 Hosting' },
    geminiDelay: 160,
    chatgptDelay: 170,
    claudeDelay: 180,
    cfDelay: 150,
  });
  assert.equal(fakeRes.residentialVerdict, 'fake_residential');
  assert.equal(fakeRes.isFakeResidential, true);
  assert.equal(fakeRes.isResidential, false);
  assert.ok(fakeRes.score <= 68 && fakeRes.tier !== 'T1', 'Fake residential must be capped <=68 and barred from T1');

  // 3. 源分歧待复核：1源住宅 + 1源机房 -> contested，绝不误判为伪家宽
  const contested = scoreSingleNodePurity({
    nodeName: '[ResPool] 🇯🇵 日本 原生ISP',
    isResidentialRole: true,
    exitInfo: { exitCountry: 'JP', isResidential: false, isDcByOrg: false, resVotes: 1, dcVotes: 1, sourcesHit: 3, isp: 'Business Broadband' },
    geminiDelay: 150,
    chatgptDelay: 160,
    claudeDelay: 170,
    cfDelay: 140,
  });
  assert.equal(contested.residentialVerdict, 'contested');
  assert.equal(contested.isFakeResidential, false);

  // 4. 共享滥用住宅降档：虽为住宅但 isAbuser=true 且 AI 仅通 1/3 -> 自动降入 T2 不污染 T1
  const abusedRes = scoreSingleNodePurity({
    nodeName: '[OrdinaryPool] 🇺🇸 美国 住宅共享',
    isResidentialRole: false,
    exitInfo: { exitCountry: 'US', isResidential: true, isDcByOrg: false, resVotes: 2, dcVotes: 0, isAbuser: true, abuserScore: 0.12, sourcesHit: 4, isp: 'AT&T' },
    geminiDelay: 220,
    chatgptDelay: 0,
    claudeDelay: 0,
    cfDelay: 190,
  });
  assert.equal(abusedRes.residentialVerdict, 'verified_residential');
  assert.ok(abusedRes.tier !== 'T1', 'Heavily abused residential IP with low AI pass must drop out of T1');

  // 5. 汇总统计字段校验
  const sum = summarizePurityMap({ [hiddenRes.nodeName]: hiddenRes, [fakeRes.nodeName]: fakeRes });
  assert.equal(sum.verifiedResidentialCount, 1);
  assert.equal(sum.hiddenResidentialCount, 1);
  assert.equal(sum.fakeResidentialCount, 1);

  // 6. 跨订阅自动收录 1x 真家宽并踢出伪家宽（普通机房不串池、10x 高倍率真家宽不误收录）
  const mixedInputs = [
    {
      name: 'ResPool',
      priority: 1,
      roles: ['residential_ai_only'],
      yamlContent: [
        'proxies:',
        '  - { name: "🇺🇸 美国真家宽 01", type: ss, server: 1.1.1.1, port: 443, cipher: aes-128-gcm, password: p }',
        '  - { name: "🇺🇸 美国伪家宽 02", type: ss, server: 1.1.1.2, port: 443, cipher: aes-128-gcm, password: p }',
      ].join('\n'),
    },
    {
      name: 'OrdinaryPool',
      priority: 2,
      roles: ['monthly_main'],
      yamlContent: [
        'proxies:',
        '  - { name: "🇺🇸 普通节点实为真家宽", type: ss, server: 2.2.2.1, port: 443, cipher: aes-128-gcm, password: p }',
        '  - { name: "🇺🇸 高倍率真家宽 10x", type: ss, server: 2.2.2.2, port: 443, cipher: aes-128-gcm, password: p }',
        '  - { name: "🇺🇸 普通机房节点", type: ss, server: 2.2.2.3, port: 443, cipher: aes-128-gcm, password: p }',
      ].join('\n'),
    },
  ];
  const mockPurityMap = {
    '[ResPool] 🇺🇸 美国真家宽 01': { ...hiddenRes, nodeName: '[ResPool] 🇺🇸 美国真家宽 01', isHiddenResidential: false },
    '[ResPool] 🇺🇸 美国伪家宽 02': { ...fakeRes, nodeName: '[ResPool] 🇺🇸 美国伪家宽 02' },
    '[OrdinaryPool] 🇺🇸 普通节点实为真家宽': { ...hiddenRes, nodeName: '[OrdinaryPool] 🇺🇸 普通节点实为真家宽' },
    '[OrdinaryPool] 🇺🇸 高倍率真家宽 10x': { ...hiddenRes, nodeName: '[OrdinaryPool] 🇺🇸 高倍率真家宽 10x' },
    '[OrdinaryPool] 🇺🇸 普通机房节点': { nodeName: '[OrdinaryPool] 🇺🇸 普通机房节点', score: 62, tier: 'T2', residentialVerdict: 'datacenter', isResidentialVerified: false, isFakeResidential: false, isBlockedCountry: false },
  };
  const out = buildAggregatedClashYaml(mixedInputs, {
    excludeHighRateNodes: true,
    _nodePurityMap: mockPurityMap,
    purityRouting: { enabled: true, autoSyncVerifiedResidential: true, categories: { ai: 'T1' } },
  });
  const parsed = parseYamlStructure(out.yaml);
  const resMembers = parsed.groupMembers.get('🏠 家庭宽带专享')?.members || [];
  const t1Members = parsed.groupMembers.get('T1-极净防风控池')?.members || [];
  assert.ok(resMembers.includes('[ResPool] 🇺🇸 美国真家宽 01'), 'Verified real residential in ResPool must stay in residential group');
  assert.ok(resMembers.includes('[OrdinaryPool] 🇺🇸 普通节点实为真家宽'), '1x hidden verified residential from OrdinaryPool must be harvested into residential group');
  assert.ok(!resMembers.includes('[ResPool] 🇺🇸 美国伪家宽 02'), 'Fake residential must be kicked out of residential group');
  assert.ok(!resMembers.includes('[OrdinaryPool] 🇺🇸 高倍率真家宽 10x'), '10x high-rate verified residential must NOT be auto-harvested when excludeHighRateNodes is on');
  assert.ok(!resMembers.includes('[OrdinaryPool] 🇺🇸 普通机房节点'), 'Ordinary datacenter sibling must NOT leak into residential group');
  assert.ok(!t1Members.includes('[ResPool] 🇺🇸 美国伪家宽 02'), 'Fake residential must NEVER enter T1 group');
});

// 25) T1 纯净度池严格遵守 AI 专属机场白名单（防泄露到未选订阅）+ 流量/周期分级与智能策略梳理校验
test('25. T1 纯净度池 AI 机场白名单隔离 + evaluateCostTier 超大/小流量/超长期分级 + 智能策略梳理校验', () => {
  // 1) T1 AI 机场范围锁死：未开 cross-subscription harvesting 时，T1 与其 fallback 绝不漏入未选中的其他订阅
  const scopeInputs = [
    {
      name: 'ResPool',
      priority: 1,
      roles: ['residential_ai_only'],
      yamlContent: 'proxies:\n  - { name: "🇯🇵 日本家宽 01", type: ss, server: 1.1.1.1, port: 443, cipher: aes-128-gcm, password: p }',
    },
    {
      name: 'OtherPool',
      priority: 2,
      roles: ['monthly_main'],
      yamlContent: 'proxies:\n  - { name: "🇹🇼 台湾高速 01", type: ss, server: 2.2.2.1, port: 443, cipher: aes-128-gcm, password: p }',
    },
  ];
  const scopePurityMap = {
    '[ResPool] 🇯🇵 日本家宽 01': { nodeName: '[ResPool] 🇯🇵 日本家宽 01', score: 84, tier: 'T1', residentialVerdict: 'verified_residential', isResidentialVerified: true, isBlockedCountry: false },
    '[OtherPool] 🇹🇼 台湾高速 01': { nodeName: '[OtherPool] 🇹🇼 台湾高速 01', score: 92, tier: 'T1', residentialVerdict: 'verified_residential', isResidentialVerified: true, isBlockedCountry: false },
  };
  const scopedOut = buildAggregatedClashYaml(scopeInputs, {
    aiPreferredAirports: ['ResPool'],
    _nodePurityMap: scopePurityMap,
    purityRouting: { enabled: true, autoSyncVerifiedResidential: false, categories: { ai: 'T1' } },
  });
  const sp = parseYamlStructure(scopedOut.yaml);
  const t1ScopeMembers = sp.groupMembers.get('T1-极净防风控池')?.members || [];
  assert.ok(t1ScopeMembers.includes('[ResPool] 🇯🇵 日本家宽 01'), 'T1 must include chosen AI airport node');
  assert.ok(!t1ScopeMembers.includes('[OtherPool] 🇹🇼 台湾高速 01'), 'T1 must NOT leak into unselected airport when autoSyncVerifiedResidential is false');
  assert.ok(!t1ScopeMembers.includes('T2-洁净解锁池'), 'T1 must NOT fall back to T2 pool containing unselected airports under strict scope');
  assert.ok(t1ScopeMembers.includes('🤖 AI专属解锁 (隔离港澳锁区)'), 'T1 fallback must go to AI master group');

  // 2) evaluateCostTier 分级校验
  assert.equal(evaluateCostTier({ roles: ['monthly_main'], totalGb: 2000, remGb: 1998, daysLeft: null, billingCycle: 'monthly_reset' }), 'mega_abundant');
  assert.equal(evaluateCostTier({ roles: ['monthly_main'], totalGb: 100, remGb: 59, daysLeft: 94 }), 'small_quota');
  assert.equal(evaluateCostTier({ roles: ['monthly_main'], totalGb: 400, remGb: 360, daysLeft: 3271 }), 'strict_protect');

  // 3) buildSmartPoolStrategyAdvisor 诊断校验
  const nowSec = Math.floor(Date.now() / 1000);
  const gb = 1073741824;
  const mockState = {
    airports: [
      {
        id: 'ap_mega',
        name: 'MegaMixed',
        enabled: true,
        priority: 2,
        role: 'ai_vip',
        roles: ['ai_vip'],
        status: { userInfoHeader: `upload=0; download=${2 * gb}; total=${2000 * gb}` },
      },
      {
        id: 'ap_tiny',
        name: 'TinyDC',
        enabled: true,
        priority: 2,
        role: 'bulk_download',
        roles: ['bulk_download'],
        status: { userInfoHeader: `upload=0; download=${41 * gb}; total=${100 * gb}; expire=${nowSec + 94 * 86400}` },
      },
      {
        id: 'ap_long',
        name: 'LongMixed',
        enabled: true,
        priority: 2,
        role: 'monthly_main',
        roles: ['monthly_main'],
        status: { userInfoHeader: `upload=0; download=${40 * gb}; total=${400 * gb}; expire=${nowSec + 3271 * 86400}` },
      },
    ],
    settings: { alerts: { expireWarnDays: 14, lowTrafficPercent: 10 }, routing: { purityRouting: { autoSyncVerifiedResidential: false } } },
    nodePurityMap: {
      '[MegaMixed] r1': { nodeName: '[MegaMixed] r1', score: 92, tier: 'T1', residentialVerdict: 'verified_residential', isResidentialVerified: true },
      '[MegaMixed] r2': { nodeName: '[MegaMixed] r2', score: 90, tier: 'T1', residentialVerdict: 'verified_residential', isResidentialVerified: true },
      '[MegaMixed] r3': { nodeName: '[MegaMixed] r3', score: 88, tier: 'T1', residentialVerdict: 'verified_residential', isResidentialVerified: true },
      '[MegaMixed] r4': { nodeName: '[MegaMixed] r4', score: 85, tier: 'T1', residentialVerdict: 'verified_residential', isResidentialVerified: true },
      '[LongMixed] f1': { nodeName: '[LongMixed] f1', score: 62, tier: 'T2', residentialVerdict: 'fake_residential', isFakeResidential: true },
      '[LongMixed] f2': { nodeName: '[LongMixed] f2', score: 60, tier: 'T2', residentialVerdict: 'fake_residential', isFakeResidential: true },
    },
  };
  const adv = buildSmartPoolStrategyAdvisor(mockState);
  assert.equal(adv.ok, true);
  assert.equal(adv.recommendAutoSyncVerifiedRes, true);
  const megaItem = adv.items.find((x) => x.id === 'ap_mega');
  assert.equal(megaItem.needsCycleConfirm, true);
  assert.deepEqual(megaItem.recommendedRoles, ['monthly_main', 'bulk_download']);
  const tinyItem = adv.items.find((x) => x.id === 'ap_tiny');
  assert.ok(tinyItem.warnings.length > 0, 'Tiny airport set to bulk_download must emit warning');
  assert.deepEqual(tinyItem.recommendedRoles, ['monthly_main']);
  assert.equal(tinyItem.recommendedPriority, 3);
  const longItem = adv.items.find((x) => x.id === 'ap_long');
  assert.deepEqual(longItem.recommendedRoles, ['backup_never_expire']);
  assert.ok(longItem.warnings.some((w) => w.includes('长期')) && longItem.warnings.some((w) => w.includes('伪家宽')), 'Ultra-long mixed airport with fake res must emit both warnings');
});

test('26. YouTube 自动容灾排除费用保护、多角色 AI 家宽和被拦截的固定节点', () => {
  const bad = '[MainPool] 🇭🇰 香港高速 01';
  const inputs = [
    { ...MOCK_INPUTS[0], costProtect: true },
    MOCK_INPUTS[1],
    { ...MOCK_INPUTS[0], name: 'Mixed', effectiveRole: 'monthly_main', effectiveRoles: ['monthly_main', 'residential_ai_only'] },
  ];
  const group = (target) => parseYamlStructure(buildAggregatedClashYaml(inputs, {
    generalPrimary: { youtubeTarget: target }, ytAntiVpnBadNodes: [bad],
  }).yaml).groupMembers.get('▶️ YouTube自动容灾').members;
  for (const target of ['AUTO', 'NODE:' + bad, 'AP:MainPool']) {
    const members = group(target);
    assert.ok(members.length && members.every(n => n.startsWith('[MainPool] ') && n !== bad), target);
  }
});

test('27. YouTube 无合规自动出口时保留手动选择，禁止回退至受保护机场', () => {
  const parsed = parseYamlStructure(buildAggregatedClashYaml([{ ...MOCK_INPUTS[1], costProtect: true }], {}).yaml);
  assert.deepEqual(parsed.groupMembers.get('▶️ YouTube自动容灾').members, ['REJECT']);
  assert.ok(parsed.groupMembers.get('▶️ YouTube防拦截专线').members.includes('[MainPool] 🇺🇸 美国普通 01'));
});

test('28. 混装机场视频优先普通节点，已验家宽保留为后备', () => {
  const home = '[MainPool] 🇺🇸 美国普通 01';
  const parsed = parseYamlStructure(buildAggregatedClashYaml([MOCK_INPUTS[1]], {
    _nodePurityMap: { [home]: { score: 100, isResidentialVerified: true } },
  }).yaml);
  const members = parsed.groupMembers.get('▶️ YouTube自动容灾').members;
  assert.ok(members.indexOf(home) > 0);
});

test('29. 分类、检测时效和黑名单单独判断', () => {
  assert.equal(lineKind({isFakeResidential:true,isResidentialVerified:true}),'疑似伪家宽');
  assert.equal(freshAt('2025-01-01T00:00Z',24,Date.parse('2025-01-02T00:00Z')),false);
  const map={a:{score:99,isFakeResidential:true}, b:{score:81}, c:{score:63}, d:{score:15}};
  assert.deepEqual(preferMeasured(Object.keys(map),map,new Set(['b']),60),['c']);
});

test('30. AI 服务选路独立，Gemini 进程优先于共享下载域名，T2 优先已验机房', () => {
  const jp='[MainPool] 🇯🇵 日本普通 01', us='[MainPool] 🇺🇸 美国普通 01', uk='[MainPool] 🇬🇧 英国 01';
  const at=new Date().toISOString();
  const cfg={purityRouting:{enabled:true,categories:{ai:'T1',netflix:'T2'}},download:{enabled:true},
    _nodePurityMap:{[jp]:{score:90,isResidentialVerified:true},[us]:{score:85,isResidentialVerified:true},[uk]:{score:65,residentialVerdict:'datacenter'}},
    _serviceChecks:{[jp]:{at,chatgptOk:300,geminiOk:0},[us]:{at,chatgptOk:0,geminiOk:123}}};
  const {yaml}=buildAggregatedClashYaml([MOCK_INPUTS[1]],cfg);
  const parsed=parseYamlStructure(yaml);
  assert.deepEqual(parsed.groupMembers.get('AI · ChatGPT').members,[jp]);
  assert.deepEqual(parsed.groupMembers.get('AI · Gemini').members,[us]);
  assert.equal(matchDomainAgainstRules(parsed.rules,'gemini.google.com'),'AI · Gemini');
  assert.ok(yaml.includes('PROCESS-NAME,Gemini.exe,AI · Gemini'));
  assert.ok(yaml.indexOf('PROCESS-NAME,Gemini.exe') < yaml.indexOf('RULE-SET,am_download,'));
  assert.equal(parsed.groupMembers.get('T2-洁净解锁池').members[0],uk);
  assert.ok(!parsed.groupMembers.get('T2-洁净解锁池').members.includes(jp));
  const groups=Object.fromEntries([...parsed.groupMembers].map(([key,entry])=>[key,{all:entry.members}]));
  assert.deepEqual(groupDrift(yaml,groups),[]);
  groups['AI · Gemini'].all=[jp];
  assert.deepEqual(groupDrift(yaml,groups),['AI · Gemini']);
});

test('31. 日志遮盖地址和令牌，连接统计不包含域名或进程路径', () => {
  assert.ok(!redactLog('https://dummy.test/secret?x=1 token=private').includes('private'));
  assert.ok(!redactLog('https://dummy.test/private').includes('private'));
  const c={chains:['node','group'],metadata:{process:'app.exe',host:'private',processPath:'private'},upload:6,download:8};
  const rows=routeRows([c,c],{},{});assert.equal(rows[0].bytes,28);assert.equal(rows[0].count,2);
  assert.ok(!JSON.stringify(rows).includes('private'));
});

test('32. 日常和美区视频自动测速有普通线路时不选家宽', () => {
  const home='[MainPool] 🇺🇸 美国普通 01';
  const ap={...MOCK_INPUTS[1],yamlContent:buildMockAirportYaml([{name:'🇺🇸 美国普通 01',net:2},{name:'🇺🇸 美国普通 02',net:2}])};
  const parsed=parseYamlStructure(buildAggregatedClashYaml([ap],{_nodePurityMap:{[home]:{isResidentialVerified:true,score:98}}}).yaml);
  for (const group of ['⚡ 日常极速优选 (含港澳全节点)','🇺🇸 美区电视/流媒体','🎬 视频流媒体大带宽']) {
    const names=parsed.groupMembers.get(group).members;
    assert.ok(names.includes('[MainPool] 🇺🇸 美国普通 02') && !names.includes(home),group);
  }
});

test('33. 重排不告警，唯一匹配识别改名和倍率，替换线路清除旧记录', () => {
  const mk=(name,port)=>({name,rawName:name,yamlBlock:'  - name: "'+name+'"\n    port: '+port});
  const a=mk('JP 1x',443),b=mk('SG',8443);
  assert.deepEqual(compareNodes([a,b],[b,a]),[]);
  const events=compareNodes([a,b,mk('old',123)],[mk('JP 2x',443),mk('SG',444),mk('US',888)]);
  assert.deepEqual(events.map(e=>e.kind).sort(),['参数变化','新增','倍率或标称速率','移除'].sort());
  assert.equal(rateLabel('JP 2倍 500Mbps'),'2× 500M');
  assert.equal(compareNodes([a],[mk('Tokyo 1x',443)])[0].kind,'改名');
  const state={nodePurityMap:{SG:{score:90}},serviceChecks:{SG:{}},lastBandwidthAudit:{results:[{name:'SG'}]}};
  clearMeasurements(state,events);
  assert.equal(state.nodePurityMap.SG,undefined);
  assert.equal(state.lastBandwidthAudit.totalCached,0);
  assert.equal(state.serviceChecks.SG,undefined);
});

test('34. 单次波动和不同采样大小不报限速，连续下降提示复测',()=>{
  let prev;
  for(const mbps of [50,55,20]) prev=trend(prev,{mbps,sampleBytes:524288,testedAt:new Date().toISOString()});
  assert.equal(prev.slow,false);
  assert.equal(trend(prev,{...prev,mbps:19}).slow,true);
  assert.equal(trend(prev,{...prev,mbps:19,sampleBytes:3000000}).slow,false);
});

test('35. 跳过证书校验与已知 CN 出口不进入自动 AI 直测',()=>{
  assert.ok(skipsVerification('{"skip-cert-verify":true}'));
  assert.ok(!skipsVerification('skip-cert-verify: false'));
  const yamlContent='proxies:\n  - { name: "JP normal", type: trojan, server: example.org, port: 443, password: demo }\n  - { name: "JP unsafe", type: trojan, server: example.org, port: 445, password: demo, skip-cert-verify: true }\n  - { name: "US CN", type: trojan, server: example.org, port: 446, password: demo }';
  const a=buildAggregatedClashYaml([{name:'Test',yamlContent}],{_nodePurityMap:{'[Test] US CN':{country:'CN'}}});
  assert.deepEqual(parseYamlStructure(a.yaml).groupMembers.get('⚡ AI洁净极速直测').members,['[Test] JP normal']);
});

test('36. 单机场复测不会删除其他机场的历史检测',()=>{
  const rec={checkedAt:new Date().toISOString()};
  const entries={'[A] old':rec,'[A] current':rec,'[B] offline':rec};
  prunePurityHistory(entries,['[A] current'],'[A] ');
  assert.deepEqual(Object.keys(entries),['[A] current','[B] offline']);
  prunePurityHistory(entries,['[A] current']);
  assert.deepEqual(Object.keys(entries),['[A] current']);
});

test('37. 下载不允许跳过证书校验，全不合格时拒绝',()=>{
  const members=content=>parseYamlStructure(buildAggregatedClashYaml([{name:'Test',yamlContent:'proxies:\n'+content}],{}).yaml).groupMembers.get('⬇️ 大文件下载专用').members;
  const bad='  - { name: "JP unsafe", type: trojan, server: example.org, port: 445, password: demo, skip-cert-verify: true }';
  assert.deepEqual(members(bad+'\n  - { name: "JP normal", type: trojan, server: example.org, port: 443, password: demo }'),['[Test] JP normal']);
  assert.deepEqual(members(bad),['REJECT']);
});
test('38. 满24小时复测，缺失或异常时间立即复测',()=>{
  const now=Date.now();
  for(const h of [-1,23,24,25]) assert.equal(purityDue({checkedAt:new Date(now-h*3600000).toISOString()},24,now),h!==23);
  assert.ok(purityDue({}));
});

test('39. 日常与视频避开回国线路，YouTube 优先完整带宽样本',()=>{
  const yamlContent='proxies:\n'+['美国回国线路','美国三网极速','日本普通'].map((name,i)=>'  - { name: "' + name + '", type: trojan, server: example.org, port: '+(443+i)+', password: demo }').join('\n');
  const config={_bandwidthMap:{'[Test] 日本普通':{mbps:50,delayMs:90,sampleBytes:3000000}}};
  const groups=parseYamlStructure(buildAggregatedClashYaml([{name:'Test',yamlContent}],config).yaml).groupMembers;
  for(const group of ['⚡ 日常极速优选 (含港澳全节点)','🎬 视频流媒体大带宽','▶️ YouTube自动容灾']){
    assert.ok(!groups.get(group).members.some(n=>n.includes('回国')));
  }
  assert.equal(groups.get('▶️ YouTube自动容灾').members[0],'[Test] 日本普通');
});

import {refreshAirportReport,dailyRaceTarget,dailySlow} from '../server.mjs';
test('40. 体检只统计本次聚合中加载的真实节点',()=>{
  const state={lastAggregation:{nodesByAirport:[{name:'Demo',nodes:['[Demo] Japan','[Demo] SG']}]}};
  const gap=computePuritySyncGapFromProxies(state,{'[Demo] Japan':{type:'Trojan'},extra:{type:'Trojan'},drop:{type:'RejectDrop'},pass:{type:'PassRule'}});
  assert.deepEqual([gap.loadedTotal,gap.aggregatedTotal,gap.unloadedNewCount],[1,2,1]);
});
test('41. 机场名不随流量变化，分组引用保持一致',()=>{
  const groups=quotaBadge=>[...parseYamlStructure(buildAggregatedClashYaml([{...MOCK_INPUTS[1],quotaBadge}],{}).yaml).groupMembers.keys()];
  assert.deepEqual(groups('剩396.93GB'),groups('剩396.92GB'));
});
test('42. 单机场重试修正状态，保留其他机场及原全量同步时间',()=>{
  const row={id:'a',ok:false,error:'TLS',usedCachedFallback:true};
  const state={lastPoolSyncReport:{syncedAt:'old',items:[row,{id:'b',ok:false}]},lastAggregation:{nodesByAirport:[{name:'A',nodes:['JP']}]}};
  refreshAirportReport(state,{id:'a',name:'A',status:{ok:true}});
  assert.deepEqual([row.ok,row.error,row.usedCachedFallback,row.totalNodes,state.lastPoolSyncReport.syncedAt,state.lastPoolSyncReport.items[1].ok],[true,'',false,1,'old',false]);
  refreshAirportReport(state,{id:'a',name:'A',status:{ok:false,error:'timeout'}},true);
  assert.equal(row.error,'timeout');assert.equal(row.usedCachedFallback,true);
});
test('43. 仅对日常自动测速组加速复测，保留手选和AI分流',()=>{
  const main='🚀 日常上网主选',fast='⚡ 日常极速优选 (含港澳全节点)';
  const cfg={[main]:{now:fast},[fast]:{type:'URLTest'}};
  assert.equal(dailyRaceTarget(cfg),fast);
  cfg[main].now='AI · Claude';assert.equal(dailyRaceTarget(cfg),'');
  assert.deepEqual([null,0,85,300,301].map(v=>dailySlow(v,1200)),[true,true,false,false,true]);
  assert.equal(dailySlow(180,150),true);
});

import {lookupAddress,publicAddress} from '../lib/ip-lookup.mjs';
test('44. IP 反查拒绝本地、保留、文档地址和网址',()=>{
  for (const ip of ['localhost','http://example.com','1.1.1.1:80','::1','127.0.0.1','169.254.169.254','192.168.0.1','172.16.1.1','100.64.0.1','10.0.0.1','198.18.1.2','203.0.113.5','224.0.0.1']) assert.equal(publicAddress(ip),'');
  assert.equal(publicAddress(' 1.1.1.1 '),'1.1.1.1');
});
const mockLookup=async(type,asn=123)=>lookupAddress('1.1.1.1',async url=>{
  if(url.includes('ipwho.is')) return {ok:true,json:async()=>({ip:'1.1.1.1',success:true,connection:{type:'isp',asn:123}})};
  if(url.includes('proxycheck.io')&&type) return {ok:true,json:async()=>({'1.1.1.1':{type,asn,proxy:'no'}})};
  throw Error('offline');
});
const lookupSamples=await Promise.all([mockLookup(),mockLookup('Business'),mockLookup('Business',456)]);
test('45. IP 反查容忍部分失败，区分运营商、商业网络和归属冲突',()=>{
  assert.match(lookupSamples[0].verdict,/运营商网络，家宽未证实/);
  assert.match(lookupSamples[1].verdict,/商业网络倾向/);
  assert.match(lookupSamples[2].verdict,/有冲突/);
});

if (process.exitCode) {
  console.error('\n❌ 回归测试未通过，禁止部署/推送！');
} else {
  console.log(`\n🎉 全部 ${passed} 项自动化回归测试通过！`);
}
