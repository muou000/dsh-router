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
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BYTES) throw Error('decision_input_oversize');
  const prior = request.precedingStage;
  let end = current;
  while (end > 0) {
    const start = window.slice(0, end).findLastIndex(message => human(message, request.delegatedInput));
    if (start < 0) { if (window.slice(0, end).some(assistant)) body.history_partial = true; break; }
    if (body.visible_conversation.length >= MAX_TURNS) { body.history_partial = true; break; }
    let turn;
    try { turn = visibleTurn(window.slice(start, end)); }
    catch { body.history_partial = true; break; }
    const eligible = end === current && prior?.complete === true && prior.planDigest === plan.digest &&
      prior.userId === window[start].id && typeof prior.assistantId === 'string' && prior.assistantId === turn.lastAssistant && !turn.partial &&
      ['regular', 'primary'].includes(prior.group) && (plan.mode === 'custom_branches' ? plan.branches.some(b => b.id === prior.category) : prior.category === 'smart_saving');
    const nextTarget = eligible ? { from: 0, category: prior.category, group: prior.group, complete: true } :
      body.preceding_stage && { ...body.preceding_stage, from: body.preceding_stage.from + 1 };
    if (eligible) turn.row.status = 'completed';
    const next = { ...body, visible_conversation: [turn.row, ...body.visible_conversation], preceding_stage: nextTarget };
    if (Buffer.byteLength(JSON.stringify(next)) > MAX_BYTES) { body.history_partial = true; break; }
    body.visible_conversation = next.visible_conversation;
    body.preceding_stage = nextTarget;
    if (turn.partial) body.history_partial = true;
    end = start;
  }
  return body;
}
module.exports = { projectDecision };
