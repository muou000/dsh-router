'use strict';
const { Config, planReader } = require('./router/config.cjs');
const { openHistory } = require('./router/history.cjs');
const { registerAdapter } = require('./router/adapter.cjs');
const { registerSession } = require('./router/session.cjs');
const { keepAutoSessionLocal } = require('./router/model-selection.cjs');

exports.Config = Config;
exports.inject = ['llm', 'sessions', 'commands', 'storageDomain'];
exports.apply = async (ctx, config) => {
  const getPlan = planReader(config);
  getPlan();
  const { record, readHistory } = await openHistory(ctx);
  ctx.inject(['agentDefaultModel'], scope => {
    scope.effect(() => keepAutoSessionLocal(scope.agentDefaultModel), 'dsh-router: keep Auto session-local');
  });
  await registerAdapter(ctx, { getPlan, record });
  await registerSession(ctx, { getPlan, readHistory });
  ctx.inject(['settings'], settingsCtx => {
    settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber));
  });
};
