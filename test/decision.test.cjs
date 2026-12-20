'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { decide } = require('../router/decision.cjs');
const { projectDecision } = require('../router/decision-context.cjs');
const { createBenchmarkCatalog } = require('../router/benchmark-catalog.cjs');
const { benchmarkGuidance } = require('../router/benchmark-guidance.cjs');
const { normalizeDecision, parseStrict, MAX_BYTES } = require('../router/extension.cjs');

const model = { type: 'model', provider: 'test', model: 'judge' };
const extension = { type: 'extension', endpoint:'http://127.0.0.1/v1/decisions' };
const plan = (overrides = {}) => ({mode:'smart_saving',digest:'v2',regular:['a'],primary:['b'],complexPhrases:[],decision:model,...overrides});
const writing = {id:'writing', description:'write documents', regular:['a'], primary:[]};
const review = {id:'review', description:'review work', regular:['a'], primary:['b']};
const branches = overrides => plan({mode:'custom_branches', branches:[writing,review],defaultBranch:'review',...overrides});
const text = text => ({type:'text', text});
const user = (id, value) => ({id,role:'user',source:{kind:'user'},content:[text(value)]});
const assistant = (id, value) => ({id,role:'assistant',source:{kind:'model',replayState:'private_replay'},content:[text(value)]});
const current = () => user('u2','Add one column');
const prev = {planDigest:'v2',complete:true,category:'smart_saving',group:'regular',userId:'u1',assistantId:'a1'};
const req = (extra={}) => ({text:'Add one column', messages:[user('u1','First fix the filter'),assistant('a1','Exported a CSV'),current()],currentUserId:'u2',precedingStage:prev,...extra});
const judged = (pSimple,competence,applicability,extra={}) => JSON.stringify({pSimple,competence,applicability,...extra});
function fixture(answer) {
  const calls = [];
  return { calls, llm:{async listModels(){ return [{provider:'test', id:'judge'}]; }, async prepareCall(config, signal){
    assert.equal(config.provider,'test'); assert.equal(config.model,'judge'); assert.ok(signal);
    return {config, async *stream(options) {
      calls.push(options);
      yield {type:'text-delta',index:0,text:answer};
      yield {type:'block-end',index:0,block:text(answer)};
      yield {type:'finish',reason:{kind:'stop'}};
    }};
  }} };
}
function remote(value) {return async () => new Response(typeof value==='string'?value:JSON.stringify(value));}

// These cases exercise bound DSH state rather than relying on an LLM's correspondence between unrelated text.
test('model call takes one fresh, tool-free request with a whitelisted projection and no provider metadata', async () => {
  const history = req();
  const toolCall = {type:'tool-call',id:'tool1',name:'read',arguments:'PRIVATE-args'};
  const toolStep = assistant('calls','Read a file'); toolStep.content.push(toolCall,{type:'reasoning',text:'PRIVATE-reasoning'});
  history.messages.splice(1,0,{role:'system',content:[text('PRIVATE-system')]},{role:'developer',content:[text('PRIVATE-dev')]},
    {role:'user',source:{kind:'notice'},content:[text('PRIVATE-notice')]},toolStep,
    {role:'tool',source:{kind:'tool',callId:'tool1'},isError:true,content:[text('PRIVATE-result')]});
  history.messages.at(-1).content.push({type:'file',attachment:{path:'PRIVATE-file'}});
  history.extra={credential:'PRIVATE-credential'};
  const f=fixture(judged(0.8,0.5,0));
  const result=await decide(plan(),history,f);
  assert.equal(result.group,'regular'); assert.equal(result.competence,0.5); assert.equal(f.calls.length,1);
  const call=f.calls[0]; assert.deepEqual(call.tools,[]); assert.equal(call.sessionId,undefined);
  const body=JSON.parse(call.messages[0].content[0].text);
  assert.deepEqual(Object.keys(body).sort(),['history_partial','latest_user','preceding_stage','route','visible_conversation']);
  assert.deepEqual(body.preceding_stage,{from:0,category:'smart_saving',group:'regular',complete:true});
  assert.deepEqual(body.latest_user,[{kind:'text',text:'Add one column'},{kind:'unavailable',source_kind:'file'}]);
  assert.deepEqual(body.visible_conversation[0].steps[0][1],{kind:'tool_activity',tool:'read',status:'failed'});
  assert.doesNotMatch(JSON.stringify(call),/PRIVATE-|private_replay/);
});

