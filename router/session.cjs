'use strict';

const { selectAuto } = require('./model-selection.cjs');

const copy = {
  en: {
    selected: 'This session now uses Auto.',
    missing: 'Auto is selected. Go to Settings → Automatic model selection to configure candidates and publish a plan before sending a message.',
    changed: 'The model changed while Auto was being selected. Open the menu and try again.',
    empty: 'No automatic routing records for this session yet.',
    usage: 'Optional argument: en or zh.',
    noRoute: 'No model attempted', candidateOnly: 'Candidate',
    fields: ['Planned group', 'Actual group', 'Reasoning effort', 'Reason', 'Candidate order', 'Excluded candidates', 'Attempts', 'Actual candidate', 'Decision', 'Ranking', 'Request ID', 'Plan digest'],
    outcomes: { success: 'Succeeded', failed: 'Failed', interrupted: 'Interrupted', cancelled: 'Cancelled', timed_out: 'Timed out',
      missing_plan: 'No plan published', no_eligible_candidates: 'No eligible candidates', auto_pending: 'Auto pending next task',
      exhausted: 'Candidates exhausted' },
  },
  zh: {
    selected: '本会话已选择自动。',
    missing: '本会话已选择自动。请先在「设置 → 自动模型选择」中配置候选并发布计划，再发送消息。',
    changed: '操作期间选择已改变，请重新打开模型菜单后再选。',
    empty: '本会话还没有自动路由记录。',
    usage: '可选参数为 en 或 zh。',
    noRoute: '未尝试模型', candidateOnly: '候选',
    fields: ['计划组别', '实际组别', '推理强度', '原因', '候选顺序', '已排除候选', '尝试顺序', '实际候选', '决策', '排序', '请求 ID', '方案摘要'],
    outcomes: { success: '成功', failed: '失败', interrupted: '响应中断', cancelled: '已取消', timed_out: '超时',
      missing_plan: '未发布方案', no_eligible_candidates: '没有符合条件的候选', auto_pending: 'Auto 将为下一任务重新选模',
      exhausted: '候选已用尽' },
  },
};

