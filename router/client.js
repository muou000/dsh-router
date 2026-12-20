// DSH browser artifact. The shell supplies React and the slot/locale/Remote services.
window.__ModuleLoader__.load({
  id: '@muou000/dsh-router',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const ns = 'dsh-router';
    const historyCopy = {
      empty: ['No automatic routing records for this session yet.', '本会话还没有自动路由记录。'],
      loading: ['Loading history…', '正在加载记录…'], retry: ['Retry', '重试'],
      turn: ['Turn reference', '轮次编号'], step: ['Step reference', '步骤编号'],
      details: ['Routing details', '路由详情'], noModel: ['No model attempted', '未尝试模型'],
      legacyModel: ['Model details unavailable', '未记录模型详情'],
      provider: ['Provider', '供应商'], effort: ['Reasoning effort', '推理强度'],
      plannedGroup: ['Planned group', '计划组别'], actualGroup: ['Actual group', '实际组别'],
      group_regular: ['Regular', '常规组'], group_primary: ['Primary', '主力组'], group_free: ['Free', '免费组'],
      outcome_success: ['Succeeded', '成功'], outcome_failed: ['Failed', '失败'],
      outcome_interrupted: ['Response interrupted', '响应中断'], outcome_cancelled: ['Cancelled', '已取消'],
      outcome_timed_out: ['Timed out', '超时'], outcome_missing_plan: ['No plan published', '未发布方案'],
      outcome_no_eligible_candidates: ['No eligible candidates', '没有符合条件的候选'],
      outcome_auto_pending: ['Auto will route the next task', 'Auto 将为下一任务重新选模'],
      outcome_exhausted: ['Candidates exhausted', '候选已用尽'],
      fallback: ['Fallback used', '已使用回退'],
      source: ['Decision source', '决策来源'], reasons: ['Routing reasons', '路由原因'],
      source_heuristic: ['Built-in rules', '内置规则'], source_model: ['Decision model', '判断模型'],
      source_extension: ['Decision service', '决策服务'], source_fallback: ['Decision fallback', '决策回退'],
      source_inherited: ['Previous choice in this turn', '沿用本轮选择'], source_fixed: ['Fixed plan order', '方案固定顺序'],
      reason_simple_task: ['Task classified as simple', '判断为简单任务'], reason_complex_task: ['Task classified as complex', '判断为复杂任务'],
      reason_same_turn: ['Continuation in the same turn', '继续本轮任务'], reason_low_competence: ['Historical low-score protection', '历史低分保护'],
      reason_multi_file_scope: ['Multiple files or modules', '涉及多个文件或模块'], reason_deep_reasoning: ['Deep reasoning needed', '需要深入推理'],
      reason_implementation_action: ['Implementation requested', '请求执行实现任务'], reason_fixed_order: ['Plan order', '按方案顺序'],
      reason_decision_unavailable: ['Decision service unavailable', '决策服务不可用'], reason_free_first: ['Prefer free candidates', '优先免费候选'],
      attempts: ['Attempts in order', '实际尝试顺序'], noAttempts: ['No attempts', '没有发起尝试'],
      candidates: ['Planned candidate order', '计划候选顺序'], excluded: ['Excluded candidates', '已排除候选'],
      candidate: ['Actual candidate ID', '实际候选 ID'], request: ['Request ID', '请求 ID'],
      plan: ['Plan digest', '方案摘要'], decision: ['Decision evidence', '决策依据'],
      selection: ['Selection context', '选模上下文'], technical: ['Technical record', '技术记录'], strategy: ['Strategy', '策略'],
      recordCount: ['records', '条记录'],
      method: ['Method', '方式'], category: ['Category', '类别'],
      simpleProbability: ['Simple-task probability', '简单任务概率'], threshold: ['Threshold', '阈值'],
      competenceScore: ['Competence', '胜任度'], applicability: ['Applicability', '适用度'],
      protection: ['Historical protection applied', '已启用历史低分保护'],
      ranking: ['Ranking', '排序'], preferred: ['Preferred candidate ID', '优先候选 ID'],
      quality: ['Quality', '质量评分'], cost: ['Quote (microunits)', '报价（微单位）'],
      snapshotModel: ['Snapshot model ID', '快照模型 ID'], snapshotDate: ['Snapshot date', '快照日期'],
      reason_duplicate_route: ['Same resolved route', '实际路由相同'],
      strategy_domain_balanced: ['Domain-balanced', '领域均衡'],
      domain: ['Task domain', '任务领域'],
      domain_medical_records: ['Medical records', '医疗病历'], domain_professional_pdf: ['Professional PDFs', '专业 PDF'],
      domain_vision: ['Vision', '视觉'], domain_medical: ['Medicine', '医学'], domain_legal: ['Legal', '法律'],
      domain_automation: ['Automation', '自动化'], domain_operations: ['Operations', '运维'],
      domain_science: ['Science', '科学'], domain_math: ['Math', '数学'], domain_coding: ['Coding', '编程'],
      domain_professional: ['Professional work', '专业工作'], domain_long_document: ['Long documents', '长文档'],
      domain_instruction: ['Instruction following', '指令遵循'], domain_knowledge: ['Knowledge', '知识'],
      domain_general: ['General', '通用'],
      benchmarkId: ['Benchmark ID', '评测 ID'], benchmarkScore: ['Raw benchmark score', '评测原始分'],
      normalizedQuality: ['Normalized quality (0–100)', '归一化质量分（0–100）'],
      qualityTolerance: ['Relative quality tolerance (%)', '相对质量容差（%）'],
      qualityFloor: ['Normalized quality floor (0–100)', '归一化质量门槛（0–100）'],
      taskTime: ['Benchmark task time (seconds)', '评测任务耗时（秒）'],
      timingMetric: ['Timing metric', '耗时指标'], timingBenchmarkId: ['Timing benchmark', '耗时评测'],
      'timing_aa-index-estimated': ['AA Intelligence Index estimated time', 'AA 综合指数估算耗时'],
      'timing_aa-benchmark-estimated': ['AA benchmark estimated time', 'AA 专项评测估算耗时'],
      'timing_aa-benchmark-wall-clock': ['AA benchmark wall-clock time', 'AA 专项评测实测耗时'],
      blendedScore: ['Speed and price score (0–100)', '速度与价格综合分（0–100）'],
      referenceCost: ['Reference cost (microunits)', '参考费用（微单位）'],
      benchmarkCost: ['Benchmark task cost (microunits)', '评测任务费用（微单位）'],
      taskProfile: ['Task profile', '任务画像'], taskProfileSource: ['Profile source', '画像来源'],
      difficulty: ['Difficulty (0–1)', '难度（0–1）'], taskDomains: ['Weighted domains', '加权领域'], essential: ['Essential', '关键领域'],
      difficulty_routine: ['Routine', '常规'], difficulty_standard: ['Standard', '进阶'], difficulty_hard: ['Hard', '高难'],
      requiredScore: ['Applied minimum score', '实际采用门槛'],
      proposedMinimums: ['Benchmark minimums proposed by the decision model', '判断模型建议的榜单门槛'],
      thresholdSource: ['Threshold source', '门槛来源'],
      difficultyTier: ['Difficulty tier', '难度档'],
      threshold_source_configured: ['Published plan', '已发布方案'],
      threshold_source_model: ['Decision model', '判断模型'],
      'threshold_source_model-benchmark': ['Decision model’s benchmark minimum', '判断模型给出的榜单门槛'],
      'threshold_source_quality-floor': ['Published quality floor', '已发布质量底线'],
      'threshold_source_eligible-pool-percentile': ['Eligible candidates percentile', '可用候选分位值'],
      'threshold_source_eligible-pool-top': ['Highest eligible candidate score', '可用候选最高分'],
      capabilityScore: ['Capability score (0–100)', '能力分（0–100）'],
      requiredCapability: ['Required capability (0–100)', '所需能力（0–100）'],
      estimatedTaskSeconds: ['Estimated task time (seconds)', '预计任务耗时（秒）'],
      estimatedTaskCost: ['Estimated task cost (microunits)', '预计任务费用（微单位）'],
      benchmarkEvidence: ['Benchmark evidence', '评测证据'], turnsPerTask: ['Turns per task', '每任务轮数'],
      costSource: ['Cost used for ranking', '排序使用的费用'],
      cost_source_request: ['Request quote', '请求报价'],
      cost_source_reference: ['Reference quote', '参考报价'],
      cost_source_benchmark: ['Benchmark task cost', '评测任务费用'],
      cost_source_task_rates: ['Token rates and benchmark token counts', '实际令牌费率与评测令牌用量'],
      reason_domain_balanced: ['Domain-balanced ranking', '领域均衡排序'],
      reason_domain_benchmark: ['Task benchmark used', '已使用任务领域评测'],
      reason_general_benchmark: ['General benchmark used', '已使用通用评测'],
      reason_benchmark_unavailable: ['No comparable benchmark', '未找到可比较的评测'],
      reason_benchmark_primary_fallback: ['Incomplete benchmark evidence; published primary fallback', '评测证据不足，按发布顺序回退主力组'],
      reason_published_order: ['Published order used', '已按发布顺序选择'],
      reason_quality_order: ['Benchmark score order used', '已按评测分数排序'],
      reason_benchmark_score_missing: ['No score for the selected benchmark', '缺少所选评测的分数'],
      reason_benchmark_quality_below_floor: ['Benchmark score below the quality floor', '评测分数低于质量门槛'],
      reason_benchmark_quality_below_overall: ['Combined domain capability below the required level', '领域综合能力低于要求'],
      reason_general_timing_proxy: ['Intelligence Index used to estimate task time', '使用综合指数估算任务耗时'],
      reason_benchmark_quality_passed: ['Benchmark score meets the quality floor', '评测分数达到质量门槛'],
      reason_task_time_not_comparable: ['No comparable task times', '没有可比较的任务耗时'],
      reason_ranking_price_not_comparable: ['No comparable costs', '没有可比较的费用'],
      reason_speed_unknown: ['Output speed unknown', '输出速度未知'],
      reason_ranking_price_unknown: ['Ranking price unknown', '排序价格未知'],
      reason_no_weighted_metrics: ['No weighted measurements available', '没有可用的加权数据'],
    };
    const labels = {
      en: { history: 'Routing history', unavailable: 'Routing history could not be loaded.',
        historyRestricted: 'Routing history is unavailable for this session.',
        setup: 'Configure and publish a plan in Settings → Automatic model selection, or choose a specific model.' },
      zh: { history: '路由记录', unavailable: '无法加载路由记录。',
        historyRestricted: '当前会话无法查看路由记录。',
        setup: '请在「设置 → 自动模型选择」中配置候选并发布方案，或切换到具体模型。' },
    };
    for (const [key, pair] of Object.entries(historyCopy)) {
      labels.en[key] = pair[0];
      labels.zh[key] = pair[1];
    }
    const base = { font: 'inherit', color: 'inherit', cursor: 'pointer', border: 0, background: 'transparent' };
    const isAuto = selection => selection?.provider === 'dsh-router' && selection.model === 'auto';

    const historyListStyle = { display: 'grid', gap: 12, padding: 0, margin: 0, listStyle: 'none' };
    const historySoft = { color: 'var(--dsw-alias-label-secondary)', fontSize: '0.875rem' };
    const historyRow = { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px 16px' };
    const historyHeader = { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '4px 12px', marginBlockEnd: 12 };
    const historyHeaderTitle = { margin: 0, fontSize: '1.05rem', lineHeight: 1.4, fontWeight: 650 };
    const historyMeta = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBlockStart: 12 };
    const historyMetaItem = { display: 'inline-flex', alignItems: 'baseline', gap: 5, minWidth: 0, padding: '4px 8px', borderRadius: 6, background: 'var(--dsh-router-history-meta-bg, var(--dsw-alias-bg-module-platform))' };
    const historyMetaLabel = { ...historySoft, fontSize: '0.75rem' };
    const historyCard = { padding: '14px 16px', border: '1px solid var(--dsw-alias-settings-card-stroke)', borderRadius: 'var(--dsw-radius-lg, 12px)', background: 'var(--dsw-alias-settings-card-fill)', overflowWrap: 'anywhere' };
    const historyDetail = { marginBlockStart: 12, paddingBlockStart: 10, borderBlockStart: '1px solid var(--dsw-alias-settings-card-stroke)' };
    const historyPanel = { marginBlockStart: 8, border: '1px solid var(--dsw-alias-settings-card-stroke)', borderRadius: 'var(--dsw-radius-md, 8px)', background: 'var(--dsh-router-history-panel-bg, var(--dsw-alias-bg-module-platform))' };
    const historyPanelSummary = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 40, boxSizing: 'border-box', padding: '8px 10px', cursor: 'pointer', fontWeight: 600 };
    const historyPanelBody = { padding: '0 10px 10px' };
    const historyBadge = { display: 'inline-flex', alignItems: 'center', maxWidth: '100%', padding: '3px 8px', border: '1px solid currentColor', borderRadius: 999, fontSize: '0.75rem', lineHeight: 1.3, fontWeight: 650 };
    const historyCodeStyle = { ...historySoft, fontSize: '0.75rem' };
    const historyStyles = `[data-dsh-router-history] summary:focus-visible { outline: 2px solid var(--dsw-alias-label-primary); outline-offset: 2px; border-radius: 4px; }\n[data-dsh-router-history] code { overflow-wrap: anywhere; }`;
    const historyBadgeTone = status => status === 'success' ? { color: 'var(--dsw-alias-state-success-label, var(--dsw-alias-label-primary))', background: 'var(--dsw-alias-settings-card-fill)' }
      : ['failed', 'timed_out', 'no_eligible_candidates', 'exhausted'].includes(status) ? { color: 'var(--dsw-alias-state-warn-label, var(--dsw-alias-label-primary))', background: 'var(--dsw-alias-settings-card-fill)' }
        : { color: 'var(--dsw-alias-label-secondary)', background: 'var(--dsh-router-history-meta-bg, var(--dsw-alias-bg-module-platform))' };
    const historyFallback = { ...historySoft, display: 'inline-flex', marginBlockStart: 10, padding: '3px 8px', borderRadius: 999, background: 'var(--dsh-router-history-meta-bg, var(--dsw-alias-bg-module-platform))' };
    function historyCode(t, prefix, code) {
      const key = `${prefix}_${code}`;
      return Object.hasOwn(historyCopy, key) ? t(key) : code;
    }
    const historyDomId = (prefix, value) => `${prefix}-${encodeURIComponent(String(value))}`;
    function historyEvidence(t, prefix, code) {
      if (code == null) return null;
      const label = historyCode(t, prefix, code);
      return label === code ? h('code', null, code)
        : h(React.Fragment, null, label, ' ', h('code', { style: historyCodeStyle }, `(${code})`));
    }
    function HistoryFacts({ facts, compact = false }) {
      return h('dl', { style: { display: 'grid', gridTemplateColumns: compact ? 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))' : 'fit-content(44%) minmax(0, 1fr)', gap: compact ? '6px 12px' : '5px 12px', margin: '8px 0 0' } },
        facts.filter(([, value]) => value != null && value !== '').map(([label, value]) => h(React.Fragment, { key: label },
          h('dt', { style: historySoft }, label), h('dd', { style: { margin: 0 } }, value))));
    }
    function HistoryMeta({ facts }) {
      const visible = facts.filter(([, value]) => value != null && value !== '');
      return visible.length ? h('div', { style: historyMeta }, visible.map(([label, value]) => h('span', { key: label, style: historyMetaItem },
        h('span', { style: historyMetaLabel }, label), h('span', { style: { minWidth: 0 } }, value)))) : null;
    }
    function HistoryPanel({ title, open = false, children }) {
      return h('details', { style: historyPanel, open }, h('summary', { style: historyPanelSummary }, title),
        h('div', { style: historyPanelBody }, children));
    }
    function historyItemKey(item, index) {
      if (item && typeof item === 'object') {
        const parts = ['id', 'domain', 'benchmarkId', 'group', 'reason']
          .filter(key => item[key] != null).map(key => `${key}:${String(item[key])}`);
        return parts.length ? parts.join('|') : JSON.stringify(item) || `object:${index}`;
      }
      return `${typeof item}:${String(item)}`;
    }
    function HistoryItems({ label, items, empty, ordered = false, render }) {
      if (!items?.length && !empty) return null;
      const keys = new Map();
      const rows = items?.map((item, index) => {
        const base = historyItemKey(item, index);
        const occurrence = keys.get(base) ?? 0;
        keys.set(base, occurrence + 1);
        return h('li', { key: `${base}|${occurrence}` }, render(item));
      });
      return h('div', { style: { marginBlockStart: 10 } },
        label ? h('strong', null, label) : null,
        items?.length ? h(ordered ? 'ol' : 'ul', { style: { display: 'grid', gap: 4, margin: label ? '6px 0 0' : 0, paddingInlineStart: 22 } }, rows)
          : h('div', { style: { ...historySoft, marginBlockStart: label ? 6 : 0 } }, empty));
    }
    function TaskProfileHistory({ t, profile }) {
      return h(HistoryPanel, { title: t('taskProfile') },
        h(HistoryFacts, { facts: [[t('taskProfileSource'), historyEvidence(t, 'source', profile.source)],
          [t('difficulty'), profile.difficulty]] }),
        profile.domains?.length ? h(HistoryPanel, { title: t('taskDomains') },
          h(HistoryItems, { label: null, items: profile.domains, render: domain =>
            h(React.Fragment, null, historyEvidence(t, 'domain', domain.id), ' · ',
              typeof domain.weight === 'number' ? `${Math.round(domain.weight * 1000) / 10}%` : null,
              (domain.tier ?? domain.difficulty) == null ? '' : ` · ${historyCode(t, 'difficulty', domain.tier ?? domain.difficulty)}`,
              domain.requiredCapability == null ? null : ` · ${t('requiredCapability')} ${domain.requiredCapability}`,
              domain.essential ? ` · ${t('essential')}` : null,
              domain.benchmarkMinimums?.length ? h(HistoryItems, { label: t('proposedMinimums'), items: domain.benchmarkMinimums,
                render: item => h(React.Fragment, null, h('code', null, item.id), ` ≥ ${item.score}`) }) : null) })) : null);
    }
    function CandidateBenchmarkHistory({ t, position }) {
      const snapshot = position.benchmarkSnapshot;
      const facts = [[t('capabilityScore'), position.capabilityScore], [t('requiredCapability'), position.requiredCapability],
        [t('snapshotModel'), snapshot?.modelId], [t('effort'), snapshot?.effort], [t('snapshotDate'), snapshot?.date],
        [t('estimatedTaskSeconds'), position.estimatedTaskSeconds], [t('estimatedTaskCost'), position.estimatedTaskCostMicros],
        [t('timingBenchmarkId'), position.timingBenchmarkId && h('code', null, position.timingBenchmarkId)],
        [t('benchmarkId'), position.benchmarkId && h('code', null, position.benchmarkId)],
        [t('benchmarkScore'), position.benchmarkScore], [t('normalizedQuality'), position.quality],
        [t('qualityFloor'), position.qualityFloor], [t('taskTime'), position.taskSeconds],
        [t('timingMetric'), historyEvidence(t, 'timing', position.timingMetric)], [t('blendedScore'), position.blendedScore],
        [t('costSource'), position.costSource && historyCode(t, 'cost_source', position.costSource)],
        [t('cost'), position.costMicros], [t('referenceCost'), position.referenceCostMicros], [t('benchmarkCost'), position.benchmarkCostMicros]];
      const hasDetails = position.reasonCodes?.length || facts.some(([, value]) => value != null) || position.benchmarkEvidence?.length;
      return hasDetails ? h(HistoryPanel, { title: t('benchmarkEvidence') },
        position.reasonCodes?.length ? h('div', { style: historySoft }, position.reasonCodes.map(code => historyCode(t, 'reason', code)).join(' · ')) : null,
        facts.some(([, value]) => value != null) ? h(HistoryFacts, { facts }) : null,
        h(HistoryItems, { label: null, items: position.benchmarkEvidence, render: evidence => h(React.Fragment, null,
          historyEvidence(t, 'domain', evidence.domain), ' · ', evidence.benchmarkId && h('code', null, evidence.benchmarkId),
          h(HistoryFacts, { facts: [[t('benchmarkScore'), evidence.score], [t('difficultyTier'), historyCode(t, 'difficulty', evidence.tier)],
             [t('requiredScore'), evidence.threshold ?? evidence.requiredScore],
             [t('thresholdSource'), historyEvidence(t, 'threshold_source', evidence.thresholdSource)], [t('capabilityScore'), evidence.capability],
            [t('taskTime'), evidence.taskSeconds], [t('turnsPerTask'), evidence.turnsPerTask]] })) })) : null;
    }
    function HistoryDetails({ row, t }) {
      const decision = row.decision;
      const ranking = row.ranking;
      const domainBalanced = ranking?.strategy === 'domain_balanced';
      const hasSelection = row.source || row.reasonCodes?.length || row.actualCandidate || decision;
      return h('details', { style: historyDetail },
        h('summary', { style: { ...historySoft, cursor: 'pointer' } }, t('details')),
        h('div', null,
          h(HistoryPanel, { title: t('attempts'), open: row.attempts?.length > 1 },
            h(HistoryItems, { label: null, items: row.attempts, empty: t('noAttempts'), ordered: true,
              render: item => h(React.Fragment, null, h('code', null, item.id), ' — ', historyCode(t, 'outcome', item.outcome),
                item.code ? h('code', { style: historyCodeStyle }, ` (${item.code})`) : null) })),
          hasSelection ? h(HistoryPanel, { title: t('selection'), open: Boolean(decision) },
            h(HistoryFacts, { facts: [[t('source'), historyEvidence(t, 'source', row.source)],
              [t('reasons'), row.reasonCodes?.length ? row.reasonCodes.map((reason, i) => h(React.Fragment, { key: i },
                i ? ', ' : null, historyEvidence(t, 'reason', reason))) : null],
              [t('candidate'), row.actualCandidate && h('code', null, row.actualCandidate)]] }),
            h(HistoryItems, { label: t('candidates'), items: row.ledger, ordered: true, render: id => h('code', null, id) }),
            h(HistoryItems, { label: t('excluded'), items: row.exclusions,
              render: item => h(React.Fragment, null, h('code', null, item.id), ' — ',
                historyEvidence(t, 'reason', item.reason)) }),
            decision ? h('div', { style: { marginBlockStart: 12, paddingBlockStart: 10, borderBlockStart: '1px solid var(--dsw-alias-settings-card-stroke)' } },
              h('strong', null, t('decision')),
              h(HistoryFacts, { facts: [[t('method'), decision.method], [t('category'), decision.category],
                ...['simpleProbability', 'threshold', 'competenceScore', 'applicability'].map(key => [t(key), decision[key]])] }),
              decision.protection ? h('div', { style: { ...historySoft, marginBlockStart: 8 } }, t('protection')) : null) : null) : null,
          ranking ? h(HistoryPanel, { title: t('ranking') },
            h(HistoryFacts, { facts: [[t('strategy'), domainBalanced ? historyEvidence(t, 'strategy', ranking.strategy) : ranking.strategy],
              [t('domain'), domainBalanced ? historyEvidence(t, 'domain', ranking.domain) : null],
              [t('qualityTolerance'), domainBalanced ? ranking.qualityTolerance : null],
              [t('preferred'), ranking.preferredCandidateId]] }),
            ranking.taskProfile ? h(TaskProfileHistory, { t, profile: ranking.taskProfile }) : null,
            h(HistoryItems, { label: t('requiredScore'), items: ranking.appliedMinimums, render: item => h(React.Fragment, null,
              historyEvidence(t, 'domain', item.domain), item.group ? ` (${item.group})` : '', ' · ',
              h('code', null, item.benchmarkId), ` ≥ ${item.threshold} · `, historyEvidence(t, 'threshold_source', item.thresholdSource)) }),
            h(HistoryItems, { label: t('candidates'), items: ranking.positions, ordered: true, render: position => {
              if (!domainBalanced) {
                const facts = [position.reasonCodes?.join(', '), position.quality == null ? null : `${t('quality')}: ${position.quality}`,
                  position.costMicros == null ? null : `${t('cost')}: ${position.costMicros}`].filter(Boolean);
                return h(React.Fragment, null, h('code', null, position.id), ` (${position.group})`,
                  facts.length ? h('div', { style: historySoft }, facts.join(', ')) : null);
              }
              return h(React.Fragment, null, h('code', null, position.id), ` (${position.group})`,
                h(CandidateBenchmarkHistory, { t, position }));
            } }),
          ) : null,
          h(HistoryPanel, { title: t('technical') },
            h(HistoryFacts, { facts: [[t('request'), h('code', null, row.requestId)],
              [t('plan'), row.planDigest && h('code', null, row.planDigest)]] }))));
    }
    function HistoryReceipt({ row, t }) {
      const route = row.actualRoute;
      const differentGroup = Boolean(row.actualGroup && row.actualGroup !== row.group);
      const pooled = row.ranking?.positions?.some(position => position.reasonCodes?.includes('task_profile_compares_both_groups'));
      const tone = historyBadgeTone(row.status);
      const statusId = historyDomId('dsh-router-history-status', row.requestId);
      const summary = [[t('plannedGroup'), historyCode(t, 'group', row.group)],
        [t('actualGroup'), differentGroup ? historyCode(t, 'group', row.actualGroup) : null],
        [t('turn'), row.turn], [t('step'), row.step]];
      return h('li', { style: { ...historyCard, borderInlineStart: `3px solid ${tone.color}` } },
        h('div', { style: historyRow },
          h('div', { style: { minWidth: 0, flex: '1 1 16rem' } },
            h('h3', { style: { margin: 0, fontSize: '1rem', lineHeight: 1.4 }, 'aria-describedby': statusId }, route?.model ?? t(row.actualCandidate ? 'legacyModel' : 'noModel'))),
          h('span', { id: statusId, style: { ...historyBadge, ...tone } }, historyCode(t, 'outcome', row.status))),
        h(HistoryMeta, { facts: [[t('provider'), route?.provider], [t('effort'), route?.reasoningEffort], ...summary] }),
        differentGroup && !pooled || row.attempts?.length > 1 ? h('span', { style: historyFallback }, t('fallback')) : null,
        h(HistoryDetails, { row, t }));
    }

    function History({ run, t, useAccess, useSession, available }) {
      const allowed = useAccess('dshRouterHistory/read');
      const running = useSession(snapshot => snapshot.running);
      const [retry, setRetry] = React.useState(0);
      const [view, setView] = React.useState(null);
      const [pending, setPending] = React.useState(false);
      React.useEffect(() => {
        if (!available || !allowed) {
          setPending(false);
          setView(null);
          return;
        }
        let current = true;
        setPending(true);
        Promise.resolve().then(run).then(response => {
          if (current) {
            setView(response?.ok && Array.isArray(response.value)
              ? { status: 'ready', records: response.value }
              : { status: 'error' });
            setPending(false);
          }
        }).catch(() => {
          if (current) {
            setView({ status: 'error' });
            setPending(false);
          }
        });
        return () => { current = false; };
      }, [available, allowed, retry, run, running]);
      let content;
      if (!available || !allowed) content = h('p', { role: 'status', style: { ...historySoft, margin: 0 } }, t('historyRestricted'));
      else if (!view) content = h('p', { role: 'status', style: { ...historySoft, margin: 0 } }, t('loading'));
      else if (view.status === 'error') content = h(React.Fragment, null,
        h('p', { role: 'alert' }, t('unavailable')),
        h('button', { type: 'button', 'aria-label': t('retry'), style: buttonStyle,
          onClick: () => { setView(null); setRetry(value => value + 1); } }, t('retry')));
      else if (view.records.length) content = h(React.Fragment, null,
        h('header', { style: historyHeader },
          h('h2', { style: historyHeaderTitle }, t('history')),
          h('span', { style: historySoft }, `${view.records.length} ${t('recordCount')}`)),
        h('ul', { role: 'list', style: historyListStyle },
          view.records.map(row => h(HistoryReceipt, { key: row.requestId, row, t }))));
      else content = h('p', { role: 'status', style: { ...historySoft, margin: 0 } }, t('empty'));
      return h('section', { 'aria-label': t('history'), 'aria-busy': pending ? 'true' : 'false',
        'data-dsh-router-history': 'true',
        style: { width: '100%', maxWidth: '52rem', boxSizing: 'border-box', marginInline: 'auto', padding: '16px' } },
        h('style', null, historyStyles), content);
    }
    function SetupHint({ store, mirror, t }) {
      const active = isAuto(useSnapshot(store).current);
      const settings = useSnapshot(mirror);
      React.useEffect(() => { if (active) void mirror.ensure(); }, [active, mirror]);
      const plan = findNamespace(settings.view)?.value?.plan;
      // Config mirrors omit a schema-defaulted null value on rc.5. Treat that
      // omission as an unpublished plan, while retaining the hint once a plan
      // is actually present.
      if (!active || (plan !== undefined && plan !== null)) return null;
      return h('span', { role: 'status', style: hintStyle, 'data-dsh-router-setup': 'true' }, t('setup'));
    }

    const settingsCopy = {
      title: ['Automatic model selection', '自动模型选择'],
      intro: ['Set the candidates and ranking strategy used when a session selects Auto.', '设置会话选择「自动」时使用的候选模型和排序策略。'],
      loading: ['Loading router settings…', '正在加载路由设置…'],
      loadFailed: ['Router settings could not be loaded.', '无法加载路由设置。'],
      unavailable: ['This Host does not expose router settings.', '此主机未提供路由设置。'],
      retry: ['Retry loading', '重新加载'],
      readOnly: ['Router settings are read-only in this browser.', '此浏览器中的路由设置为只读。'],
      noPlan: ['No routing plan has been published.', '尚未发布路由方案。'],
      create: ['Configure smart model selection', '配置智能选模'],
      legacy: ['Your published plan uses another routing mode. It stays active until you publish a smart routing plan.', '当前方案采用另一种路由方式。发布智能选模方案后才会切换。'],
      migrate: ['Switch to smart model selection…', '切换到智能选模…'],
      clear: ['Clear published plan…', '清除已发布方案…'],
      clearConfirm: ['Confirm clearing the plan', '确认清除方案'],
      clearWarning: ['After clearing the plan, switch Auto sessions to a specific model until you publish a new plan.', '清除方案后，请将使用「自动」的会话切换到具体模型，直至发布新方案。'],
      cleared: ['Routing plan cleared.', '路由方案已清除。'],
      decisionSettings: ['Routing strategy', '选模策略'],
      candidatesTitle: ['Candidate groups', '候选模型分组'],
      benchmarkSettings: ['Benchmark data', '评测依据'],
      poolTitle: ['Candidate models', '候选模型'],
      poolHint: ['Choose Automatic reasoning to compare measured levels, or choose a fixed level. To change fallback priority, edit the primary group under Grouped selection, then switch back to Intelligent selection before publishing.', '选择「自动选择思考程度」可比较有评测数据的档位，也可以指定固定档位。若要调整回退顺序，请在「分组选模」中编辑主力组，再切回「智能选模」发布。'],
      poolFallback: ['Primary fallback order', '主力回退顺序'],
      poolEmpty: ['Add at least one candidate model.', '请至少添加一个候选模型。'],
      groupEmpty: ['Add a model to this group.', '请为本组添加模型。'],
      ratings: ['Quality ratings (0–100)', '质量评分（0–100）'],
      unrated: ['Excluded: no rating', '未评分，运行时排除'],
      anchor: ['Quality anchor', '质量锚点'],
      ratingError: ['Enter a rating from 0 to 100.', '请填写 0 到 100 之间的评分。'],
      regular: ['Regular models', '常规模型'],
      primary: ['Primary models', '主力模型'],
      groupHint: ['Add at least one model to each group. List order determines grouped selection and fallback priority.', '每组至少添加一个模型。列表顺序用于分组选模和故障回退。'],
      advanced: ['Advanced calibration and overrides', '高级校准与覆盖'],
      advancedHint: ['Optional. Snapshot data and built-in thresholds are used unless overridden here.', '选填。未覆盖时使用快照数据和内置门槛。'],
      savedDefaults: ['Saved default prices in microunits per million tokens (input / output). Blank overrides use these rates.', '已保存的默认费率（输入 / 输出，微单位/百万令牌）。覆盖值留空时使用这些费率。'],
      missingEvidence: ['No snapshot or manual benchmark scores. Intelligent ranking may exclude candidates without scores.', '尚无快照或手填评测分数。智能选模可能排除缺少分数的候选。'],
      unknown: ['Unknown', '未知'],
      snapshotManage: ['Benchmark snapshot · import and status', '评测快照 · 导入与状态'],
      autoRanking: ['Automatic ranking strategy', '自动选模排序策略'],
      strategy_manual: ['Grouped selection', '分组选模'],
      strategy_quality_first: ['Grouped selection (quality first)', '分组选模（质量优先）'],
      strategy_cheapest_with_rating_guard: ['Grouped selection (lowest price with quality guard)', '分组选模（质量保底、价格优先）'],
      strategy_domain_balanced: ['Intelligent (capability, time, price)', '智能选模（能力、耗时、价格）'],
      domainHint: ['The decision model assesses task difficulty and domain weights. Candidates must meet the required capability, then Auto sorts by shorter estimated task time and lower estimated cost in that order.', '判断模型评估任务难度和各领域权重。候选模型达到所需能力后，自动选模优先比较预计任务耗时，耗时并列时再比较预计费用。'],
      benchmarkCoverage: ['Copy exact versioned benchmark IDs from the guide linked in the README. Use comparable scores and task measurements taken under the same conditions.', '请从 README 链接的评测指南复制准确的版本化 ID，并使用相同条件下可比较的分数和任务测量值。'],
      pendingDomainEdits: ['Draft candidate data and prices will still be published. Benchmark thresholds, scoring ranges, and minimum scores apply when you publish with Intelligent selected.', '草稿中的候选数据和费率仍会发布。使用「智能选模」发布时，难度门槛、评测分数范围和最低分将生效。'],
      benchmarkThresholds: ['Benchmark thresholds by difficulty (JSON)', '按难度设置评测分数门槛（JSON）'],
      benchmarkThresholdsHint: ['Enter the minimum raw score for each difficulty. For example, [{"id":"frontiercode-aa-2.0","routine":20,"standard":30,"hard":40}]. Calibrate these scores against work in your project.', '为各难度档填写最低原始分。例如 [{"id":"frontiercode-aa-2.0","routine":20,"standard":30,"hard":40}]。请用项目实际任务校准这些分数。'],
      benchmarkThresholdsError: ['Enter up to 64 unique benchmark IDs. Each entry needs finite scores in routine ≤ standard ≤ hard order.', '请输入最多 64 个不同的评测 ID，每项须填写有限数字，且满足 routine ≤ standard ≤ hard。'],
      benchmarkScales: ['Benchmark scoring ranges (JSON)', '评测分数范围（JSON）'],
      benchmarkScalesHint: ['Optional fixed scoring ranges shared by all candidates. Format: [{"id":"benchmark-id","minScore":0,"maxScore":200}]. Known percentage benchmarks use 0–100 by default. Enter a range for other benchmarks to use their scores.', '可选。为所有候选模型指定同一评测分数范围，例如 [{"id":"benchmark-id","minScore":0,"maxScore":200}]。已知百分制评测默认为 0–100。其他评测需填写分数范围才能用于比较。'],
      benchmarkScalesError: ['Enter up to 64 unique benchmark IDs. For each, minScore and maxScore must be finite, with maxScore greater than minScore and a finite difference.', '请输入最多 64 个不同的评测 ID。每项的 minScore 和 maxScore 必须为有限数字，最高分须大于最低分，且两者差值须为有限数字。'],
      evidence: ['Candidate benchmark data and token prices', '候选模型的评测数据与令牌费率'],
      evidenceHint: ['Expand a model to enter its measurements. All model fields are optional.', '展开模型填写数据。以下模型字段均为选填。'],
      noEvidenceCandidates: ['Add models to the groups above before entering measurements.', '请先在上方分组中添加模型，再填写数据。'],
      benchmarks: ['Benchmark data (JSON)', '评测数据（JSON）'],
      aaModelId: ['Artificial Analysis variant ID', 'Artificial Analysis 模型变体 ID'],
      aaModelIdHint: ['Leave blank to match automatically. Enter and apply an exact snapshot variant ID to resolve an ambiguous match.', '留空时自动匹配。匹配有歧义时，可填写并应用快照中的确切变体 ID。'],
      aaModelIdError: ['Enter at most 256 characters.', '请输入不超过 256 个字符的 ID。'],
      applyAaModelId: ['Check variant', '查询变体'],
      defaultEffort: ['Provider default', '供应商默认'],
      autoEffort: ['Automatic reasoning', '自动选择思考程度'],
      aaVariants: ['Matched reasoning levels', '已匹配思考档位'],
      aaVariantsHint: ['Auto can compare these measured levels when ranking a request.', '智能选模会按当前请求比较这些有评测数据的档位。'],
      aaOverrideEffortHint: ['A snapshot variant ID or manual benchmark data limits this candidate to its configured level or provider default.', '指定快照变体 ID 或手填评测后，该候选会使用已配置的档位或供应商默认档位。'],
      effortUnavailable: ['Saved effort unavailable', '已保存的推理强度不可用'],
      aaEvidence: ['Artificial Analysis snapshot', 'Artificial Analysis 快照'],
      snapshotChoose: ['Import snapshot JSON', '导入快照 JSON'],
      snapshotHint: ['Choose a converted AA router snapshot (schemaVersion: 1); see the routing guide in the README for conversion instructions. Import starts immediately and replaces the current snapshot. Maximum 32 MiB; your plan draft is retained.', '请选择转换后的 AA 路由快照（schemaVersion: 1）；转换方法见 README 中的路由指南。选择后将立即导入并替换当前快照。最大 32 MiB；方案草稿会保留。'],
      snapshotLastKnown: ['Last known snapshot', '上次已知的快照'],
      snapshotChecking: ['Checking the current snapshot…', '正在查询当前快照…'],
      snapshotEmpty: ['No snapshot has been imported.', '尚未导入快照。'],
      snapshotAvailable: ['Current snapshot', '当前快照'],
      snapshotImporting: ['Importing snapshot…', '正在导入快照…'],
      snapshotImported: ['Snapshot imported.', '快照导入成功。'],
      snapshotModelCount: ['Model variants', '模型变体数'],
      snapshotInvalid: ['The file is not a valid snapshot. Any previous snapshot is retained.', '文件不是有效的快照；已有快照会保留。'],
      snapshotTooLarge: ['The file exceeds the 32 MiB limit. Any previous snapshot is retained.', '文件超过 32 MiB 上限；已有快照会保留。'],
      snapshotReadFailed: ['The file could not be read. Any previous snapshot is retained.', '无法读取文件；已有快照会保留。'],
      snapshotUnavailable: ['The snapshot service is unavailable. Please try again.', '快照服务不可用，请重试。'],
      snapshotDenied: ['You do not have permission to import a snapshot.', '您没有导入快照的权限。'],
      snapshotStatusDenied: ['You do not have permission to view snapshot status.', '您没有查看快照状态的权限。'],
      aaVariant: ['Snapshot variant', '快照变体'],
      aaSnapshotDate: ['Snapshot date', '快照日期'],
      aaSource: ['Source', '来源'],
      aaEffort: ['Snapshot reasoning effort', '快照推理强度'],
      aaBenchmarkCount: ['Benchmarks in the snapshot', '快照覆盖的评测数'],
      aaLookup_loading: ['Checking the local snapshot…', '正在查询本地快照…'],
      aaLookup_missing: ['The local snapshot has no matching variant.', '本地快照没有匹配的模型变体。'],
      aaLookup_ambiguous: ['Multiple variants match. Specify an exact variant ID.', '匹配到多个变体，请指定确切的变体 ID。'],
      aaLookup_unavailable: ['The local benchmark snapshot is unavailable.', '本地评测快照不可用。'],
      aaSnapshotData: ['View snapshot data', '查看快照数据'],
      aaMatched: ['Snapshot matched', '已匹配快照'],
      aaMissing: ['No snapshot match', '快照未匹配'],
      aaAmbiguous: ['Ambiguous snapshot match', '快照匹配有歧义'],
      aaOverrides: ['A manually entered benchmark row replaces the snapshot row for that ID. Manual prices override snapshot prices.', '同一评测 ID 的手工记录将替换整条快照记录。手工报价优先于快照报价。'],
      benchmarksHint: ['Paste a JSON array such as [{"id":"frontiercode-aa-2.0","score":62.5,"taskSeconds":40,"timingMetric":"aa-benchmark-estimated","inputTokensPerTask":5000,"outputTokensPerTask":1000}]. Provide taskSeconds with timingMetric and provide both token counts together. Optional fields turnsPerTask and taskCostMicros record average turns and benchmark cost. For timing use aa-index-estimated for the Intelligence Index, or aa-benchmark-estimated or aa-benchmark-wall-clock for a domain benchmark.', '可粘贴 JSON 数组，例如 [{"id":"frontiercode-aa-2.0","score":62.5,"taskSeconds":40,"timingMetric":"aa-benchmark-estimated","inputTokensPerTask":5000,"outputTokensPerTask":1000}]。taskSeconds 与 timingMetric 须同时填写，输入与输出令牌数亦须同时填写。turnsPerTask 和 taskCostMicros 可分别记录每任务平均轮数与评测费用。综合指数使用 aa-index-estimated，专项评测使用 aa-benchmark-estimated 或 aa-benchmark-wall-clock。'],
      benchmarksError: ['Enter up to 64 unique benchmark IDs with finite scores. Times must be positive and paired with a valid timing metric. Token counts and turns must be finite and nonnegative. Task costs must be integers from 0 to 9007199254740991.', '请输入最多 64 个不同的评测 ID 及其有限分数。正的任务耗时须配有适用的耗时指标。令牌数和轮数须为非负有限数字。任务费用须为 0 到 9007199254740991 的整数。'],
      inputPriceMicrosPerMillion: ['Input price override (microunits per million tokens)', '自定义输入价格（微单位/百万令牌）'],
      outputPriceMicrosPerMillion: ['Output price override (microunits per million tokens)', '自定义输出价格（微单位/百万令牌）'],
      defaultInputPriceMicrosPerMillion: ['Default input price (microunits per million tokens)', '默认输入价格（微单位/百万令牌）'],
      defaultOutputPriceMicrosPerMillion: ['Default output price (microunits per million tokens)', '默认输出价格（微单位/百万令牌）'],
      priceHint: ['Overrides take precedence over the candidate’s configured defaults. The built-in DeepSeek API rates use USD. For other routes, enter the provider’s listed rates or leave unknown prices blank. 1500000 means $1.50 per million tokens. Enter 0 only for a known free rate.', '自定义费率优先于候选的默认费率。内置 DeepSeek API 费率采用美元。其他线路可填写供应商公布的费率，未知时留空。1500000 表示每百万令牌 1.50 美元。确认免费时填 0。'],
      priceError: ['Enter a nonnegative whole number no greater than 9007199254740991.', '请输入不超过 9007199254740991 的非负整数。'],
      fixedQuote: ['The configured fixed request quote overrides both prices (microunits):', '已配置的单次请求固定报价覆盖上述两种费率（微单位）：'],
      evidenceInvalid: ['Needs correction', '需要修正'],
      rankingInvalid: ['Correct the ranking fields before publishing.', '请修正排序相关字段后再发布。'],
      catalogLoading: ['Loading provider models…', '正在加载供应商模型…'],
      catalogUnavailable: ['Provider models could not be loaded.', '无法加载供应商模型。'],
      catalogPartial: ['Could not load models from', '以下供应商的模型加载失败'],
      retainedRules: ['This plan retains its published ranking or budget rules. Those rules may reorder or exclude models without a known rating or cost.', '此方案保留已配置的排序或预算规则。规则可能调整模型顺序，或排除评分、费用未知的模型。'],
      catalogEmpty: ['No models are available. Configure a provider in model settings, then refresh the list.', '没有可选模型。请先在模型设置中配置供应商，再刷新列表。'],
      refresh: ['Refresh models and benchmarks', '刷新模型与评测'],
      choose: ['Select a model…', '选择模型…'],
      addModel: ['Add model', '添加模型'],
      missing: ['Model unavailable', '模型不可用'],
      up: ['Move up', '上移'],
      down: ['Move down', '下移'],
      remove: ['Remove', '移除'],
      decisionModel: ['Decision model', '判断模型'],
      decisionTimeout: ['Decision timeout (seconds)', '判断超时（秒）'],
      decisionTimeoutHint: ['Leave blank for 5 seconds. Publish the plan to apply the timeout. Auto falls back when the limit is reached.', '留空使用默认的 5 秒。发布方案后生效，超时会触发自动选模回退。'],
      decisionTimeoutError: ['Enter a number from 0.001 to 60 with up to three decimal places.', '请输入 0.001 到 60 之间的数字，最多三位小数。'],
      heuristic: ['Use built-in rules', '使用内置规则'],
      savedExtension: ['Keep the published decision service', '沿用已发布的判断服务'],
      decisionPrivacy: ['The decision model receives the current request text and recent conversation context.', '判断模型会接收当前请求文本和近期会话上下文。'],
      decisionProfileHint: ['Choose a decision model for difficulty and domain weights. Without one, built-in rules identify one domain. If the decision model fails, Auto uses the available primary group in its published order.', '选择判断模型来评估难度和领域权重。未配置时使用内置规则识别一个领域。判断模型失败时按主力组的发布顺序选择可用模型。'],
      publish: ['Publish plan', '发布方案'],
      publishing: ['Publishing…', '正在发布…'],
      published: ['Routing plan published.', '路由方案已发布。'],
      discard: ['Discard draft', '放弃草稿'],
      discardLatest: ['Discard draft and load latest', '放弃草稿并加载最新方案'],
      conflict: ['The Host plan changed while you were editing. Your draft is retained. Load the latest plan before starting a new draft.', '编辑期间主机上的方案已更改。草稿已保留。请加载最新方案后再开始编辑。'],
      rejected: ['The Host could not publish this plan. Your draft is retained.', '主机未能发布此方案。草稿已保留。'],
    };
    const settingsNs = `${ns}.settings`;
    const settingsLabels = Object.fromEntries(['en', 'zh'].map((locale, index) => [locale,
      Object.fromEntries(Object.entries(settingsCopy).map(([key, pair]) => [key, pair[index]])),
    ]));

    const buttonStyle = {
      ...base, padding: '6px 10px', borderRadius: 'var(--dsw-radius-md, 8px)',
      border: '1px solid var(--dsh-router-button-border, var(--dsw-alias-border-l2))', background: 'var(--dsw-alias-settings-card-fill)',
    };
    const inputStyle = {
      boxSizing: 'border-box', width: '100%', minWidth: 0, padding: '8px 10px', font: 'inherit',
      color: 'inherit', background: 'var(--dsw-alias-bg-module-platform)',
      border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-md, 8px)',
    };
    const stack = { display: 'grid', gap: 12, minWidth: 0 };
    const rowStyle = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 };
    const card = {
      padding: 12, border: '1px solid var(--dsw-alias-settings-card-stroke)',
      borderRadius: 'var(--dsw-radius-xl, 12px)', background: 'var(--dsw-alias-settings-card-fill)',
    };
    const hintStyle = { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: '0.875rem' };
    const alertStyle = { ...hintStyle, color: 'var(--dsw-alias-state-warn-label)' };
    const settingsHeading = { margin: 0, fontSize: '1rem', fontWeight: 650, lineHeight: 1.4 };
    const settingsCard = { ...card, ...stack, padding: 16 };
    const settingsBorder = '1px solid var(--dsw-alias-settings-card-stroke)';
    const settingsGrid = {
      ...stack, alignItems: 'start', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 21rem), 1fr))',
    };
    const settingsActions = { ...rowStyle, paddingBlockStart: 12, borderBlockStart: settingsBorder };
    const settingsStyles = `
      [data-dsh-router-settings] :is(button, input, select, textarea, summary):focus-visible {
        outline: 2px solid var(--dsw-alias-label-primary);
        outline-offset: 2px;
      }
      [data-dsh-router-settings] button:enabled:hover {
        --dsh-router-button-border: var(--dsw-alias-label-secondary);
      }
    `;

    function SettingsCard({ title, children }) {
      return h('section', { style: settingsCard }, h('h3', { style: settingsHeading }, title), children);
    }

    function Button({ primary, children, ...props }) {
      return h('button', {
        type: 'button', style: {
          ...buttonStyle,
          ...(primary ? { background: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-bg-module-platform)' } : {}),
          ...(props.disabled ? { cursor: 'default', opacity: 0.55 } : {}),
        },
        ...props,
      }, children);
    }
    function Select({ label, value, onChange, children, ...props }) {
      return h('label', { style: { display: 'grid', gap: 4, minWidth: 0 } },
        h('span', null, label),
        h('select', { value, onChange: event => onChange(event.target.value), style: inputStyle, ...props }, children));
    }
    function option(value, label) {
      return h('option', { key: value, value }, label);
    }
    function DraftField({ label, value, onChange, hint, error, multiline, ...props }) {
      const id = React.useId();
      const hintId = hint && `${id}-hint`;
      const errorId = error && `${id}-error`;
      return h('div', { style: { display: 'grid', gap: 4, minWidth: 0 } },
        h('label', { htmlFor: id }, label),
        h(multiline ? 'textarea' : 'input', {
          id, value, onChange: event => onChange(event.target.value),
          style: error ? { ...inputStyle, borderColor: 'var(--dsw-alias-state-warn-label)' } : inputStyle,
          'aria-describedby': [errorId, hintId].filter(Boolean).join(' ') || undefined,
          'aria-invalid': error ? true : undefined, ...props,
        }),
        hint ? h('p', { id: hintId, style: hintStyle }, hint) : null,
        error ? h('p', { id: errorId, style: alertStyle }, error) : null);
    }
    function routeKey(route) {
      return JSON.stringify([route.provider, route.model]);
    }
    function catalogRoutes(groups) {
      return groups.flatMap(group => group.models.map(model => ({
        provider: group.id, model: model.id, providerName: group.name, modelName: model.name,
        reasoning: model.reasoning,
      })));
    }
    function variantKey(route) {
      return JSON.stringify([route.provider, route.model, route.reasoningEffort ?? null]);
    }
    function reasoningVariants(route) {
      const efforts = route.reasoning?.efforts ?? [];
      return [route, ...efforts.map(effort => ({ ...route, reasoningEffort: effort.id }))];
    }
    function effortLabel(route, reasoning, t, automatic) {
      const id = route.reasoningEffort;
      const name = effort => reasoning?.efforts?.find(level => level.id === effort)?.name ?? effort;
      if (id !== undefined) return name(id);
      if (!reasoning?.efforts?.length) return undefined;
      if (automatic && !route.aaModelId && !route.benchmarks?.length) return t('autoEffort');
      const fallback = name(reasoning.defaultEffort);
      return fallback ? `${fallback} (${t('defaultEffort')})` : t('defaultEffort');
    }
    function modelOptions(groups, available, t, variants = false, automatic = false) {
      return groups.flatMap(group => {
        const models = available.filter(route => route.provider === group.id);
        return models.length ? [h('optgroup', { key: group.id, label: group.name }, models.map(route => {
          const effort = variants && effortLabel(route, route.reasoning, t, automatic);
          return option(variants ? variantKey(route) : routeKey(route), [route.modelName, effort].filter(Boolean).join(' · '));
        }))] : [];
      });
    }
    function routeLabel(route, catalog, t, automatic = false) {
      const match = catalog.find(item => routeKey(item) === routeKey(route));
      const base = match ? `${match.modelName} · ${match.providerName}` : `${route.model} · ${route.provider}`;
      const unavailable = match && route.reasoningEffort && !match.reasoning?.efforts?.some(level => level.id === route.reasoningEffort);
      return [base, effortLabel(route, match?.reasoning, t, automatic),
        match ? unavailable && t('effortUnavailable') : t('missing')].filter(Boolean).join(' · ');
    }
    function emptyPlan() {
      return { mode: 'smart_saving', candidates: [], regular: [], primary: [], ranking: { strategy: 'domain_balanced' } };
    }
    function smartDraft(plan) {
      if (!plan) return emptyPlan();
      const { branches, defaultBranch, free, ...rest } = plan;
      const groups = plan.mode === 'custom_branches' ? branches?.find(branch => branch.id === defaultBranch) : plan;
      return { ...rest, mode: 'smart_saving',
        regular: (plan.mode === 'free_first' ? free : groups?.regular) ?? [], primary: groups?.primary ?? [] };
    }
    function candidatePoolIds(plan) {
      return [...new Set([...plan.regular, ...plan.primary])];
    }
    function activeCandidates(plan) {
      const used = new Set([...candidatePoolIds(plan), plan.ranking?.anchor]);
      return plan.candidates.filter(candidate => used.has(candidate.id));
    }
    const overridePriceFields = ['inputPriceMicrosPerMillion', 'outputPriceMicrosPerMillion'];
    const defaultPriceFields = ['defaultInputPriceMicrosPerMillion', 'defaultOutputPriceMicrosPerMillion'];
    // Saved defaults remain readable for compatibility; only one price pair is editable.
    const candidateFields = ['aaModelId', 'benchmarks', ...overridePriceFields];
    const emptyRankingEdits = { candidates: {} };
    const benchmarkId = /^[a-z0-9][a-z0-9.-]{0,127}$/;
    const intelligenceIndexId = /^intelligence-index-v\d+\.\d+(?:\.\d+)?$/;
    const domainTimingMetrics = new Set(['aa-benchmark-estimated', 'aa-benchmark-wall-clock']);
    const benchmarkSettingKeys = ['benchmarkThresholds', 'benchmarkScales'];

    function hasValidTaskMeasurements(entry) {
      const { id, taskSeconds, timingMetric, taskCostMicros, inputTokensPerTask, outputTokensPerTask, turnsPerTask } = entry;
      if (!Number.isFinite(entry.score)) return false;
      if ((inputTokensPerTask === undefined) !== (outputTokensPerTask === undefined)) return false;
      for (const measurement of [inputTokensPerTask, outputTokensPerTask, turnsPerTask]) {
        if (measurement !== undefined && (!Number.isFinite(measurement) || measurement < 0)) return false;
      }
      if (taskCostMicros !== undefined && (!Number.isSafeInteger(taskCostMicros) || taskCostMicros < 0)) return false;
      if (taskSeconds === undefined || timingMetric === undefined) return taskSeconds === timingMetric;
      if (!Number.isFinite(taskSeconds) || taskSeconds <= 0) return false;
      return intelligenceIndexId.test(id) ? timingMetric === 'aa-index-estimated' : domainTimingMetrics.has(timingMetric);
    }
    function hasValidScale({ minScore, maxScore }) {
      return Number.isFinite(minScore) && Number.isFinite(maxScore) && maxScore > minScore
        && Number.isFinite(maxScore - minScore);
    }
    function readBenchmarkEntries(text, validEntry) {
      if (!text) return undefined;
      try {
        const values = JSON.parse(text);
        const ids = new Set();
        if (!Array.isArray(values) || values.length > 64) return null;
        for (const value of values) {
          if (!value || typeof value.id !== 'string' || !benchmarkId.test(value.id) || value.id !== value.id.trim()
            || ids.has(value.id) || !validEntry(value)) return null;
          ids.add(value.id);
        }
        return values;
      } catch {
        return null;
      }
    }
    const benchmarkSettingValidation = {
      benchmarkScales: entry => Object.keys(entry).length === 3 && hasValidScale(entry),
      benchmarkThresholds: entry => Object.keys(entry).length === 4
        && [entry.routine, entry.standard, entry.hard].every(Number.isFinite)
        && entry.routine <= entry.standard && entry.standard <= entry.hard,
    };
    function editedField(raw, current, invalid, parse, format = String) {
      if (raw === undefined) return { text: current === undefined ? '' : format(current), value: current };
      const value = parse(raw.trim());
      return { text: raw, value, error: value === null ? invalid : undefined };
    }
    function decisionTimeoutField(decision, raw) {
      if (decision?.type !== 'model' && decision?.type !== 'extension') return null;
      return editedField(raw, decision.timeoutMs, 'decisionTimeoutError', text => {
        if (!text) return undefined;
        if (!/^(?:\d+|\d*[.,]\d{1,3})$/.test(text)) return null;
        const ms = Math.round(Number(text.replace(',', '.')) * 1000);
        return ms >= 1 && ms <= 60000 ? ms : null;
      }, ms => String(ms / 1000));
    }
    function rankingEditsFor(plan, edits) {
      const domainBalanced = plan?.ranking?.strategy === 'domain_balanced';
      const scored = ['quality_first', 'cheapest_with_rating_guard'].includes(plan?.ranking?.strategy);
      const ratings = new Map();
      const benchmarkSettings = domainBalanced ? Object.fromEntries(benchmarkSettingKeys.map(key => [key,
        editedField(edits[key], plan.ranking[key], key + 'Error', text => readBenchmarkEntries(text, benchmarkSettingValidation[key]),
          value => JSON.stringify(value, null, 2)),
      ])) : null;
      const benchmarkSettingsDirty = benchmarkSettingKeys.some(key => edits[key] !== undefined);
      let invalid = benchmarkSettings ? Object.values(benchmarkSettings).some(field => field.error) : false;
      let dirty = domainBalanced && benchmarkSettingsDirty;
      const candidates = new Map();
      for (const candidate of plan ? activeCandidates(plan) : []) {
        const raw = Object.hasOwn(edits.candidates, candidate.id) ? edits.candidates[candidate.id] : {};
        if (scored) {
          const field = editedField(raw.quality, candidate.quality, 'ratingError', text =>
            /^(?:\d+|\d*[.,]\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text.replace(',', '.')) : null);
          if (field.value !== undefined && (!Number.isFinite(field.value) || field.value < 0 || field.value > 100)) field.error = 'ratingError';
          ratings.set(candidate.id, field);
          invalid ||= Boolean(field.error);
          dirty ||= raw.quality !== undefined && field.value !== candidate.quality;
        }
        if (!candidateFields.some(key => Object.hasOwn(raw, key))) continue;
        dirty = true;
        const fields = {};
        for (const key of candidateFields) {
          if (!Object.hasOwn(raw, key)) continue;
          let field;
          if (key === 'benchmarks') {
            field = editedField(raw[key], candidate[key], 'benchmarksError', text => readBenchmarkEntries(text, hasValidTaskMeasurements));
          } else if (key === 'aaModelId') {
            field = editedField(raw[key], candidate[key], 'aaModelIdError', text => text.length > 256 ? null : text || undefined);
          } else {
            field = editedField(raw[key], candidate[key], 'priceError', text => {
              const number = Number(text);
              return !text ? undefined : /^\d+$/.test(text) && Number.isSafeInteger(number) ? number : null;
            });
          }
          fields[key] = field;
          if (field.error) invalid = true;
        }
        candidates.set(candidate.id, fields);
      }
      if (scored) {
        // Legacy pools may contain unscored candidates. Only require a usable
        // rating in the pool and, for guarded pricing, a rated anchor.
        const pool = candidatePoolIds(plan);
        const hasRating = pool.some(id => Number.isFinite(ratings.get(id)?.value));
        for (const [id, field] of ratings) {
          if (field.value === undefined && (!hasRating || id === plan.ranking.anchor)) {
            field.error = 'ratingError';
            invalid = true;
          }
        }
      }
      return { domainBalanced, benchmarkSettings, benchmarkSettingsDirty, candidates, ratings, invalid, dirty };
    }
    function withRankingStrategy(plan, strategy, original) {
      if (strategy === (original?.strategy ?? 'manual')) return { ...plan, ranking: original };
      const affinity = plan.ranking?.cacheAffinity ? { cacheAffinity: true } : {};
      const ranking = strategy === 'manual' && !affinity.cacheAffinity ? undefined : { strategy, ...affinity };
      return { ...plan, ranking };
    }
    function reusableCandidate(plan, route) {
      return plan.candidates.find(item => variantKey(item) === variantKey(route));
    }
    function addCandidate(plan, field, route) {
      let candidate = reusableCandidate(plan, route);
      if (!candidate) {
        const ids = new Set(plan.candidates.map(item => item.id));
        let index = 1;
        while (ids.has(`candidate-${index}`)) index++;
        const { provider, model, reasoningEffort } = route;
        candidate = { id: `candidate-${index}`, provider, model, ...(reasoningEffort !== undefined && { reasoningEffort }) };
        plan = { ...plan, candidates: [...plan.candidates, candidate] };
      }
      if (field) return { ...plan, [field]: [...plan[field], candidate.id] };
      // A unified pool stays unified across publishes. Preserve a custom fallback list.
      const mirrored = plan.regular.length === plan.primary.length && plan.regular.every((id, i) => plan.primary[i] === id);
      const regular = [...plan.regular, candidate.id];
      return { ...plan, regular, primary: mirrored ? [...regular] : plan.primary };
    }
    function fillMissingGroups(plan) {
      if (plan.regular.length && plan.primary.length) return plan;
      const pool = candidatePoolIds(plan);
      return { ...plan, regular: plan.regular.length ? plan.regular : pool, primary: plan.primary.length ? plan.primary : pool };
    }
    function CandidateList({ t, field, plan, change, groups, catalog, canSelect }) {
      const label = t(field ?? 'poolTitle');
      const automatic = plan.ranking?.strategy === 'domain_balanced';
      const ids = field ? plan[field] : candidatePoolIds(plan);
      const lookup = new Map(plan.candidates.map(candidate => [candidate.id, candidate]));
      const included = new Set(ids.map(id => variantKey(lookup.get(id))));
      const existing = route => reusableCandidate(plan, route);
      const activeIds = new Set(activeCandidates(plan).map(candidate => candidate.id));
      const available = ids.length < 64 ? catalog.flatMap(reasoningVariants).filter(route => !included.has(variantKey(route)) &&
        (activeIds.size < 64 || activeIds.has(existing(route)?.id))) : [];
      const groupRef = React.useRef(null);
      const headingId = React.useId();
      const focusIndex = React.useRef(null);
      const occurrences = new Map();
      React.useLayoutEffect(() => {
        if (focusIndex.current === null) return;
        const buttons = groupRef.current?.querySelectorAll('[data-remove-model]');
        (buttons?.[focusIndex.current] ?? groupRef.current)?.focus();
        focusIndex.current = null;
      }, [ids]);
      function reorder(from, to) {
        const next = ids.slice();
        [next[from], next[to]] = [next[to], next[from]];
        if (to === 0 || to === ids.length - 1) focusIndex.current = to;
        change({ ...plan, [field]: next });
      }
      return h('section', { ref: groupRef, tabIndex: -1, 'aria-labelledby': headingId, style: settingsCard },
        h(field ? 'h4' : 'h3', { id: headingId, style: field ? { ...settingsHeading, fontSize: '0.9375rem' } : settingsHeading }, label),
        field ? null : h('p', { style: hintStyle }, t('poolHint')),
        !field && ids.length ? h('details', null,
          h('summary', { style: { cursor: 'pointer' } }, t('poolFallback')),
          h('ol', { style: { overflowWrap: 'anywhere' } }, (plan.primary.length ? plan.primary : ids).map((id, index) =>
            h('li', { key: index }, routeLabel(lookup.get(id), catalog, t, automatic))))) : null,
        ids.length ? h(field ? 'ol' : 'ul', { role: field ? undefined : 'list',
          style: { ...stack, gap: 0, paddingInlineStart: field ? 22 : 0, listStyle: field ? undefined : 'none', margin: 0 } }, ids.map((id, index) => {
          const candidate = lookup.get(id);
          const name = routeLabel(candidate, catalog, t, automatic);
          const occurrence = occurrences.get(id) ?? 0;
          occurrences.set(id, occurrence + 1);
          return h('li', { key: JSON.stringify([id, occurrence]), style: { paddingBlock: 8, borderBlockEnd: settingsBorder } },
            h('div', { style: rowStyle },
              h('span', { style: { flex: '1 1 12rem', minWidth: 0, overflowWrap: 'anywhere' } }, name),
              h('div', { style: rowStyle },
                field ? h(Button, { disabled: index === 0, onClick: () => reorder(index, index - 1), 'aria-label': `${t('up')} ${name}` }, t('up')) : null,
                field ? h(Button, { disabled: index === ids.length - 1, onClick: () => reorder(index, index + 1), 'aria-label': `${t('down')} ${name}` }, t('down')) : null,
                h(Button, { 'data-remove-model': '', 'aria-label': `${t('remove')} ${name}`, onClick: () => {
                  focusIndex.current = Math.min(index, ids.length - 2);
                  if (field) change({ ...plan, [field]: ids.filter((_, at) => at !== index) });
                  else change({ ...plan,
                    regular: plan.regular.filter(candidateId => candidateId !== id),
                    primary: plan.primary.filter(candidateId => candidateId !== id),
                  });
                } }, t('remove')))));
        })) : h('p', { style: hintStyle }, t(field ? 'groupEmpty' : 'poolEmpty')),
        h(Select, {
          label: t('addModel'), 'aria-label': `${label} · ${t('addModel')}`, value: '', disabled: !canSelect || !available.length,
          onChange: value => {
            const route = available.find(item => variantKey(item) === value);
            if (route) change(addCandidate(plan, field, route));
          },
        }, option('', t('choose')), modelOptions(groups, available, t, true, automatic)));
    }
    const unavailableSnapshot = { status: 'unavailable' };
    function cachedSnapshotLookup(getRemote) {
      const snapshots = new Map();
      const listeners = new Set();
      let revision = 0;
      let importedAt;
      return {
        lookup(provider, model, effort, variant) {
          const key = JSON.stringify([provider, model, effort, variant]);
          const cached = snapshots.get(key);
          if (cached) return cached;
          const discardFailed = () => {
            if (snapshots.get(key) === request) snapshots.delete(key);
            return unavailableSnapshot;
          };
          const request = getRemote.then(remote => remote?.lookup(provider, model, effort, variant))
            .then(response => response?.ok && response.value ? response.value : discardFailed())
            .catch(discardFailed);
          snapshots.set(key, request);
          if (snapshots.size > 1024) snapshots.delete(snapshots.keys().next().value);
          return request;
        },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        getSnapshot() { return revision; },
        observeStatus(status, force = false) {
          const changed = snapshots.size > 0 && importedAt !== status.importedAt;
          importedAt = status.importedAt;
          if (force || changed) this.invalidate();
        },
        invalidate() {
          snapshots.clear();
          revision++;
          for (const listener of listeners) listener();
        },
      };
    }
    function useBenchmarkSnapshot(lookup, provider, model, effort, variant, extraEfforts) {
      const effortKey = JSON.stringify(extraEfforts);
      const queryKey = JSON.stringify([provider, model, effort, variant, effortKey]);
      const [view, setView] = React.useState(null);
      React.useEffect(() => {
        if (!lookup) return;
        let current = true;
        const additional = JSON.parse(effortKey);
        Promise.all([lookup(provider, model, effort, variant), ...additional.map(id => lookup(provider, model, id, ''))])
          .then(([base, ...matches]) => {
            if (!current) return;
            const alternatives = matches.flatMap((match, index) => match.status === 'matched' && match.benchmarks?.length
              ? [{ effort: additional[index], match }] : []).slice(0, 8); // Matches the Host's per-candidate expansion cap.
            if (alternatives.length && effort && base.status === 'matched' && base.benchmarks?.length) alternatives.unshift({ effort, match: base });
            const value = alternatives.length ? { status: 'variants', alternatives } : base;
            setView({ queryKey, lookup, value });
          });
        return () => { current = false; };
      }, [lookup, provider, model, effort, variant, effortKey, queryKey]);
      return view?.queryKey === queryKey && view.lookup === lookup ? view.value : lookup ? { status: 'loading' } : unavailableSnapshot;
    }
    function SnapshotEvidence({ t, snapshot, reasoning }) {
      if (snapshot.status === 'variants') {
        return h('div', { style: stack },
          h('p', { style: hintStyle }, t('aaVariantsHint')),
          snapshot.alternatives.map(({ effort, match }) => h('details', { key: effort },
            h('summary', { style: { cursor: 'pointer', overflowWrap: 'anywhere' } },
              `${reasoning?.efforts?.find(level => level.id === effort)?.name ?? effort} · ${match.modelId}`),
            h(SnapshotEvidence, { t, snapshot: match }))));
      }
      if (snapshot.status !== 'matched') {
        return h('div', { role: 'status', style: hintStyle },
          h('p', { style: hintStyle }, t(`aaLookup_${snapshot.status}`)),
          snapshot.candidateIds?.length ? h('ul', null, snapshot.candidateIds.map(id => h('li', { key: id }, h('code', null, id)))) : null);
      }
      return h('div', { style: stack },
        h('strong', null, t('aaEvidence')),
        h(HistoryFacts, { facts: [[t('aaSource'), 'Artificial Analysis'], [t('aaVariant'), snapshot.modelId],
          [t('aaEffort'), snapshot.effort], [t('aaSnapshotDate'), snapshot.snapshotDate], [t('aaBenchmarkCount'), snapshot.benchmarks?.length],
          [t('defaultInputPriceMicrosPerMillion'), snapshot.inputPriceMicrosPerMillion],
          [t('defaultOutputPriceMicrosPerMillion'), snapshot.outputPriceMicrosPerMillion]] }),
        snapshot.benchmarks?.length ? h('details', null,
          h('summary', { style: { cursor: 'pointer' } }, t('aaSnapshotData')),
          h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0 } }, JSON.stringify(snapshot.benchmarks, null, 2))) : null,
        h('p', { style: hintStyle }, t('aaOverrides')));
    }
    function useOpenOnError(invalid) {
      const disclosure = React.useRef(null);
      React.useLayoutEffect(() => {
        if (invalid && disclosure.current) disclosure.current.open = true;
      }, [invalid]);
      return disclosure;
    }
    function previewEfforts(plan, candidate, reasoning, effort) {
      // A primary candidate may execute without any regular bindings present.
      const group = plan.primary.includes(candidate.id) ? plan.primary : candidatePoolIds(plan);
      const pinned = new Set(plan.candidates.filter(other => group.includes(other.id) && routeKey(other) === routeKey(candidate))
        .map(other => other.reasoningEffort));
      return (reasoning?.efforts ?? []).map(level => level.id).filter(id => id !== effort && !pinned.has(id));
    }
    function CandidateEvidence({ t, candidate, plan, automatic, catalog, catalogSettled, fields, edit, lookupBenchmark }) {
      const invalid = fields && Object.values(fields).some(field => field.error);
      const disclosure = useOpenOnError(invalid);
      const [checkedAlias, setCheckedAlias] = React.useState(null);
      const storedVariant = candidate.aaModelId ?? '';
      const aliasEdit = fields?.aaModelId;
      const checked = aliasEdit && !aliasEdit.error && aliasEdit.text === checkedAlias?.text;
      const displayVariant = checked ? aliasEdit.value ?? '' : storedVariant;
      const catalogRoute = catalog.find(route => routeKey(route) === routeKey(candidate));
      const reasoning = catalogRoute?.reasoning;
      const effort = candidate.reasoningEffort ?? reasoning?.defaultEffort ?? '';
      const manualBenchmarks = fields?.benchmarks && !fields.benchmarks.error ? fields.benchmarks.value : candidate.benchmarks;
      const autoReasoning = automatic && !displayVariant && candidate.reasoningEffort === undefined && !manualBenchmarks?.length;
      const extraEfforts = autoReasoning ? previewEfforts(plan, candidate, reasoning, effort) : [];
      const needsCatalog = candidate.reasoningEffort === undefined && !catalogRoute && !catalogSettled;
      const result = useBenchmarkSnapshot(needsCatalog ? undefined : lookupBenchmark, candidate.provider, candidate.model, effort, displayVariant, extraEfforts);
      const snapshot = needsCatalog ? { status: 'loading' } : result;
      function input(key, props = {}) {
        const field = fields?.[key];
        const saved = candidate[key];
        const fallback = saved === undefined ? '' : key === 'benchmarks' ? JSON.stringify(saved, null, 2) : String(saved);
        return h(DraftField, { key, label: t(key), value: field?.text ?? fallback,
          error: field?.error && t(field.error), onChange: text => edit(candidate.id, key, text), ...props });
      }
      return h('details', { ref: disclosure, style: { borderBlockStart: '1px solid var(--dsw-alias-settings-card-stroke)', paddingBlockStart: 8 } },
        h('summary', { style: { cursor: 'pointer', overflowWrap: 'anywhere' } }, routeLabel(candidate, catalog, t, autoReasoning),
          invalid ? h('span', { style: alertStyle }, ` · ${t('evidenceInvalid')}`) : null,
          ['matched', 'missing', 'ambiguous', 'variants'].includes(snapshot.status)
            ? h('span', { style: hintStyle }, ` · ${t({ matched: 'aaMatched', missing: 'aaMissing', ambiguous: 'aaAmbiguous', variants: 'aaVariants' }[snapshot.status])}`,
              snapshot.status === 'variants' ? ` (${snapshot.alternatives.length})` : null) : null),
        h('div', { style: { ...stack, marginBlockStart: 8 } },
          automatic && candidate.reasoningEffort === undefined && reasoning?.efforts?.length
            ? h('p', { style: hintStyle }, t('aaOverrideEffortHint')) : null,
          input('aaModelId', { spellCheck: false, hint: t('aaModelIdHint') }),
          aliasEdit && !checked && !aliasEdit.error && (aliasEdit.value ?? '') !== storedVariant
            ? h('div', null, h(Button, { onClick: () => setCheckedAlias({ text: aliasEdit.text }) }, t('applyAaModelId'))) : null,
          h(SnapshotEvidence, { t, snapshot, reasoning }),
          input('benchmarks', { multiline: true, rows: 4, spellCheck: false, hint: t('benchmarksHint') }),
          defaultPriceFields.some(key => candidate[key] !== undefined) ? h('p', { style: hintStyle },
            `${t('savedDefaults')}: ${defaultPriceFields.map(key => candidate[key] ?? t('unknown')).join(' / ')}`) : null,
          h('div', { style: metricGrid }, overridePriceFields.map(key => input(key, { inputMode: 'numeric' }))),
          candidate.quoteMicros === undefined ? null : h('p', { style: hintStyle }, `${t('fixedQuote')} ${candidate.quoteMicros}`)));
    }
    const metricGrid = { ...stack, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 11rem), 1fr))' };
    function StrategySelect({ t, strategy, original, onChange }) {
      const strategies = new Set(['manual', 'domain_balanced', original?.strategy, strategy]);
      strategies.delete(undefined);
      return h(Select, { label: t('autoRanking'), value: strategy, onChange },
        [...strategies].map(value => option(value, t(`strategy_${value}`))));
    }
    function BenchmarkFields({ t, plan, catalog, catalogSettled, rankingEdits, editBenchmarkSetting, editCandidate, lookupBenchmark, snapshotImport }) {
      const { domainBalanced, benchmarkSettings, benchmarkSettingsDirty } = rankingEdits;
      const candidates = activeCandidates(plan).filter(candidate => candidate.id !== plan.ranking?.anchor
        || plan.regular.includes(candidate.id) || plan.primary.includes(candidate.id) || rankingEdits.candidates.has(candidate.id));
      const disclosure = useOpenOnError(rankingEdits.invalid);
      const hasManualScores = candidates.some(candidate => {
        const edit = rankingEdits.candidates.get(candidate.id)?.benchmarks;
        return (edit ? edit.value : candidate.benchmarks)?.length > 0;
      });
      return h(SettingsCard, { title: t('benchmarkSettings') },
        !domainBalanced && (rankingEdits.candidates.size || benchmarkSettingsDirty)
          ? h('p', { style: hintStyle }, t('pendingDomainEdits')) : null,
        h(SnapshotImport, { ...snapshotImport, t, warnMissing: domainBalanced && !hasManualScores }),
        domainBalanced || rankingEdits.candidates.size ? h('details', { ref: disclosure, style: { paddingBlockStart: 12, borderBlockStart: settingsBorder } },
          h('summary', { style: { cursor: 'pointer' } }, t('advanced'),
            rankingEdits.invalid ? ` · ${t('evidenceInvalid')}` : null),
          h('div', { style: { ...stack, marginBlockStart: 12 } },
          h('p', { style: hintStyle }, t('advancedHint')),
          domainBalanced ? benchmarkSettingKeys.map(key => h(DraftField, {
            key, label: t(key), value: benchmarkSettings[key].text, multiline: true, rows: 3, spellCheck: false,
            hint: t(key + 'Hint'), error: benchmarkSettings[key].error && t(benchmarkSettings[key].error),
            onChange: text => editBenchmarkSetting(key, text),
          })) : null,
          h('strong', null, t('evidence')),
          h('p', { style: hintStyle }, t(candidates.length ? 'evidenceHint' : 'noEvidenceCandidates')),
          candidates.length ? h(React.Fragment, null,
            h('p', { style: hintStyle }, t('benchmarkCoverage')),
            h('p', { style: hintStyle }, t('priceHint'))) : null,
          candidates.map(candidate => h(CandidateEvidence, { key: candidate.id, t, candidate, plan, automatic: domainBalanced, catalog, catalogSettled,
            fields: rankingEdits.candidates.get(candidate.id), edit: editCandidate, lookupBenchmark })))) : null);
    }
    function PlanFields({ t, plan, change, catalog, ranking, decisionTimeout, editDecisionTimeout }) {
      const routes = catalogRoutes(catalog.groups);
      const decision = plan.decision;
      const decisionValue = decision?.type === 'model' ? routeKey(decision) : decision?.type === 'extension' ? 'extension' : '';
      const selectable = catalog.status === 'ready' ? routes : [];
      const retainedRules = plan.budgetMicros !== undefined || (plan.ranking && plan.ranking.strategy !== 'domain_balanced'
        && (plan.ranking.strategy !== 'manual' || plan.ranking.cacheAffinity));
      const strategy = plan.ranking?.strategy ?? 'manual';
      const candidateListProps = { t, plan, change, groups: catalog.groups, catalog: routes, canSelect: catalog.status === 'ready' };
      const decisionControls = h('div', { style: settingsGrid },
        h(Select, {
          label: t('decisionModel'), value: decisionValue,
          onChange(value) {
            if (value === '') return change({ ...plan, decision: undefined });
            const route = routes.find(item => routeKey(item) === value);
            if (route && catalog.status === 'ready') {
              const { provider, model } = route;
              const previous = decision?.type === 'model' ? decision : {};
              change({ ...plan, decision: { ...previous, type: 'model', provider, model } });
            }
          },
        }, option('', t('heuristic')),
        decision?.type === 'extension' ? option('extension', t('savedExtension')) : null,
        decision?.type === 'model' && !selectable.some(route => routeKey(route) === decisionValue)
          ? h('option', { value: decisionValue, disabled: true }, routeLabel(decision, routes, t)) : null,
        modelOptions(catalog.groups, selectable, t)),
        decisionTimeout ? h(DraftField, {
          label: t('decisionTimeout'), value: decisionTimeout.text, onChange: editDecisionTimeout,
          inputMode: 'decimal', placeholder: '5', hint: t('decisionTimeoutHint'),
          error: decisionTimeout.error && t(decisionTimeout.error),
        }) : null);
      return h(React.Fragment, null,
        h(SettingsCard, { title: t('decisionSettings') },
          h(StrategySelect, { t, strategy, original: ranking.original, onChange: ranking.changeStrategy }),
          strategy === 'domain_balanced' ? h('p', { style: hintStyle }, t('domainHint')) : null,
          decisionControls,
          strategy === 'domain_balanced' ? h('p', { style: hintStyle }, t('decisionProfileHint')) : null,
          decisionValue ? h('p', { style: hintStyle }, t('decisionPrivacy')) : null,
          retainedRules ? h('p', { style: alertStyle }, t('retainedRules')) : null),
        strategy === 'domain_balanced' ? h(CandidateList, candidateListProps) : h('section', { style: stack },
          h('h3', { style: settingsHeading }, t('candidatesTitle')),
          h('p', { style: hintStyle }, t('groupHint')),
          h('div', { style: settingsGrid }, ['regular', 'primary'].map(field => h(CandidateList, {
            ...candidateListProps, key: field, field,
          })))),
        ranking.rankingEdits.ratings.size ? h('section', { style: stack },
          h('h3', { style: settingsHeading }, t('ratings')),
          h('div', { style: metricGrid }, activeCandidates(plan).map(candidate => {
            const field = ranking.rankingEdits.ratings.get(candidate.id);
            const label = routeLabel(candidate, routes, t);
            return h(DraftField, { key: candidate.id, inputMode: 'decimal', value: field.text,
              label: candidate.id === plan.ranking.anchor ? `${label} · ${t('anchor')}` : label,
              hint: !field.error && field.value === undefined ? t('unrated') : undefined,
              error: field.error && t(field.error), onChange: text => ranking.editCandidate(candidate.id, 'quality', text) });
          }))) : null,
        h(BenchmarkFields, { t, plan, catalog: routes, catalogSettled: catalog.status !== 'loading', ...ranking }));
    }
    // DSH rc.5 drops the Host transform callback when serializing the Config
    // schema. Read the accepted raw namespace in the shared mirror and let the
    // native settings endpoint validate and persist the complete plan.
    const settingsEntry = 'dsh-router';
    const findNamespace = view => view?.namespaces.find(row => row.ns === settingsEntry);
    const isPlan = plan => plan === null || (plan && typeof plan.mode === 'string' && Array.isArray(plan.candidates));
    const listen = source => listener => source.subscribe(listener);
    const readSnapshot = source => () => source.getSnapshot();
    function useSnapshot(source) {
      const [subscribe, getSnapshot] = React.useMemo(() => [listen(source), readSnapshot(source)], [source]);
      return React.useSyncExternalStore(subscribe, getSnapshot);
    }
    function useCatalog(load) {
      const [attempt, setAttempt] = React.useState(0);
      const [catalog, setCatalog] = React.useState({ groups: [], status: 'loading' });
      React.useEffect(() => {
        let current = true;
        setCatalog(previous => ({ ...previous, status: 'loading' }));
        Promise.resolve().then(load).then(result => {
          if (!current) return;
          if (!result.ok) throw Error(result.error.message);
          const groups = result.value.groups.filter(group => group.id !== settingsEntry && group.models.length);
          const failures = result.value.failures.filter(provider => provider.id !== settingsEntry);
          setCatalog({ groups, status: 'ready', failures });
        }).catch(() => { if (current) setCatalog(previous => ({ ...previous, status: 'error' })); });
        return () => { current = false; };
      }, [load, attempt]);
      return { ...catalog, refresh: () => setAttempt(value => value + 1) };
    }
    function planToPublish(plan, t, rankingEdits, decisionTimeout) {
      if (plan === null) return null;
      if (rankingEdits.invalid) throw Error(t('rankingInvalid'));
      if (decisionTimeout?.error) throw Error(t(decisionTimeout.error));
      if (decisionTimeout && decisionTimeout.value !== plan.decision.timeoutMs) {
        const { timeoutMs, ...decision } = plan.decision;
        if (decisionTimeout.value !== undefined) decision.timeoutMs = decisionTimeout.value;
        plan = { ...plan, decision };
      }
      if (rankingEdits.domainBalanced) {
        if (!candidatePoolIds(plan).length) throw Error(t('poolEmpty'));
        plan = fillMissingGroups(plan);
      } else {
        for (const field of ['regular', 'primary']) {
          if (!plan[field].length) throw Error(`${t(field)} · ${t('groupHint')}`);
        }
      }
      const candidates = activeCandidates(plan).map(({ tools, ...candidate }) => {
        const rating = rankingEdits.ratings.get(candidate.id);
        if (rating?.value !== undefined) candidate.quality = rating.value;
        const fields = rankingEdits.candidates.get(candidate.id);
        for (const [key, { value }] of Object.entries(fields ?? {})) {
          if (value === undefined) delete candidate[key];
          else candidate[key] = value;
        }
        return candidate;
      });
      if (!rankingEdits.domainBalanced) return { ...plan, candidates };
      const ranking = { ...plan.ranking };
      delete ranking.weights;
      delete ranking.qualityTolerance;
      for (const [key, { value }] of Object.entries(rankingEdits.benchmarkSettings)) {
        if (value === undefined) delete ranking[key];
        else ranking[key] = value;
      }
      return { ...plan, candidates, ranking };
    }
    const maxSnapshotBytes = 32 * 1024 * 1024;
    function snapshotError(code, isStatus = false) {
      if (code === 'remote-access/denied') return isStatus ? 'snapshotStatusDenied' : 'snapshotDenied';
      if (code === 'dsh-router/snapshot-invalid') return 'snapshotInvalid';
      if (code === 'dsh-router/snapshot-too-large') return 'snapshotTooLarge';
      return 'snapshotUnavailable';
    }
    function SnapshotImport({ t, mirror, writable, getStatus, importSnapshot, benchmarkCache, warnMissing }) {
      const [status, setStatus] = React.useState({ value: null, loading: true, error: null });
      const [notice, setNotice] = React.useState(null);
      const [importing, setImporting] = React.useState(false);
      const revision = useSnapshot(benchmarkCache);
      const request = React.useRef(null);
      const inFlight = React.useRef(false);
      const inputId = React.useId();
      const hintId = React.useId();
      const statusId = React.useId();
      const noticeId = React.useId();
      React.useEffect(() => () => { request.current = null; }, []);
      React.useEffect(() => {
        let current = true;
        setStatus(previous => ({ ...previous, loading: true, error: null }));
        Promise.resolve().then(getStatus).then(response => {
          if (!current) return;
          if (response?.ok && ['empty', 'available'].includes(response.value?.status)) {
            benchmarkCache.observeStatus(response.value);
            setStatus({ value: response.value, loading: false, error: null });
          } else {
            setStatus(previous => ({ ...previous, loading: false, error: snapshotError(response?.error?.code, true) }));
          }
        }).catch(() => {
          if (current) setStatus(previous => ({ ...previous, loading: false, error: 'snapshotUnavailable' }));
        });
        return () => { current = false; };
      }, [benchmarkCache, getStatus, revision]);
      async function selectFile(event) {
        const input = event.currentTarget;
        const file = input.files?.[0];
        input.value = '';
        if (!file || inFlight.current || !mirror.getSnapshot().view?.writable) return;
        const token = {};
        request.current = token;
        const show = kind => { if (request.current === token) setNotice(kind); };
        if (file.size > maxSnapshotBytes) {
          show('snapshotTooLarge');
          return;
        }
        inFlight.current = true;
        setImporting(true);
        show('snapshotImporting');
        try {
          let bytes;
          try { bytes = await file.arrayBuffer(); }
          catch { show('snapshotReadFailed'); return; }
          if (bytes.byteLength > maxSnapshotBytes) {
            show('snapshotTooLarge');
            return;
          }
          let json;
          try { json = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
          catch { show('snapshotInvalid'); return; }
          if (request.current !== token) return;
          if (!mirror.getSnapshot().view?.writable) {
            show('snapshotDenied');
            return;
          }
          const response = await importSnapshot(json);
          if (response?.ok && response.value?.status === 'imported') {
            benchmarkCache.observeStatus(response.value, true);
            if (request.current === token) {
              setStatus({ value: response.value, loading: false, error: null });
              show('snapshotImported');
            }
          } else {
            show(snapshotError(response?.error?.code));
          }
        } catch {
          show('snapshotUnavailable');
        } finally {
          inFlight.current = false;
          if (request.current === token) setImporting(false);
        }
      }
      const failed = ['snapshotInvalid', 'snapshotTooLarge', 'snapshotReadFailed', 'snapshotUnavailable', 'snapshotDenied'].includes(notice);
      const current = status.value;
      const currentText = !current ? null : current.status === 'empty' ? t('snapshotEmpty')
        : `${t(status.error ? 'snapshotLastKnown' : 'snapshotAvailable')} · ${t('snapshotModelCount')}: ${current.modelCount} · ${t('aaSnapshotDate')}: ${current.capturedAt}`;
      return h('div', { style: { display: 'grid', gap: 4 } },
        h('details', null,
          h('summary', { style: { cursor: 'pointer' } }, t('snapshotManage')),
          h('div', { style: { ...stack, marginBlockStart: 8 } },
            h('p', { id: hintId, style: hintStyle }, t('snapshotHint')),
            h('label', { htmlFor: inputId }, t('snapshotChoose')),
            h('input', { id: inputId, type: 'file', accept: 'application/json,.json', onChange: selectFile,
              onClick: event => { if (inFlight.current) event.preventDefault(); }, disabled: !writable,
              'aria-disabled': importing || undefined, 'aria-describedby': `${hintId} ${statusId} ${noticeId}`,
              style: { ...inputStyle, ...(!writable || importing ? { opacity: 0.55 } : {}) } }))),
        h('p', { id: statusId, role: 'status', style: hintStyle }, currentText,
          status.loading ? `${currentText ? ' · ' : ''}${t('snapshotChecking')}` : null),
        status.error ? h('p', { role: 'alert', style: alertStyle }, t(status.error)) : null,
        warnMissing && current?.status === 'empty' && !status.loading && !status.error
          ? h('p', { style: alertStyle }, t('missingEvidence')) : null,
        h('div', { id: noticeId, role: failed ? 'alert' : 'status', style: failed ? alertStyle : hintStyle }, notice && t(notice)));
    }
    function RouterSettings({ t, mirror, mutate, describe, loadCatalog, benchmarkCache, getSnapshotStatus, importSnapshot }) {
      const snapshot = useSnapshot(mirror);
      const benchmarkRevision = useSnapshot(benchmarkCache);
      const lookupBenchmark = React.useMemo(() => (...args) => benchmarkCache.lookup(...args), [benchmarkCache, benchmarkRevision]);
      const current = findNamespace(snapshot.view);
      const published = current?.value?.plan ?? null;
      const ready = current && isPlan(published) && Number.isSafeInteger(current.revision);
      const writable = snapshot.view?.writable === true;
      const catalog = useCatalog(loadCatalog);
      const snapshotImportProps = { mirror, writable, getStatus: getSnapshotStatus, importSnapshot, benchmarkCache };
      const [draft, setDraft] = React.useState(null);
      const [notice, setNotice] = React.useState(null);
      const [busy, setBusy] = React.useState(null);
      const inFlight = React.useRef(false);
      const plan = draft ? draft.plan : published;
      const stale = draft !== null && (notice?.kind === 'conflict' || ready && current.revision !== draft.revision);
      const legacy = ready && plan && plan.mode !== 'smart_saving';
      const rankingEdits = rankingEditsFor(!legacy && ready ? plan : null, draft?.edits ?? emptyRankingEdits);
      const decisionTimeout = decisionTimeoutField(!legacy && ready ? plan?.decision : null, draft?.edits.decisionTimeout);
      const timeoutChanged = decisionTimeout && decisionTimeout.value !== plan.decision.timeoutMs;
      const dirty = draft !== null && (rankingEdits.dirty || timeoutChanged || JSON.stringify(plan) !== JSON.stringify(draft.base));
      const canPublish = ready && writable && !busy && !stale && dirty && !rankingEdits.invalid && !decisionTimeout?.error;
      const catalogMessage = catalog.status === 'loading' ? 'catalogLoading'
        : catalog.status === 'error' ? 'catalogUnavailable'
          : catalog.failures?.length ? 'catalogPartial' : !catalog.groups.length ? 'catalogEmpty' : null;

      function updateDraft(update) {
        if (inFlight.current || !ready || !writable) return;
        setNotice(state => state?.kind === 'conflict' ? state : null);
        setDraft(prev => update(prev ?? { plan: published, base: published, revision: current.revision, edits: emptyRankingEdits }));
      }
      function change(plan) {
        updateDraft(prev => ({ ...prev, plan }));
      }
      function changeStrategy(strategy) {
        updateDraft(prev => ({ ...prev, plan: withRankingStrategy(prev.plan, strategy, prev.base?.ranking) }));
      }
      function editDecisionTimeout(text) {
        updateDraft(prev => ({ ...prev, edits: { ...prev.edits, decisionTimeout: text } }));
      }
      function editBenchmarkSetting(key, text) {
        updateDraft(prev => ({ ...prev, edits: { ...prev.edits, [key]: text } }));
      }
      function editCandidate(id, key, text) {
        updateDraft(prev => {
          const candidates = prev.edits.candidates;
          const values = Object.hasOwn(candidates, id) ? candidates[id] : {};
          return { ...prev, edits: { ...prev.edits, candidates: { ...candidates, [id]: { ...values, [key]: text } } } };
        });
      }
      async function reload() {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy('loading');
        try {
          if (!mirror.getSnapshot().view) {
            await mirror.ensure();
            return;
          }
          const response = await describe();
          if (!response.ok) throw Error(response.error.message);
          const latest = findNamespace(response.value);
          if (!latest) throw Error(t('unavailable'));
          mergeNamespace(mirror, latest);
          setDraft(null);
          setNotice(null);
        } catch (error) {
          setNotice({ kind: stale ? 'conflict' : 'loadFailed', message: error.message });
        } finally {
          inFlight.current = false;
          setBusy(null);
        }
      }
      async function publish(event) {
        event.preventDefault();
        if (inFlight.current || !canPublish) return;
        const live = mirror.getSnapshot();
        if (!live.view?.writable || findNamespace(live.view)?.revision !== draft.revision) {
          setNotice({ kind: 'conflict' });
          return;
        }
        let value;
        try { value = planToPublish(plan, t, rankingEdits, decisionTimeout); }
        catch (error) { setNotice({ kind: 'invalid', message: error.message }); return; }
        inFlight.current = true;
        setBusy('publishing');
        setNotice(null);
        try {
          const response = await mutate([{ op: 'set', path: ['plan'], value }], draft.revision);
          if (!response.ok) {
            const { code, message } = response.error;
            setNotice(code === 'settings/conflict' ? { kind: 'conflict' } : { kind: 'rejected', message });
            return;
          }
          mergeNamespace(mirror, response.value);
          setDraft(null);
          setNotice({ kind: value === null ? 'cleared' : 'published' });
        } catch {
          setNotice({ kind: 'rejected' });
        } finally {
          inFlight.current = false;
          setBusy(null);
        }
      }
      return h('section', { 'data-dsh-router-settings': 'true', style: { ...stack, gap: 20, maxWidth: 900 } },
        h('style', null, settingsStyles),
        h('header', { style: { ...rowStyle, justifyContent: 'space-between', alignItems: 'start' } },
          h('div', { style: { ...stack, gap: 6, flex: '1 1 18rem' } },
            h('h2', { style: { ...settingsHeading, fontSize: '1.25rem' } }, t('title')),
            h('p', { style: hintStyle }, t('intro'))),
          ready ? h(Button, {
            onClick: () => { catalog.refresh(); benchmarkCache.invalidate(); }, disabled: catalog.status === 'loading',
          }, t('refresh')) : null),
        !ready ? h('div', { style: stack },
          h('p', { role: snapshot.error || snapshot.view ? 'alert' : 'status', style: hintStyle },
            t(snapshot.error ? 'loadFailed' : snapshot.view ? 'unavailable' : 'loading')),
          (snapshot.error || snapshot.view) && !stale ? h('div', null, h(Button, { onClick: reload, disabled: Boolean(busy) }, t('retry'))) : null) : null,
        ready && !writable ? h('p', { role: 'status', style: hintStyle }, t('readOnly')) : null,
        ready && catalogMessage ? h('p', { role: catalog.status === 'error' ? 'alert' : 'status', style: hintStyle },
          t(catalogMessage), catalogMessage === 'catalogPartial' ? ` · ${catalog.failures.map(provider => provider.name).join(' / ')}` : null) : null,
        ready && plan === null && !draft ? h('div', { style: stack },
          h('p', { style: hintStyle }, t('noPlan')),
          writable ? h('div', null, h(Button, { primary: true, onClick: () => change(emptyPlan()) }, t('create'))) : null) : null,
        legacy ? h('div', { style: stack }, h('p', { style: hintStyle }, t('legacy')),
          writable ? h('div', { style: rowStyle },
            h(Button, { primary: true, onClick: () => change(smartDraft(plan)) }, t('migrate')),
            h(Button, { onClick: () => change(null) }, t('clear'))) : null) : null,
        (!legacy && (ready && plan || draft)) ? h('form', { style: { ...stack, gap: 20 }, onSubmit: publish, noValidate: true, 'aria-busy': busy === 'publishing' },
          plan === null ? h('p', { role: 'status', style: alertStyle }, t('clearWarning'))
            : h('fieldset', { disabled: !ready || !writable || Boolean(busy), style: { ...stack, gap: 20, margin: 0, padding: 0, border: 0, minInlineSize: 0 } },
              h(PlanFields, { t, plan, change, catalog, decisionTimeout, editDecisionTimeout,
                ranking: { original: (draft ? draft.base : published)?.ranking, rankingEdits, changeStrategy, editBenchmarkSetting,
                  editCandidate, lookupBenchmark, snapshotImport: snapshotImportProps },
              })),
          stale ? h('p', { role: 'alert', style: alertStyle }, t('conflict')) : null,
          rankingEdits.invalid ? h('p', { role: 'status', style: alertStyle }, t('rankingInvalid')) : null,
          decisionTimeout?.error ? h('p', { role: 'status', style: alertStyle },
            t('decisionTimeout'), ' · ', t(decisionTimeout.error)) : null,
          draft ? h('div', { style: settingsActions },
            h(Button, { primary: true, type: 'submit', disabled: !canPublish },
              t(busy === 'publishing' ? 'publishing' : plan === null ? 'clearConfirm' : 'publish')),
            h(Button, { disabled: Boolean(busy), onClick: stale ? reload : () => { setDraft(null); setNotice(null); } },
              t(stale ? 'discardLatest' : 'discard')))
            : writable ? h('div', { style: settingsActions }, h(Button, { onClick: () => change(null) }, t('clear'))) : null) : null,
        notice?.kind === 'published' || notice?.kind === 'cleared'
          ? h('p', { role: 'status', style: hintStyle }, t(notice.kind)) : null,
        notice && !['published', 'cleared'].includes(notice.kind) && (notice.kind !== 'conflict' || notice.message)
          ? h('p', { role: 'alert', style: alertStyle }, notice.kind === 'invalid' ? notice.message
            : [t(notice.kind === 'conflict' ? 'loadFailed' : notice.kind), notice.message].filter(Boolean).join(' ')) : null,
        ready && (legacy || !plan) ? h(SnapshotImport, { ...snapshotImportProps, t }) : null);
    }
    function mergeNamespace(mirror, namespace) {
      const current = findNamespace(mirror.getSnapshot().view);
      if (!current || current.revision <= namespace.revision) mirror.acceptView(namespace);
    }

    return {
      inject: ['slots', 'locale', 'modelDirectories', 'sessions', 'remote'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, labels), 'dsh-router: menu translations');
        const composerSlot = 'conversation.input.left';
        const sessionState = sessionId => ctx.modelDirectories.directoryFor(sessionId).store;
        const benchmarkService = 'dshRouterBenchmarks';
        const benchmarkRemote = Promise.withResolvers();
        const benchmarkCache = cachedSnapshotLookup(benchmarkRemote.promise);
        ctx.inject(['remote'], async historyCtx => {
          const service = 'dshRouterHistory';
          const owner = '@muou000/dsh-router';
          // The Host validates the wire identity and uses the same session-owned
          // Agent lookup that Commands uses.
          await historyCtx.remote.$mount({ package: owner, descriptors: [{
            id: `${owner}#${service}/read`, service, namespace: service, method: 'read', invocation: { kind: 'direct' },
            parameters: [{ name: 'agent', wire: 'agentId', source: 'lookup', lookup: 'agent',
              codec: { mode: 'strict', typeSymbol: '@deepseek-ai/dsh-session/types#SessionId', create: () => ({ parse(value) {
                if (typeof value !== 'string' || !value.length) throw Error('Expected a session ID');
                return value;
              } }) } }],
            result: { mode: 'src-json' },
          }, {
            id: `${owner}#${benchmarkService}/lookup`, service: benchmarkService, namespace: benchmarkService,
            method: 'lookup', invocation: { kind: 'direct' },
            parameters: ['provider', 'model', 'reasoningEffort', 'aaModelId'].map(name => ({ name, wire: name, source: 'json',
              codec: { mode: 'strict', typeSymbol: `${owner}#BenchmarkLookupString`, create: () => ({ parse(value) {
                if (typeof value !== 'string' || value.length > 256) throw Error('Expected a string of at most 256 characters');
                return value;
              } }) } })),
            result: { mode: 'src-json' },
          }, {
            id: `${owner}#${benchmarkService}/importSnapshot`, service: benchmarkService, namespace: benchmarkService,
            method: 'importSnapshot', invocation: { kind: 'direct' },
            parameters: [{ name: 'json', wire: 'json', source: 'json',
              codec: { mode: 'strict', typeSymbol: `${owner}#BenchmarkSnapshotJson`, create: () => ({ parse(value) {
                if (typeof value !== 'string' || value.length > maxSnapshotBytes) throw Error('Invalid snapshot');
                return value;
              } }) } }],
            result: { mode: 'src-json' },
          }, {
            id: `${owner}#${benchmarkService}/getStatus`, service: benchmarkService, namespace: benchmarkService,
            method: 'getStatus', invocation: { kind: 'direct' }, parameters: [], result: { mode: 'src-json' },
          }] }).catch(() => benchmarkRemote.resolve(undefined));
          historyCtx.inject([`remote.${benchmarkService}`], forwardCtx => {
            benchmarkRemote.resolve({
              lookup: (...args) => forwardCtx.remote.dshRouterBenchmarks.lookup(...args),
              getStatus: () => forwardCtx.remote.dshRouterBenchmarks.getStatus(),
              importSnapshot: json => forwardCtx.remote.dshRouterBenchmarks.importSnapshot(json),
            });
          });
          // The mounted namespace is its own Cordis service.
          historyCtx.inject([`remote.${service}`], readCtx => {
            const t = readCtx.locale.bind(ns);
            readCtx.slots.inject('conversation.view', () => readCtx.slots.register({
              name: 'conversation.view', id: 'dsh-router-history', order: 50, locale: ns,
              label: () => t('history'),
              inject: sessionId => ({
                available: readCtx.sessions.subagentAddress(sessionId) === undefined,
                run: () => readCtx.remote.dshRouterHistory.read(sessionId),
              }),
            }, History));
          });
        });
        ctx.inject(['configForms', 'remote.settings', 'remote.models'], settingsCtx => {
          settingsCtx.effect(() => settingsCtx.locale.register(settingsNs, settingsLabels), 'dsh-router: settings translations');
          const t = settingsCtx.locale.bind(settingsNs);
          const mirror = settingsCtx.configForms.describe();
          settingsCtx.slots.inject(composerSlot, () => settingsCtx.slots.register({
            name: composerSlot, id: 'dsh-router-setup', order: 6, locale: ns,
            inject: sessionId => ({ store: sessionState(sessionId), mirror }),
          }, SetupHint));
          const injected = {
            mirror,
            mutate: (ops, revision) => settingsCtx.remote.settings.mutate(settingsEntry, ops, revision),
            describe: () => settingsCtx.remote.settings.describe(),
            loadCatalog: () => settingsCtx.remote.models.catalog(),
            benchmarkCache,
            getSnapshotStatus: () => benchmarkRemote.promise.then(remote => remote?.getStatus()),
            importSnapshot: json => benchmarkRemote.promise.then(remote => remote?.importSnapshot(json)),
          };
          settingsCtx.slots.inject('settings.section', () => settingsCtx.slots.register({
            name: 'settings.section', id: settingsEntry, label: () => t('title'), order: 30, locale: settingsNs,
            inject: () => injected,
          }, RouterSettings));
        });
      },
    };
  },
});
