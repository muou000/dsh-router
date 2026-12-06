'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { registerSession } = require('../router/session.cjs');
const { AUTO } = require('../router/model-selection.cjs');

function agent(id, initial = { provider: 'manual', model: 'A' }) {
  let selection = initial;
  return { session: { id }, model: { current: () => selection, select: value => { selection = value; } } };
}

async function host({ resolve = async () => {}, plan = { revision: 1 }, history = () => [] } = {}) {
  const commands = new Map();
  await registerSession({
    commands: { register(definition) { commands.set(definition.name, definition); } },
    llm: { resolveCallConfig: resolve },
    get sessionController() { assert.fail('ordinary selectModel persists the deployment default'); },
    get agentDefaultModel() { assert.fail('session selection must never touch defaults'); },
  }, { getPlan: () => plan, readHistory: history });
  return (name, receivingAgent, rawInput = '', signal = new AbortController().signal) =>
    commands.get(name).handler({ agent: receivingAgent, rawInput, signal });
}

test('Auto is local to the authorized agent and changing the route is idempotent', async () => {
  let calls = 0;
  const run = await host({ resolve: async route => { assert.deepEqual(route, AUTO); calls++; } });
  const a = agent('one'), b = agent('two');
  assert.equal((await run('router-auto', a)).kind, 'success');
  assert.equal((await run('router-auto', a)).kind, 'success');
  assert.equal(calls, 1);
  assert.deepEqual(a.model.current(), AUTO);
  assert.equal(b.model.current().model, 'A');
  assert.equal((await run('router-auto', b, ' one')).kind, 'error');
  assert.equal(b.model.current().model, 'A');
});

test('selection errors, cancellation and concurrent manual input preserve the current route', async () => {
  const a = agent('one');
  const unavailable = await host({ resolve() { throw Error('provider unavailable'); } });
  await assert.rejects(unavailable('router-auto', a), /provider unavailable/);
  const controller = new AbortController();
  const cancelled = await host({ resolve: () => controller.abort() });
  await assert.rejects(cancelled('router-auto', a, '', controller.signal), { name: 'AbortError' });
  assert.equal(a.model.current().model, 'A');
  const changed = await host({ resolve: () => a.model.select({ provider: 'manual', model: 'B' }) });
  assert.equal((await changed('router-auto', a)).kind, 'error');
  assert.equal(a.model.current().model, 'B');
});

test('no plan preserves Auto intent and returns a setup instruction', async () => {
  const a = agent('one'), run = await host({ plan: null });
  assert.match((await run('router-auto', a, ' zh')).text, /配置候选/);
  assert.deepEqual(a.model.current(), AUTO);
});

test('history can only read the receiving session and emits bounded, allowlisted metadata', async () => {
  const ids = [];
  const run = await host({ history(id) {
    ids.push(id);
    return Array.from({ length: 33 }, (_, i) => ({ requestId: `r-${i}`, group: 'regular', ledger: ['A','B'],
      attempts: [{ id: 'B', outcome: 'success' }], actualCandidate: 'B', actualRoute: { provider: 'fixture', model: 'large', reasoningEffort: 'high' }, status: 'success', prompt: 'PRIVATE' }));
  } });
  const a = agent('one');
  assert.equal((await run('router-history', a, ' two')).kind, 'error');
  const { text } = await run('router-history', a, ' en');
  assert.deepEqual(ids, ['one']);
  assert.equal(text.split('\n').length, 32);
  assert.match(text, /Actual: B \(fixture\/large · high\)/);
  assert.doesNotMatch(text, /PRIVATE|r-32/);
});

// Exercise the shipped browser factory through its slot registration contract.
function browser(commandText = '') {
  const slots = new Map(), executed = [];
  let module;
  const react = {
    Fragment: Symbol(), createElement(type, props, ...children) { return { type, props, children }; },
    useSyncExternalStore: (_, snapshot) => snapshot(), useRef: value => ({ current: value }),
    useState: value => [value, () => {}], useEffect: () => {},
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../router/client.js'), 'utf8'), { window: {
    __ModuleLoader__: { load(value) { module = value.factory(name => { assert.equal(name,'react'); return react; }); } },
  } });
  let snapshot;
  const stores = new Map();
  module.apply({
    // This fixture has conversation services only, so the settings child stays inactive.
    inject: () => {}, effect: f => f(), locale: { register: () => {}, getLocale: () => 'en' },
    slots: { inject: (_, f) => f(), register: (def, view) => slots.set(def.name,{ def, view }) },
    remote: { commands: { async execute(...args) { executed.push(args); return {ok:true,value:{result:{kind:'success',text:commandText}}}; } } },
    modelDirectories: { directoryFor: id => {
      if (!stores.has(id)) stores.set(id, { getSnapshot: () => snapshot });
      return {store:stores.get(id)};
    } }, sessions: { subagentAddress: id => id === 'child' ? {} : undefined },
  });
  function render(name, current, routable, sessionId='one', allowed=true) {
    snapshot = { current, routable, pending:null, status:'ready' };
    const {def,view} = slots.get(name);
    return view({ ...def.inject(sessionId), t: key=>key, useAccess: scope=>scope==='commands/execute'&&allowed, useInput: sel=>sel({phase:'plain'}) });
  }
  return {render,executed};
}

test('exactly one Auto action appears for a known or missing selection and calls session-authorized Remote', async () => {
  const {render,executed} = browser();
  const menu = 'conversation.input.model.options', toolbar = 'conversation.input.left';
  const manual = { provider:'manual', model:'A' };
  assert.equal(render(toolbar,manual,true),null);
  const item=render(menu,manual,true).children[0];
  assert.equal(item.props['data-dsh-router-auto'],'menu'); await item.props.onClick();
  assert.equal(executed[0][0],'one');assert.equal(executed[0][1],'/router-auto en');
  assert.equal(render(menu,AUTO,false),null);
  const history=render(toolbar,AUTO,false).children[0];
  assert.equal(history.props['data-dsh-router-active'],'true');
  assert.deepEqual([...history.children],['selected']);
  assert.equal(history.props['aria-haspopup'],'dialog');
  assert.equal(render(toolbar,manual,false).children[0].props['data-dsh-router-auto'],'initial');
  assert.equal(render(menu,manual,true,'child'),null);
  assert.equal(render(menu,manual,true,'one',false),null);
});

test('missing-plan guidance survives menu dismissal and stays in the initiating session', async () => {
  const { render } = browser('[PLAN_MISSING] Configure candidates and publish a plan.');
  const menu = render('conversation.input.model.options', { provider:'manual', model:'A' }, true);
  await menu.children[0].props.onClick();
  const toolbar = id => render('conversation.input.left', AUTO, false, id);
  assert.equal(toolbar('one').children[1].props.role, 'status');
  assert.match(toolbar('one').children[1].children[0], /publish a plan/);
  assert.equal(toolbar('two').children[1], null);
  toolbar('one').children[1].children[1].props.onClick();
  assert.equal(toolbar('one').children[1], null);
});
