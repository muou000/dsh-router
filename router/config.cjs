'use strict';
const { hostRequire } = require('./host.cjs');
const { compilePlan } = require('./plan.cjs');
const z = hostRequire()('@deepseek-ai/schemastery');
const integer = () => z.number().min(0).step(1);
const candidate = z.object({
  id: z.string().required(), provider: z.string().required(), model: z.string().required(),
  reasoningEffort: z.string(), inputModalities: z.union([z.array(z.string())]),
  tools: z.boolean(), // Legacy input only, kept for existing plan digests.
  contextWindow: integer(), quoteMicros: integer(),
  inputPriceMicrosPerMillion: integer(), outputPriceMicrosPerMillion: integer(),
  quality: z.number().min(0).max(100), free: z.boolean(),
});
// Wrapping optional collection fields preserves absence on existing 0.1 plans.
const decision = z.object({
  type: z.union(['heuristic', 'model', 'extension']).required(),
  provider: z.string(), model: z.string(), endpoint: z.string(),
  simpleThreshold: z.number().min(0).max(1), competenceFloor: z.number().min(0).max(1),
  timeoutMs: integer(),
});
const ranking = z.object({
  strategy: z.union(['manual', 'quality_first', 'cheapest_with_rating_guard']).required(),
  anchor: z.string(), maxQualityGap: z.number().min(0).max(100), cacheAffinity: z.boolean(),
});
const group = z.union([z.array(z.string())]);
const branch = z.object({ id: z.string().required(), description: z.string().required(), regular: group, primary: group });
const plan = z.object({
  mode: z.union(['fixed_model', 'smart_saving', 'custom_branches', 'free_first']).required(),
  candidates: z.array(candidate).required(), regular: group, primary: group, free: group,
  branches: z.union([z.array(branch)]), defaultBranch: z.string(),
  decision: z.union([decision]), ranking: z.union([ranking]),
  complexPhrases: z.array(z.string()), budgetMicros: integer(),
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
