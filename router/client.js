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
      method: ['Method', '方式'], category: ['Category', '类别'],
      simpleProbability: ['Simple-task probability', '简单任务概率'], threshold: ['Threshold', '阈值'],
      competenceScore: ['Competence', '胜任度'], applicability: ['Applicability', '适用度'],
      protection: ['Historical protection applied', '已启用历史低分保护'],
      ranking: ['Ranking', '排序'], preferred: ['Preferred candidate ID', '优先候选 ID'],
      quality: ['Quality', '质量评分'], cost: ['Quote (microunits)', '报价（微单位）'],
    };
    const labels = {
      en: { history: 'Routing history', unavailable: 'Routing history could not be loaded.', close: 'Close',
        setup: 'Configure and publish a plan in Settings → Automatic model selection, or choose a specific model.' },
      zh: { history: '路由记录', unavailable: '无法加载路由记录。', close: '关闭',
        setup: '请在「设置 → 自动模型选择」中配置候选并发布方案，或切换到具体模型。' },
    };
    for (const [key, pair] of Object.entries(historyCopy)) {
      labels.en[key] = pair[0];
      labels.zh[key] = pair[1];
    }
    const base = { font: 'inherit', color: 'inherit', cursor: 'pointer', border: 0, background: 'transparent' };
    const isAuto = selection => selection?.provider === 'dsh-router' && selection.model === 'auto';

    const historyListStyle = { display: 'grid', gap: 10, padding: 0, margin: 0, listStyle: 'none' };
    const historySoft = { color: 'var(--dsw-alias-label-secondary)', fontSize: '0.875rem' };
    const historyRow = { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '4px 12px' };
    function historyCode(t, prefix, code) {
      const key = `${prefix}_${code}`;
      return Object.hasOwn(historyCopy, key) ? t(key) : code;
    }
    function historyEvidence(t, prefix, code) {
      if (code == null) return null;
      const label = historyCode(t, prefix, code);
      return label === code ? h('code', null, code)
        : h(React.Fragment, null, label, ' ', h('code', { style: historySoft }, `(${code})`));
    }
    function HistoryFacts({ facts }) {
      return h('dl', { style: { display: 'grid', gridTemplateColumns: 'fit-content(44%) minmax(0, 1fr)', gap: '4px 12px', margin: '8px 0 0' } },
        facts.filter(([, value]) => value != null && value !== '').map(([label, value]) => h(React.Fragment, { key: label },
          h('dt', { style: historySoft }, label), h('dd', { style: { margin: 0 } }, value))));
    }
    function HistoryItems({ label, items, empty, ordered = false, render }) {
      if (!items?.length && !empty) return null;
      return h('div', { style: { marginBlockStart: 10 } },
        h('strong', null, label),
        items?.length ? h(ordered ? 'ol' : 'ul', { style: { margin: '2px 0 0', paddingInlineStart: 24 } },
          items.map((item, index) => h('li', { key: index }, render(item))))
          : h('div', { style: historySoft }, empty));
    }
    function HistoryDetails({ row, t }) {
      const decision = row.decision;
      const ranking = row.ranking;
      return h('details', { style: { marginBlockStart: 8 } },
        h('summary', { style: { cursor: 'pointer' } }, t('details')),
        h(HistoryItems, { label: t('attempts'), items: row.attempts, empty: t('noAttempts'), ordered: true,
          render: item => h(React.Fragment, null, h('code', null, item.id), ' — ', historyCode(t, 'outcome', item.outcome),
            item.code ? h('code', { style: historySoft }, ` (${item.code})`) : null) }),
        h(HistoryFacts, { facts: [[t('source'), historyEvidence(t, 'source', row.source)],
          [t('reasons'), row.reasonCodes?.length ? row.reasonCodes.map((reason, i) => h(React.Fragment, { key: i },
            i ? ', ' : null, historyEvidence(t, 'reason', reason))) : null],
          [t('candidate'), row.actualCandidate && h('code', null, row.actualCandidate)]] }),
        h(HistoryItems, { label: t('candidates'), items: row.ledger, ordered: true, render: id => h('code', null, id) }),
        h(HistoryItems, { label: t('excluded'), items: row.exclusions,
          render: item => h(React.Fragment, null, h('code', null, item.id), ' — ', item.reason) }),
        decision ? h('div', { style: { marginBlockStart: 10 } },
          h('strong', null, t('decision')),
          h(HistoryFacts, { facts: [[t('method'), decision.method], [t('category'), decision.category],
            ...['simpleProbability', 'threshold', 'competenceScore', 'applicability'].map(key => [t(key), decision[key]])] }),
          decision.protection ? h('div', null, t('protection')) : null) : null,
        ranking ? h('div', { style: { marginBlockStart: 10 } },
          h('strong', null, `${t('ranking')}: `), ranking.strategy,
          ranking.preferredCandidateId ? h(HistoryFacts, { facts: [[t('preferred'), ranking.preferredCandidateId]] }) : null,
          h(HistoryItems, { items: ranking.positions, ordered: true, render: position => {
            const facts = [position.reasonCodes?.join(', '), position.quality == null ? null : `${t('quality')}: ${position.quality}`,
              position.costMicros == null ? null : `${t('cost')}: ${position.costMicros}`].filter(Boolean);
            return h(React.Fragment, null, h('code', null, position.id), ` (${position.group})`,
              facts.length ? h('div', { style: historySoft }, facts.join(', ')) : null);
          } })) : null,
        h(HistoryFacts, { facts: [[t('request'), h('code', null, row.requestId)],
          [t('plan'), row.planDigest && h('code', null, row.planDigest)]] }));
    }
    function HistoryReceipt({ row, t }) {
      const route = row.actualRoute;
      const differentGroup = Boolean(row.actualGroup && row.actualGroup !== row.group);
      const summary = [[t('plannedGroup'), historyCode(t, 'group', row.group)],
        [t('actualGroup'), differentGroup ? historyCode(t, 'group', row.actualGroup) : null],
        [t('turn'), row.turn], [t('step'), row.step]];
      return h('li', { style: { padding: 12, border: '1px solid var(--dsw-alias-settings-card-stroke)',
        borderRadius: 'var(--dsw-radius-md, 8px)', background: 'var(--dsw-alias-settings-card-fill)', overflowWrap: 'anywhere' } },
        h('div', { style: historyRow },
          h('h3', { style: { margin: 0, fontSize: '1rem' } }, route?.model ?? t(row.actualCandidate ? 'legacyModel' : 'noModel')),
          h('strong', null, historyCode(t, 'outcome', row.status))),
        route ? h('div', { style: historySoft }, `${t('provider')}: ${route.provider}`,
          route.reasoningEffort ? ` · ${t('effort')}: ${route.reasoningEffort}` : null) : null,
        h(HistoryFacts, { facts: summary }),
        differentGroup || row.attempts?.length > 1 ? h('div', { style: historySoft }, t('fallback')) : null,
        h(HistoryDetails, { row, t }));
    }

    function History({ run, t, useAccess, available }) {
      const allowed = useAccess('dshRouterHistory/read');
      const [view, setView] = React.useState(null);
      const request = React.useRef(null);
      const dialog = React.useRef(null);
      const opener = React.useRef(null);
      const titleId = React.useId();
      const shown = available && allowed && view !== null;
      React.useLayoutEffect(() => {
        if (shown && !dialog.current?.open) dialog.current?.showModal();
        if (!available || !allowed) {
          request.current = null;
          setView(null);
        }
      }, [shown, available, allowed]);
      if (!available || !allowed) return null;
      async function open() {
        const reading = {};
        request.current = reading;
        setView({ status: 'loading' });
        try {
          const response = await run();
          if (request.current !== reading) return;
          setView(response.ok && Array.isArray(response.value)
            ? { status: 'ready', records: response.value } : { status: 'error' });
        } catch {
          if (request.current === reading) setView({ status: 'error' });
        }
      }
      return h(React.Fragment, null,
        h('button', {
          type: 'button', 'aria-haspopup': 'dialog', 'data-dsh-router-history': 'true',
          ref: opener, style: base, onClick: open,
        }, t('history')),
        !shown ? null : h('dialog', {
          ref: dialog, 'aria-labelledby': titleId,
          onClose: () => { request.current = null; setView(null); opener.current?.focus(); },
          style: {
            boxSizing: 'border-box', width: 'min(42rem, calc(100vw - 32px))', maxHeight: '75vh', overflow: 'auto', font: 'inherit',
            padding: 16, color: 'var(--dsw-alias-label-primary, CanvasText)', background: 'var(--dsw-alias-bg-module-platform, Canvas)',
            border: '1px solid var(--dsw-alias-border-l1, CanvasText)', borderRadius: 'var(--dsw-radius-md, 8px)',
            boxShadow: 'var(--dsw-elevation-prominent)',
          },
        }, h('header', { style: { ...historyRow, alignItems: 'center', marginBlockEnd: 12 } },
          h('h2', { id: titleId, style: { margin: 0, fontSize: '1.125rem' } }, t('history')),
          h('button', { type: 'button', style: buttonStyle, onClick: () => dialog.current.close() }, t('close'))),
          view.status === 'loading' ? h('p', { role: 'status', style: { ...historySoft, margin: 0 } }, t('loading'))
            : view.status === 'error' ? h('div', null,
              h('p', { role: 'alert' }, t('unavailable')),
              h('button', { type: 'button', style: buttonStyle, onClick: open }, t('retry')))
              : view.records.length ? h('ul', { role: 'list', style: historyListStyle },
                view.records.map(row => h(HistoryReceipt, { key: row.requestId, row, t })))
                : h('p', { style: { ...historySoft, margin: 0 } }, t('empty'))));
    }

    function SetupHint({ store, mirror, t }) {
      const active = isAuto(useSnapshot(store).current);
      const settings = useSnapshot(mirror);
      React.useEffect(() => { if (active) void mirror.ensure(); }, [active, mirror]);
      if (!active || findNamespace(settings.view)?.value?.plan !== null) return null;
      return h('span', { role: 'status', style: hintStyle, 'data-dsh-router-setup': 'true' }, t('setup'));
    }

    const settingsCopy = {
      title: ['Automatic model selection', '自动模型选择'],
      intro: ['Smart routing uses the regular group for routine requests and the primary group for complex requests or fallback.', '智能选模将常规请求交给常规组，复杂请求或回退时使用主力组。'],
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
      regular: ['Regular models', '常规模型'],
      primary: ['Primary models', '主力模型'],
      groupHint: ['Add at least one model to each group. Models are tried in the displayed order by default.', '每组至少添加一个模型。默认按列表顺序尝试。'],
      catalogLoading: ['Loading provider models…', '正在加载供应商模型…'],
      catalogUnavailable: ['Provider models could not be loaded.', '无法加载供应商模型。'],
      catalogPartial: ['Could not load models from', '以下供应商的模型加载失败'],
      retainedRules: ['This plan retains its published ranking or budget rules. Those rules may reorder or exclude models without a known rating or cost.', '此方案保留已配置的排序或预算规则。规则可能调整模型顺序，或排除评分、费用未知的模型。'],
      catalogEmpty: ['No models are available. Configure a provider in model settings, then refresh the list.', '没有可选模型。请先在模型设置中配置供应商，再刷新列表。'],
      refresh: ['Refresh model list', '刷新模型列表'],
      choose: ['Select a model…', '选择模型…'],
      addModel: ['Add model', '添加模型'],
      missing: ['Model unavailable', '模型不可用'],
      up: ['Move up', '上移'],
      down: ['Move down', '下移'],
      remove: ['Remove', '移除'],
      decisionModel: ['Decision model', '判断模型'],
      heuristic: ['Use built-in rules', '使用内置规则'],
      savedExtension: ['Keep the published decision service', '沿用已发布的判断服务'],
      decisionPrivacy: ['The decision model receives the current request text and recent conversation context.', '判断模型会接收当前请求文本和近期会话上下文。'],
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
      border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-settings-card-fill)',
    };
    const inputStyle = {
      boxSizing: 'border-box', width: '100%', minWidth: 0, padding: '6px 8px', font: 'inherit',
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
    function routeKey(route) {
      return JSON.stringify([route.provider, route.model]);
    }
    function catalogRoutes(groups) {
      return groups.flatMap(group => group.models.map(model => ({
        provider: group.id, model: model.id, providerName: group.name, modelName: model.name,
        reasoning: model.reasoning,
      })));
    }
    function modelOptions(groups, available) {
      return groups.flatMap(group => {
        const models = available.filter(route => route.provider === group.id);
        return models.length ? [h('optgroup', { key: group.id, label: group.name },
          models.map(route => option(routeKey(route), route.modelName)))] : [];
      });
    }
    function routeLabel(route, catalog, t) {
      const match = catalog.find(item => routeKey(item) === routeKey(route));
      const base = match ? `${match.modelName} · ${match.providerName}` : `${route.model} · ${route.provider}`;
      const effort = match?.reasoning?.efforts.find(level => level.id === route.reasoningEffort)?.name ?? route.reasoningEffort;
      return [base, effort, match ? null : t('missing')].filter(Boolean).join(' · ');
    }
    function emptyPlan() {
      return { mode: 'smart_saving', candidates: [], regular: [], primary: [] };
    }
    function smartDraft(plan) {
      if (!plan) return emptyPlan();
      const { branches, defaultBranch, free, ...rest } = plan;
      const groups = plan.mode === 'custom_branches' ? branches?.find(branch => branch.id === defaultBranch) : plan;
      return { ...rest, mode: 'smart_saving',
        regular: (plan.mode === 'free_first' ? free : groups?.regular) ?? [], primary: groups?.primary ?? [] };
    }
    function activeCandidates(plan) {
      const used = new Set([...plan.regular, ...plan.primary, plan.ranking?.anchor]);
      return plan.candidates.filter(candidate => used.has(candidate.id));
    }
    function reusableCandidate(plan, route) {
      return plan.candidates.find(item => routeKey(item) === routeKey(route)
        && (item.reasoningEffort === undefined || item.reasoningEffort === route.reasoning?.defaultEffort));
    }
    function addToGroup(plan, field, route) {
      const candidate = reusableCandidate(plan, route);
      if (candidate) return { ...plan, [field]: [...plan[field], candidate.id] };
      const ids = new Set(plan.candidates.map(item => item.id));
      let index = 1;
      while (ids.has(`candidate-${index}`)) index++;
      const id = `candidate-${index}`;
      const { provider, model } = route;
      return { ...plan, candidates: [...plan.candidates, { id, provider, model }], [field]: [...plan[field], id] };
    }
    function Group({ t, field, plan, change, groups, catalog, canSelect }) {
      const label = t(field);
      const ids = plan[field];
      const lookup = new Map(plan.candidates.map(candidate => [candidate.id, candidate]));
      const included = new Set(ids.map(id => routeKey(lookup.get(id))));
      const existing = route => reusableCandidate(plan, route);
      const activeIds = new Set(activeCandidates(plan).map(candidate => candidate.id));
      const available = ids.length < 64 ? catalog.filter(route => !included.has(routeKey(route)) &&
        (activeIds.size < 64 || activeIds.has(existing(route)?.id))) : [];
      const groupRef = React.useRef(null);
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
      return h('fieldset', { ref: groupRef, tabIndex: -1, style: { ...card, ...stack, margin: 0, minInlineSize: 0 } },
        h('legend', null, label),
        ids.length ? h('ol', { style: { ...stack, paddingInlineStart: 22, margin: 0 } }, ids.map((id, index) => {
          const candidate = lookup.get(id);
          const name = routeLabel(candidate, catalog, t);
          const occurrence = occurrences.get(id) ?? 0;
          occurrences.set(id, occurrence + 1);
          return h('li', { key: JSON.stringify([id, occurrence]) }, h('div', { style: rowStyle },
            h('span', { style: { flex: '1 1 12rem', overflowWrap: 'anywhere' } }, name),
            h(Button, { disabled: index === 0, onClick: () => reorder(index, index - 1), 'aria-label': `${t('up')} ${name}` }, t('up')),
            h(Button, { disabled: index === ids.length - 1, onClick: () => reorder(index, index + 1), 'aria-label': `${t('down')} ${name}` }, t('down')),
            h(Button, { 'data-remove-model': '', 'aria-label': `${t('remove')} ${name}`, onClick: () => {
              focusIndex.current = Math.min(index, ids.length - 2);
              change({ ...plan, [field]: ids.filter((_, at) => at !== index) });
            } }, t('remove'))));
        })) : null,
        h(Select, {
          label: t('addModel'), 'aria-label': `${label} · ${t('addModel')}`, value: '', disabled: !canSelect || !available.length,
          onChange: value => {
            const route = available.find(item => routeKey(item) === value);
            if (route) change(addToGroup(plan, field, route));
          },
        }, option('', t('choose')), modelOptions(groups, available)));
    }
    function PlanFields({ t, plan, change, catalog }) {
      const routes = catalogRoutes(catalog.groups);
      const decision = plan.decision;
      const decisionValue = decision?.type === 'model' ? routeKey(decision) : decision?.type === 'extension' ? 'extension' : '';
      const selectable = catalog.status === 'ready' ? routes : [];
      const retainedRules = plan.budgetMicros !== undefined || (plan.ranking &&
        (plan.ranking.strategy !== 'manual' || plan.ranking.cacheAffinity));
      return h(React.Fragment, null,
        h('p', { style: hintStyle }, t('groupHint')),
        retainedRules ? h('p', { style: alertStyle }, t('retainedRules')) : null,
        ...['regular', 'primary'].map(field => h(Group, {
          key: field, t, field, plan, change, groups: catalog.groups, catalog: routes, canSelect: catalog.status === 'ready',
        })),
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
        modelOptions(catalog.groups, selectable)),
        decisionValue ? h('p', { style: hintStyle }, t('decisionPrivacy')) : null);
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
    function planToPublish(plan, t) {
      if (plan === null) return null;
      for (const field of ['regular', 'primary']) {
        if (!plan[field].length) throw Error(`${t(field)} · ${t('groupHint')}`);
      }
      return { ...plan, candidates: activeCandidates(plan).map(({ tools, ...candidate }) => candidate) };
    }
    function RouterSettings({ t, mirror, mutate, describe, loadCatalog }) {
      const snapshot = useSnapshot(mirror);
      const current = findNamespace(snapshot.view);
      const published = current?.value?.plan;
      const ready = current && isPlan(published) && Number.isSafeInteger(current.revision);
      const writable = snapshot.view?.writable === true;
      const catalog = useCatalog(loadCatalog);
      const [draft, setDraft] = React.useState(null);
      const [notice, setNotice] = React.useState(null);
      const [busy, setBusy] = React.useState(null);
      const inFlight = React.useRef(false);
      const plan = draft ? draft.plan : published;
      const stale = draft !== null && (notice?.kind === 'conflict' || ready && current.revision !== draft.revision);
      const dirty = draft !== null && JSON.stringify(plan) !== JSON.stringify(draft.base);
      const legacy = ready && plan && plan.mode !== 'smart_saving';
      const canPublish = ready && writable && !busy && !stale && dirty;
      const catalogMessage = catalog.status === 'loading' ? 'catalogLoading'
        : catalog.status === 'error' ? 'catalogUnavailable'
          : catalog.failures?.length ? 'catalogPartial' : !catalog.groups.length ? 'catalogEmpty' : null;

      function change(plan) {
        if (inFlight.current || !ready || !writable) return;
        setNotice(state => state?.kind === 'conflict' ? state : null);
        setDraft(prev => prev ? { ...prev, plan } : { plan, base: published, revision: current.revision });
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
        try { value = planToPublish(plan, t); }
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
      return h('section', { 'data-dsh-router-settings': 'true', style: { ...stack, maxWidth: 720 } },
        h('h2', { style: { margin: 0, fontSize: '1rem', fontWeight: 500 } }, t('title')),
        h('p', { style: hintStyle }, t('intro')),
        !ready ? h('div', { style: stack },
          h('p', { role: snapshot.error || snapshot.view ? 'alert' : 'status', style: hintStyle },
            t(snapshot.error ? 'loadFailed' : snapshot.view ? 'unavailable' : 'loading')),
          (snapshot.error || snapshot.view) && !stale ? h('div', null, h(Button, { onClick: reload, disabled: Boolean(busy) }, t('retry'))) : null) : null,
        ready && !writable ? h('p', { role: 'status', style: hintStyle }, t('readOnly')) : null,
        ready && plan === null && !draft ? h('div', { style: stack },
          h('p', { style: hintStyle }, t('noPlan')),
          writable ? h('div', null, h(Button, { primary: true, onClick: () => change(emptyPlan()) }, t('create'))) : null) : null,
        legacy ? h('div', { style: stack }, h('p', { style: hintStyle }, t('legacy')),
          writable ? h('div', { style: rowStyle },
            h(Button, { primary: true, onClick: () => change(smartDraft(plan)) }, t('migrate')),
            h(Button, { onClick: () => change(null) }, t('clear'))) : null) : null,
        (!legacy && (ready && plan || draft)) ? h('form', { style: stack, onSubmit: publish, noValidate: true, 'aria-busy': busy === 'publishing' },
          plan === null ? h('p', { role: 'status', style: alertStyle }, t('clearWarning'))
            : h(React.Fragment, null,
              h('div', { style: rowStyle },
                h(Button, { onClick: catalog.refresh, disabled: catalog.status === 'loading' }, t('refresh')),
                catalogMessage ? h('p', { role: catalog.status === 'error' ? 'alert' : 'status', style: hintStyle },
                  t(catalogMessage), catalogMessage === 'catalogPartial' ? ` · ${catalog.failures.map(provider => provider.name).join(' / ')}` : null) : null),
              h('fieldset', { disabled: !ready || !writable || Boolean(busy), style: { ...stack, margin: 0, padding: 0, border: 0, minInlineSize: 0 } },
                h(PlanFields, { t, plan, change, catalog }))),
          stale ? h('p', { role: 'alert', style: alertStyle }, t('conflict')) : null,
          draft ? h('div', { style: rowStyle },
            h(Button, { primary: true, type: 'submit', disabled: !canPublish },
              t(busy === 'publishing' ? 'publishing' : plan === null ? 'clearConfirm' : 'publish')),
            h(Button, { disabled: Boolean(busy), onClick: stale ? reload : () => { setDraft(null); setNotice(null); } },
              t(stale ? 'discardLatest' : 'discard')))
            : writable ? h('div', null, h(Button, { onClick: () => change(null) }, t('clear'))) : null) : null,
        notice?.kind === 'published' || notice?.kind === 'cleared'
          ? h('p', { role: 'status', style: hintStyle }, t(notice.kind)) : null,
        notice && !['published', 'cleared'].includes(notice.kind) && (notice.kind !== 'conflict' || notice.message)
          ? h('p', { role: 'alert', style: alertStyle }, notice.kind === 'invalid' ? notice.message
            : [t(notice.kind === 'conflict' ? 'loadFailed' : notice.kind), notice.message].filter(Boolean).join(' ')) : null);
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
          }] });
          // The mounted namespace is its own Cordis service.
          historyCtx.inject([`remote.${service}`], readCtx => {
            readCtx.slots.inject(composerSlot, () => readCtx.slots.register({
              name: composerSlot, id: 'dsh-router-history', order: 5, locale: ns,
              inject: sessionId => ({
                available: readCtx.sessions.subagentAddress(sessionId) === undefined,
                run: () => readCtx.remote.dshRouterHistory.read(sessionId),
              }),
            }, History));
          });
        });
        ctx.inject(['configForms', 'remote.settings', 'remote.session'], settingsCtx => {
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
            loadCatalog: () => settingsCtx.remote.session.modelCatalog(),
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
