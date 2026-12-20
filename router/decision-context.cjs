'use strict';
const { MAX_BYTES } = require('./extension.cjs');
const MAX_MESSAGES = 128, MAX_TURNS = 16, MAX_BLOCKS = 64;
const human = (m, delegatedInput = false) => m?.role === 'user' &&
  (m.source?.kind === 'user' || (delegatedInput && m.source?.kind === 'agent-message'));
const assistant = m => m?.role === 'assistant' && m.source?.kind === 'model';

function routeDescription(plan) {
  if (plan.mode !== 'custom_branches') return { kind: 'smart_saving', groups: ['regular', 'primary'] };
  return { kind: 'branches', categories: plan.branches.map(b => ({
    id: b.id, condition: b.description, groups: b.primary.length ? ['regular', 'primary'] : ['regular'],
  })), default_category: plan.defaultBranch };
}
function content(message) {
  const parts = [];
  let bytes = 0;
  if (!Array.isArray(message.content) || message.content.length > MAX_BLOCKS) throw Error('decision_input_oversize');
  for (const block of message.content) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      bytes += Buffer.byteLength(block.text);
      if (bytes > MAX_BYTES) throw Error('decision_input_oversize');
      parts.push({ kind: 'text', text: block.text });
    } else if (block?.type === 'image' || block?.type === 'file') {
      parts.push({ kind: 'unavailable', source_kind: block.type });
    }
  }
  return parts;
}
function visibleTurn(messages) {
  const user = content(messages[0]);
  const row = { user, status: 'unknown', steps: [] };
  const pending = new Map();
  let lastAssistant = null, partial = false, textBytes = Buffer.byteLength(JSON.stringify(user));
  for (const msg of messages.slice(1)) {
    if (assistant(msg)) {
      lastAssistant = msg.id;
      const step = [];
      if (!Array.isArray(msg.content) || msg.content.length > MAX_BLOCKS) throw Error('decision_input_oversize');
      for (const block of msg.content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          textBytes += Buffer.byteLength(block.text);
          if (textBytes > MAX_BYTES) throw Error('decision_input_oversize');
          step.push({ kind: 'text', text: block.text });
        } else if (block?.type === 'tool-call' && typeof block.id === 'string' && typeof block.name === 'string' && block.name.length > 0 && block.name.length <= 128) {
          const entry = { kind: 'tool_activity', tool: block.name, status: 'unknown' };
          pending.set(block.id, entry);
          step.push(entry);
        }
      }
      if (step.length) row.steps.push(step);
    } else if (msg?.role === 'tool' && msg.source?.kind === 'tool') {
      const id = msg.toolCallId ?? msg.source.callId;
      const activity = pending.get(id);
      if (activity) { activity.status = msg.isError ? 'failed' : 'completed'; pending.delete(id); }
      else partial = true;
    }
  }
  return { row, lastAssistant, partial: partial || pending.size > 0 };
}

// JSON.stringify(body) used to walk the entire accumulated history for every
// turn. Keep the exact wire-size check, but account for the two growing fields
// incrementally so a long history is linear instead of quadratic. The
// placeholder subtraction preserves JSON escaping and object key overhead.
function projectionSizer(body) {
  const visibleToken = '__dsh_router_visible__';
  const precedingToken = '__dsh_router_preceding__';
  const fixed = [false, true].map(historyPartial => {
    const sample = { ...body, history_partial: historyPartial, visible_conversation: visibleToken, preceding_stage: precedingToken };
    return Buffer.byteLength(JSON.stringify(sample)) -
      Buffer.byteLength(JSON.stringify(visibleToken)) - Buffer.byteLength(JSON.stringify(precedingToken));
  });
  const initial = fixed[body.history_partial ? 1 : 0] + 2 + 4;
  return {
    initial,
    fits(historyPartial, visibleBytes, preceding) {
      return fixed[historyPartial ? 1 : 0] + visibleBytes + Buffer.byteLength(JSON.stringify(preceding)) <= MAX_BYTES;
    },
  };
}

/** messages are bounded, committed native user/assistant/tool messages supplied by the Host. */
function projectDecision(plan, request, guidance) {
  const input = request.messages;
  if (!Array.isArray(input) || !request.currentUserId) throw Error('decision_input_unavailable');
  const window = input.slice(-MAX_MESSAGES);
  const current = window.findLastIndex(message => human(message, request.delegatedInput));
  if (current < 0 || window[current].id !== request.currentUserId) throw Error('decision_input_unavailable');
  const latest = content(window[current]);
  if (latest.length === 0) throw Error('decision_input_unavailable');
  const body = { route: routeDescription(plan), latest_user: latest, visible_conversation: [], history_partial: Boolean(request.historyPartial || input.length > window.length), preceding_stage: null, ...guidance };
  // Retain the current input in full, or fall back locally. History consumes the remaining wire budget.
  const size = projectionSizer(body);
  if (size.initial > MAX_BYTES) throw Error('decision_input_oversize');
  const prior = request.precedingStage;
  let end = current;
  const visible = [];
  let visibleBytes = 2; // JSON for an empty array.
  while (end > 0) {
    let start = -1;
    for (let index = end - 1; index >= 0; index--) {
      if (human(window[index], request.delegatedInput)) { start = index; break; }
    }
    if (start < 0) {
      for (let index = 0; index < end; index++) {
        if (assistant(window[index])) { body.history_partial = true; break; }
      }
      break;
    }
    if (visible.length >= MAX_TURNS) { body.history_partial = true; break; }
    let turn;
    try { turn = visibleTurn(window.slice(start, end)); }
    catch { body.history_partial = true; break; }
    const eligible = end === current && prior?.complete === true && prior.planDigest === plan.digest &&
      prior.userId === window[start].id && typeof prior.assistantId === 'string' && prior.assistantId === turn.lastAssistant && !turn.partial &&
      ['regular', 'primary'].includes(prior.group) && (plan.mode === 'custom_branches' ? plan.branches.some(b => b.id === prior.category) : prior.category === 'smart_saving');
    const nextTarget = eligible ? { from: 0, category: prior.category, group: prior.group, complete: true } :
      body.preceding_stage && { ...body.preceding_stage, from: body.preceding_stage.from + 1 };
    if (eligible) turn.row.status = 'completed';
    const rowBytes = Buffer.byteLength(JSON.stringify(turn.row));
    const nextVisibleBytes = visibleBytes + rowBytes + (visible.length ? 1 : 0);
    if (!size.fits(body.history_partial, nextVisibleBytes, nextTarget)) { body.history_partial = true; break; }
    visible.push(turn.row);
    visibleBytes = nextVisibleBytes;
    body.preceding_stage = nextTarget;
    if (turn.partial) body.history_partial = true;
    end = start;
  }
  body.visible_conversation = visible.reverse();
  return body;
}
module.exports = { projectDecision };
