import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const DEFAULT_REPO = 'daguov6-beep/AirportManager';

const ALLOWED_HOTFIX_PATH_RE =
  /^(?:package\.json|server\.mjs|lib\/[a-zA-Z0-9._-]+\.mjs|public\/[a-zA-Z0-9._/-]+\.(?:html|css|js|svg|json)|rules\/[a-zA-Z0-9._-]+\.(?:yaml|json))$/;

export function parseHotfixVersion(verStr = '') {
  const s = String(verStr || '').trim().replace(/^v/i, '');
  const [corePart, hotPart] = s.split('+');
  const core = (corePart || '0.0.0').split('.').map((n) => Number.parseInt(n, 10) || 0);
  while (core.length < 3) core.push(0);
  let hotNum = 0;
  if (hotPart) {
    const m = hotPart.match(/hot(\d+)/i) || hotPart.match(/(\d+)/);
    if (m) hotNum = Number.parseInt(m[1], 10) || 0;
  }
  return { major: core[0], minor: core[1], patch: core[2], hot: hotNum, raw: s };
}

export function compareHotfixVersion(a, b) {
  const pa = parseHotfixVersion(a);
  const pb = parseHotfixVersion(b);
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (pa.hot !== pb.hot) return pa.hot > pb.hot ? 1 : -1;
  return 0;
}

export function isAllowedHotfixFilePath(relPath) {
  const clean = String(relPath || '').replace(/\\/g, '/').trim();
  if (!clean || clean.includes('..') || clean.startsWith('/')) return false;
  if (clean === 'rules/hotfix-manifest.json') return false;
  return ALLOWED_HOTFIX_PATH_RE.test(clean);
}

export function getActiveHotfixState(dataDir) {
  const ptrPath = path.join(dataDir, 'hotfix-active.json');
  try {
    if (!fs.existsSync(ptrPath)) return null;
    const raw = JSON.parse(fs.readFileSync(ptrPath, 'utf8'));
    if (!raw || typeof raw !== 'object' || !raw.hotfixId || !raw.dir) return null;
    if (!fs.existsSync(path.join(raw.dir, 'server.mjs'))) return null;
    return raw;
  } catch {
    return null;
  }
}

export function resolveRuntimeAssetDirs({ appDir, dataDir, appVersion }) {
  const active = getActiveHotfixState(dataDir);
  if (active && active.dir && compareHotfixVersion(active.hotfixId, appVersion) >= 0) {
    const pub = path.join(active.dir, 'public');
    const rul = path.join(active.dir, 'rules');
    return {
      activeHotfix: active,
      publicDir: fs.existsSync(path.join(pub, 'index.html')) ? pub : path.join(appDir, 'public'),
      rulesDir: fs.existsSync(rul) ? rul : path.join(appDir, 'rules'),
      effectiveVersion: active.hotfixId,
    };
  }
  return {
    activeHotfix: null,
    publicDir: path.join(appDir, 'public'),
    rulesDir: path.join(appDir, 'rules'),
    effectiveVersion: appVersion,
  };
}

async function fetchJsonWithFallback(urls, timeoutMs = 4500) {
  let lastErr = '';
  for (const u of urls) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), timeoutMs);
      const resp = await fetch(u, { signal: ac.signal, cache: 'no-store' });
      clearTimeout(t);
      if (resp.ok) {
        return await resp.json();
      }
      lastErr = `HTTP ${resp.status}`;
    } catch (e) {
      lastErr = e.message || 'fetch failed';
    }
  }
  throw new Error(lastErr || 'manifest unreachable');
}

async function fetchBufferWithFallback(urls, timeoutMs = 12000) {
  let lastErr = '';
  for (const u of urls) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), timeoutMs);
      const resp = await fetch(u, { signal: ac.signal, cache: 'no-store' });
      clearTimeout(t);
      if (resp.ok) {
        const ab = await resp.arrayBuffer();
        return Buffer.from(ab);
      }
      lastErr = `HTTP ${resp.status}`;
    } catch (e) {
      lastErr = e.message || 'download failed';
    }
  }
  throw new Error(lastErr || 'download failed');
}