test('domain-balanced decisions require a finite capability score for every domain', async () => {
  const profiled = plan({ ranking: { strategy: 'domain_balanced' } });
  const domain = { id: 'general', weight: 1, essential: true, tier: 'routine' };
  const valid = fixture(judged(1, null, null, { domains: [{ ...domain, requiredCapability: 0 }] }));
  const result = await decide(profiled, req(), valid);
  assert.equal(result.taskProfile.domains[0].requiredCapability, 0);
  assert.match(valid.calls[0].system, /benchmarkMinimums/);
  assert.match(valid.calls[0].system, /exact default_category value supplied in route/);
  for (const requiredCapability of [undefined, null, '30', -1, 101]) {
    const judge = fixture(judged(1, null, null, { domains: [{ ...domain, requiredCapability }] }));
    const rejected = await decide(profiled, req(), judge);
    assert.equal(rejected.decisionFallback, 'decision_invalid_output');
    assert.equal(rejected.group, 'primary');
  }
});

test('decision model sees versioned score meanings and snapshot references and can return separate raw minimums', async () => {
  const ranking = { strategy: 'domain_balanced',
    benchmarkThresholds: [{ id: 'aa-lcr-v1.1', routine: 40, standard: 60, hard: 70 }],
    qualityFloors: [{ id: 'gdp-pdf', score: 18 }],
  };
  const profiled = plan({ ranking });
  const benchmarkCatalog = createBenchmarkCatalog({ schemaVersion: 1, capturedAt: '2026-12-09',
    models: [12, 25, 33.4].map((score, i) => ({ id: `PRIVATE-model-${i}`, modelIds: [],
      benchmarks: [{ id: 'gdp-pdf', score }] })) });
  const domain = { id: 'long_document', weight: 1, essential: true, tier: 'hard' };
  const minimums = [{ id: 'aa-lcr-v1.1', score: 70 }, { id: 'gdp-pdf', score: 28 }];
  const judge = fixture(judged(null, null, null, { domains: [{ ...domain, benchmarkMinimums: minimums }] }));
  const result = await decide(profiled, req(), { ...judge, benchmarkCatalog });
  assert.deepEqual(result.taskProfile.domains[0].benchmarkMinimums, minimums);
  assert.equal(result.taskProfile.domains[0].requiredCapability, undefined);
  const call = judge.calls[0];
  const body = JSON.parse(call.messages[0].content[0].text);
  const guidance = body.benchmark_guidance;
  assert.deepEqual(guidance.domains.long_document, ['aa-lcr-v1.1', 'gdp-pdf']);
  assert.equal(guidance.snapshot_date, '2026-12-09');
  assert.match(guidance.task_examples.long_document, /resolve contradictions and cite exact sources/);
  assert.match(guidance.benchmarks['gdp-pdf'].measure, /every criterion must pass/);
  assert.deepEqual(guidance.benchmarks['gdp-pdf'].reference, { count: 3, min: 12, p10: 12, p50: 25, p90: 33.4, max: 33.4 });
  assert.equal(guidance.benchmarks['gdp-pdf'].quality_floor, 18);
  assert.deepEqual(guidance.benchmarks['aa-lcr-v1.1'].configured_minimums, { routine: 40, standard: 60, hard: 70 });
  assert.match(call.system, /Never transfer a raw threshold/);
  assert.doesNotMatch(JSON.stringify(call), /PRIVATE-model-/);

  for (const benchmarkMinimums of [[], [minimums[0], minimums[0]], [{ id: 'ifbench', score: 35 }],
    [{ id: 'gdp-pdf', score: 101 }], [{ id: 'gdp-pdf', score: '28' }]]) {
    const invalid = fixture(judged(null, null, null, { domains: [{ ...domain, benchmarkMinimums }] }));
    const rejected = await decide(profiled, req(), { ...invalid, benchmarkCatalog });
    assert.equal(rejected.decisionFallback, 'decision_invalid_output');
  }
});

