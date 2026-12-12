'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdapter } = require('../router/adapter.cjs');
const { compilePlan } = require('../router/plan.cjs');

const end = { type: 'finish', reason: { kind: 'stop' } };
const text = { type: 'text-delta', index: 0, text: 'fixture text' };
const frame = code => ({ type: 'finish', reason: { kind: 'error', failure: { message: 'sensitive provider payload', code } } });
const fakeHost = { LlmAdapter: class {}, resolveRetryPolicy: p => p };
const candidate = (id, more) => ({ id, provider: 'models', model: id, inputModalities: ['text'], contextWindow: 100000, ...more });
const planOf = (overrides = {}) => compilePlan({ mode: 'smart_saving', candidates: [candidate('r'), candidate('p')], regular: ['r'], primary: ['p'], ...overrides });

function setup({ run, snapshot = planOf(), metadata = {}, members = ['r','p'], record, deadlineMs, listModels, imageRequestPricing } = {}) {
  const prepared = [], calls = [], records = [], handlers = new Map();
  const ctx = { on: (name, fn) => handlers.set(name, fn), llm: {
    imageRequestPricing,
    listModels: listModels ?? (async provider => members.map(id => ({ id, provider }))),
    prepareCall: async (cfg) => {
      prepared.push(cfg);
      return { config: cfg, ...metadata[cfg.model], stream(opts) {
        calls.push(opts);
        return run ? run(opts) : (async function*() { yield text; yield end; })();
      } };
    },
  } };
  const adapter = createAdapter(ctx, { getPlan: () => snapshot, deadlineMs,
    record: record || (async (sessionId, summary) => records.push({sessionId,...structuredClone(summary)})),
  }, fakeHost);
  const fire = (type, data, seq = 1) => handlers.get('session/event')({id:'s'},{type,data,seq});
  function begin(userText = 'hello') {
    fire('turn/start', { turn: 1 }, 4); fire('user/message', { id:'u1', source:{kind:'user'} }); fire('step/start', {step:1});
    return { provider:'dsh-router',model:'auto', sessionId:'s', messages: [{role:'user', id:'u1', source:{kind:'user'}, content:[{type:'text',text:userText}]}] };
  }
  async function send(opts) { return Array.fromAsync(adapter.stream(opts)); }
  return { adapter, prepared, calls, records, begin, fire, send };
}

test('the native catalog advertises one Auto route with failed-step retries disabled',async()=>{
  const r=setup();
  assert.deepEqual(await r.adapter.listModels('dsh-router'),[{ provider:'dsh-router', id:'auto', name:'自动 / Auto' }]);
  assert.equal((await r.adapter.resolveModel('dsh-router','auto')).name,'自动 / Auto');
  await assert.rejects(r.adapter.resolveModel('dsh-router','other'));
  assert.equal(r.adapter.providerRetryPolicy('dsh-router').maxRetries,0);
});

test('pre-output typed error frame relays once, records safely, then emits the terminal result', async()=>{
  const r=setup({run:async function*(opts){ if(opts.model==='r')yield frame('RATE_LIMIT'); else{yield text;yield end;} }});
  const output=await r.send(r.begin('private user message'));
  assert.deepEqual(output,[text,end]); assert.deepEqual(r.calls.map(c=>c.model),['r','p']);
  const [s]=r.records; assert.deepEqual(s.ledger,['r','p']); assert.equal(s.actualCandidate,'p');
  assert.deepEqual(s.attempts,[{id:'r',outcome:'failed',code:'RATE_LIMIT'},{id:'p',outcome:'success'}]);
  assert.equal(s.status,'success'); assert.equal(s.turn,4); assert.equal(s.step,1);
  assert.doesNotMatch(JSON.stringify(s),/private user message|sensitive provider|fixture text/);
});

for(const first of [text,{type:'reasoning-delta',index:0,text:'reason'}, {type:'block-start',index:0,blockType:'tool-call'}, {type:'usage',usage:{inputTokens:1,outputTokens:0}}]) {
  test(`late failure after ${first.type} terminates without a backup`,async()=>{
    const r=setup({run:async function*(){yield first;yield frame('RATE_LIMIT');}});
    const output=await r.send(r.begin()); assert.deepEqual(output[0],first);
    assert.equal(output.at(-1).reason.kind,'error'); assert.equal(r.calls.length,1);assert.equal(r.records[0].status,'interrupted');
  });
}

