'use strict';
const { Config, planReader } = require('./router/config.cjs');
const { openHistory } = require('./router/history.cjs');
const { registerAdapter } = require('./router/adapter.cjs');
const { registerSession } = require('./router/session.cjs');

exports.Config = Config;
exports.inject = ['llm', 'sessions', 'commands', 'storageDomain'];
exports.apply = async (ctx, config) => {
  const getPlan = planReader(config);
  getPlan();
  const { record, readHistory } = await openHistory(ctx);
  await registerAdapter(ctx, { getPlan, record });
  await registerSession(ctx, { getPlan, readHistory });
  ctx.inject(['settings'], settingsCtx => {
    settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber));
  });
};