function copyTreeSafe(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeSafe(s, d);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

// A downloaded rewrite can leave yesterday's lib/work-gateway.mjs in the
// seeded staging tree. Check the wiring, not the package version or file alone.
function gatewayVersion(dir) {
  const file = path.join(dir, 'server.mjs');
  if (!fs.existsSync(file)) return 0;
  const src = fs.readFileSync(file, 'utf8')
    .replace(/\x60(?:\\[\s\S]|[^\x60\\])*\x60/g, ' ')
    .replace(/\/\*[\s\S]*?\*\/|^[ \t]*\/\/.*$/gm, ' ');
  const imported = src.match(/^\s*import\s+\*\s+as\s+(\w+)\s+from\s+['"]\.\/lib\/work-gateway\.mjs['"]/m)?.[1];
  const gate = src.match(/^\s*(?:const|let)\s+runtimeGate\s*=\s*(\w+)\.createGate\s*\(/m)?.[1];
  const profile = src.match(/^\s*(?:return\s+|(?:const\s+|let\s+)?\w+\s*=\s*)(\w+)\.guardedProfile\s*\(/m)?.[1];
  if (!imported || imported !== gate || imported !== profile ||
      !/^\s*(?:if\s*\(\s*!\w+\s*\)\s*)?\w+\.on\s*\(\s*['"]connect['"]\s*,\s*runtimeGate\.accept\s*\)/m.test(src)) return 0;
  const v = Number(src.match(/^\s*\w+\.gatewayVersion\s*=\s*(\d+)\s*(?:;|$)/m)?.[1]);
  return Number.isSafeInteger(v) && v > 0 ? v : 0;
}

function gatewayUiVersion(publicDir) {
  const file = path.join(publicDir, 'index.html');
  if (!fs.existsSync(file)) return 0;
  const html = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const tags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(m => /\sid\s*=\s*['"]work-lines-ui['"]/i.test(m[1]));
  if (tags.length !== 1 || !tags[0][2].trim()) return 0;
  const v = Number(tags[0][1].match(/\sdata-work-gateway\s*=\s*['"](\d+)['"]/i)?.[1]);
  return Number.isSafeInteger(v) && v > 0 ? v : 0;
}

// Link ESM in a separate Node process. Never evaluate a candidate module or
// import its top-level code into the running app. This also checks transitive
// imports and missing named exports which node --check alone cannot detect.
async function linkWorkBundle(version) {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const { isBuiltin } = require('node:module');
  const root = fs.realpathSync(process.cwd());
  const modules = new Map();
  async function link(spec, parent) {
    if (spec.startsWith('node:') && isBuiltin(spec)) {
      if (!modules.has(spec)) modules.set(spec, new vm.SyntheticModule(Object.keys(await import(spec)), () => {}));
      return modules.get(spec);
    }
    if (!spec.startsWith('./') && !spec.startsWith('../')) throw Error('Not a local import');
    const file = fs.realpathSync(path.resolve(parent ? path.dirname(parent.identifier) : root, spec));
    if (!file.startsWith(root + path.sep) || !file.endsWith('.mjs')) throw Error('Not a local module');
    if (!modules.has(file)) modules.set(file, new vm.SourceTextModule(fs.readFileSync(file, 'utf8'), { identifier: file }));
    return modules.get(file);
  }
  const server = await link('./server.mjs');
  await server.link(link);
  for (const [file, names] of [
    ['work-gateway', ['guardedProfile', 'createGate', 'verifyChannel', 'makeChannel', ...(version>=2?['allowedDestination']:[])]],
    ['work-lines', ['workCatalog', 'reviewWork', 'authorize', 'profileFor']],
    ['purity', ['collectExitEvidence']],
  ]) {
    const mod = modules.get(path.join(root, 'lib', file + '.mjs'));
    if (!mod || !names.every(name => Object.getOwnPropertyNames(mod.namespace).includes(name))) throw Error('Missing work dependency');
  }
}

function unsafeWorkUpdate(dir, floor) {
  if (!floor.server) return '';
  try {
    const server = gatewayVersion(dir);
    if (server < floor.server) return '目标后台缺少兼容的工作线路网关，旧配置可能失去拦截能力';
    const ui = gatewayUiVersion(path.join(dir, 'public'));
    if (ui < floor.ui || ui > server || server>=2&&ui<2) return '目标界面与工作线路网关不兼容';
    execFileSync(process.execPath, [
      '--experimental-vm-modules', '--input-type=commonjs', '-e',
      '(' + linkWorkBundle.toString() + ')('+server+').catch(() => { process.exitCode = 1 })',
    ], { cwd: dir, stdio: 'ignore', timeout: 10000, windowsHide: true });
  } catch {
    return '工作线路依赖缺失，或无法完成离线兼容性检查';
  }
  return '';
}

function validateStagingBundle(stagingDir) {
  const srv = path.join(stagingDir, 'server.mjs');
  if (!fs.existsSync(srv)) throw new Error('热更包缺少入口文件 server.mjs');
  execFileSync(process.execPath, ['--check', srv], { stdio: 'pipe', timeout: 10000, windowsHide: true });

  const libDir = path.join(stagingDir, 'lib');
  if (fs.existsSync(libDir)) {
    for (const f of fs.readdirSync(libDir)) {
      if (f.endsWith('.mjs')) {
        execFileSync(process.execPath, ['--check', path.join(libDir, f)], { stdio: 'pipe', timeout: 10000, windowsHide: true });
      }
    }
  }

  const idxPath = path.join(stagingDir, 'public', 'index.html');
  if (fs.existsSync(idxPath)) {
    const html = fs.readFileSync(idxPath, 'utf8');
    let checked = 0;
    for (const m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
      if (!m[1].trim()) continue;
      // Validate JS syntax without executing
      new Function(m[1]);
      checked += 1;
    }
    if (checked === 0) throw new Error('public/index.html 缺少有效脚本块');
  }
}

function buildWatchdogScriptSource() {
  return `import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';

const cfgPath = process.argv[2];
if (!cfgPath || !fs.existsSync(cfgPath)) process.exit(1);
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function probeHealth(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: 1200 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function waitPortFree(port, maxMs = 7000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const alive = await probeHealth(port);
    if (!alive) return true;
    await sleep(250);
  }
  return false;
}

function spawnServer(serverPath, cwd, envExtra) {
  const child = spawn(process.execPath, [serverPath], {
    cwd,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, ...envExtra },
  });
  child.unref();
  return child;
}

async function main() {
  await waitPortFree(cfg.port, 7500);
  await sleep(300);

  let exitedEarly = false;
  const child = spawnServer(cfg.nextServerPath, cfg.nextDir, {
    PORT: String(cfg.port),
    AIRPORT_MANAGER_DATA_DIR: cfg.dataDir,
    AIRPORT_MANAGER_BASE_DIR: cfg.baseAppDir,
    AIRPORT_MANAGER_HOTFIX_ID: cfg.nextHotfixId || '',
  });
  child.on('exit', () => { exitedEarly = true; });

  let healthy = false;
  for (let i = 0; i < 28; i++) {
    await sleep(350);
    if (exitedEarly) break;
    if (await probeHealth(cfg.port)) {
      healthy = true;
      break;
    }
  }

  if (healthy) {
    // Prune older hot-releases keeping latest 2
    try {
      const relRoot = path.join(cfg.dataDir, 'hot-releases');
      if (fs.existsSync(relRoot)) {
        const keep = new Set([path.basename(cfg.nextDir), cfg.prevDir ? path.basename(cfg.prevDir) : ''].filter(Boolean));
        const dirs = fs.readdirSync(relRoot, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => ({ name: d.name, mtime: fs.statSync(path.join(relRoot, d.name)).mtimeMs }))
          .sort((a, b) => b.mtime - a.mtime);
        for (const d of dirs.slice(2)) {
          if (!keep.has(d.name)) {
            fs.rmSync(path.join(relRoot, d.name), { recursive: true, force: true });
          }
        }
      }
    } catch {}
    try { fs.unlinkSync(cfgPath); } catch {}
    process.exit(0);
  }

  // Health check failed -> automatic rollback!
  try { process.kill(child.pid); } catch {}
  await sleep(400);
  const ptrPath = path.join(cfg.dataDir, 'hotfix-active.json');
  try {
    if (cfg.previousPointer) {
      fs.writeFileSync(ptrPath, JSON.stringify(cfg.previousPointer, null, 2), 'utf8');
    } else if (fs.existsSync(ptrPath)) {
      fs.unlinkSync(ptrPath);
    }
  } catch {}

  const fallbackServer = cfg.fallbackServerPath || path.join(cfg.baseAppDir, 'server.mjs');
  const fallbackDir = path.dirname(fallbackServer);
  spawnServer(fallbackServer, fallbackDir, {
    PORT: String(cfg.port),
    AIRPORT_MANAGER_DATA_DIR: cfg.dataDir,
    AIRPORT_MANAGER_BASE_DIR: cfg.baseAppDir,
    AIRPORT_MANAGER_HOTFIX_ID: cfg.previousPointer?.hotfixId || '',
  });
  try { fs.unlinkSync(cfgPath); } catch {}
  process.exit(1);
}

main().catch(() => process.exit(1));
`;
}

export function createHotfixManager({
  repo = DEFAULT_REPO,
  appDir,
  baseAppDir,
  dataDir,
  appVersion,
  port,
  getBusyReason = () => '',
  hasWorkPlans = () => fs.existsSync(path.join(dataDir, 'work-lines.v1.enc.json')),
  onRestartRequested = () => {},
  pushLog = () => {},
}) {
  let cachedStatus = {
    effectiveVersion: appVersion,
    baseVersion: appVersion,
    activeHotfixId: '',
    hasHotfix: false,
    latestHotfixId: '',
    manifest: null,
    checkedAt: '',
    error: '',
    applying: false,
  };
  let checkPromise = null;
  let applyLock = false;

  const initDirs = resolveRuntimeAssetDirs({ appDir, dataDir, appVersion });
  const floor = { server: gatewayVersion(appDir), ui: 1 };
  if (floor.server) floor.ui = gatewayUiVersion(initDirs.publicDir) || 1;
  cachedStatus.effectiveVersion = initDirs.effectiveVersion;
  cachedStatus.activeHotfixId = initDirs.activeHotfix?.hotfixId || '';

  function blockDowngrade(action, reason) {
    const error = '已停止' + action + '。' + reason + '。已保留当前版本和授权设置。';
    cachedStatus.error = error;
    pushLog('[工作线路] ' + error);
    return { ok: false, error };
  }

  function getEffectiveVersion() {
    const active = getActiveHotfixState(dataDir);
    if (active && compareHotfixVersion(active.hotfixId, appVersion) >= 0) {
      return active.hotfixId;
    }
    return appVersion;
  }

  async function checkHotfix({ force = false, silent = true } = {}) {
    if (!force && cachedStatus.checkedAt && !cachedStatus.error) {
      const ageMs = Date.now() - Date.parse(cachedStatus.checkedAt);
      if (ageMs < 2 * 60 * 1000) return cachedStatus;
    }
    if (checkPromise) return checkPromise;

    checkPromise = (async () => {
      const ts = Date.now();
      const urls = [
        `https://raw.githubusercontent.com/${repo}/main/rules/hotfix-manifest.json?t=${ts}`,
        `https://fastly.jsdelivr.net/gh/${repo}@main/rules/hotfix-manifest.json?t=${ts}`,
      ];
      const active = getActiveHotfixState(dataDir);
      const effVer = getEffectiveVersion();
      try {
        const manifest = await fetchJsonWithFallback(urls, 4500);
        if (!manifest || !manifest.hotfixId || !Array.isArray(manifest.files)) {
          cachedStatus = {
            ...cachedStatus,
            effectiveVersion: effVer,
            baseVersion: appVersion,
            activeHotfixId: active?.hotfixId || '',
            hasHotfix: false,
            latestHotfixId: '',
            manifest: null,
            checkedAt: new Date().toISOString(),
            error: '',
          };
          return cachedStatus;
        }
        const minOk = !manifest.minAppVersion || compareHotfixVersion(appVersion, manifest.minAppVersion) >= 0;
        const isNewer = compareHotfixVersion(manifest.hotfixId, effVer) > 0;
        const hasHotfix = Boolean(minOk && isNewer && manifest.files.length > 0 && /^[0-9a-f]{40}$/i.test(String(manifest.commitSha || '')));

        cachedStatus = {
          ...cachedStatus,
          effectiveVersion: effVer,
          baseVersion: appVersion,
          activeHotfixId: active?.hotfixId || '',
          hasHotfix,
          latestHotfixId: manifest.hotfixId,
          manifest: {
            hotfixId: manifest.hotfixId,
            baseVersion: manifest.baseVersion || '',
            minAppVersion: manifest.minAppVersion || '',
            commitSha: manifest.commitSha || '',
            publishedAt: manifest.publishedAt || '',
            title: manifest.title || `热更新 ${manifest.hotfixId}`,
            benefits: Array.isArray(manifest.benefits) ? manifest.benefits : [],
            requiresRestart: manifest.requiresRestart !== false,
            fileCount: manifest.files.length,
            files: manifest.files,
          },
          checkedAt: new Date().toISOString(),
          error: '',
        };
        if (hasHotfix && !silent) {
          pushLog(`⚡ 发现免安装热更新 ${manifest.hotfixId}：${manifest.title || '新功能与体验升级'}`);
        }
      } catch (err) {
        cachedStatus = {
          ...cachedStatus,
          effectiveVersion: effVer,
          baseVersion: appVersion,
          activeHotfixId: active?.hotfixId || '',
          checkedAt: new Date().toISOString(),
          error: err.message || 'check failed',
        };
      } finally {
        checkPromise = null;
      }
      return cachedStatus;
    })();
    return checkPromise;
  }

  async function applyHotfix({ force = false } = {}) {
    if (applyLock) {
      return { ok: false, error: '热更新正在进行中，请稍候...' };
    }
    const busy = getBusyReason();
    if (busy && !force) {
      return { ok: false, busy: true, error: `当前正在执行「${busy}」，为防止中断任务，请稍后再点热更新。` };
    }
    applyLock = true;
    cachedStatus.applying = true;
    try {
      const status = await checkHotfix({ force: true, silent: true });
      if (!status.hasHotfix || !status.manifest) {
        return { ok: true, alreadyLatest: true, effectiveVersion: status.effectiveVersion };
      }
      const m = status.manifest;
      if (!/^[0-9a-f]{40}$/i.test(String(m.commitSha || ''))) {
        throw new Error('热更清单缺少合法的 40 位 Git Commit SHA，出于安全原因拒绝执行');
      }
      for (const f of m.files) {
        if (!isAllowedHotfixFilePath(f.path)) {
          throw new Error(`安全拦截：不允许热更新路径「${f.path}」`);
        }
        if (!/^[0-9a-f]{64}$/i.test(String(f.sha256 || ''))) {
          throw new Error(`安全拦截：文件「${f.path}」缺少合法 SHA-256 校验值`);
        }
      }

      const safeId = String(m.hotfixId).replace(/[^a-zA-Z0-9._-]/g, '_');
      const relRoot = path.join(dataDir, 'hot-releases');
      const stagingDir = path.join(relRoot, `${safeId}.staging-${Date.now()}`);
      const finalDir = path.join(relRoot, safeId);
      fs.mkdirSync(stagingDir, { recursive: true });

      try {
        // 1. Seed baseline non-data files from current running appDir so unchanged modules/rules exist
        for (const baseFile of ['package.json', 'server.mjs']) {
          const s = path.join(appDir, baseFile);
          if (fs.existsSync(s)) fs.copyFileSync(s, path.join(stagingDir, baseFile));
        }
        for (const baseSub of ['lib', 'public', 'rules']) {
          copyTreeSafe(path.join(appDir, baseSub), path.join(stagingDir, baseSub));
        }

        // 2. Download every manifest file using immutable commitSha URL + verify SHA-256
        pushLog(`⚡ 正在下载热更新包 ${m.hotfixId}（共 ${m.files.length} 个文件，逐一 SHA-256 安全校验）...`);
        let touchesBackend = false;
        for (const f of m.files) {
          const urls = [
            `https://fastly.jsdelivr.net/gh/${repo}@${m.commitSha}/${f.path}`,
            `https://raw.githubusercontent.com/${repo}/${m.commitSha}/${f.path}`,
          ];
          const buf = await fetchBufferWithFallback(urls, 15000);
          const actualHash = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
          if (actualHash !== String(f.sha256).toLowerCase()) {
            throw new Error(`文件「${f.path}」SHA-256 校验未通过（期望 ${String(f.sha256).slice(0, 12)}...，实得 ${actualHash.slice(0, 12)}...），已安全中止`);
          }
          const targetPath = path.join(stagingDir, ...f.path.split('/'));
          fs.mkdirSync(path.dirname(targetPath), { recursive: true });
          fs.writeFileSync(targetPath, buf);
          if (f.path === 'server.mjs' || f.path.startsWith('lib/') || f.path === 'package.json') {
            touchesBackend = true;
          }
        }

        // Even force=true cannot skip the work gateway compatibility check.
        const risk = unsafeWorkUpdate(stagingDir, floor);
        if (risk) {
          fs.rmSync(stagingDir, { recursive: true, force: true });
          return blockDowngrade('热更新', risk);
        }
        // 3. Offline syntax preflight (node --check on server.mjs & lib/*.mjs + script check on public/index.html)
        validateStagingBundle(stagingDir);

        // 4. Move staging into immutable final slot
        if (fs.existsSync(finalDir)) {
          fs.rmSync(finalDir, { recursive: true, force: true });
        }
        fs.renameSync(stagingDir, finalDir);
        const prevPointer = getActiveHotfixState(dataDir);
        const nextPointer = {
          hotfixId: m.hotfixId,
          baseVersion: m.baseVersion || appVersion,
          dir: finalDir,
          serverPath: path.join(finalDir, 'server.mjs'),
          publicDir: path.join(finalDir, 'public'),
          rulesDir: path.join(finalDir, 'rules'),
          appliedAt: new Date().toISOString(),
          previous: prevPointer ? {
            hotfixId: prevPointer.hotfixId,
            baseVersion: prevPointer.baseVersion,
            dir: prevPointer.dir,
            serverPath: prevPointer.serverPath,
            publicDir: prevPointer.publicDir,
            rulesDir: prevPointer.rulesDir,
          } : null,
        };
        const ptrPath = path.join(dataDir, 'hotfix-active.json');
        const ptrTmp = `${ptrPath}.tmp`;
        fs.writeFileSync(ptrTmp, JSON.stringify(nextPointer, null, 2), 'utf8');
        fs.renameSync(ptrTmp, ptrPath);

        cachedStatus.effectiveVersion = m.hotfixId;
        cachedStatus.activeHotfixId = m.hotfixId;
        cachedStatus.hasHotfix = false;

        const needRestart = Boolean(touchesBackend || m.requiresRestart);
        if (!needRestart) {
          pushLog(`✅ 纯前端/规则热更新 ${m.hotfixId} 已 0 秒无缝生效（无需重启）！`);
          return {
            ok: true,
            hotfixId: m.hotfixId,
            restarting: false,
            effectiveVersion: m.hotfixId,
            title: m.title,
            benefits: m.benefits,
          };
        }

        // 5. Spawn detached watchdog for graceful ~1.5s restart with 10s /healthz auto-rollback
        const watchdogPath = path.join(dataDir, 'hotfix-watchdog.mjs');
        const watchdogCfgPath = path.join(dataDir, `hotfix-watchdog-${Date.now()}.json`);
        fs.writeFileSync(watchdogPath, buildWatchdogScriptSource(), 'utf8');
        fs.writeFileSync(
          watchdogCfgPath,
          JSON.stringify({
            port,
            dataDir,
            baseAppDir: baseAppDir || appDir,
            nextDir: finalDir,
            nextServerPath: nextPointer.serverPath,
            nextHotfixId: m.hotfixId,
            prevDir: prevPointer?.dir || '',
            previousPointer: nextPointer.previous,
            fallbackServerPath: prevPointer?.serverPath || path.join(baseAppDir || appDir, 'server.mjs'),
          }, null, 2),
          'utf8'
        );

        pushLog(`🚀 热更新 ${m.hotfixId} 全部校验通过，正在平滑热切换（约 1.5 秒，带失败自动回滚保护）...`);
        const wd = spawn(process.execPath, [watchdogPath, watchdogCfgPath], {
          cwd: dataDir,
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        });
        wd.unref();
        setTimeout(() => {
          try { onRestartRequested(); } catch {}
        }, 320);

        return {
          ok: true,
          hotfixId: m.hotfixId,
          restarting: true,
          effectiveVersion: m.hotfixId,
          title: m.title,
          benefits: m.benefits,
        };
      } catch (err) {
        try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
        throw err;
      }
    } finally {
      applyLock = false;
      cachedStatus.applying = false;
    }
  }

  async function rollbackToBase() {
    if (applyLock) return { ok: false, busy: true, error: '热更新进行中，请稍后再回退。' };
    const targetBaseDir = baseAppDir || appDir;
    if (floor.server) {
      let plans = true;
      try { plans = hasWorkPlans() !== false; } catch { /* unreadable approvals stay protected */ }
      if (plans) {
        const risk = unsafeWorkUpdate(targetBaseDir, floor);
        if (risk) return blockDowngrade('回退', '仍有工作授权或授权状态不明。' + risk);
      }
    }
    const ptrPath = path.join(dataDir, 'hotfix-active.json');
    const hadPtr = fs.existsSync(ptrPath);
    if (hadPtr) {
      fs.unlinkSync(ptrPath);
    }
    const baseServer = path.join(targetBaseDir, 'server.mjs');
    const needRestart = path.resolve(appDir) !== path.resolve(targetBaseDir);
    cachedStatus.activeHotfixId = '';
    cachedStatus.effectiveVersion = appVersion;

    if (!needRestart || !fs.existsSync(baseServer)) {
      pushLog('♻️ 已恢复至安装包原版文件，刷新页面即生效。');
      return { ok: true, restarting: false, effectiveVersion: appVersion };
    }

    const watchdogPath = path.join(dataDir, 'hotfix-watchdog.mjs');
    const watchdogCfgPath = path.join(dataDir, `hotfix-rollback-${Date.now()}.json`);
    fs.writeFileSync(watchdogPath, buildWatchdogScriptSource(), 'utf8');
    fs.writeFileSync(
      watchdogCfgPath,
      JSON.stringify({
        port,
        dataDir,
        baseAppDir: targetBaseDir,
        nextDir: targetBaseDir,
        nextServerPath: baseServer,
        nextHotfixId: '',
        prevDir: '',
        previousPointer: null,
        fallbackServerPath: baseServer,
      }, null, 2),
      'utf8'
    );
    pushLog('♻️ 正在平滑回退至安装包原版...');
    const wd = spawn(process.execPath, [watchdogPath, watchdogCfgPath], {
      cwd: dataDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    wd.unref();
    setTimeout(() => {
      try { onRestartRequested(); } catch {}
    }, 320);
    return { ok: true, restarting: true, effectiveVersion: appVersion };
  }

  function getStatus() {
    const active = getActiveHotfixState(dataDir);
    return {
      ...cachedStatus,
      effectiveVersion: getEffectiveVersion(),
      baseVersion: appVersion,
      activeHotfixId: active?.hotfixId || '',
    };
  }

  return {
    checkHotfix,
    applyHotfix,
    rollbackToBase,
    getStatus,
    getEffectiveVersion,
  };
}
