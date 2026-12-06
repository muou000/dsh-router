'use strict';

const MAX_BYTES = 64 * 1024;
const own = (object, key) => Object.hasOwn(object, key);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const probability = value => Number.isFinite(value) && value >= 0 && value <= 1;
function onlyKeys(value, keys) {
  return object(value) && Object.keys(value).every(key => keys.includes(key));
}
function checkedEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048 || value.trim() !== value) throw Error('invalid decision endpoint');
  const url = new URL(value);
  const local = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(url.hostname);
  if (url.username || url.password || url.hash || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw Error('decision endpoint requires HTTPS or a loopback HTTP address without URL credentials or fragment');
  }
  return url.href;
}

function normalizeDecision(value) {
  if (value == null) return Object.freeze({ type: 'heuristic' });
  const type = value.type;
  const allowed = {
    heuristic: ['type'], model: ['type', 'provider', 'model', 'simpleThreshold', 'competenceFloor', 'timeoutMs'],
    extension: ['type', 'endpoint', 'timeoutMs'],
  };
  if (!own(allowed, type) || !onlyKeys(value, allowed[type])) throw Error('invalid decision configuration');
  if (type === 'heuristic') return Object.freeze({ type });
  const timeoutMs = own(value, 'timeoutMs') ? value.timeoutMs : 5000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw Error('invalid decision timeoutMs');
  if (type === 'extension') return Object.freeze({ type, endpoint: checkedEndpoint(value.endpoint), timeoutMs });
  for (const key of ['provider', 'model']) {
    if (typeof value[key] !== 'string' || !value[key] || value[key].length > 256 || value[key].trim() !== value[key]) throw Error(`invalid decision ${key}`);
  }
  if (value.provider === 'dsh-router') throw Error('recursive decision provider');
  const simpleThreshold = own(value, 'simpleThreshold') ? value.simpleThreshold : 0.8;
  const competenceFloor = own(value, 'competenceFloor') ? value.competenceFloor : 0.5;
  if (!probability(simpleThreshold) || !probability(competenceFloor)) throw Error('invalid decision threshold');
  return Object.freeze({ type, provider: value.provider, model: value.model, simpleThreshold, competenceFloor, timeoutMs });
}

// JSON.parse validates the grammar. Scan the same valid document to detect duplicate
// member names, including equivalent escaped spellings, before consuming its value.
function parseStrict(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_BYTES) throw Error('decision_output_oversize');
  let value;
  try { value = JSON.parse(text); } catch { throw Error('decision_invalid_output'); }
  const members = [];
  for (const match of text.matchAll(/"(?:\\[\s\S]|[^"\\])*"\s*:?|[{}\[\]]/g)) {
    const token = match[0];
    if (token === '{' || token === '[') {
      if (members.length >= 32) throw Error('decision_invalid_output');
      members.push(new Set());
    } else if (token === '}' || token === ']') members.pop();
    else if (token.endsWith(':')) {
      const name = JSON.parse(token.slice(0, -1));
      const scope = members.at(-1);
      if (scope.has(name)) throw Error('decision_invalid_output');
      scope.add(name);
    }
  }
  if (!object(value)) throw Error('decision_invalid_output');
  return value;
}

async function extensionCall(endpoint, payload, signal, fetchImpl = fetch) {
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body) > MAX_BYTES) throw Error('decision_input_oversize');
  const response = await fetchImpl(checkedEndpoint(endpoint), {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    redirect: 'error', credentials: 'omit', body, signal,
  });
  if (response.status !== 200 || !response.body) {
    void response.body?.cancel().catch(() => {});
    throw Error('decision_unavailable');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw Error('decision_output_oversize');
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return parseStrict(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

module.exports = { MAX_BYTES, onlyKeys, probability, normalizeDecision, parseStrict, extensionCall };
