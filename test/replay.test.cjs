'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { replayThreshold, replayCommand } = require('../router/replay.cjs');
const base = { planDigest: 'v2', group: 'primary', status: 'success', attempts: [{id:'p'}], decision: { method: 'model', simpleProbability: 0.7, protection: false } };
const withDecision = patch => ({...base, decision: {...base.decision, ...patch}});
test('changing a threshold replays equality and keeps historical low-score protection', () => {
  const rows = [base, withDecision({protection:true}), withDecision({simpleProbability:0.65})];
  assert.deepEqual(replayThreshold(rows, 'v2', 0.7), {threshold:0.7,included:3,regular:1,primary:2,protected:1,changed:1,excluded:{}});
});
test('fallbacks, extensions, inherited, relayed and legacy records have separate exclusion counts', () => {
  const rows = [withDecision({fallback:true}), withDecision({method:'extension'}), withDecision({inherited:true}), {...base,attempts:[{},{}]}, {...base,actualGroup:'regular'}, {...base,decision:undefined}, {...base,planDigest:'old'}, withDecision({singleGroup:true}), {...base,status:'cancelled'}, withDecision({simpleProbability:null})];
  assert.deepEqual(replayThreshold(rows,'v2',0).excluded,{decision_fallback:1,other_method:1,inherited:1,availability_relay:2,no_decision_evidence:1,other_plan:1,single_group:1,incomplete_execution:1,degree_unavailable:1});
});
test('replay uses the authorized session and rejects invalid arguments before reading', () => {
  const reads=[];
  const cmd = replayCommand({getPlan:()=>({digest:'v2'}), readHistory:id=>{reads.push(id);return [base];}});
  const run = rawInput => cmd.handler({agent:{session:{id:'mine'}},rawInput});
  assert.match(run('0.70 en').text,/Included: 1 · Regular: 1 · Primary: 0/);
  for(const arg of ['nan','Infinity','0.7 other','2','-1','0.51foo']) assert.equal(run(arg).kind,'error');
  assert.deepEqual(reads,['mine']);
});
