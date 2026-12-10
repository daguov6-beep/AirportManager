import { AI_MEMORY_BLOCKED_EXIT_COUNTRIES, HIGH_RATE_REGEX } from './rules-loader.mjs';
import { detectMihomoController, probeNodeDelay, queryNodeExitViaIsolatedProbe } from './mihomo.mjs';

let isAiSniffRunning = false;

export function ensureAiNodeMemory(state) {
  if (!state.aiNodeMemory || typeof state.aiNodeMemory !== 'object') {
    state.aiNodeMemory = { autoSniffNewNodes: true, lastSniffAt: '', nodes: {} };
  }
  if (typeof state.aiNodeMemory.autoSniffNewNodes !== 'boolean') {
    state.aiNodeMemory.autoSniffNewNodes = true;
  }
  if (!state.aiNodeMemory.nodes || typeof state.aiNodeMemory.nodes !== 'object') {
    state.aiNodeMemory.nodes = {};
  }
  return state.aiNodeMemory;
}

export function recordAiSniffResult(mem, nodeName, probe) {
  const nowIso = new Date().toISOString();
  const prev = mem.nodes[nodeName] || {};
  const exitCountry = String(probe.exitCountry || prev.exitCountry || '').toUpperCase();
  const isFakeBlockedExit = Boolean(exitCountry && AI_MEMORY_BLOCKED_EXIT_COUNTRIES.has(exitCountry));
  const corePass = Boolean(probe.geminiOk && (probe.gptOk || probe.claudeOk)) && !isFakeBlockedExit;

  let status = prev.status || 'warn';
  let successCount = Number(prev.successCount || 0);
  let failStreak = Number(prev.failStreak || 0);
  let reason = '';

  if (isFakeBlockedExit) {
    status = 'blocked';
    failStreak = Math.max(2, failStreak + 1);
    reason = `假节点/锁区出口：实测出口为 ${exitCountry}，已自动移出 AI 池`;
  } else if (corePass) {
    status = 'golden';
    successCount += 1;
    failStreak = 0;
    const tags = [probe.gptOk ? 'GPT' : '', probe.claudeOk ? 'Claude' : '', probe.geminiOk ? 'Gemini' : ''].filter(Boolean).join('/');
    reason = `${tags} 实测通畅${exitCountry ? ` (${exitCountry})` : ''}`;
  } else {
    failStreak += 1;
    if (failStreak >= 2) {
      status = 'blocked';
      reason = !probe.geminiOk
        ? '连续 2 次 Gemini/Antigravity 不可用或延迟超标，已移出 AI 池'
        : '连续 2 次 ChatGPT/Claude 均不可用，已移出 AI 池';
    } else {
      status = 'warn';
      reason = !probe.geminiOk
        ? '首次 Gemini/Antigravity 异常（暂降权，再测 1 次仍失败将自动拉黑）'
        : '首次 GPT/Claude 异常（暂降权待复测）';
    }
  }

  mem.nodes[nodeName] = {
    status,
    manualLock: prev.manualLock || '',
    successCount,
    failStreak,
    gptOk: Boolean(probe.gptOk),
    claudeOk: Boolean(probe.claudeOk),
    geminiOk: Boolean(probe.geminiOk),
    exitCountry,
    isResidential: probe.isResidential !== undefined ? probe.isResidential : (prev.isResidential ?? null),
    delayMs: Number(probe.delayMs || prev.delayMs || 0),
    reason,
    firstSeenAt: prev.firstSeenAt || nowIso,
    lastTestedAt: nowIso,
  };
  return mem.nodes[nodeName];
}

export function summarizeAiMemory(state) {
  const mem = ensureAiNodeMemory(state);
  const all = Object.entries(mem.nodes).map(([name, rec]) => ({ name, ...rec }));
  const golden = all.filter((x) => x.manualLock === 'golden' || (x.status === 'golden' && x.manualLock !== 'blocked'));
  const blocked = all.filter((x) => x.manualLock === 'blocked' || (x.status === 'blocked' && x.manualLock !== 'golden'));
  const warn = all.filter((x) => x.status === 'warn' && !x.manualLock);
  golden.sort((a, b) => (b.manualLock === 'golden' ? 1 : 0) - (a.manualLock === 'golden' ? 1 : 0) || (b.successCount || 0) - (a.successCount || 0) || (a.delayMs || 9999) - (b.delayMs || 9999));
  blocked.sort((a, b) => Date.parse(b.lastTestedAt || 0) - Date.parse(a.lastTestedAt || 0));
  return {
    autoSniffNewNodes: mem.autoSniffNewNodes !== false,
    lastSniffAt: mem.lastSniffAt || '',
    sniffing: isAiSniffRunning,
    counts: { total: all.length, golden: golden.length, blocked: blocked.length, warn: warn.length },
    golden: golden.slice(0, 30),
    blocked: blocked.slice(0, 30),
    warn: warn.slice(0, 20),
  };
}

