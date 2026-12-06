'use strict';
const { hostRequire } = require('./host.cjs');
const { compilePlan } = require('./plan.cjs');
const z = hostRequire()('@deepseek-ai/schemastery');
const integer = () => z.number().min(0).step(1);
const candidate = z.object({
  id: z.string().required(), provider: z.string().required(), model: z.string().required(),
  reasoningEffort: z.string(), tools: z.boolean(), inputModalities: z.union([z.array(z.string())]),
  contextWindow: integer(), quoteMicros: integer(),
  inputPriceMicrosPerMillion: integer(), outputPriceMicrosPerMillion: integer(),
});
const plan = z.object({
  mode: z.union(['fixed_model', 'smart_saving']).required(),
  candidates: z.array(candidate).required(), regular: z.array(z.string()).required(),
  primary: z.array(z.string()), complexPhrases: z.array(z.string()), budgetMicros: integer(),
});
const checked = z.transform(z.union([z.const(null), plan]), value => { compilePlan(value); return value; });
exports.Config = z.object({ plan: checked.default(null).volatile().description('Active routing plan / 已发布的路由计划') });

// Reuse the compiled immutable version while the loader serves the same config.
exports.planReader = function planReader(config) {
  let raw, snapshot = null;
  return function getPlan() {
    const current = config.plan?.get ? config.plan.get() : config.plan;
    if (current !== raw) { snapshot = compilePlan(current); raw = current; }
    return snapshot;
  };
};
