'use strict';

// Runs only in the temporary acceptance profile. Two synthetic transports and a Host event observer.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');
const provider = 'acceptance-models';
const stop = { type: 'finish', reason: { kind: 'stop' } };
const failure = { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'Synthetic rate limit' } } };
function* text(value) {
  yield { type: 'block-start', index: 0, blockType: 'text' };
  yield { type: 'text-delta', index: 0, text: value };
  yield { type: 'block-end', index: 0, block: { type: 'text', text: value } };
}
function* requestTool() {
  const block = { type: 'tool-call', id: 'acceptance-tool', name: 'working_directory', arguments: '{}' };
  yield { type: 'block-start', index: 0, blockType: 'tool-call' };
  yield { type: 'tool-call-delta', index: 0, id: block.id, name: block.name, argumentsDelta: '{}' };
  yield { type: 'block-end', index: 0, block };
  yield { type: 'finish', reason: { kind: 'tool-calls' } };
}

exports.inject = ['llm', 'sessions', 'sessionPersistence', 'sessionController', 'workspaceController', 'agentDefaultModel', 'commands'];
exports.apply = async function (ctx) {
  const root = process.env.ROUTER_ACCEPTANCE_ROOT;
  if (!root || path.dirname(process.env.DSH_HOME) !== root || process.env.DSH_PROFILE === 'desktop') throw Error('scratch web profile required');
  const sessionFile = path.join(root, 'session-id');
  const write = row => fs.appendFileSync(path.join(root, 'observations.jsonl'), JSON.stringify(row) + '\n');
  if (fs.readFileSync(path.join(root, 'suite'), 'utf8') === 'settings') {
    const verifySettings = require('./settings.cjs');
    ctx.inject(['settings'], settingsCtx => {
      // Run after returning from apply so the Loader may finish activating the router.
      setImmediate(async () => {
        try { write(await verifySettings(settingsCtx.settings, process.env.ROUTER_ACCEPTANCE_REOPEN === '1')); }
        catch (error) { write({ event: 'settings-failed', message: error.message }); }
      });
    });
    return;
  }
  const scenario = () => fs.readFileSync(path.join(root, 'scenario'), 'utf8').trim();
  const turns = new Map();
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start') {
      turns.set(session.id, event.seq);
      fs.writeFileSync(sessionFile, session.id);
    }
    const turn = turns.get(session.id);
    if (event.type === 'turn/end') {
      write({ event: 'end', turn, reason: event.data.reason?.kind ?? event.data.reason });
      turns.delete(session.id);
    }
    if (event.type === 'model/selection') {
      write({ event: 'choice', provider: event.data.provider, model: event.data.model });
      if (event.data.provider === 'dsh-router' && fs.existsSync(path.join(root, 'flush-on-choice'))) {
        setImmediate(async () => {
          await ctx.sessions.flush(session);
          write({ event: 'flushed' });
        });
      }
    }
    if (event.type === 'request/header') write({ event: 'header', provider: event.data.header.config.provider, model: event.data.header.config.model });
    if (event.type === 'tool/result') write({ event: 'tool', turn, ok: event.data.message.isError !== true });
  });
  const installed = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'));
  const { LlmAdapter, resolveRetryPolicy } = await import(pathToFileURL(installed.resolve('@deepseek-ai/dsh-llm')).href);
  const models = ['regular', 'primary', 'judge'].map(id => ({ id, provider, name: `Acceptance ${id}`, inputModalities: ['text'], context: { contextWindow: 100000 } }));
  class Candidates extends LlmAdapter {
    providerRetryPolicy() { return resolveRetryPolicy({ mode: 'normal', maxRetries: 0 }, provider); }
    async listModels() { return models; }
    async resolveModel(_, id) { return models.find(model => model.id === id); }
    async *stream(options) {
      const mode = scenario();
      const model = options.model;
      if (model === 'judge') {
        const response = require('./advanced.cjs').judgments[mode];
        if (!response) throw Error('Unexpected decision request for ' + mode);
        const content = options.messages[0]?.content;
        const wire = JSON.parse(content.filter(block => block.type === 'text').map(block => block.text).join(''));
        write({ event: 'judgment', toolCount: options.tools?.length ?? 0,
          roles: options.messages.map(m => m.role), fields: Object.keys(wire).sort(),
          latestUser: wire.latest_user.map(part => part.text).join(''),
          predecessorComplete: wire.preceding_stage?.complete === true,
          predecessorCategory: wire.preceding_stage?.category ?? null,
          predecessorGroup: wire.preceding_stage?.group ?? null });
        yield* text(JSON.stringify(response)); yield stop; return;
      }
      if (options.purpose && options.purpose !== 'main') { yield* text('acceptance'); yield stop; return; }
      const turn = turns.get(options.sessionId);
      write({ event: 'call', turn, model, deploymentDefault: ctx.agentDefaultModel.currentSelection() });
      if ((['early', 'free-relay', 'ext-relay'].includes(mode) && model === 'regular') || mode === 'exhausted') { yield failure; return; }
      if (mode === 'late') {
        yield* text('ACCEPT_PARTIAL');
        await delay(800, undefined, { signal: options.signal });
        yield failure; return;
      }
      if (mode === 'cancel' || mode === 'switch') {
        while (!fs.existsSync(path.join(root, 'release')) && !options.signal?.aborted) await delay(30);
        if (options.signal?.aborted) { yield { type: 'finish', reason: { kind: 'aborted' } }; return; }
      }
      if (mode === 'tool') {
        const lastUser = options.messages.findLastIndex(m => m.role === 'user' && m.source?.kind === 'user');
        if (!options.messages.slice(lastUser).some(m => m.role === 'tool')) { yield* requestTool(); return; }
      }
      yield* text(`ACCEPT_${model}_${mode}`); yield stop;
    }
  }
  ctx.llm.registerAdapter([provider], new Candidates());
  if (process.env.ROUTER_ACCEPTANCE_REOPEN === '1') {
    const id = fs.readFileSync(sessionFile, 'utf8');
    const reader = await ctx.sessionPersistence.open(id, 'read');
    let events;
    try { ({ events } = await reader.read()); } finally { await reader.close(); }
    const { agent, error } = await ctx.sessionController.resolveAgent(id);
    if (error) throw error;
    if (fs.readFileSync(path.join(root, 'suite'), 'utf8') === 'three-questions') {
      const availableBy = Date.now() + 10000;
      while (!ctx.commands.find(agent, 'router-replay') && Date.now() < availableBy) await delay(25);
      async function command(raw) {
        const response = await ctx.commands.execute(agent, raw, [], AbortSignal.timeout(5000));
        if (response?.result?.kind !== 'success') throw Error(`${raw}: ${response?.result?.text ?? 'unavailable'}`);
        return response.result.text;
      }
      const history = await command('/router-history en');
      const at80 = await command('/router-replay 0.80 en');
      const at70 = await command('/router-replay 0.70 en');
      write({ event:'cold', suite:'three-questions', history, at80, at70 });
      return;
    }
    const workspaceId = fs.readFileSync(path.join(root, 'workspace-id'), 'utf8');
    const { sessionId } = await ctx.sessionController.create({ workspaceId });
    const other = await ctx.sessionController.resolveAgent(sessionId);
    if (other.error) throw other.error;
    const until = Date.now()+10000;
    while (!ctx.commands.find(agent,'router-history') && Date.now()<until) await delay(25);
    const lookup = a => ctx.commands.execute(a, '/router-history en', [], AbortSignal.timeout(5000));
    const result = await lookup(agent), empty = await lookup(other.agent);
    if(result?.result.kind!=='success' || empty?.result.kind!=='success') throw Error('production history command failed');
    write({ event: 'cold', selected: agent.model.current(), lastChoice: events.filter(e => e.type === 'model/selection').at(-1)?.data,
      tools: events.filter(e => e.type === 'tool/result').length, deploymentDefault: ctx.agentDefaultModel.currentSelection(),
      newSessionSelection:other.agent.model.current(), isolatedNewHistory:empty.result.text,
      history: result.result.text.split('\n').map(line=>({ group: line.match(/Group: ([^ ]+)/)?.[1], candidate:line.match(/Actual: ([^ ]+)/)?.[1], status:line.match(/Result: ([^ ]+)/)?.[1] })) });
    return;
  }
  const directory = path.join(root, 'workspace'); fs.mkdirSync(directory, { recursive: true });
  const { workspace } = await ctx.workspaceController.create({ path: directory });
  fs.writeFileSync(path.join(root, 'workspace-id'), workspace.workspaceId);
  const { sessionId } = await ctx.sessionController.create({ workspaceId: workspace.workspaceId });
  await ctx.sessionController.rename({ sessionId, title: 'Router acceptance' });
  write({ event: 'ready', deploymentDefault: ctx.agentDefaultModel.currentSelection() });
};
