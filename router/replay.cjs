'use strict';

function exclusion(row, digest) {
  if (row.planDigest !== digest) return 'other_plan';
  if (row.ranking?.strategy === 'domain_balanced') return 'benchmark_ranking';
  const d = row.decision;
  if (!d) return 'no_decision_evidence';
  if (d.inherited) return 'inherited';
  if (d.fallback) return 'decision_fallback';
  if (d.method !== 'model') return 'other_method';
  if (d.singleGroup) return 'single_group';
  if (row.status !== 'success') return 'incomplete_execution';
  if (row.attempts.length !== 1) return 'availability_relay';
  if (row.actualGroup && row.actualGroup !== row.group) return 'availability_relay';
  if (!Number.isFinite(d.simpleProbability) || d.simpleProbability < 0 || d.simpleProbability > 1) return 'degree_unavailable';
  return null;
}

// Offline sensitivity analysis on real decision receipts in the current session.
// Keep historical protection fixed when varying only the simple-probability threshold.
function replayThreshold(records, digest, threshold) {
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw RangeError('threshold must be in [0,1]');
  const result = { threshold, included: 0, regular: 0, primary: 0, protected: 0, changed: 0, excluded: {} };
  for (const row of records) {
    const reason = exclusion(row, digest);
    if (reason) { result.excluded[reason] = (result.excluded[reason] ?? 0) + 1; continue; }
    const d = row.decision;
    const group = d.protection || d.simpleProbability < threshold ? 'primary' : 'regular';
    result.included++;
    result[group]++;
    if (d.protection) result.protected++;
    if (group !== row.group) result.changed++;
  }
  return result;
}

function replayCommand({ getPlan, readHistory }) {
  return { name: 'router-replay', description: 'Replay a simple-probability threshold on this session’s recorded decisions', recordInput: false,
    handler: ({ agent, rawInput, signal }) => {
      const parts = rawInput.trim().split(/\s+/).filter(Boolean);
      const lang = ['en','zh'].includes(parts.at(-1)) ? parts.pop() : 'zh';
      if (parts.length > 1 || (parts.length && !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(parts[0]))) {
        return { kind: 'error', text: lang === 'en' ? 'Usage: /router-replay [0–1] [en|zh]' : '用法：/router-replay [0–1 的阈值] [en|zh]' };
      }
      signal?.throwIfAborted();
      const plan = getPlan();
      if (!plan) return { kind: 'error', text: lang === 'en' ? 'Publish a routing plan first.' : '请先发布路由计划。' };
      const threshold = parts.length ? Number(parts[0]) : plan.decision?.simpleThreshold ?? 0.8;
      const result = replayThreshold(readHistory(agent.session.id), plan.digest, threshold);
      const labels = lang === 'en' ? ['Threshold','Included','Regular','Primary','Protected','Changed','Excluded'] : ['阈值','纳入','Regular','Primary','历史保护','分组改变','排除'];
      const excluded = Object.entries(result.excluded).map(([code,n]) => `${code}=${n}`).join(', ') || '0';
      const values = [threshold,result.included,result.regular,result.primary,result.protected,result.changed,excluded];
      const scope = lang === 'en' ? 'Current plan · latest 32 session receipts · historical allocation estimate' : '当前计划 · 本会话最近 32 条记录 · 历史分组估算';
      return { kind: 'success', text: `${scope}\n${labels.map((key,i) => `${key}: ${values[i]}`).join(' · ')}` };
    },
  };
}
module.exports = { replayThreshold, replayCommand };
