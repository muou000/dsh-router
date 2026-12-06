// DSH browser artifact. The shell supplies React and the slot/locale/Remote services.
window.__ModuleLoader__.load({
  id: '@muou000/dsh-router',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const ns = 'dsh-router';
    const labels = {
      en: { auto: 'Auto', history: 'Routing history', selected: 'Auto · routing history', unavailable: 'The routing command is unavailable.', close: 'Close' },
      zh: { auto: '自动', history: '路由记录', selected: '自动 · 路由记录', unavailable: '本会话无法执行路由命令。', close: '关闭' },
    };
    const base = { font: 'inherit', color: 'inherit', cursor: 'pointer', border: 0, background: 'transparent' };
    const menuStyle = { ...base, display: 'block', width: '100%', textAlign: 'start', padding: '6px 12px' };

    // Selection can unmount the menu before its command settles. Both slots for
    // one session share the directory store; its lifetime owns this UI notice.
    const notices = new WeakMap();
    function noticeFor(store) {
      if (notices.has(store)) return notices.get(store);
      let value = '';
      const listeners = new Set();
      const notice = {
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        snapshot() { return value; },
        set(next) { if (next !== value) { value = next; for (const fn of listeners) fn(); } },
      };
      notices.set(store, notice);
      return notice;
    }
    function Option({ store, run, t, useAccess, useInput, available, inMenu, locked, dismiss, reportFailure }) {
      const state = React.useSyncExternalStore(listener => store.subscribe(listener), () => store.getSnapshot());
      const notice = noticeFor(store);
      const guidance = React.useSyncExternalStore(notice.subscribe, notice.snapshot);
      const allowed = useAccess('commands/execute');
      const inputBusy = useInput(s => ['adjudicating', 'submitting', 'sending'].includes(s.phase));
      const [pending, setPending] = React.useState(false);
      const [error, setError] = React.useState('');
      const [history, setHistory] = React.useState(null);
      const dialog = React.useRef(null);
      const opener = React.useRef(null);
      const busy = React.useRef(false);
      const active = state.current?.provider === 'dsh-router' && state.current.model === 'auto';
      React.useEffect(() => { if (history !== null) dialog.current?.showModal(); }, [history]);
      if (!available || !allowed || state.status === 'loading' || state.status === 'idle') return null;
      // rc.5 opens directly to the drilled list if the current route is absent from
      // the catalog. Supply the toolbar control only when the root menu is unreachable.
      if (inMenu ? active || !state.routable : !active && state.routable !== false) return null;
      const isHistory = !inMenu && active;
      async function act() {
        if (busy.current) return;
        busy.current = true;
        setPending(true);
        setError('');
        try {
          const response = await run(isHistory ? 'router-history' : 'router-auto');
          if (!response.ok) throw Error(response.error.message);
          const result = response.value?.result;
          if (!result || result.kind !== 'success') throw Error(result?.text || t('unavailable'));
          if (isHistory) setHistory(result.text);
          else {
            const prefix = '[PLAN_MISSING] ';
            notice.set(result.text?.startsWith(prefix) ? result.text.slice(prefix.length) : '');
            dismiss?.();
          }
        } catch (failure) {
          const message = failure instanceof Error ? failure.message : String(failure);
          if (reportFailure) reportFailure(message);
          else setError(message);
        } finally {
          busy.current = false;
          setPending(false);
        }
      }
      return h(React.Fragment, null,
        h('button', {
          type: 'button', role: inMenu ? 'menuitemradio' : undefined, 'aria-checked': inMenu ? false : undefined,
          'aria-label': isHistory ? t('selected') : t('auto'), 'aria-haspopup': isHistory ? 'dialog' : undefined,
          title: isHistory ? t('selected') : t('auto'),
          'data-dsh-router-auto': isHistory ? undefined : inMenu ? 'menu' : 'initial',
          'data-dsh-router-active': isHistory ? 'true' : undefined,
          'data-dsh-router-history': isHistory ? 'true' : undefined,
          ref: opener, style: inMenu ? menuStyle : base, onClick: act,
          disabled: locked || pending || inputBusy || state.pending !== null,
        }, t(isHistory ? 'selected' : 'auto')),
        isHistory && guidance ? h('span', { role: 'status', 'data-dsh-router-setup': 'true' }, guidance,
          h('button', { type: 'button', 'aria-label': t('close'), style: base, onClick: () => notice.set('') }, '×')) : null,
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

    const settingsCopy = {
      title: ['Automatic model selection', '自动模型选择'],
      intro: ['Configure which models Auto can use. Changes take effect after you publish the plan.', '配置自动路由可以使用的模型。发布方案后，修改才会生效。'],
      loading: ['Loading router settings…', '正在加载路由设置…'],
      loadFailed: ['Router settings could not be loaded.', '无法加载路由设置。'],
      unavailable: ['This Host does not expose router settings.', '此主机未提供路由设置。'],
      retry: ['Retry loading', '重新加载'],
      readOnly: ['Router settings are read-only in this browser.', '此浏览器中的路由设置为只读。'],
      noPlan: ['No routing plan has been published.', '尚未发布路由方案。'],
      create: ['Create a plan', '创建方案'],
      clear: ['Clear published plan…', '清除已发布方案…'],
      clearConfirm: ['Confirm clearing the plan', '确认清除方案'],
      clearWarning: ['After clearing the plan, switch Auto sessions to a specific model until you publish a new plan.', '清除方案后，请将使用「自动」的会话切换到具体模型，直至发布新方案。'],
      cleared: ['Routing plan cleared.', '路由方案已清除。'],
      mode: ['Routing mode', '路由模式'],
      fixed_model: ['Fixed model', '固定模型'],
      smart_saving: ['Smart saving', '智能省用'],
      custom_branches: ['Custom branches', '自定义分支'],
      free_first: ['Free first', '免费优先'],
      fixed_modelHint: ['Try the regular group in order.', '按顺序尝试常规组。'],
      smart_savingHint: ['Use the regular group for routine requests and the primary group for complex requests or fallback.', '常规请求使用常规组，复杂请求或回退时使用主力组。'],
      custom_branchesHint: ['Each branch owns its own candidate groups. Set a default branch for requests without a match.', '每个分支使用自己的候选组。没有匹配时使用默认分支。'],
      free_firstHint: ['Try the free group before the optional primary fallback. Mark each free-group candidate as free.', '优先尝试免费组，再使用可选的主力组回退。请将免费组中的候选标记为免费。'],
      candidates: ['Candidate models', '候选模型'],
      candidate: ['Candidate', '候选模型'],
      addCandidate: ['Add candidate', '添加候选模型'],
      id: ['ID', 'ID'],
      provider: ['Provider ID', '供应商 ID'],
      model: ['Model ID', '模型 ID'],
      reasoningEffort: ['Reasoning effort ID', '推理强度 ID'],
      tools: ['Tool support', '工具调用支持'],
      catalog: ['Choose from the model catalog', '从模型目录选择'],
      catalogHint: ['Use the exact provider, model, and reasoning IDs. IDs can also be entered manually.', '请使用准确的供应商、模型和推理强度 ID。也可以手动输入。'],
      catalogUnavailable: ['The model catalog is unavailable. Enter the exact IDs below.', '无法获取模型目录，请在下方输入准确的 ID。'],
      choose: ['Select…', '请选择…'],
      unspecified: ['Unspecified', '未指定'],
      yes: ['Yes', '是'],
      no: ['No', '否'],
      metadata: ['Candidate metadata', '候选模型元数据'],
      free: ['Free candidate', '免费候选模型'],
      inputModalities: ['Input modalities (one per line)', '输入模态（每行一个）'],
      contextWindow: ['Context window (tokens)', '上下文窗口（token）'],
      quoteMicros: ['Request cost estimate (microunits)', '请求费用估算（微单位）'],
      inputPriceMicrosPerMillion: ['Input price (microunits per million tokens)', '输入单价（微单位/百万 token）'],
      outputPriceMicrosPerMillion: ['Output price (microunits per million tokens)', '输出单价（微单位/百万 token）'],
      quality: ['Quality score (0–100)', '质量评分（0–100）'],
      groups: ['Candidate groups', '候选组'],
      regular: ['Regular group', '常规组'],
      primary: ['Primary group', '主力组'],
      freeGroup: ['Free group', '免费组'],
      otherGroups: ['Groups for other modes', '其他模式的候选组'],
      otherBranches: ['Branches for Custom branches mode', '自定义分支模式的分支'],
      addToGroup: ['Add a candidate to this group', '向此组添加候选模型'],
      required: ['Required', '必填'],
      missing: ['Missing candidate', '候选模型不存在'],
      up: ['Move up', '上移'],
      down: ['Move down', '下移'],
      remove: ['Remove', '删除'],
      branches: ['Branches', '分支'],
      branch: ['Branch', '分支'],
      addBranch: ['Add branch', '添加分支'],
      defaultBranch: ['Default branch', '默认分支'],
      description: ['When should this branch be used?', '何时使用此分支？'],
      advanced: ['Advanced routing options', '高级路由选项'],
      complexPhrases: ['Heuristic complexity phrases (one per line)', '启发式复杂任务短语（每行一个）'],
      budgetMicros: ['Request budget limit (microunits)', '请求预算上限（微单位）'],
      ranking: ['Within-group ranking', '组内排序'],
      strategy: ['Ranking strategy', '排序策略'],
      manual: ['Manual group order', '按候选组顺序'],
      quality_first: ['Quality first', '质量优先'],
      cheapest_with_rating_guard: ['Cheapest with a quality floor', '达到质量下限时费用优先'],
      anchor: ['Quality reference candidate', '质量参照候选'],
      maxQualityGap: ['Maximum quality gap (0–100)', '最大质量分差（0–100）'],
      cacheAffinity: ['Prefer the previous candidate when eligible', '符合条件时优先使用上次的候选模型'],
      decision: ['Decision method', '决策方式'],
      heuristic: ['Local heuristics', '本地启发式'],
      modelDecision: ['Decision model', '决策模型'],
      extension: ['Remote extension', '远程扩展'],
      decisionHint: ['Applies only to Smart saving and Custom branches.', '仅适用于智能省用和自定义分支。'],
      decisionPrivacy: ['The selected model or endpoint receives the current request text and recent conversation context to make routing decisions. Use a destination you trust.', '所选模型或端点会接收当前请求文本和近期会话上下文，以决定如何路由。请使用您信任的目标。'],
      endpoint: ['Endpoint URL (HTTPS or loopback HTTP)', '端点 URL（HTTPS 或环回 HTTP）'],
      simpleThreshold: ['Routine task threshold (0–1)', '常规任务阈值（0–1）'],
      competenceFloor: ['Competence floor (0–1)', '胜任度下限（0–1）'],
      timeoutMs: ['Decision timeout (milliseconds)', '决策超时（毫秒）'],
      publish: ['Publish plan', '发布方案'],
      publishing: ['Publishing…', '正在发布…'],
      published: ['Routing plan published.', '路由方案已发布。'],
      discard: ['Discard draft', '放弃草稿'],
      discardLatest: ['Discard draft and load latest', '放弃草稿并加载最新方案'],
      conflict: ['The Host plan changed while you were editing. Your draft is retained. Load the latest plan before starting a new draft.', '编辑期间主机上的方案已更改。草稿已保留。请加载最新方案后再开始编辑。'],
      rejected: ['The Host could not publish this plan. Your draft is retained.', '主机未能发布此方案。草稿已保留。'],
      invalidNumber: ['Enter a number in the indicated range.', '请输入规定范围内的数字。'],
      missingBranch: ['Missing branch', '分支不存在'],
      candidateReferences: ['Removing a candidate also removes it from its groups.', '删除候选模型时，也会从所属候选组移除。'],
      missingBinding: ['Enter an ID and select or enter the provider and model.', '请填写 ID，并选择或填写供应商和模型。'],
      notFree: ['Candidate is not marked free', '候选模型未标记为免费'],
    };
    const settingsNs = `${ns}.settings`;
    const settingsLabels = Object.fromEntries(['en', 'zh'].map((locale, index) => [locale,
      Object.fromEntries(Object.entries(settingsCopy).map(([key, pair]) => [key, pair[index]])),
    ]));

    const modes = ['fixed_model', 'smart_saving', 'custom_branches', 'free_first'];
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
    const grid = { ...stack, gridTemplateColumns: 'repeat(auto-fit, minmax(min(15rem, 100%), 1fr))' };
    const rowStyle = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 };
    const card = {
      padding: 12, border: '1px solid var(--dsw-alias-settings-card-stroke)',
      borderRadius: 'var(--dsw-radius-xl, 12px)', background: 'var(--dsw-alias-settings-card-fill)',
    };
    const hintStyle = { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: '0.875rem' };
    const alertStyle = { ...hintStyle, color: 'var(--dsw-alias-state-warn-label)' };
    const optional = (record, key, value) => {
      const next = { ...record };
      if (value === undefined || value === '') delete next[key];
      else next[key] = value;
      return next;
    };
    const setAt = (rows, at, value) => rows.map((row, i) => i === at ? value : row);
    const removeAt = (rows, at) => rows.filter((_, i) => i !== at);
    const move = (rows, from, to) => {
      const next = rows.slice();
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    };
    function nextId(rows, prefix) {
      const ids = new Set(rows.map(row => row.id));
      let n = 1;
      while (ids.has(`${prefix}-${n}`)) n += 1;
      return `${prefix}-${n}`;
    }
    // A row retains its identity across typing and real reordering, including duplicate draft IDs.
    const keys = new WeakMap();
    let keySequence = 0;
    function rowKey(row) {
      if (!keys.has(row)) keys.set(row, ++keySequence);
      return keys.get(row);
    }
    function updateRow(rows, index, row) {
      keys.set(row, rowKey(rows[index]));
      return setAt(rows, index, row);
    }

    function patchCandidate(plan, index, candidate) {
      const previous = plan.candidates[index].id;
      const candidates = candidate ? updateRow(plan.candidates, index, candidate) : removeAt(plan.candidates, index);
      const next = { ...plan, candidates };
      if (previous === undefined || previous === candidate?.id) return next;
      if (plan.candidates.some((row, i) => i !== index && row.id === previous)) return next;
      if (candidate && candidates.some((row, i) => i !== index && row.id === candidate.id)) return next;
      function updateGroups(record, fields) {
        let updated = record;
        for (const field of fields) {
          if (!record[field]?.includes(previous)) continue;
          const ids = candidate ? record[field].map(id => id === previous ? candidate.id : id)
            : record[field].filter(id => id !== previous);
          updated = { ...updated, [field]: ids };
        }
        if (updated !== record) keys.set(updated, rowKey(record));
        return updated;
      }
      const updated = updateGroups(next, ['regular', 'primary', 'free']);
      if (plan.branches) updated.branches = plan.branches.map(branch => updateGroups(branch, ['regular', 'primary']));
      if (candidate && plan.ranking?.anchor === previous) {
        updated.ranking = { ...plan.ranking, anchor: candidate.id };
      }
      return updated;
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
    function Field({ label, field, value, onChange, options, multiline, ...props }) {
      const name = React.useId();
      return h('label', { style: { display: 'grid', gap: 4, minWidth: 0 } },
        h('span', null, label),
        h(options ? 'select' : multiline ? 'textarea' : 'input', {
          name: `${field}-${name}`, value: value ?? '', onChange: event => onChange(event.target.value),
          style: multiline ? { ...inputStyle, resize: 'vertical' } : inputStyle, ...props,
        }, options));
    }
    function Detail({ label, children }) {
      return h('details', { style: card },
        h('summary', { style: { cursor: 'pointer', fontWeight: 500 } }, label),
        h('div', { style: { ...stack, marginTop: 12 } }, children));
    }
    function makeOption(value, label) {
      return h('option', { key: value, value }, label);
    }
    function identityOptions(rows, current, t, missing = 'missing') {
      const ids = [...new Set(rows.map(row => row.id).filter(Boolean))];
      return [makeOption('', t('choose')), ...ids.map(id => makeOption(id, id)),
        ...(current && !ids.includes(current) ? [makeOption(current, `${current} (${t(missing)})`)] : [])];
    }
    function scalar(t, record, change, field, props = {}) {
      return h(Field, {
        key: field, field, label: t(field), value: record[field], onChange: value => change(optional(record, field, value)), ...props,
      });
    }
    function flag(t, record, change, field) {
      return scalar(t, record, change, field, {
        value: record[field] === undefined ? '' : String(record[field]),
        options: ['', 'true', 'false'].map((value, i) => makeOption(value, t(['unspecified', 'yes', 'no'][i]))),
        onChange: value => change(optional(record, field, value ? value === 'true' : undefined)),
      });
    }
    function lines(t, record, change, field) {
      return scalar(t, record, change, field, {
        multiline: true, rows: 2, value: Array.isArray(record[field]) ? record[field].join('\n') : record[field],
        // Convert only a field the user edited. Untouched arrays retain order, duplicates and spelling.
      });
    }
    function RouteFields({ t, catalog, record, change, reasoning }) {
      const effortsId = React.useId();
      const provider = catalog.find(group => group.id === record.provider);
      const model = provider?.models.find(item => item.id === record.model);
      const efforts = model?.reasoning?.efforts ?? [];
      return h(React.Fragment, null,
        catalog.length ? h(Field, {
          field: 'model-catalog', label: t('catalog'), value: '',
          options: [makeOption('', t('choose')), ...catalog.map(group => h('optgroup', { key: group.id, label: group.name },
            group.models.map(item => makeOption(JSON.stringify([group.id, item.id]), item.name))))],
          onChange(value) {
            if (!value) return;
            const [provider, model] = JSON.parse(value);
            if (provider === record.provider && model === record.model) return;
            change(optional({ ...record, provider, model }, 'reasoningEffort', undefined));
          },
        }) : null,
        h('div', { style: grid },
          scalar(t, record, change, 'provider', { maxLength: 256, 'aria-required': true }),
          scalar(t, record, change, 'model', { maxLength: 256, 'aria-required': true }),
          reasoning ? scalar(t, record, change, 'reasoningEffort', { list: effortsId, maxLength: 256 }) : null,
          reasoning && efforts.length ? h('datalist', { id: effortsId }, efforts.map(effort => makeOption(effort.id, effort.name))) : null));
    }
    function Candidate({ t, candidate, change, catalog, onRemove, freeMode, number }) {
      const label = `${t('candidate')} ${number}`;
      return h('fieldset', { style: { ...card, ...stack, margin: 0 } },
        h('legend', null, label),
        scalar(t, candidate, change, 'id', {
          maxLength: 256, 'aria-required': true, onChange: id => change({ ...candidate, id }),
        }),
        h(RouteFields, { t, catalog, record: candidate, change, reasoning: true }),
        h('div', { style: grid }, flag(t, candidate, change, 'tools'), freeMode ? flag(t, candidate, change, 'free') : null),
        h(Detail, { label: t('metadata') }, h('div', { style: grid },
          freeMode ? null : flag(t, candidate, change, 'free'), lines(t, candidate, change, 'inputModalities'),
          ['contextWindow', 'quoteMicros', 'inputPriceMicrosPerMillion', 'outputPriceMicrosPerMillion', 'quality']
            .map(field => scalar(t, candidate, change, field, { inputMode: 'decimal' })))),
        h('div', null, h(Button, { onClick: onRemove, 'aria-label': `${t('remove')} ${label}` }, t('remove'))));
    }
    function OrderButtons({ t, label, index, length, change, rows }) {
      return h(React.Fragment, null,
        h(Button, { disabled: index === 0, onClick: () => change(move(rows, index, index - 1)), 'aria-label': `${t('up')} ${label} ${index + 1}` }, t('up')),
        h(Button, { disabled: index === length - 1, onClick: () => change(move(rows, index, index + 1)), 'aria-label': `${t('down')} ${label} ${index + 1}` }, t('down')),
        h(Button, { onClick: () => change(removeAt(rows, index)), 'aria-label': `${t('remove')} ${label} ${index + 1}` }, t('remove')));
    }
    function CandidateGroup({ t, label, required, field, rows = [], candidates, change }) {
      const ids = new Map(candidates.filter(candidate => candidate.id).map(candidate => [candidate.id, candidate]));
      const available = [...ids.values()].filter(candidate => !rows.includes(candidate.id) && (field !== 'free' || candidate.free === true));
      const occurrences = new Map();
      return h('fieldset', { style: { ...card, ...stack, margin: 0 } },
        h('legend', null, label, required ? ` · ${t('required')}` : ''),
        rows.length ? h('ol', { style: { ...stack, paddingInlineStart: 22, margin: 0 } }, rows.map((id, index) => {
          const occurrence = (occurrences.get(id) ?? 0) + 1;
          occurrences.set(id, occurrence);
          return h('li', { key: JSON.stringify([id, occurrence]) }, h('div', { style: rowStyle },
            h('span', { style: { flex: '1 1 8rem', overflowWrap: 'anywhere' } }, id,
              !ids.has(id) ? ` (${t('missing')})` : field === 'free' && ids.get(id).free !== true ? ` (${t('notFree')})` : ''),
            h(OrderButtons, { t, label, index, length: rows.length, change, rows })));
        })) : null,
        h(Field, {
          field, label: t('addToGroup'), 'aria-label': `${t('addToGroup')} (${label})`, value: '',
          disabled: !available.length || rows.length >= 64,
          options: [makeOption('', t('choose')), ...available.map(id => makeOption(id, id))],
          onChange: id => { if (id) change([...rows, id]); },
        }));
    }
    function group(t, record, change, field, candidates, required = false) {
      return h(CandidateGroup, {
        key: field, t, field, label: t(field === 'free' ? 'freeGroup' : field), rows: record[field],
        candidates, required, change: rows => change({ ...record, [field]: rows }),
      });
    }
    function Branches({ t, plan, change, required }) {
      const rows = plan.branches ?? [];
      const setRows = branches => change({ ...plan, branches });
      return h('div', { style: stack },
        h(Field, {
          field: 'defaultBranch', label: t('defaultBranch'), value: plan.defaultBranch, 'aria-required': required || undefined,
          options: identityOptions(rows, plan.defaultBranch, t), onChange: id => change(optional(plan, 'defaultBranch', id)),
        }),
        ...rows.map((branch, index) => {
          const label = `${t('branch')} ${index + 1}`;
          const updateBranch = value => {
            const branches = updateRow(rows, index, value);
            const renamesDefault = branch.id === plan.defaultBranch && value.id !== branch.id
              && rows.every((row, i) => i === index || (row.id !== branch.id && row.id !== value.id));
            change({ ...plan, branches, ...(renamesDefault ? { defaultBranch: value.id } : {}) });
          };
          return h('fieldset', { key: rowKey(branch), style: { ...card, ...stack, margin: 0 } },
            h('legend', null, label),
            scalar(t, branch, updateBranch, 'id', {
              maxLength: 256, 'aria-required': required || undefined, onChange: id => updateBranch({ ...branch, id }),
            }),
            scalar(t, branch, updateBranch, 'description', { multiline: true, rows: 2, maxLength: 4096, 'aria-required': required || undefined }),
            group(t, branch, updateBranch, 'regular', plan.candidates, required),
            group(t, branch, updateBranch, 'primary', plan.candidates),
            h('div', { style: rowStyle }, h(OrderButtons, { t, label: t('branch'), index, length: rows.length, change: setRows, rows })));
        }),
        h('div', null, h(Button, { disabled: rows.length >= 16, onClick: () => setRows([...rows, { id: nextId(rows, 'branch'), description: '' }]) }, t('addBranch'))));
    }
    function Advanced({ t, plan, change, catalog }) {
      const ranking = plan.ranking ?? {};
      const decision = plan.decision ?? {};
      const rank = next => change(optional(plan, 'ranking', next));
      const decide = next => change(optional(plan, 'decision', next));
      const decisionFields = decision.type === 'model' || decision.type === 'extension';
      return h(Detail, { label: t('advanced') },
        h('div', { style: grid }, lines(t, plan, change, 'complexPhrases'),
          scalar(t, plan, change, 'budgetMicros', { inputMode: 'numeric' })),
        h('fieldset', { style: { ...card, ...stack, margin: 0 } }, h('legend', null, t('ranking')),
          h(Field, {
            field: 'strategy', label: t('strategy'), value: ranking.strategy,
            options: [makeOption('', t('unspecified')), ...['manual', 'quality_first', 'cheapest_with_rating_guard'].map(s => makeOption(s, t(s)))],
            onChange(strategy) {
              if (!strategy) return rank(undefined);
              const next = { ...ranking, strategy };
              if (strategy !== 'cheapest_with_rating_guard') {
                delete next.anchor;
                delete next.maxQualityGap;
              }
              rank(next);
            },
          }),
          ranking.strategy === 'cheapest_with_rating_guard' ? h('div', { style: grid },
            scalar(t, ranking, rank, 'anchor', { options: identityOptions(plan.candidates, ranking.anchor, t), 'aria-required': true }),
            scalar(t, ranking, rank, 'maxQualityGap', { inputMode: 'decimal' })) : null,
          ranking.strategy ? flag(t, ranking, rank, 'cacheAffinity') : null),
        h('fieldset', { style: { ...card, ...stack, margin: 0 } }, h('legend', null, t('decision')),
          h('p', { style: hintStyle }, t('decisionHint')),
          h(Field, {
            field: 'decision', label: t('decision'), value: decision.type,
            options: [makeOption('', t('unspecified')), makeOption('heuristic', t('heuristic')),
              makeOption('model', t('modelDecision')), makeOption('extension', t('extension'))],
            onChange(type) {
              if (!type) return decide(undefined);
              const next = { ...decision, type };
              if (type !== 'model') for (const key of ['provider', 'model', 'simpleThreshold', 'competenceFloor']) delete next[key];
              if (type !== 'extension') delete next.endpoint;
              if (type === 'heuristic') delete next.timeoutMs;
              decide(next);
            },
          }),
          decisionFields ? h('p', { style: alertStyle }, t('decisionPrivacy')) : null,
          decision.type === 'model' ? h(React.Fragment, null,
            h(RouteFields, { t, catalog, record: decision, change: decide }),
            h('div', { style: grid }, ['simpleThreshold', 'competenceFloor'].map(field => scalar(t, decision, decide, field, { inputMode: 'decimal' })))) : null,
          decision.type === 'extension' ? scalar(t, decision, decide, 'endpoint', { maxLength: 2048, type: 'url', 'aria-required': true }) : null,
          decisionFields ? scalar(t, decision, decide, 'timeoutMs', { inputMode: 'numeric' }) : null));
    }
    function PlanFields({ t, plan, change, catalog, catalogFailed }) {
      const { mode, candidates } = plan;
      const setCandidates = value => change({ ...plan, candidates: value });
      const regular = mode === 'fixed_model' || mode === 'smart_saving';
      const primary = mode === 'smart_saving' || mode === 'free_first';
      const free = mode === 'free_first';
      const other = [!regular && 'regular', !primary && 'primary', !free && 'free'].filter(field => field && plan[field]?.length);
      return h(React.Fragment, null,
        scalar(t, plan, change, 'mode', { options: modes.map(m => makeOption(m, t(m))) }),
        h('p', { style: hintStyle }, t(`${mode}Hint`)),
        h('h3', { style: { margin: 0, fontSize: '1rem' } }, t('candidates')),
        h('p', { style: hintStyle }, t(catalogFailed ? 'catalogUnavailable' : 'catalogHint')),
        candidates.length ? h('p', { style: hintStyle }, t('candidateReferences')) : null,
        ...candidates.map((candidate, i) => h(Candidate, {
          key: rowKey(candidate), t, candidate, catalog, number: i + 1, freeMode: free,
          change: value => change(patchCandidate(plan, i, value)), onRemove: () => change(patchCandidate(plan, i)),
        })),
        h('div', null, h(Button, { disabled: candidates.length >= 64,
          onClick: () => setCandidates([...candidates, { id: nextId(candidates, 'candidate'), provider: '', model: '' }]),
        }, t('addCandidate'))),
        mode === 'custom_branches'
          ? h(React.Fragment, null, h('h3', { style: { margin: 0, fontSize: '1rem' } }, t('branches')),
            h(Branches, { t, plan, change, required: true }))
          : h(React.Fragment, null,
            h('h3', { style: { margin: 0, fontSize: '1rem' } }, t('groups')),
            regular ? group(t, plan, change, 'regular', candidates, true) : null,
            free ? group(t, plan, change, 'free', candidates.filter(candidate => candidate.free === true), true) : null,
            primary ? group(t, plan, change, 'primary', candidates, mode === 'smart_saving') : null,
            plan.branches?.length ? h(Detail, { label: t('otherBranches') }, h(Branches, { t, plan, change })) : null),
        other.length ? h(Detail, { label: t('otherGroups') }, other.map(field => group(t, plan, change, field, candidates))) : null,
        h(Advanced, { t, plan, change, catalog }));
    }

    // DSH rc.5 drops the Host transform callback when serializing the Config
    // schema. Read the accepted raw namespace in the shared mirror and let the
    // native settings endpoint validate and persist the complete plan.
    const settingsEntry = 'dsh-router';
    const findNamespace = view => view?.namespaces.find(row => row.ns === settingsEntry);
    const isPlan = plan => plan === null || (plan && modes.includes(plan.mode) && Array.isArray(plan.candidates));
    const listen = source => listener => source.subscribe(listener);
    const readSnapshot = source => () => source.getSnapshot();
    function useSnapshot(source) {
      const [subscribe, getSnapshot] = React.useMemo(() => [listen(source), readSnapshot(source)], [source]);
      return React.useSyncExternalStore(subscribe, getSnapshot);
    }
    function useCatalog(load) {
      const [catalog, setCatalog] = React.useState({ groups: [], failed: false });
      React.useEffect(() => {
        let current = true;
        if (load) Promise.resolve().then(load).then(result => {
          if (!current) return;
          const groups = result.ok ? result.value.groups.filter(group => group.id !== settingsEntry) : [];
          setCatalog({ groups, failed: !result.ok || groups.length === 0 });
        }).catch(() => { if (current) setCatalog({ groups: [], failed: true }); });
        return () => { current = false; };
      }, [load]);
      return catalog;
    }
    // Keep draft text in number and list controls until publish. Only values
    // represented by draft strings are converted. Everything else is preserved.
    function planToPublish(plan, t) {
      if (plan === null) return null;
      function convert(record, fields, prefix = '') {
        let next = record;
        for (const [field, min, max] of fields) {
          if (typeof record[field] !== 'string') continue;
          const text = record[field].trim();
          if (min === undefined) {
            next = { ...next, [field]: text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean) };
          } else if (!text) {
            next = optional(next, field, undefined);
          } else {
            const value = Number(text);
            if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/u.test(text) || value < min || value > (max ?? Number.MAX_SAFE_INTEGER)
              || (max === undefined || field === 'timeoutMs') && !Number.isSafeInteger(value)) {
              throw Error(`${prefix}${t(field)}: ${t('invalidNumber')}`);
            }
            next = { ...next, [field]: value };
          }
        }
        return next;
      }
      if (!plan.candidates.length) throw Error(t('addCandidate'));
      const next = { ...convert(plan, [['budgetMicros', 0], ['complexPhrases']]) };
      next.candidates = next.candidates.map((candidate, i) => {
        const prefix = `${t('candidate')} ${i + 1} · `;
        if (!candidate.id?.trim() || !candidate.provider?.trim() || !candidate.model?.trim()) {
          throw Error(`${prefix}${t('missingBinding')}`);
        }
        return convert(candidate, [
          ['contextWindow', 1], ['quoteMicros', 0], ['inputPriceMicrosPerMillion', 0], ['outputPriceMicrosPerMillion', 0],
          ['quality', 0, 100], ['inputModalities'],
        ], prefix);
      });
      if (next.ranking) next.ranking = convert(next.ranking, [['maxQualityGap', 0, 100]]);
      if (next.decision) next.decision = convert(next.decision, [['simpleThreshold', 0, 1], ['competenceFloor', 0, 1], ['timeoutMs', 1, 60000]]);
      return next;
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
      const canPublish = ready && writable && !busy && !stale && dirty;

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
          writable ? h('div', null, h(Button, { primary: true, onClick: () => change({ mode: 'fixed_model', candidates: [] }) }, t('create'))) : null) : null,
        (ready && plan || draft) ? h('form', { style: stack, onSubmit: publish, noValidate: true, 'aria-busy': busy === 'publishing' },
          plan === null ? h('p', { role: 'status', style: alertStyle }, t('clearWarning'))
            : h('fieldset', { disabled: !ready || !writable || Boolean(busy), style: { ...stack, margin: 0, padding: 0, border: 0, minInlineSize: 0 } },
              h(PlanFields, { t, plan, change, catalog: catalog.groups, catalogFailed: catalog.failed })),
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
        for (const [name, inMenu] of [['conversation.input.model.options', true], ['conversation.input.left', false]]) {
          ctx.slots.inject(name, () => ctx.slots.register({
            name, id: 'dsh-router-auto', order: 5, locale: ns,
            inject(sessionId) {
              return {
                inMenu, store: ctx.modelDirectories.directoryFor(sessionId).store,
                available: ctx.sessions.subagentAddress(sessionId) === undefined,
                run: command => ctx.remote.commands.execute(sessionId,
                  `/${command} ${ctx.locale.getLocale() === 'zh' ? 'zh' : 'en'}`, []),
              };
            },
          }, Option));
        }
        ctx.inject(['configForms', 'remote.settings', 'remote.session'], settingsCtx => {
          settingsCtx.effect(() => settingsCtx.locale.register(settingsNs, settingsLabels), 'dsh-router: settings translations');
          const t = settingsCtx.locale.bind(settingsNs);
          const mirror = settingsCtx.configForms.describe();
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
