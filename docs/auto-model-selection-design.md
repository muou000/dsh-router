# 自动模型选择设计

## 目标

`dsh-router` 参考 HiRoute 的路由计划和运行时选择逻辑，在 DSH 模型选择器中提供 `自动` 选项。用户选择 `自动` 后，插件根据每个新用户轮次的任务类别、能力要求、上下文、预算和当前可用性，选择一个合适的模型或有序模型组合，并保留可以复核的选择依据。

本文描述产品契约。首版开发范围和验证顺序见[研究交接方案](./research/development-plan.md)，模型选择依据见[HiRoute 决策研究](./research/hiroute-decisions.md)。方向由 [ADR-0001](./adr/0001-auto-model-selection.md) 记录。

## 产品边界

自动模式负责请求级模型路由。它读取已发布路由计划，判断当前请求适合的候选组，建立冻结候选账本，再把请求交给候选模型。

模型组合在本设计中表示有序的候选和回退关系。新的用户轮次可以重新选组；可确认属于本轮的工具续接可以继承组决定。每次实际模型请求都按当时的工具、上下文和授权校验候选，并冻结本次请求的顺序。开始传输后保持当前候选直至响应结束。

## 模型选择器

模型菜单提供两类入口。

- `自动`。在产品契约中记为 `{ mode: "auto" }`。DSH `0.2.2-rc.5` 的原型向目录注册虚拟 provider/model，通过原生菜单保存该组合。每个新用户轮次可以选出不同的实际模型。
- 手动模型。保存 provider、model 和可选 reasoning 配置，沿用 DSH 的现有模型选择语义。

`自动` 是稳定的用户选择值。自动选择出的实际模型不会覆写这个值，因此下一轮仍会重新路由。当前回合运行期间切换菜单，只影响后续明确的请求边界。这个值属于模型选择器的会话路由设置，不复用 Agent 默认模型或原生模型目录的枚举。最近一次实际候选只作为读取和观测信息保存。

自动模式可见时，菜单行应显示当前已发布路由计划的摘要。没有可用计划时保留 `自动` 行并标记配置缺失，用户可以继续使用手动模型。计划存在但没有候选满足请求能力时，自动请求返回结构化失败原因并保留手动入口。

## 路由计划

路由计划分为草稿和发布版本。草稿允许编辑候选、规则、阈值和排序策略，发布时执行完整校验并生成稳定摘要。运行时只读取带 `plan_id`、`revision` 和 `digest` 的发布版本。

建议的最小结构如下。

```text
PublishedRoutePlan
  plan_id
  revision
  digest
  routing_mode             // fixed_model | smart_saving | custom_branches | free_first
  candidates[]
  groups[]
  classification
  ranking
  fallback_edges[]

ModelCandidate
  candidate_id
  provider
  source
  model
  reasoning_effort?
  credential_refs[]
  capabilities
  context_limit
  cost
  availability
  stable_binding_id

CandidateGroup
  group_id                 // regular | primary | custom branch group
  candidate_ids[]
  ordering                 // manual | quality_first | cheapest_with_rating_guard
  fallback_group_id?

ClassificationPolicy
  decision_model?
  categories[]
  simple_threshold
  primary_threshold?
  heuristic_rules
  history_policy
```

路由计划支持四种入口。

- `fixed_model` 保留发布时声明的候选顺序，适合固定来源和固定成本边界。
- `smart_saving` 根据当前轮难度在 `regular` 与 `primary` 之间选择，再规划组内候选。它对应按难度节省成本的路由。
- `custom_branches` 先选择任务类别，再使用该类别自己的候选组和回退关系。
- `free_first` 先尝试具备免费资格的候选，可按计划配置 Primary 回退。

`fixed_model` 和 `free_first` 可以跳过分类模型。`smart_saving` 和 `custom_branches` 使用决策模型、内置启发式或计划定义的回退来源。

候选身份包含 provider、source、模型和稳定绑定身份。同一个模型从订阅连接和按量连接进入时分别占据候选位置。多个凭据通过 `credential_refs` 归属于候选内部的连接尝试。能力事实至少覆盖协议、文本或多模态输入、工具调用、reasoning 配置、上下文容量、成本和当前可用性。

## 自动选择流程

一次自动选择按以下顺序执行。

1. 读取当前会话绑定的已发布路由计划。
2. 构建受限请求上下文，包含最新用户输入、允许发送的近期对话、工具名称顺序和粗粒度结果。上下文被裁剪时记录 `history_partial`。
3. 解析本轮需要的文本、多模态、工具、reasoning、上下文和预算能力。
4. 根据 `routing_mode` 进入固定顺序、智能节省、类别分支或免费优先路径。`fixed_model` 和 `free_first` 直接使用计划定义的组，`smart_saving` 和 `custom_branches` 继续执行分类。
5. 对需要分类的模式选择分类来源。优先使用配置的决策模型，决策模型不可用时使用内置启发式，再不可用时执行计划定义的安全回退。分类响应使用严格 JSON，字段包括 `category`、`group`、`reason` 和 `decision_source`。
6. 确定候选组，并对候选执行资格检查。每个被排除的候选记录首个结构化原因，例如协议不匹配、工具能力不足、上下文不足、预算不足或暂时不可用。
7. 对剩余候选应用组内排序。首版使用 `manual`，以已发布的声明顺序为准。有可靠评分、成本和质量锚点后，再引入 `quality_first`、`cheapest_with_rating_guard`。
8. 将候选顺序、组顺序、资格结果、排序理由和回退边冻结为 `SelectionLedger`。
9. 沿冻结账本调用候选。账本耗尽时返回明确失败，运行时不重新读取候选集合排序。

