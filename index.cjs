'use strict';
const { Config, planReader } = require('./router/config.cjs');
const { openHistory } = require('./router/history.cjs');
const { registerAdapter } = require('./router/adapter.cjs');
const { registerSession } = require('./router/session.cjs');
const { keepAutoSessionLocal } = require('./router/model-selection.cjs');
const { registerNativeSelection } = require('./router/native-selection.cjs');
const { openBenchmarkStorage } = require('./router/benchmark-storage.cjs');

exports.Config = Config;
exports.inject = ['llm', 'sessions', 'commands', 'storageDomain', 'agents'];
exports.apply = async (ctx, config) => {
  const getPlan = planReader(config);
  getPlan();
  const benchmarkCatalog = await openBenchmarkStorage(ctx, ctx.logger('dsh-router'));
  const { record, readHistory } = await openHistory(ctx, benchmarkCatalog);
  ctx.inject(['agentDefaultModel'], scope => {
    scope.effect(() => keepAutoSessionLocal(scope.agentDefaultModel), 'dsh-router: keep Auto session-local');
  });
  await registerAdapter(ctx, { getPlan, record, benchmarkCatalog });
  await registerSession(ctx, { getPlan, readHistory });
  const disposeNativeSelection = await registerNativeSelection(ctx, { getPlan, record, readHistory, benchmarkCatalog });
  ctx.effect(() => disposeNativeSelection, 'dsh-router: native model selection');
  ctx.inject(['settings'], settingsCtx => {
    settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber));
  });
};