test('benchmark guidance caches immutable plan/catalog pairs and invalidates by identity', () => {
  const profiled = plan({ ranking: { strategy: 'domain_balanced' } });
  const catalogA = createBenchmarkCatalog({ schemaVersion: 1, capturedAt: '2026-12-09',
    models: [{ id: 'cache-a', modelIds: [], benchmarks: [{ id: 'gdp-pdf', score: 12 }] }] });
  const first = benchmarkGuidance(profiled, catalogA);
  const second = benchmarkGuidance(profiled, catalogA);
  assert.strictEqual(first, second);
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.domains) && Object.isFrozen(first.benchmarks));
  assert.throws(() => first.domains.general.push('mutated'), TypeError);

  const catalogB = createBenchmarkCatalog({ schemaVersion: 1, capturedAt: '2026-12-10',
    models: [{ id: 'cache-b', modelIds: [], benchmarks: [{ id: 'gdp-pdf', score: 33 }] }] });
  const third = benchmarkGuidance(profiled, catalogB);
  assert.notStrictEqual(third, first);
  assert.equal(third.snapshot_date, '2026-12-10');
  assert.notDeepEqual(third.benchmarks['gdp-pdf'].reference, first.benchmarks['gdp-pdf'].reference);
});

test('semantic thresholds and history protection follow scope, completeness and applicability',async()=>{
  for(const [s,h,a,expected,protectedStage] of [[.8,.5,.8,'regular',false],[.799,.9,0,'primary',false],[.90,.49,.5,'primary',true],[.90,.49,null,'primary',true],[.90,.49,.499,'regular',false],[.40,.1,.1,'primary',false],[null,.1,.1,'primary',false]]){
    const result=await decide(plan(),req(),fixture(judged(s,h,a))); assert.equal(result.group,expected);assert.equal(result.protected,protectedStage);
  }
  for(const override of [{complete:false},{planDigest:'old'},{userId:'different'},{assistantId:'different'},{category:'unknown'}]){
    const result=await decide(plan(),req({precedingStage:{...prev,...override}}),fixture(judged(.9,.01,1)));
    assert.equal(result.group,'regular');assert.equal(result.assessmentEligible,false);assert.equal(result.competence,null);
  }
  const cross=await decide(branches(),req({precedingStage:{...prev,category:'writing'}}),fixture(judged(.99,.01,1,{category:'review'})));
  assert.equal(cross.group,'regular');assert.equal(cross.competence,null);
  const single=await decide(branches(),req(),fixture(judged(0,0,1,{category:'writing'})));
  assert.equal(single.group,'regular');assert.equal(single.singleGroup,true);
});

test('whole decision failures follow local smart-saving and the default branch; unsafe attribution makes no external call',async()=>{
  const invalid=fixture('markdown ```json {"pSimple":0.8} ```');
  let result=await decide(plan(), req(),invalid);
  assert.equal(result.source,'fallback');assert.equal(result.group,'regular');assert.equal(result.decisionFallback,'decision_invalid_output');
  result=await decide(branches(), req(),fixture(judged(1,.5,.5,{category:'unknown'})));
  assert.equal(result.category,'review');assert.equal(result.group,'primary');
  result=await decide(branches({defaultBranch:'writing'}),req(),fixture('{}'));assert.equal(result.group,'regular');
  const f=fixture(judged(.4,null,null));
  result=await decide(plan(),req({currentUserId:'no-proof'}),f);assert.equal(result.decisionFallback,'decision_input_unavailable');assert.equal(f.calls.length,0);
});

test('current identity-bound input is kept in full, history truncation and target truncation are distinct',()=>{
  const r=req();r.messages.unshift(user('earlier','x'.repeat(MAX_BYTES*2)));
  const body=projectDecision(plan(),r);assert.equal(body.history_partial,true);assert.equal(body.preceding_stage.complete,true);
  r.messages[2]=assistant('a1','x'.repeat(MAX_BYTES*2));const clipped=projectDecision(plan(),r);
  assert.equal(clipped.history_partial,true);assert.equal(clipped.preceding_stage,null);
  assert.throws(()=>projectDecision(plan(),req({messages:[user('u2','x'.repeat(MAX_BYTES))]})),/oversize/);
});

test('history projection caps the visible conversation at sixteen turns', () => {
  const messages = [];
  for (let index = 0; index < 18; index++) {
    messages.push(user(`u${index}`, `Request ${index}`), assistant(`a${index}`, `Response ${index}`));
  }
  const body = projectDecision(plan(), { messages, currentUserId: 'u17' });
  assert.equal(body.visible_conversation.length, 16);
  assert.equal(body.history_partial, true);
});