分类、资格和排序是三个独立事实。候选质量评分不代替能力资格检查，候选调用失败也不生成能力评分为零的历史记录。

## 模型组合与回退

`Model combination` 采用有序候选链表达模型分层。

- 任务被判定为 `regular` 时，先消费该分支的 Regular 候选，按计划声明的回退边进入同分支的 Primary 候选。
- 任务被判定为 `primary` 时，只消费 Primary 候选。
- 自定义类别拥有自己的候选组和回退边，类别之间不交叉接力。
- 同一候选的多个凭据可以作为连续的连接尝试，凭据身份和候选身份都写入账本。
- 响应开始传输后，当前响应保持原候选。新的模型选择发生在下一轮、工具续接边界或上下文重建边界。

这一语义让“模型组合”成为可审计的选择序列。模型路由可以在候选间接力，也可以由未来的独立扩展增加更多组合策略，而不改变当前请求的响应一致性。

## 分类回退

分类决策失败时按路由计划执行回退。

- `smart_saving` 路由优先使用内置启发式。
- 双组分支在分类结果不可用时选择 Primary，并记录 `classification_unavailable`。
- 单组分支直接使用该组。
- 自定义类别未命中时进入 Default 分支。
- 没有可用分类器和有效候选时返回 `no_eligible_candidates`。

只有在任务关联、历史连续且发布策略匹配时，工具续接才继承本轮选组决定。候选在实际请求发出前重新做资格检查。新的用户任务重新分类，上一轮选择 Primary 不会锁定后续轮次。

## 选择记录

每次自动路由至少写入以下字段。

```text
SelectionRecord
  request_id
  turn_id
  plan_id
  plan_revision
  plan_digest
  routing_mode
  category
  selected_group
  decision_source
  decision_reason
  history_partial
  candidate_evaluations[]
  frozen_candidates[]
  actual_candidate
  fallback_position
  response_started_at?
  terminal_status
```

记录同时保留轮次选择和实际执行。查看成本或质量时，可以区分“路由选择了什么”和“实际调用了什么”。计划发布后的修改不会改写历史记录。

## Client 与 Host 契约

### Host

Host 侧需要提供一个深模块，接口接收当前请求事实、发布计划和可用模型目录，返回冻结的 `SelectionLedger`。模块内部负责分类、资格、排序和回退，调用方只需要处理 `ready`、`no_eligible_candidates`、`classification_fallback` 和 `terminal_failure` 等结果。

模型目录和连接器能力从运行时发现。路由计划保存候选引用和策略，不把 provider 模型名称硬编码为永久协议。配置更新、候选失效和凭据变化在发布校验或资格评估阶段暴露。

### Client

Client 通过现有模型选择器增加 `自动` 菜单项，并在当前模型标签中展示自动模式和最近一次实际候选。详情视图可查看计划版本、分类来源、选定组、候选排除原因和回退位置。

自动选择结果属于当前轮次状态。用户下一轮仍然可以从同一个菜单切回手动模型，切换后由 DSH 现有选择接口保存明确模型。

### Remote

如果运行时需要向 Client 提供计划摘要或选择记录，Remote 只暴露读取和选择入口。Host 继续负责计划发布、资格检查、凭据绑定、审批和沙箱策略，Client 不直接执行模型路由。

## 验收标准

- 模型选择器中存在持久化的 `自动` 选项，选择后下一轮开始自动路由。
- 自动路由使用带版本的已发布计划，能返回单个候选或有序候选组合。
- 每个候选在排序前经过能力、上下文、预算和可用性检查，并留下结构化排除原因。
- 相同的计划、请求事实和模型目录会生成相同的冻结候选顺序。
- 分类服务不可用时，系统按计划执行启发式或安全回退，并记录决策来源。
- 候选调用在响应开始前可以沿冻结账本接力，响应开始后保持当前候选。
- 计划更新不会改变已经完成的选择记录。
- 自动模式缺少计划、没有合格候选或候选全部耗尽时，用户看到明确原因并可继续使用手动模型。
- UI 能显示自动模式、实际候选和计划版本，且显示内容来自 Host 的 durable 选择记录。

## 参考

- [HiRoute 模型选择策略与逻辑研究报告](./hiroute-model-selection-research.md)
- [采用 HiRoute 风格的自动模型路由](./adr/0001-auto-model-selection.md)
