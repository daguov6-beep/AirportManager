/**
 * AirportManager Anonymous Community Ruleset Consensus Worker (Cloudflare Workers + KV)
 * Copyright (C) 2026 daguov6-beep (https://github.com/daguov6-beep/AirportManager) | GNU AGPL-3.0
 *
 * 100% 匿名防投毒众包规则自动收录引擎（0 成本部署到免费 Cloudflare Workers）：
 * - 接收用户勾选同意后上报的 `{ domain, target, clientHash }`（绝不记录原始 IP、账号、订阅或浏览历史）
 * - 多人共识防投毒：同一 `domain -> target` 需达到 >= CONSENSUS_THRESHOLD (默认 3) 个不同匿名用户一致投票才自动收录
 * - 核心红线保护：禁止覆盖微信/支付宝/国内银行/AI 核心域，彻底防恶意投毒
 * - 可选配置 `GITHUB_TOKEN` + `GITHUB_REPO` (如 daguov6-beep/AirportManager)，达标后自动写入 `rules/community_*.yaml` 同步全网！
 *
 * Bindings required in Cloudflare Workers:
 * - KV Namespace binding name: `COMMUNITY_KV`
 * Optional Environment Variables (Secrets):
 * - `CONSENSUS_THRESHOLD`: default "3"
 * - `GITHUB_TOKEN`: Fine-grained PAT with Contents: Read & Write (optional, auto-commits to rules/community_*.yaml)
 * - `GITHUB_REPO`: e.g. "daguov6-beep/AirportManager"
 */

const ALLOWED_TARGETS = new Set(['US', 'JP', 'SG', 'AI', 'DIRECT']);
const PROTECTED_DOMAINS = new Set([
  'qq.com', 'wechat.com', 'weixin.qq.com', 'alipay.com', 'taobao.com', 'tmall.com',
  'jd.com', 'baidu.com', '163.com', 'bilibili.com', 'douyin.com', 'xiaohongshu.com',
  'openai.com', 'chatgpt.com', 'anthropic.com', 'claude.ai', 'google.com', 'googleapis.com',
  'github.com', 'apple.com', 'icloud.com', 'microsoft.com', 'cloudflare.com',
]);

const TARGET_FILE_MAP = {
  US: 'rules/community_us.yaml',
  JP: 'rules/community_jp.yaml',
  SG: 'rules/community_sg.yaml',
  AI: 'rules/community_ai.yaml',
  DIRECT: 'rules/community_direct.yaml',
};

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

function isProtected(domain) {
  for (const p of PROTECTED_DOMAINS) {
    if (domain === p || domain.endsWith('.' + p)) return true;
  }
  return false;
}

async function commitRuleToGitHub(env, domain, target) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return { synced: false, reason: 'no_github_token' };
  const filePath = TARGET_FILE_MAP[target];
  if (!filePath) return { synced: false, reason: 'invalid_target' };
  const apiUrl = `https://api.github.com/repos/${env.GITHUB_REPO}/contents/${filePath}`;
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'AirportManager-Consensus-Worker/1.0',
  };
  const getResp = await fetch(apiUrl, { headers });
  if (!getResp.ok) return { synced: false, reason: `get_${getResp.status}` };
  const fileJson = await getResp.json();
  const decoded = new TextDecoder().decode(
    Uint8Array.from(atob(String(fileJson.content || '').replace(/\s/g, '')), (c) => c.charCodeAt(0))
  );
  const entry = `  - DOMAIN-SUFFIX,${domain}`;
  if (decoded.includes(entry)) return { synced: true, alreadyExists: true };

  const updated = decoded.trimEnd() + '\n' + entry + '\n';
  const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(updated)));
  const putResp = await fetch(apiUrl, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `chore(community-rules): auto-accept consensus rule ${domain} -> ${target}`,
      content: encoded,
      sha: fileJson.sha,
    }),
  });
  return { synced: putResp.ok, status: putResp.status };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    const url = new URL(request.url);
    if (url.pathname === '/healthz') {
      return new Response('ok', { status: 200, headers: corsHeaders() });
    }

    // GET /rules/us.yaml | jp.yaml | sg.yaml | ai.yaml | direct.yaml
    const mRule = url.pathname.match(/^\/rules\/(us|jp|sg|ai|direct)\.yaml$/i);
    if (request.method === 'GET' && mRule) {
      const target = mRule[1].toUpperCase();
      const list = env.COMMUNITY_KV ? (await env.COMMUNITY_KV.get(`accepted:${target}`, 'json')) || [] : [];
      const yaml = `# AirportManager Live Consensus Rules (${target})\npayload:\n${list.map((d) => `  - DOMAIN-SUFFIX,${d}`).join('\n')}\n`;
      return new Response(yaml, {
        status: 200,
        headers: { ...corsHeaders(), 'Content-Type': 'text/yaml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
      });
    }

    // POST /api/report { domain, target, clientHash }
    if (request.method === 'POST' && url.pathname === '/api/report') {
      try {
        if (!env.COMMUNITY_KV) {
          return new Response(JSON.stringify({ ok: false, error: 'KV binding COMMUNITY_KV not configured' }), {
            status: 500,
            headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
          });
        }
        const body = await request.json();
        const domain = String(body.domain || '')
          .replace(/^https?:\/\//i, '')
          .split(/[/?#:]/)[0]
          .replace(/^www\./i, '')
          .trim()
          .toLowerCase();
        const target = String(body.target || '').toUpperCase();

        if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || !ALLOWED_TARGETS.has(target)) {
          return new Response(JSON.stringify({ ok: false, error: 'Invalid domain or target' }), {
            status: 400,
            headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
          });
        }
        if (isProtected(domain)) {
          return new Response(JSON.stringify({ ok: false, error: 'Protected core domain cannot be overridden' }), {
            status: 403,
            headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
          });
        }

        // Anonymous one-way voter fingerprint (never stores raw IP or user identity)
        const rawIp = request.headers.get('CF-Connecting-IP') || '';
        const voterId = await sha256Hex(`${body.clientHash || ''}|${rawIp}|am-salt-v1`);
        const voteKey = `votes:${target}:${domain}`;
        const voters = (await env.COMMUNITY_KV.get(voteKey, 'json')) || [];
        if (!voters.includes(voterId)) {
          voters.push(voterId);
          await env.COMMUNITY_KV.put(voteKey, JSON.stringify(voters), { expirationTtl: 86400 * 60 });
        }

        const threshold = Math.max(2, Number(env.CONSENSUS_THRESHOLD || 3));
        let promoted = false;
        let githubSync = null;
        if (voters.length >= threshold) {
          const accKey = `accepted:${target}`;
          const accepted = (await env.COMMUNITY_KV.get(accKey, 'json')) || [];
          if (!accepted.includes(domain)) {
            accepted.push(domain);
            await env.COMMUNITY_KV.put(accKey, JSON.stringify(accepted));
            promoted = true;
            githubSync = await commitRuleToGitHub(env, domain, target);
          }
        }

        return new Response(
          JSON.stringify({ ok: true, domain, target, votes: voters.length, threshold, promoted, githubSync }),
          { status: 200, headers: { ...corsHeaders(), 'Content-Type': 'application/json' } }
        );
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), {
          status: 400,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response('AirportManager Community Consensus Worker OK', { status: 200, headers: corsHeaders() });
  },
};
