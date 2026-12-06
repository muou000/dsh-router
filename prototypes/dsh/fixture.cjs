// Disposable Host plugin, exclusively for the scratch profile created by run.cjs.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const installed = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'));
const llmModule = require('node:url').pathToFileURL(installed.resolve('@deepseek-ai/dsh-llm')).href;
const provider = 'router-probe';
const name = { auto: '自动', A: 'Probe A', B: 'Probe B' };
const stop = { type: 'finish', reason: { kind: 'stop' } };
const fail = (code) => ({ type: 'finish', reason: { kind: 'error', failure: { message: code, code } } });
const trace = (row) => fs.appendFileSync(path.join(process.env.ROUTER_PROBE_ROOT, 'trace.jsonl'), JSON.stringify(row) + '\n');
function* text(value) {
  yield { type: 'block-start', index: 0, blockType: 'text' };
  yield { type: 'text-delta', index: 0, text: value };
  yield { type: 'block-end', index: 0, block: { type: 'text', text: value } };
}
exports.inject = ['llm', 'sessions', 'sessionPersistence', 'sessionController', 'workspaceController'];
exports.apply = async function (ctx) {
  if (!process.env.ROUTER_PROBE_ROOT || process.env.DSH_PROFILE === 'desktop' ||
      path.dirname(process.env.DSH_HOME) !== process.env.ROUTER_PROBE_ROOT) throw Error('scratch profile required');
  // The turn index comes from real Host events. The trace deliberately omits messages, tokens and paths.
  const root = process.env.ROUTER_PROBE_ROOT;
  const sessionFile = path.join(root, 'probe-session-id');
  const turns = new Map();
  ctx.on('session/event', (s, event) => {
    if (event.type === 'turn/start') {
      turns.set(s.id, { turn: event.seq, chosen: null });
      fs.writeFileSync(sessionFile, s.id);
    }
    if (event.type === 'model/selection' && event.data.model === 'auto' && fs.existsSync(path.join(root,'save-for-restart'))) {
      setImmediate(async () => {
        try { await ctx.sessions.flush(s); trace({event:'flushedForRestart'}); }
        catch { trace({event:'flushFailed'}); }
      });
    }
    if (event.type === 'turn/end') { trace({ event: 'end', turn: turns.get(s.id)?.turn, reason: event.data.reason?.kind ?? event.data.reason }); turns.delete(s.id); }
    if (event.type === 'model/selection') trace({ event: 'selection', provider: event.data.provider, model: event.data.model });
    if (event.type === 'request/header') trace({ event: 'header', model: event.data.header.config.model });
    if (event.type === 'tool/result') trace({ event: 'toolResult', turn: turns.get(s.id)?.turn, step:event.data.step, ok:event.data.message.isError !== true });
  });
  const { LlmAdapter, resolveRetryPolicy } = await import(llmModule);
  class Fixture extends LlmAdapter {
    providerRetryPolicy() { return resolveRetryPolicy({mode:'normal',maxRetries:0}, 'router-probe'); }
    async listModels() { return Object.entries(name).map(([id, name]) => ({ provider, id, name })); }
    async resolveModel(provider, id) { return { provider, id, name: name[id], context: { contextWindow: 100000 } }; }
    async *stream(opts) {
      if (opts.purpose) { yield* text('probe'); yield stop; return; }
      const scenario = fs.readFileSync(path.join(process.env.ROUTER_PROBE_ROOT, 'scenario'), 'utf8').trim();
      const state = turns.get(opts.sessionId);
      if (!state) throw Error('turn identity missing');
      if (opts.model === 'auto' && !Object.hasOwn(state,'ledger')) {
        const file = path.join(root,'published.json');
        const plan = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : null;
        state.revision = plan?.revision ?? null;
        state.ledger = plan ? Object.freeze(plan.candidates.filter(c => c.eligible).map(c => c.id)) : null;
      }
      const ledger = opts.model === 'auto' ? state.ledger : [opts.model];
      if (opts.model === 'auto') trace({event:'route', turn:state.turn, selected:opts.model, revision:state.revision, ledger, inherited:state.chosen});
      if (!ledger?.length) { yield fail(ledger ? 'NO_ELIGIBLE' : 'PLAN_MISSING'); return; }
      // A selected continuation starts at the previously successful candidate. Each underlying stream goes through DSH's real LLM service.
      if (opts.model === 'auto') {
        for (const candidate of ledger.slice(state.chosen ? ledger.indexOf(state.chosen) : 0)) {
          let started = false;
          for await (const chunk of ctx.llm.stream({ ...opts, model: candidate })) {
            if (chunk.type === 'finish' && chunk.reason.kind === 'error' && chunk.reason.failure.code === 'RATE_LIMIT' && !started && !opts.signal?.aborted && candidate !== ledger.at(-1)) break;
            started = true;
            if (chunk.type === 'finish' && !['error','aborted'].includes(chunk.reason.kind)) state.chosen = candidate;
            yield chunk;
            if (chunk.type === 'finish') return;
          }
        }
        return;
      }
      trace({event:'transport', turn:state.turn, model:opts.model});
      if (opts.model === 'A' && scenario === 'switch') {
        const gate = path.join(root,'release-in-flight');
        const end = Date.now()+15000;
        while (!fs.existsSync(gate) && Date.now()<end) await require('node:timers/promises').setTimeout(25,undefined,{signal:opts.signal});
        if (!fs.existsSync(gate)) throw Error('switch fixture deadline');
      }
      if (opts.model === 'A' && scenario === 'early') { yield fail('RATE_LIMIT'); return; }
      if (opts.model === 'A' && scenario === 'late') { yield* text('PROBE_PARTIAL_A'); await require('node:timers/promises').setTimeout(1200, undefined, {signal:opts.signal}); yield fail('RATE_LIMIT'); return; }
      if (scenario === 'tool' && !opts.messages.slice(opts.messages.findLastIndex(m => m.role === 'user' && m.source?.kind === 'user')).some(m => m.role === 'tool')) {
        const block = { type:'tool-call', id:'probe-call', name:'working_directory', arguments:'{}' };
        yield {type:'block-start', index:0, blockType:'tool-call'};
        yield {type:'tool-call-delta', index:0, id:block.id, name:block.name, argumentsDelta:'{}'};
        yield {type:'block-end', index:0, block}; yield {type:'finish', reason:{kind:'tool-calls'}}; return;
      }
      yield* text('PROBE_OK_' + opts.model + '_' + scenario); yield stop;
    }
  }
  ctx.llm.registerAdapter([provider], new Fixture());
  if (process.env.ROUTER_PROBE_COLD === '1') {
    const id = fs.readFileSync(sessionFile, 'utf8');
    const reader = await ctx.sessionPersistence.open(id, 'read');
    let events;
    try { ({events} = await reader.read()); } finally { await reader.close(); }
    const {agent, error} = await ctx.sessionController.resolveAgent(id);
    if (error) throw error;
    trace({event:'cold', selected:agent.model.current(), headers:events.filter(e=>e.type==='request/header').map(e=>e.data.header.config.model), lastChoice:events.filter(e=>e.type==='model/selection').at(-1)?.data, tools:events.filter(e=>e.type==='tool/result').length});
    return;
  }
  const folder = path.join(process.env.ROUTER_PROBE_ROOT, 'ProbeWorkspace');
  fs.mkdirSync(folder, { recursive:true });
  const {workspace} = await ctx.workspaceController.create({path:folder});
  const {sessionId} = await ctx.sessionController.create({workspaceId:workspace.id});
  await ctx.sessionController.rename({sessionId,title:'Router probe session'});
  trace({event:'ready'});
};
