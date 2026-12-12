'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { historyTable } = require('../router/history.cjs');

function fixture() {
  const data = new Map();
  let fail = false;
  const table = { get: key => data.get(key), async put(key, value) {
    await new Promise(resolve => setImmediate(resolve));
    if (fail) { fail = false; throw Error('fixture write failed'); }
    data.set(key, value);
  } };
  return { ...historyTable(table, { parse: row => structuredClone(row) }), failNext() { fail = true; } };
}
test('concurrent first requests retain both receipts under only the receiving session', async () => {
  const h = fixture();
  await Promise.all([h.record('session/one', { requestId: 'a' }), h.record('session/one', { requestId: 'b' })]);
  const rows = h.readHistory('session/one');
  assert.deepEqual(rows.map(x => x.requestId), ['b', 'a']);
  rows[0].requestId = 'changed';
  assert.equal(h.readHistory('session/one')[0].requestId, 'b');
  assert.deepEqual(h.readHistory('other'), []);
});
test('history does not label an admitted candidate as excluded for a repeated group reference', async () => {
  const h = fixture();
  const excluded = { id: 'b', reason: 'budget_exceeded' };
  await h.record('s', { requestId: '1', ledger: ['a'], exclusions: [{ id: 'a', reason: 'duplicate_candidate' }, excluded] });
  const [row] = h.readHistory('s');
  assert.deepEqual(row.ledger, ['a']);
  assert.deepEqual(row.exclusions, [excluded]);
});

test('receipts are bounded, replace an existing request ID, and recover after a failed write', async () => {
  const h = fixture();
  await Promise.all(Array.from({length: 33}, (_, i) => h.record('s', { requestId: String(i) })));
  assert.equal(h.readHistory('s').length, 32);
  assert.equal(h.readHistory('s').at(-1).requestId, '1');
  h.failNext();
  await assert.rejects(h.record('s', {requestId: 'failed'}), /write failed/);
  await h.record('s', {requestId: '17', status: 'complete'});
  assert.deepEqual(h.readHistory('s')[0], {requestId: '17', status: 'complete'});
  assert.equal(h.readHistory('s').filter(x => x.requestId === '17').length, 1);
});