test('a retryable throw advances; unknown provider failures are terminal and redacted',async()=>{
  const r=setup({run:async function*(opts){throw Object.assign(new Error('secret text'),{code:opts.model==='r'?'TRANSPORT':'API_KEY_SECRET'});}});
  const output=await r.send(r.begin());assert.equal(output.at(-1).reason.failure.code,'PROVIDER_ERROR');
  assert.equal(r.calls.length,2);assert.doesNotMatch(JSON.stringify([output,r.records]),/API_KEY_SECRET|secret text/);
});

test('closing a stream cannot override success or prevent pre-output failover', async () => {
  const closed = [];
  const r = setup({ run: async function* ({ model }) {
    try { yield model === 'r' ? frame('RATE_LIMIT') : end; }
    finally { closed.push(model); throw Error('provider cleanup failed'); }
  } });
  assert.deepEqual(await r.send(r.begin()), [end]);
  assert.deepEqual(closed, ['r', 'p']);
  assert.deepEqual(r.records[0].attempts, [
    { id: 'r', outcome: 'failed', code: 'RATE_LIMIT' }, { id: 'p', outcome: 'success' },
  ]);
  assert.equal(r.records[0].status, 'success');
});

test('direct Primary cannot fall back to Regular on exhaustion',async()=>{
  const r=setup({run:async function*(){yield frame('SERVER');}});
  const out=await r.send(r.begin('修改跨模块功能'));assert.deepEqual(r.records[0].ledger,['p']);
  assert.equal(out.at(-1).reason.failure.code,'CANDIDATES_EXHAUSTED');assert.deepEqual(r.calls.map(c=>c.model),['p']);
});

test('a default effort that resolves to a pinned route is only tried once across groups', async () => {
  const snapshot = planOf({
    candidates: [candidate('r'), candidate('p', { model: 'r', reasoningEffort: 'low' }), candidate('backup')],
    primary: ['p', 'backup'],
  });
  const r = setup({ snapshot, members: ['r', 'backup'],
    metadata: { r: { config: { provider: 'models', model: 'r', reasoningEffort: 'low' } } },
    run: async function* ({ model }) { yield model === 'r' ? frame('SERVER') : end; },
  });
  assert.deepEqual(await r.send(r.begin()), [end]);
  assert.deepEqual(r.calls.map(c => c.model), ['r', 'backup']);
  assert.deepEqual(r.records[0].exclusions, [{ id: 'p', reason: 'duplicate_route' }]);
  assert.equal(r.records[0].actualGroup, 'primary');
});

test('empty catalog / missing plan are distinct zero-attempt outcomes',async()=>{
  for(const [config,code] of [[{members:[]},'NO_ELIGIBLE'],[{snapshot:null},'PLAN_MISSING']]) {
    const r=setup(config);assert.equal((await r.send(r.begin()))[0].reason.failure.code,code);
    assert.equal(r.records[0].attempts.length,0);assert.equal(r.calls.length,0);
  }
});

test('same-turn tool continuation inherits the group and rechecks tools, image and catalog',async()=>{
  const r=setup({metadata: {r:{inputModalities:['text']},p:{inputModalities:['text','image']}},snapshot:planOf({candidates:[candidate('r'),candidate('p',{inputModalities:['text','image']})]})});
  const opts=r.begin('short question');await r.send(opts);
  r.fire('assistant/message',{turn:1,step:1,message:{id:'a1',role:'assistant',source:{kind:'model',provider:'dsh-router',model:'auto'},content:[{type:'tool-call',name:'read',id:'call1'}]}});
  r.fire('tool/result',{turn:1,step:1,message:{id:'t1',role:'tool',source:{kind:'tool',callId:'call1'},toolCallId:'call1',content:[]}});
  r.fire('step/end',{turn:1,step:1});r.fire('step/start',{turn:1,step:2});
  const tools = [{name:'read'}];
  await r.send({...opts,tools,messages:[...opts.messages,{role:'tool',content:[{type:'image',attachment:{id:'x'}}]}]});
  assert.deepEqual(r.calls[1].tools, tools);
  assert.equal(r.records[1].group,'regular');assert.deepEqual(r.records[1].ledger,['p']);assert.equal(r.records[1].step,2);
  assert.ok(r.records[1].source.includes('inherit'));assert.deepEqual(r.calls.map(c=>c.model),['r','p']);
});

