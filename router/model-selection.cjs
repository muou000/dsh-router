'use strict';

const AUTO = Object.freeze({ provider: 'dsh-router', model: 'auto' });

function sameSelection(a, b) {
  return a?.provider === b?.provider && a?.model === b?.model && a?.reasoningEffort === b?.reasoningEffort;
}

// `agent` comes from the command Remote's authorized Agent lookup. Never resolve
// another agent from command input, and never call the default-saving Session RPC.
async function selectAuto(llm, agent, signal) {
  signal?.throwIfAborted();
  const previous = agent.model.current();
  if (sameSelection(previous, AUTO)) return true;
  await llm.resolveCallConfig(AUTO);
  signal?.throwIfAborted();
  if (!sameSelection(previous, agent.model.current())) return false;
  agent.model.select(AUTO);
  return true;
}

module.exports = { AUTO, selectAuto };
