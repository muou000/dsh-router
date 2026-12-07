// DSH browser artifact. The shell supplies React and the slot/locale/Remote services.
window.__ModuleLoader__.load({
  id: '@muou000/dsh-router',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const ns = 'dsh-router';
    const labels = {
      en: { history: 'Routing history', unavailable: 'The routing command is unavailable.', close: 'Close',
        setup: 'Configure and publish a plan in Settings → Automatic model selection, or choose a specific model.' },
      zh: { history: '路由记录', unavailable: '本会话无法执行路由命令。', close: '关闭',
        setup: '请在「设置 → 自动模型选择」中配置候选并发布方案，或切换到具体模型。' },
    };
    const base = { font: 'inherit', color: 'inherit', cursor: 'pointer', border: 0, background: 'transparent' };
    const isAuto = selection => selection?.provider === 'dsh-router' && selection.model === 'auto';

    function History({ store, run, t, useAccess, available }) {
      const state = useSnapshot(store);
      const allowed = useAccess('commands/execute');
      const [pending, setPending] = React.useState(false);
      const [error, setError] = React.useState('');
      const [history, setHistory] = React.useState(null);
      const dialog = React.useRef(null);
      const opener = React.useRef(null);
      const usedAuto = React.useRef(false);
      React.useEffect(() => { if (isAuto(state.current)) usedAuto.current = true; }, [state.current]);
      React.useEffect(() => { if (history !== null) dialog.current?.showModal(); }, [history]);
      if (!available || !allowed || (!usedAuto.current && !isAuto(state.current))) return null;
      async function open() {
        if (pending) return;
        setPending(true);
        setError('');
        try {
          const response = await run();
          if (!response.ok) throw Error(response.error.message);
          const result = response.value?.result;
          if (!result || result.kind !== 'success') throw Error(result?.text || t('unavailable'));
          setHistory(result.text);
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure));
        } finally {
          setPending(false);
        }
      }
      return h(React.Fragment, null,
        h('button', {
          type: 'button', 'aria-haspopup': 'dialog', 'data-dsh-router-history': 'true',
          ref: opener, style: base, onClick: open, disabled: pending,
        }, t('history')),
        error ? h('span', { role: 'alert' }, error) : null,
        history === null ? null : h('dialog', {
          ref: dialog, 'aria-label': t('history'),
          onClose: () => { setHistory(null); opener.current?.focus(); },
          style: {
            maxWidth: 'min(52rem, 85vw)', maxHeight: '65vh', overflow: 'auto', font: 'inherit',
            color: 'var(--dsw-alias-label-primary, CanvasText)', background: 'var(--dsw-alias-bg-module-platform, Canvas)',
            border: '1px solid var(--dsw-alias-border-l1, CanvasText)', borderRadius: 'var(--dsw-radius-md, 8px)',
            boxShadow: 'var(--dsw-elevation-prominent)',
          },
        }, h('h3', null, t('history')), h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit' } }, history),
        h('button', { type: 'button', onClick: () => dialog.current.close() }, t('close'))));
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
      tools: ['Supports tool calls', '支持工具调用'],
      toolsHint: ['Confirm tool support for each model that can run requests with tools.', '请为能够处理工具调用的模型勾选「支持工具调用」。'],
      catalogLoading: ['Loading provider models…', '正在加载供应商模型…'],
      catalogUnavailable: ['Provider models could not be loaded.', '无法加载供应商模型。'],
      catalogPartial: ['Could not load models from', '以下供应商的模型加载失败'],
      noToolModels: ['No model in this group has manually confirmed tool support. Tool requests require support from the provider or a manual confirmation.', '此组没有手动确认工具支持的模型。需要工具的请求只会使用供应商声明支持或已手动确认的模型。'],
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
        ids.length && !ids.some(id => lookup.get(id)?.tools === true)
          ? h('p', { style: alertStyle }, t('noToolModels')) : null,
        ids.length ? h('ol', { style: { ...stack, paddingInlineStart: 22, margin: 0 } }, ids.map((id, index) => {
          const candidate = lookup.get(id);
          const name = routeLabel(candidate, catalog, t);
          const occurrence = occurrences.get(id) ?? 0;
          occurrences.set(id, occurrence + 1);
          return h('li', { key: JSON.stringify([id, occurrence]) }, h('div', { style: rowStyle },
            h('span', { style: { flex: '1 1 12rem', overflowWrap: 'anywhere' } }, name),
            h('label', null, h('input', { type: 'checkbox', checked: candidate.tools === true,
              'aria-label': `${t('tools')} · ${name}`,
              onChange: event => change({ ...plan, candidates: plan.candidates.map(item => item.id === id
                ? { ...item, tools: event.target.checked } : item) }),
            }), t('tools')),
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
        h('p', { style: hintStyle }, t('toolsHint')),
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
      return { ...plan, candidates: activeCandidates(plan) };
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
      inject: ['slots', 'locale', 'modelDirectories', 'sessions', 'remote', 'remote.commands'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, labels), 'dsh-router: menu translations');
        const composerSlot = 'conversation.input.left';
        const sessionState = sessionId => ctx.modelDirectories.directoryFor(sessionId).store;
        ctx.slots.inject(composerSlot, () => ctx.slots.register({
          name: composerSlot, id: 'dsh-router-history', order: 5, locale: ns,
          inject(sessionId) {
            return {
              store: sessionState(sessionId),
              available: ctx.sessions.subagentAddress(sessionId) === undefined,
              run: () => ctx.remote.commands.execute(sessionId,
                `/router-history ${ctx.locale.getLocale() === 'zh' ? 'zh' : 'en'}`, []),
            };
          },
        }, History));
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
