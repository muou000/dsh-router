'use strict';

const { selectAuto } = require('./model-selection.cjs');

const copy = {
  en: {
    selected: 'This session now uses Auto.',
    missing: 'Auto is selected. Go to Settings → Automatic model selection to configure candidates and publish a plan before sending a message.',
    changed: 'The model changed while Auto was being selected. Open the menu and try again.',
    empty: 'No automatic routing records for this session yet.',
    usage: 'Optional argument: en or zh.',
    fields: ['Request', 'Plan', 'Group', 'Reason', 'Candidates', 'Excluded', 'Attempts', 'Actual', 'Result'],
  },
  zh: {
    selected: '本会话已选择自动。',
    missing: '本会话已选择自动。请先在「设置 → 自动模型选择」中配置候选并发布计划，再发送消息。',
    changed: '操作期间选择已改变，请重新打开模型菜单后再选。',
    empty: '本会话还没有自动路由记录。',
    usage: '可选参数为 en 或 zh。',
    fields: ['请求', '计划', '组别', '原因', '候选顺序', '排除', '尝试', '实际候选', '结果'],
  },
};

function formatHistory(records, lang) {
  const { fields, empty } = copy[lang];
  if (!records.length) return empty;
  const list = (items, format = String) => (items || []).map(format).join(' → ') || '—';
  return records.slice(0, 32).map(row => {
    // The durable command result contains only selection evidence from the receiving session.
    const route = row.actualRoute;
    const actual = route ? `${row.actualCandidate ?? '—'} (${route.provider}/${route.model}${route.reasoningEffort ? ` · ${route.reasoningEffort}` : ''})` : row.actualCandidate;
    const values = [row.requestId, row.planDigest, row.group,
      list([row.source, ...(row.reasonCodes || [])].filter(Boolean)), list(row.ledger),
      list(row.exclusions, item => `${item.id} (${item.reason})`),
      list(row.attempts, item => `${item.id} (${item.code || item.outcome})`), actual, row.status];
    const fieldsOfRow = fields.map((key, i) => `${key}: ${values[i] ?? '—'}`);
    const d = row.decision;
    if (d) {
      const evidence = [d.method, d.category,
        d.simpleProbability == null ? null : `P(simple)=${d.simpleProbability}`,
        d.threshold == null ? null : `threshold=${d.threshold}`,
        d.competenceScore == null ? null : `competence=${d.competenceScore}`,
        d.applicability == null ? null : `applicability=${d.applicability}`,
        d.protection ? (lang === 'en' ? 'historical protection' : '历史低分保护') : null,
      ].filter(value => value != null);
      fieldsOfRow.push(`${lang === 'en' ? 'Decision' : '决策'}: ${evidence.join(' / ')}`);
    }
    if (row.ranking) {
      const positions = (row.ranking.positions || []).map(p => {
        const facts = [...(p.reasonCodes || [])];
        if (p.quality != null) facts.push(`quality=${p.quality}`);
        if (p.costMicros != null) facts.push(`quoteMicros=${p.costMicros}`);
        return `${p.id}[${p.group}](${facts.join(', ')})`;
      });
      fieldsOfRow.push(`${lang === 'en' ? 'Ranking' : '排序'}: ${[row.ranking.strategy, ...positions].join(' → ')}`);
    }
    return fieldsOfRow.join(' · ');
  }).join('\n');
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
