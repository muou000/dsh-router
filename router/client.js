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
      },
    };
  },
});
