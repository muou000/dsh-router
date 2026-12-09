# 多领域自动选模的能力门槛、任务耗时与价格

**核对日期 2026-12-08**

建议每次请求先判断难度和涉及领域，用对应版本的公开评测筛出能力达标的候选，再优先比较可比的秒／任务，其次比较实际端点的可配置费用。以下公式用于候选准入和排序。公开成绩来自评测样本，路由只能确认候选达到了配置的证据门槛，无法保证下一次响应的正确性。文献中的质量与成本结果也是在各自任务集、模型和评分规则上测得的。[RouteLLM §3、§5](https://arxiv.org/html/2406.18665#S3) · [Hybrid LLM §3](https://arxiv.org/html/2404.14618#S3) · [Artificial Analysis 评测方法](https://artificialanalysis.ai/methodology/intelligence-benchmarking)

## 1. 判断难度与必须满足的领域

判断模型只需输出已发布的领域 ID、各领域的相对权重、难度档和必需标记。权重可由任务中需要满足的要求决定，再对正权重归一化。难度可先用 `routine`、`standard`、`hard` 三档，逐档规定依赖范围、推理深度和验收复杂度。需要表达某个领域特别难时，可为该领域提供难度档。由已发布方案解释这些档位并维护门槛，决策模型不需要生成模型分数、价格或门槛。权重表达各分项在综合分中的取舍比例，必需标记表达某个领域能否被其他领域补偿。对判断模型的无效或不可用输出，应沿用已配置的保守回退并记录原因。现有分组筛选与手动选模仍可作为路由入口。[JRC 聚合指南 §2–3](https://knowledge-for-policy.ec.europa.eu/composite-indicators/toolkit_en/navigation-page/10-step-guide_en/step-7-aggregating-indicators_en) · [项目设置与回退](../domain-benchmark-routing.md)

- **RouteLLM** 从偏好数据学出某一模型对中强模型胜出的条件概率 `P(strong wins | query)`，再以阈值选一次模型调用。这个值依赖训练数据、模型对和偏好标签。其 `PGR` 和 `CPT` 是多条查询上的质量回收比例和调用开销指标。[Ong 等，RouteLLM §3.1–3.2](https://arxiv.org/html/2406.18665#S3)
- **Hybrid LLM** 将容易定义为小模型达到大模型或落在允许的质量差内，并从多次生成估计随机质量差。它也展示了用验证数据经验选择阈值的做法。本文提议的难度档属于项目自己的有序任务描述，不能借用论文的 BARTScore、阈值数值或概率解释。[Ding 等，Hybrid LLM §3、§4.5](https://arxiv.org/html/2404.14618#S3) · [阈值选择](https://arxiv.org/html/2404.14618#S4.SS5)
- **FrugalGPT** 的级联会在生成后评估答案的可靠度，低于该级阈值时调用后续模型。其优化目标是受平均预算约束的预期表现。它支持引入基于验证的质量决策，但重新生成会累积耗时和费用。在已有输出流之前完成的选模只能使用请求特征与预先发布的数据。[Chen 等，FrugalGPT §2–4](https://arxiv.org/html/2305.05176#S3) · [项目路由行为](../domain-benchmark-routing.md)

## 2. 对齐评测尺度，再用几何平均与硬门槛

令 `q[m,d]` 为模型 `m` 在领域 `d` 的标准化能力值。结构上为每个领域发布一个明确的榜单、完整版本、子集、评分项及固定校准；每个候选绑定明确的模型快照与推理档位，还要核对工具和运行条件。简单的固定线性映射为 `q = (s - L) / (U - L)`，`L` 和 `U` 独立于当次候选。真正以 0–100 百分比报告的榜单可用 `s/100`。Elo、有惩罚的分数和未给定自然上界的指数应使用单独发布的固定参照或经已验收任务拟合的单调映射。配置的锚点属于校准版本，应处理或拒绝超出校准适用范围的数据。调整候选集合不应改变已发布的门槛刻度。相关榜单有重叠时应避免把同一能力当作多份独立证据，例如同时用综合指数及其组成项表达同一领域。[OECD/JRC 手册，第 5–6 节 Normalisation、Weighting and aggregation](https://doi.org/10.1787/9789264043466-en) · [AA‑Briefcase 的 Elo 与 rubric 定义](https://artificialanalysis.ai/evaluations/aa-briefcase#results) · [AA 指数版本约定](https://artificialanalysis.ai/data-api/docs#intelligence-index-versioning)

```text
w[d] = rawWeight[d] / sum(rawWeight[d])
G[m] = exp(sum(w[d] * log(q[m,d]) for d with w[d] > 0))

eligible[m] = 已通过协议、模态、可用性与预算等资格检查
              && 每个必需领域的 q[m,d] 已知且 q[m,d] >= floor[d, difficulty[d]]
              && (若启用综合门槛，则 G[m] 已知且 G[m] >= overallFloor[difficulty])
```

算术平均 `Σwq` 允许强项按固定换算比例完全补偿弱项。几何平均 `∏q^w` 给低分更大的边际影响，只允许部分补偿。它仍可能让权重较低的必需项失守，因此需要逐域硬门槛。调和平均 `1/Σ(w/q)` 对低分更敏感，容易放大接近零的标度差异，只有当评测实际支持这种取舍时才值得采用。计算几何平均时可在对数空间求和，忽略零权重项，正权重的真实零分保持 `G=0`。未测值保持未知。可要求所有正权重项都有证据，否则不计算综合分。若允许剔除非必需领域，应对全组用同一组有覆盖的领域重新归一化，并记录舍弃项。必需领域的缺测不得用综合指数或另一候选的专项分顶替。[JRC 聚合指南 §1–3](https://knowledge-for-policy.ec.europa.eu/composite-indicators/toolkit_en/navigation-page/10-step-guide_en/step-7-aggregating-indicators_en) · [JRC 敏感性分析指南](https://knowledge-for-policy.ec.europa.eu/composite-indicators/toolkit_en/navigation-page/10-step-guide_en/step-8-sensitivity-analysis_en)

例如，两领域权重为 0.6 和 0.4，必需领域的门槛为 0.65。候选 A 的分数为 `(0.98, 0.55)`，算术均值为 0.808，几何均值约 0.778。候选 B 为 `(0.78, 0.80)`，算术均值为 0.788，几何均值约 0.788。B 过线，A 即使更快也不会入选。示例只是计算验证。实际部署应使用本项目代表任务和明确的验收指标，按领域和难度统计选入后的失败率、覆盖率及样本不确定性，核对评分刻度与门槛。相同的 `q=0.80` 在两个榜单上只表示相同的校准位置。在具备本域验证数据前，它不具备单任务成功率的解释。[JRC 敏感性分析指南](https://knowledge-for-policy.ec.europa.eu/composite-indicators/toolkit_en/navigation-page/10-step-guide_en/step-8-sensitivity-analysis_en) · [Hybrid LLM 阈值选择](https://arxiv.org/html/2404.14618#S4.SS5)

## 3. 过线后按任务耗时、供应商费用排序

先为整组过线候选选定一种有覆盖的工作负载和计时方法，再对 `(taskSeconds↑, priceMicros↑, G↓, 发布顺序)` 作字典序比较。`G` 不可用时略过它。同组有相关且可比的专项数据时用专项秒／任务。如需参考综合指数，整组使用同一版指数和同一估算方法，标记为通用参考。普通的领域权重表达质量取舍，不能直接拿来加权各专项的裸秒数。只有已知子任务的数量、调用关系与串并行结构，才能按工作量预测整次任务时间。若要利用部分覆盖的耗时，可明确配置「有可比耗时的候选优先」并记录其余候选的证据未知。无法建立共同口径时，采用费用或发布顺序并公开排序依据。严格速度优先下，价格只影响耗时相同的候选。可选的接近速度策略可将 `t ≤ t_best + δ` 或 `t ≤ t_best × (1 + δ)` 定为一个速度组，在该组内比较价格，`δ` 默认可为零。用同一个最快值作为参照，避免使用不具传递性的两两「相差小于 δ」判断。[AA 任务指标与版本](https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index#speed) · [项目已有的计时与价格口径](artificial-analysis-task-metrics.md)

| AA 字段或统计范围 | 可用于路由的含义 |
|---|---|
| `Time per Task`，模型专项榜单 | 如 FrontierCode-AA 2.0，用评测每任务总输出量（答案和推理 token）除以代表端点的端到端输出速度。AA‑Briefcase v1.1 另加评测中记录的平均工具执行时长。综合指数按各项评测的权重合成时间。当前 API 的 `performance_v3.time_per_task_seconds` 对应综合估计，专项数据应核对官网覆盖。图表的任务分母不能默认为「成功完成的任务」或「正确样本」。[FrontierCode-AA 2.0](https://artificialanalysis.ai/evaluations/frontiercode-2-0#speed) · [AA‑Briefcase 计时方法](https://artificialanalysis.ai/articles/aa-briefcase-time-per-task) · [综合指数](https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index#speed) · [Data API OpenAPI](https://artificialanalysis.ai/api/v2/openapi) |
| `Output Speed` 和 `End-to-End Time`，Performance v3 | 输出速度以从发送到最后一个 token 的请求时长为分母，含首 token 等待。多轮秒数为该 session 内各模型请求时长之和，轮间工具时间不在其中。已有每任务输出量或每任务耗时已覆盖任务内行动产生的全部模型请求，不能再乘平均轮次数，也不应重复加 TTFT。只用 `tokens/s` 容易错判输出量、推理量和工具开销不同的模型。[AA API 性能方法，Key Definitions](https://artificialanalysis.ai/methodology/performance-benchmarking#key-definitions) |
| `Mean Turns per Task` | AA‑Briefcase 将其作为模型的动作、工具使用与迭代次数的粗略指示。VIALS‑AA 明定一轮为一次完成的模型响应，含 `finish` 响应，一次响应内多项工具调用仍算一轮，未记录轮数的重复不计入该统计。比较前应核对各榜单的轮次、重复及失败分母。实际相同任务的轮数更少不意味着更快。AA 的 Antigravity CLI 与 Claude Code 对照表里，代表性配置的 177.1 轮耗时 30.5 分钟，94.7 轮耗时 53.3 分钟。[AA‑Briefcase Turns](https://artificialanalysis.ai/evaluations/aa-briefcase#mean-turns) · [VIALS-AA Turns](https://artificialanalysis.ai/evaluations/vials-aa#turns) · [AA Coding Agent 对照](https://artificialanalysis.ai/agents/coding-agents/comparisons/claude-code-vs-antigravity-cli#comparison) |
| `Time per Task`，Coding Agent Index | 对指定 agent、harness、模型版本、推理与回退设置实测平均智能体活动墙钟时间。测试环境准备和验证器开销独立于活动耗时。只有配置和 workload 对上时才适合作为 DSH 的耗时参考。该值应与基于 token 的模型专项估计分开。[Coding Agent Index 实测](https://artificialanalysis.ai/agents/coding-agents#execution-time) · [Coding Agent 方法](https://artificialanalysis.ai/methodology/coding-agents-benchmarking) |

价格先取该候选实际端点的可配置固定报价，或按相同任务参考用量乘以输入、输出及适用的缓存和推理费率，再计入明确的固定费用。固定报价若覆盖整个请求，按覆盖范围使用一次。默认费率可以填已核实的官方端点报价，并标示币种、来源及日期。供应商费率可覆盖默认值。`0` 代表已知免费，`null` 代表未知。AA 每任务美元成本可以作为同版同任务的全组基线，使用 AA 代表端点、token 统计及缓存假设。实际硬预算仍用同币种的候选请求报价或可证明的上界。若需为多轮执行估价，应用该任务各轮的预计计费 token 总量，避免用首次输入长度乘以轮数，将每轮不同上下文和缓存费用当作相同。[FrugalGPT §2](https://arxiv.org/html/2305.05176#S2) · [AA‑Briefcase 费用方法](https://artificialanalysis.ai/evaluations/aa-briefcase#cost) · [AA API 缓存统计](https://artificialanalysis.ai/methodology/performance-benchmarking#technical-details)

运行验证可以固定一组用户任务和验收标准，对比手动选择强模型与自动路由的质量通过率、端到端 p50/p95 和实际账单。将判断模型、失败接力和工具运行纳入端到端计时，并按难度、领域和候选缺测情况拆分结果。这能检验评测的速度排序对本项目的任务是否有效。[RouteLLM §3.2、§5](https://arxiv.org/html/2406.18665#S3.SS2) · [AA 性能限制](https://artificialanalysis.ai/methodology/performance-benchmarking#known-limitations)
