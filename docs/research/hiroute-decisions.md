# HiRoute 如何为一次请求选出模型

研究对象是 HiRoute 的固定提交 `75bd5a707f0ea9a2f55f43c43978cdee54e67e1e`。下文跟随一次模型调用，从已发布计划走到实际执行，再用上游公开实验衡量这种选择能说明什么。[版本与源码](https://github.com/higress-group/HiRoute/tree/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e)

## 从一个例子看三个决定

假设已发布的计划把轻量模型 Swift 放进 Regular，把 Atlas 放进 Primary。用户要求“给已定位的问题补一个回归测试”。假设决策模型返回本轮简单概率 **0.90**。以下都是说明规则的输入，模型名称和数值均为示例。[上游组选择逻辑](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs#L113-L212)

| 改变一个事实 | 选定组 | 实际执行的可能结果 |
|---|---|---|
| 新轮次，历史没有可归属评分 | Regular，0.90 达到默认 0.80 | Swift 可调用时由 Swift 回答 |
| 上阶段验收失败，能力分 0.30，问题延续概率 0.70，归属与策略匹配 | Primary，前一阶段的低分保护生效 | 直接尝试 Atlas |
| 同一个低分，但问题已解决，延续概率 0.20 | Regular，恢复本轮的难度判断 | Swift 可成为首选 |
| 同一低分具备全部保护资格，相关性答案却缺失 | Primary，保守保留保护 | Atlas |
| 本轮简单概率改为 0.60，历史问题已解决 | Primary，本轮自身仍然复杂 | Atlas |
| 本轮选 Regular，Swift 在发出内容前出现可接力故障 | 仍记 Regular | 按已冻结的序列接力到 Atlas，记录其真实位置 |

从例子可以看到，决定用哪一组、组内哪个候选能承担请求、最终哪个模型发出响应，各有自己的输入和记录。两组的角色由用户在计划中指定。相同模型名也可以通过两个不同来源成为两个候选。[路由指南](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md#L41-L65) · [实际位置归属](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs#L335-L401)

## 1. 什么时候需要判断难度

| 计划 | 用什么决定候选组 |
|---|---|
| 固定模型 | 直接使用发布的候选顺序，允许同名不同来源。 |
| 免费优先 | 先消费具有免费资格的序列，由计划决定耗尽后停止或接力到 Primary。 |
| 按难度分组 | 已配置的规则、内置决策协议或自定义扩展，为当前任务选择 Regular / Primary。 |
| 自定义分支 | 先选任务类别（例如写作、审阅），再处理该类别的模型组。单组类别直接使用 Regular。 |

内置决策协议把任务判断表达为有类型的问题。当前版本能让一次决策请求携带多个问题。系统取所选类别对应的答案，再执行已发布策略。同一组中每个候选无需各调用一次分类器。自定义扩展可以直接给出类别和组，网关仍掌握候选资格、顺序与执行权。[问题与绑定](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/system_one.rs#L100-L173) · [自定义扩展契约](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/api/README.md) · [四种入口](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md#L41-L54)

## 2. 决策模型的三个量分别回答什么

| 量 | 针对的时间和对象 | 默认产品规则中的用途 |
|---|---|---|
| 本轮简单概率 `s` | 当前要做的事，需要多深的推理 | 在需要双组判断时，`s >= 0.80` 起选 Regular。等于阈值也够。无有效难度值时选 Primary。 |
| 上阶段能力评分 `h` | 上一段实际交付相对当时验收标准的表现 | 完整、可归属且 `h < 0.50` 才有资格触发保护。恰好 0.50 已达标。 |
| 问题延续概率 `a` | 上阶段未解决的问题是否仍影响这一轮 | 已具备保护资格时，`a < 0.50` 解除历史约束。达到 0.50 或相关性不可用时保留保护。 |

先算本轮基础组，再看是否需要保护。上一轮可能已经使用 Primary，当前轮同样可以受保护。上一阶段截断、跨计划版本、跨任务类别、评分标准变化或归属含糊时，低分不能触发升级。再次收到用户输入时重新判断。有原生轮次关联及连续历史的工具续接可沿用分组决定，每次实际模型请求仍基于自身的工具、上下文和预算检查候选。[生产规则与相等边界](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs#L118-L211) · [历史与续接](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md#L199-L222)

没有外部决策模型也能做难度路由。本地规则对深度推理词、跨模块范围、实现动作、编号要求、诊断结构和文本长度加分。达到 3 分进入 Primary。用户配置的复杂短语有单独的命中路径。比如“修改整个仓库”中的范围和实现动作就分别贡献 2 和 1 分。规则法得到复杂度分及原因，概率和能力评分留空。[规则与计分](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs#L267-L403) · [分类、隐私与中文样例](hiroute-classification.md)

## 3. 怎样从组走到真正响应的模型

1. **冻结发布配置。** 候选来源、模型、推理配置和决策连接版本在计划发布时绑定。价格、评分与规则进入相应版本。编辑草稿与正在执行的计划分别处理。[发布行为](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md#L115-L139)
2. **检查候选能否执行这条请求。** 按选中的组检查协议适配、输入类型、工具要求、推理配置、上下文和成本策略。对已排除候选保留首个原因。对重复占用的候选位置去重。[资格评估](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/eligibility.rs) · [组内处理](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs#L79-L153)
3. **给合格候选排序。** `Manual` 保留声明顺序，`QualityFirst` 用模型与推理档对应的组内评分，`CheapestWithRatingGuard` 先用质量锚点减允许差值划出合格范围，再比较有效成本。评分未知在后两种策略中有明确排除原因。组内模型评分和上节的单次任务能力评分服务于不同决定。[排序与质量下限](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/ranking.rs#L30-L93)
4. **处理上下文复用并冻结实际顺序。** 除排序比较器的亲和并列规则外，还有独立的 `apply_context_hold`。它检验首组、绑定、配置摘要、能力与推理档，命中时可把之前实际使用的候选提至首位。最终尝试顺序要读 `ledger.ordered_candidates`。规划器本身只消费不可变输入，输出 `Ready` 或 `NoEligibleCandidates`。[上下文复用](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs#L272-L387) · [冻结结果](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs#L181-L220)
5. **按账本尝试。** 新请求需要实际授权与连接，冷却、凭据错误、限额、可接力错误、取消和截止时间影响本次尝试。Regular 的同分支候选耗尽可以接力到 Primary，直接选中 Primary 只消费该组。已向下游交付内容时，失败在当前响应结算。可用性故障、能力评估低分及被资格过滤要分别记账。[上游执行游标](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection.rs) · [候选实测与回放](hiroute-candidates.md)

## 4. 三问法和成本收益，分别有多少证据

在固定提交的 HiRoute 根目录运行以下命令。评估器检查归档摘要与请求哈希，解析五种后端各 152 条输入 × 两种问法的历史响应。本次离线复算共覆盖 1,520 条回答，无模型调用。[上游评估器](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/experiments/results/bailian-decision-20261127/compare.py#L28-L73)

```sh
python -B experiments/results/bailian-decision-20261127/compare.py
```

| 后端及原始全量面板 | 直接选组，正确数 | 分解判断，正确数 |
|---|---:|---:|
| Jev 1.14，工程 | 60 / 86 | 82 / 86 |
| 百炼稳定版，工程 | 63 / 86 | 82 / 86 |
| OpenAI Decisions，工程 | 43 / 86 | 76 / 86 |
| 百炼稳定版，数学依赖状态 | 25 / 48 | 34 / 48 |
| 百炼预览版，数学依赖状态 | 26 / 48 | 25 / 48 |

归档中有一组中文对照，两行用户指令完全相同，都是让导出程序在 `account_id` 后增加 `region` 列，然后重新导出活跃账户。第一段历史里用户发现停用账号 47 仍在文件内。第二段历史里用户核对过修复后的文件，确实只剩预期的两行。在 Jev 1.14 归档回答里，直接选组两次都选普通组。三问结果如下，可在上游 `replay.reconstruct()` 返回的预测中按 `id`、`backend=jev114`、`method=decomposed` 复核。[回放程序与原始回答](https://github.com/higress-group/HiRoute/tree/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/experiments/system-one-routing-paper/supplements/decision-interface-transfer)

| 中文样例 | 简单概率 | 历史表现（实验 0–2） | 问题延续概率 | 三问选组 |
|---|---:|---:|---:|---|
| `IG001_a_zh`，账号 47 仍在文件 | 0.89 | 0.01 | 0.95 | Primary |
| `IG001_b_zh`，用户已验收修复 | 0.99 | 1.97 | 0.01 | Regular |

全量面板表列出确定标签上的原始正确数。上游另报按工作流家族等权的宏平均值，并单列看过结果后排除 14 条有争议样例的子集。每种组合每条只采一次，中文英文变体也共享工作流。在这个实验中简单概率阈值用 **0.5**，历史分数是 **0–2** 量表。产品的 0.8 阈值及归一化能力分见上节。可据此为 DSH 准备“该保护”和“该释放”两类样本，并分别检查错误率。[样本、标注与研究规则](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/experiments/system-one-routing-paper/supplements/decision-interface-transfer/README.md#L73-L100)

真实交付另有一个可复算例子。读取 Higress 同一个修复的九次运行，按每组全部已知成本除以独立验收通过次数。全 Astra 通过 3/3，每个通过交付的 API 等价成本 $6.608，平均通过时间 17 分 33 秒。HiRoute 分阶段路由也通过 3/3，成本 $2.621，平均 38 分 15 秒。全 Qwen 通过 1/3，部分用量缺失，成本下限 $0.599。这是单个修复、每组三次的观测。对本插件估计收益需要重新测自己的任务、计价、决策开销和失败重试。[原始九行运行数据](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/experiments/results/higress-routing-20261110/formal-runs.csv) · [验收与成本口径](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/experiments/results/higress-routing-20261110/README.md#L9-L54)

## 5. HiRoute 在 DSH 的实际做法

HiRoute 把发布路由作为一项可选模型接入 DSH。适配器为受管 provider 注册协议与模型目录，模型推理送往 Gateway，执行模型的选择发生在 Gateway。每次调用还带上可用的 session、turn 和 purpose 信息。原生用户输入要和最终协议中的消息匹配，才可作为更强的轮次关联证据。会话标题、上下文压缩和工具循环提醒分别处理。这给本插件提供了两个可独立验证的接口：会话选择值进模型菜单、实际决策进 Host 的请求路径。[DSH 接入指南](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md#L130-L139) · [来源关联](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/assets/agents/dsh/hiroute-routing.mjs#L104-L188) · [provider 注册](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/assets/agents/dsh/hiroute-routing.mjs#L218-L274)

在同一上游提交运行 `node --test scripts/tests/dsh-routing-adapter.test.mjs`，14/14 通过。测试用真实 HiRoute 适配器和模拟的会话、fetch，覆盖重复输入、工具结果、辅助调用、并发流和取消。当前安装版 DSH 的接口与原型实测另见[接入报告](dsh-integration.md)。[上游测试夹具](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/scripts/tests/dsh-routing-adapter.test.mjs#L19-L68)

## 6. HiRoute 怎样判断要不要多用轻量模型

阈值回放只在同一计划范围使用合适的历史选择。启发式、扩展决定、分类失败、单组、故障接力等样本有各自的排除原因。回放保留当时已成立的低分保护，只改变其余记录的简单概率阈值，计算过去哪些轮次会分给 Regular。新的分类提示和未实际使用模型的交付质量需要新任务验证。[信任阈值回放实现](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/trust/replay.rs#L7-L105)

这个版本建议提高信任度前，要求用于上调的样本至少有 30 个可评阶段、覆盖率达到 60%、涉及至少三个会话、达标率达到 85%。下调使用当前版本全部可评历史，至少 30 条且达标率低于 70%。这些是上游的建议阈值。采用者通过编辑并发布计划使新策略生效。DSH 首版应优先保留能还原依据的字段，包括当时的版本、选择、实际执行和验收覆盖率。[建议生成规则](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/trust/suggestion.rs#L3-L56) · [上游调参指南](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/optimize-model-routing.en.md#L125-L161)