test('a changed human input in a live turn is classified independently of an earlier tool call',async()=>{
  const r=setup();const opts=r.begin();await r.send(opts);r.fire('tool/result',{});
  r.fire('user/message',{id:'u2',source:{kind:'user'}});
  await r.send({...opts,messages:[...opts.messages,{role:'user',id:'u2',source:{kind:'user'},content:[{type:'text',text:'修改跨模块接口'}]}]});
  assert.deepEqual(r.calls.map(c=>c.model),['r','p']);
});

test('cancelled nested request and deadline abort in-flight operations with no further model call',async()=>{
  const abort=new AbortController(); const r=setup({run: async function*(){abort.abort();yield frame('RATE_LIMIT');}});
  const out=await r.send({...r.begin(),signal:abort.signal});assert.equal(out.at(-1).reason.kind,'aborted');assert.equal(r.records[0].status,'cancelled');assert.equal(r.calls.length,1);
  const keep= setInterval(()=>{},1000);
  try {
    const hung=setup({deadlineMs:12,listModels:()=>new Promise(()=>{})});const out=await hung.send(hung.begin());
    assert.equal(out[0].reason.failure.code,'ROUTE_DEADLINE');assert.equal(hung.calls.length,0);assert.equal(hung.records[0].status,'timed_out');
  } finally {clearInterval(keep);}
});

test('image bytes do not consume text reservation; route-specific visual tokens can exclude one candidate',async()=>{
  const snapshot = planOf({candidates:['r','p'].map(id=>candidate(id,{inputModalities:['text','image'],contextWindow:1000}))});
  const r=setup({snapshot, imageRequestPricing:(_provider,model)=>({priceImages:refs=>refs.map(()=>({visualTokens:model==='r'?1500:10,text:''}))})});
  const opts=r.begin(); opts.messages[0].content.push({type:'image',attachment:{id:'fixture',data:'B'.repeat(250000)}});
  await r.send(opts); assert.deepEqual(r.records[0].ledger,['p']);assert.deepEqual(r.records[0].exclusions,[{id:'r',reason:'context_exceeded'}]);
});

test('a hard budget uses the prepared output limit of each route, never an assumed default', async () => {
  const priced = id => candidate(id, { inputPriceMicrosPerMillion: 0, outputPriceMicrosPerMillion: 1_000_000 });
  const snapshot = planOf({ budgetMicros: 10, candidates: ['r', 'p'].map(priced) });
  const prepared = (model, maxTokens) => ({ config: { provider: 'models', model, maxTokens } });
  const r = setup({ snapshot, metadata: { r: prepared('r', 11), p: prepared('p', 10) } });
  await r.send(r.begin());
  assert.deepEqual(r.records[0].exclusions, [{ id: 'r', reason: 'budget_exceeded' }]);
  assert.equal(r.records[0].ranking.positions[0].costMicros, '10');
  assert.equal(r.calls[0].maxTokens, 10);
  const unknown = setup({ snapshot });
  await unknown.send(unknown.begin());
  assert.equal(unknown.calls.length, 0);
  assert.deepEqual(unknown.records[0].exclusions.map(row => row.reason), ['quote_unknown', 'quote_unknown']);
});

test('candidate streams receive the concrete prepared config and only transferable message data',async()=>{
  const r=setup({run:async function*(){yield {...end,replayState:{response:{token:'private'}}};}});
  const opts=r.begin();opts.wrapperField='private';opts.reasoningEffort='virtual-effort';
  opts.messages.unshift({role:'assistant',source:{kind:'model',provider:'dsh-router',model:'auto',replayState:{private:1}},content:[{type:'text',text:'reply'}]});
  const result=await r.send(opts);
  assert.equal(r.calls[0].wrapperField,undefined);assert.equal(r.calls[0].reasoningEffort,undefined);
  assert.equal(r.calls[0].messages[0].source.replayState,undefined);assert.equal(result.at(-1).replayState,undefined);
  assert.ok(opts.messages[0].source.replayState);
});

test('record failure becomes a terminal diagnostic after just one provider attempt',async()=>{
  const r=setup({record:async()=>{throw new Error('private disk details');}});
  const out=await r.send(r.begin());assert.equal(out.at(-1).reason.failure.code,'ROUTE_RECORD_FAILED');assert.equal(r.calls.length,1);
});
