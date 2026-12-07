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

// The rc.5 native picker records the session selection and then calls this
// service to persist it as the deployment default. Keep that second step for
// ordinary models only. The wrapper follows the lifetime of the active service.
function keepAutoSessionLocal(defaultModel) {
  const property = 'saveSelection';
  const own = Object.getOwnPropertyDescriptor(defaultModel, property);
  const save = defaultModel[property];
  const wrapped = function (selection) {
    if (selection.provider === AUTO.provider && selection.model === AUTO.model) return Promise.resolve();
    return save.call(this, selection);
  };
  Object.defineProperty(defaultModel, property, { configurable: true, writable: true, value: wrapped });
  return () => {
    if (Object.getOwnPropertyDescriptor(defaultModel, property)?.value !== wrapped) return;
    if (own) Object.defineProperty(defaultModel, property, own);
    else delete defaultModel[property];
  };
}

module.exports = { AUTO, selectAuto, keepAutoSessionLocal };
