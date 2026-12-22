import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const out = { benefits: [], requiresRestart: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--id') out.hotfixId = argv[++i];
    else if (k === '--min-app') out.minAppVersion = argv[++i];
    else if (k === '--title') out.title = argv[++i];
    else if (k === '--sha') out.commitSha = argv[++i];
    else if (k === '--benefit') out.benefits.push(argv[++i]);
    else if (k === '--no-restart') out.requiresRestart = false;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const baseVersion = String(pkg.version || '3.2.3').trim();
const commitSha = (args.commitSha || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' })).trim();

if (!/^[0-9a-f]{40}$/i.test(commitSha)) {
  throw new Error(`Invalid commitSha: ${commitSha}`);
}

const candidateFiles = ['package.json', 'server.mjs', 'public/index.html', 'public/i18n.js'];
for (const dir of ['lib', 'rules']) {
  const full = path.join(REPO_ROOT, dir);
  if (!fs.existsSync(full)) continue;
  for (const name of fs.readdirSync(full).sort()) {
    if (dir === 'lib' && !name.endsWith('.mjs')) continue;
    if (dir === 'rules' && !/\.(yaml|json)$/i.test(name)) continue;
    if (dir === 'rules' && name === 'hotfix-manifest.json') continue;
    candidateFiles.push(`${dir}/${name}`);
  }
}

const files = candidateFiles
  .filter((rel) => fs.existsSync(path.join(REPO_ROOT, rel)))
  .map((rel) => {
    // 严格读取 Git 对象库中该 commitSha 的真实字节流（消除 Windows CRLF/LF 转换差异，与 GitHub Raw / jsDelivr 100% 字节一致！）
    const buf = execFileSync('git', ['show', `${commitSha}:${rel}`], {
      cwd: REPO_ROOT,
      maxBuffer: 50 * 1024 * 1024,
    });
    return {
      path: rel,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      size: buf.length,
    };
  });

const manifest = {
  schemaVersion: 1,
  hotfixId: args.hotfixId || `${baseVersion}+hot1`,
  baseVersion,
  minAppVersion: args.minAppVersion || baseVersion,
  commitSha,
  publishedAt: new Date().toISOString(),
  title: args.title || `✨ AirportManager ${args.hotfixId || baseVersion} 体验升级`,
  benefits: args.benefits.length > 0 ? args.benefits : ['✨ 界面与核心引擎已就绪，免装安装包即可直接升级体验'],
  requiresRestart: args.requiresRestart,
  files,
};

const outPath = path.join(REPO_ROOT, 'rules', 'hotfix-manifest.json');
fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`✅ Generated ${outPath} (${manifest.hotfixId}, ${files.length} files, sha=${commitSha.slice(0, 10)})`);