function formatHistory(records, lang) {
  const { empty, noRoute, candidateOnly, outcomes, fields } = copy[lang];
  const [planned, actualGroup, effort, reason, candidates, excluded, attempts, actualCandidate, decision, ranking, request, plan] = fields;
  if (!records.length) return empty;
  const outcome = code => Object.hasOwn(outcomes, code) ? outcomes[code] : code;
  return records.slice(0, 32).map((row, index) => {
    const route = row.actualRoute;
    const model = route ? `${route.provider}/${route.model}` : row.actualCandidate ? `${candidateOnly}: ${row.actualCandidate}` : noRoute;
    const lines = [`${index + 1}. ${outcome(row.status)} — ${model}`];
    const add = (label, text) => { if (text != null && text !== '') lines.push(`   ${label}: ${text}`); };
    add(planned, row.group);
    add(actualGroup, row.actualGroup);
    add(effort, route?.reasoningEffort);
    add(reason, [row.source, ...(row.reasonCodes || [])].filter(Boolean).join(', '));
    if (row.attempts?.length) {
      lines.push(`   ${attempts}:`);
      row.attempts.forEach((item, i) => lines.push(`     ${i + 1}. ${item.id} — ${outcome(item.outcome)}${item.code ? ` (${item.code})` : ''}`));
    }
    add(candidates, row.ledger?.join(' → '));
    add(excluded, row.exclusions?.map(item => `${item.id} (${item.reason})`).join(', '));
    add(actualCandidate, row.actualCandidate);
    const d = row.decision;
    if (d) {
      const evidence = [d.method, d.category,
        d.simpleProbability == null ? null : `P(simple)=${d.simpleProbability}`,
        d.threshold == null ? null : `threshold=${d.threshold}`,
        d.competenceScore == null ? null : `competence=${d.competenceScore}`,
        d.applicability == null ? null : `applicability=${d.applicability}`,
        d.protection ? (lang === 'en' ? 'historical protection' : '历史低分保护') : null,
      ].filter(value => value != null);
      add(decision, evidence.join(', '));
    }
    if (row.ranking) {
      const positions = (row.ranking.positions || []).map(p => {
        const facts = [...(p.reasonCodes || [])];
        if (p.quality != null) facts.push(`quality=${p.quality}`);
        if (p.costMicros != null) facts.push(`quoteMicros=${p.costMicros}`);
        if (p.benchmarkSnapshot) {
          const { modelId, effort, date } = p.benchmarkSnapshot;
          facts.push(`snapshot=${modelId}${effort ? `/${effort}` : ''}@${date}`);
        }
        if (p.benchmarkId) facts.push(p.benchmarkScore == null ? p.benchmarkId : `${p.benchmarkId}=${p.benchmarkScore}`);
        if (p.qualityFloor != null) facts.push(`qualityFloor=${p.qualityFloor}`);
        if (p.requiredCapability != null) facts.push(`requiredCapability=${p.requiredCapability}`);
        if (p.estimatedTaskSeconds != null) facts.push(`${p.estimatedTaskSeconds}s (${p.timingBenchmarkId}, ${p.timingMetric})`);
        else if (p.taskSeconds != null) facts.push(`${p.taskSeconds}s (${p.timingMetric})`);
        else if (p.outputTokensPerSecond != null) facts.push(`${p.outputTokensPerSecond} tokens/s`);
        if (p.estimatedTaskCostMicros != null) facts.push(`estimatedTaskCostMicros=${p.estimatedTaskCostMicros}`);
        if (p.benchmarkCostMicros != null) facts.push(`benchmarkCostMicros=${p.benchmarkCostMicros}`);
        if (p.referenceCostMicros != null) facts.push(`referenceCostMicros=${p.referenceCostMicros}`);
        if (p.costSource) facts.push(`costSource=${p.costSource}`);
        if (p.costBenchmarkId) facts.push(`costBenchmarkId=${p.costBenchmarkId}`);
        if (p.blendedScore != null) facts.push(`score=${p.blendedScore.toFixed(2)}`);
        return `${p.id}[${p.group}]${facts.length ? ` (${facts.join(', ')})` : ''}`;
      });
      const profile = row.ranking.taskProfile;
      const decisionFacts = profile && [`difficulty=${profile.difficulty}`,
        ...profile.domains.map(d => `${d.id}=${d.weight.toFixed(3)}${d.essential ? '*' : ''}`)];
      add(ranking, [row.ranking.strategy, row.ranking.domain, ...(decisionFacts ?? [])].filter(Boolean).join(' · '));
      for (const position of positions) lines.push(`     ${position}`);
    }
    add(request, row.requestId);
    add(plan, row.planDigest);
    return lines.join('\n');
  }).join('\n\n');
}

async function registerSession(ctx, { getPlan, readHistory }) {
  // commands.execute uses a session-resource Agent lookup. No user-supplied session id
  // enters these handlers. Registration is owned by the plugin's Cordis context.
  function command(name, description, action) {
    ctx.commands.register({ name, description, recordInput: false, handler: async ({ agent, rawInput, signal }) => {
      const lang = rawInput.trim() || 'zh';
      if (lang !== 'en' && lang !== 'zh') return { kind: 'error', text: copy.zh.usage };
      signal?.throwIfAborted();
      return action(agent, lang, signal);
    } });
  }
  command('router-auto', 'Use automatic model routing in this session', async (agent, lang, signal) => {
    if (!await selectAuto(ctx.llm, agent, signal)) return { kind: 'error', text: copy[lang].changed };
    return { kind: 'success', text: getPlan() ? copy[lang].selected : `[PLAN_MISSING] ${copy[lang].missing}` };
  });
  ctx.commands.register(require('./replay.cjs').replayCommand({ getPlan, readHistory }));
  command('router-history', 'Show this session’s recent automatic routing choices', (agent, lang) => ({
    kind: 'success', text: formatHistory(readHistory(agent.session.id), lang),
  }));
}

module.exports = { registerSession };