test('fixed, free, known auxiliary and same-turn continuation skip decision calls',async()=>{
  const f=fixture('');
  assert.equal((await decide(plan({mode:'fixed_model'}),req(),f)).group,'regular');
  assert.equal((await decide(plan({mode:'free_first'}),req(),f)).group,'free');
  assert.equal((await decide(plan(),req({purpose:'compaction'}),f)).source,'auxiliary');
  const first={category:'writing',group:'regular',digest:'v2'};
  const inherited=await decide(branches(),req({continuation:true,previous:first}),f);
  assert.equal(inherited.source,'inherited');assert.equal(inherited.category,'writing');assert.equal(f.calls.length,0);
});

test('custom decision HTTP v1 sends five fields only, consumes category/group and discards free text',async t=>{
  let wire;
  const server=http.createServer(async (request,response)=>{
    assert.equal(request.url,'/complete/path');assert.equal(request.method,'POST');assert.equal(request.headers.authorization,undefined);
    const chunks=[];for await(const chunk of request) chunks.push(chunk);wire=JSON.parse(Buffer.concat(chunks));
    response.end(JSON.stringify({group:'regular',category:'review',reason:'private free text',assessment:{score:.12,partial:false}}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const config={type:'extension',endpoint:`http://127.0.0.1:${server.address().port}/complete/path`};
  const result=await decide(branches({decision:config}),req({precedingStage:{...prev,category:'review'}}));
  assert.equal(wire.route.kind,'branches');assert.deepEqual(wire.route.categories[0],{id:'writing',condition:'write documents',groups:['regular']});
  assert.equal(wire.preceding_stage.category,'review');assert.equal(result.source,'extension');assert.equal(result.group,'regular');
  assert.equal(result.competence,.12);assert.equal(result.protected,false);assert.doesNotMatch(JSON.stringify(result),/private free text/);
});

test('invalid group preserves a valid category, invalid observation is ignored, malformed extension output falls back',async()=>{
  for (const group of [null,'other',undefined]) {
    const r=await decide(branches({decision:extension}),req(),{fetchImpl:remote({category:'review',group,assessment:{score:100,partial:false}})});
    assert.equal(r.source,'extension');assert.equal(r.category,'review');assert.equal(r.group,'primary');assert.equal(r.competence,null);
  }
  for (const body of ['{"group":"primary","gr\\u006fup":"regular"}','{"foo":1}',{"reason":"","group":"primary"},{category:'review',group:'regular'}]) {
    const r=await decide(plan({decision:extension}),req(),{fetchImpl:remote(body)});
    assert.equal(r.source,'fallback');assert.equal(r.group,'regular');
  }
  const huge=await decide(plan({decision:extension}),req(),{fetchImpl:remote('x'.repeat(MAX_BYTES+1))});assert.equal(huge.decisionFallback,'decision_output_oversize');
  assert.throws(()=>parseStrict('{"x":{"a":true,"a":false}}'),/invalid_output/);
});

test('config rejects unsafe endpoint, virtual self-recursion, unknown fields and invalid thresholds',()=>{
  for(const endpoint of ['http://test.invalid','https://alice:abc@example.com','file:///tmp/endpoint','https://example.com/#frag'])assert.throws(()=>normalizeDecision({type:'extension',endpoint}));
  for(const endpoint of ['http://[::1]:9500/api','https://test.invalid/','http://127.0.0.1:9200/api'])assert.equal(normalizeDecision({type:'extension',endpoint}).timeoutMs,5000);
  for(const cfg of [{...model,provider:'dsh-router'},{...model,simpleThreshold:1.01},{...model,competenceFloor:-1},{...model,timeoutMs:0},{...model,credential:'x'}])assert.throws(()=>normalizeDecision(cfg));
});

test('decision timeout falls back once, cancellation propagates to source, and redirected replies cannot dispatch',async()=>{
  const stall=()=>new Promise(()=>{});
  const r=await decide(plan({decision:{...extension,timeoutMs:15}}),req(),{fetchImpl:stall});assert.equal(r.decisionFallback,'decision_timeout');
  const c=new AbortController();let fetched=false;
  const pending=decide(plan({decision:extension}),req(),{signal:c.signal,fetchImpl:async (url,opts)=>{fetched=true;assert.equal(opts.redirect,'error');c.abort(new Error('source_cancelled'));return stall();}});
  await assert.rejects(pending,/source_cancelled/);assert.equal(fetched,true);
  const redir=await decide(plan({decision:extension}),req(),{fetchImpl:async()=>new Response(null,{status:302,headers:{location:'http://localhost/other'}})});assert.equal(redir.decisionFallback,'decision_unavailable');
});