export async function sniffAiNodesAndMemorize(state, options = {}, deps = {}) {
  const { buildAiBlockedRegex, detectActiveProxyPort, saveVault, rebuildMasterAggregation, pushLog } = deps;
  const mode = options.mode || 'new_only'; // 'new_only' | 'all' | 'recheck_blocked'
  const maxNodes = Math.max(1, Math.min(36, Number(options.maxNodes || 16)));
  const silent = Boolean(options.silent);
  if (isAiSniffRunning) {
    return { ok: false, busy: true, error: 'AI 节点嗅探正在后台进行中，请稍候片刻...' };
  }
  isAiSniffRunning = true;
  try {
    const { ctrlBase, proxiesData, authHeaders } = await detectMihomoController(state.settings?.mihomoApi);
    if (!ctrlBase || !proxiesData) {
      return { ok: false, error: '未检测到运行中的本地代理客户端控制器（如 FlClash / Clash Verge 的 127.0.0.1:9090），请确认客户端已开启外部控制后重试。' };
    }
    const probeGroupName = '🩺 体检专用通道';
    const hasIsolatedGroup = Boolean(proxiesData[probeGroupName]);
    const aiBlockedRe = buildAiBlockedRegex(state.settings?.routing);
    const skipExtraRe = /🔋|备用|DIRECT|REJECT|PASS/i;

    const leafNames = Object.entries(proxiesData)
      .filter(([name, info]) => {
        if (!info || !info.type) return false;
        const t = String(info.type);
        if (['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject', 'RejectDrop', 'Compatible', 'Pass'].includes(t)) return false;
        if (aiBlockedRe.test(name) || skipExtraRe.test(name)) return false;
        if (state.settings?.routing?.excludeHighRateNodes !== false && HIGH_RATE_REGEX.test(name)) return false;
        return true;
      })
      .map(([name]) => name);

    const mem = ensureAiNodeMemory(state);
    const nowTs = Date.now();
    let targets = [];
    if (mode === 'recheck_blocked') {
      targets = leafNames.filter((n) => {
        const rec = mem.nodes[n];
        return rec && (rec.status === 'blocked' || rec.status === 'warn') && rec.manualLock !== 'blocked';
      });
    } else if (mode === 'new_only') {
      targets = leafNames.filter((n) => {
        const rec = mem.nodes[n];
        if (!rec) return true;
        const ageMs = rec.lastTestedAt ? (nowTs - Date.parse(rec.lastTestedAt)) : Infinity;
        return rec.status === 'warn' || ageMs > 7 * 86400 * 1000;
      });
    } else {
      targets = leafNames;
    }

    const byAp = new Map();
    for (const n of targets) {
      const m = n.match(/^\[([^\]]+)\]/);
      const tag = m ? m[1] : 'default';
      if (!byAp.has(tag)) byAp.set(tag, []);
      byAp.get(tag).push(n);
    }
    const sampled = [];
    let round = 0;
    while (sampled.length < maxNodes) {
      let added = false;
      for (const [, list] of byAp) {
        if (round < list.length && sampled.length < maxNodes) {
          sampled.push(list[round]);
          added = true;
        }
      }
      if (!added) break;
      round += 1;
    }

    if (sampled.length === 0) {
      return { ok: true, tested: 0, goldenCount: 0, blockedCount: 0, rebuilt: false, message: '所有 AI 候选节点均已有 7 天内新鲜战绩记录，无需重复嗅探。' };
    }

    const results = [];
    for (let i = 0; i < sampled.length; i += 3) {
      const batch = sampled.slice(i, i + 3);
      const batchRes = await Promise.all(batch.map(async (nodeName) => {
        const [gptMs, claudeMs, geminiMs, cloudCodeMs] = await Promise.all([
          probeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://chatgpt.com/cdn-cgi/trace', '200', 3000),
          probeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://claude.ai/cdn-cgi/trace', '200', 3000),
          probeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://gemini.google.com', '200', 3000),
          probeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://daily-cloudcode-pa.sandbox.googleapis.com', '200-404', 1600),
        ]);
        const validDelays = [gptMs, claudeMs, geminiMs, cloudCodeMs].filter((x) => x > 0);
        const avgDelay = validDelays.length ? Math.round(validDelays.reduce((a, b) => a + b, 0) / validDelays.length) : 0;
        const googleAiFast = geminiMs > 0 && cloudCodeMs > 0 && cloudCodeMs <= 1500;
        return {
          name: nodeName,
          gptOk: gptMs > 0,
          claudeOk: claudeMs > 0,
          geminiOk: googleAiFast,
          delayMs: avgDelay,
          exitCountry: '',
          isResidential: null,
        };
      }));
      results.push(...batchRes);
    }

    if (hasIsolatedGroup) {
      const proxyPort = await detectActiveProxyPort(state.settings?.localProxyPorts);
      if (proxyPort) {
        const needExitCheck = results.filter((r) => r.geminiOk || r.gptOk || r.claudeOk).slice(0, 10);
        for (const row of needExitCheck) {
          const exitInfo = await queryNodeExitViaIsolatedProbe(ctrlBase, authHeaders, proxyPort, row.name, probeGroupName, 3000);
          if (exitInfo) {
            row.exitCountry = exitInfo.exitCountry;
            row.isResidential = exitInfo.isResidential;
          }
        }
      }
    }

    let newlyGolden = 0;
    let newlyBlocked = 0;
    let changedPool = false;
    for (const r of results) {
      const beforeStatus = mem.nodes[r.name]?.status || '';
      const after = recordAiSniffResult(mem, r.name, r);
      if (after.status === 'golden') newlyGolden += 1;
      if (after.status === 'blocked') newlyBlocked += 1;
      if (beforeStatus !== after.status && (after.status === 'blocked' || after.status === 'golden')) {
        changedPool = true;
      }
    }
    mem.lastSniffAt = new Date().toISOString();
    saveVault(state);
    if (changedPool) {
      await rebuildMasterAggregation(state, silent ? () => {} : pushLog);
    }
    pushLog(`🧠 AI 节点增量嗅探完成（模式:${mode}）：实测 ${results.length} 条，🏆 通畅 ${newlyGolden} 条，🚫 移出AI池 ${newlyBlocked} 条${changedPool ? '（已自动重建 /sub）' : ''}。`);
    return {
      ok: true,
      tested: results.length,
      goldenCount: newlyGolden,
      blockedCount: newlyBlocked,
      rebuilt: changedPool,
      memory: summarizeAiMemory(state),
    };
  } finally {
    isAiSniffRunning = false;
  }
}
