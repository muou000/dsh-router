# HiRoute 模型选择策略与逻辑研究报告

> 本文是 HiRoute 的外部研究资料。`dsh-router` 的产品契约和实现边界以 [自动模型选择设计](./auto-model-selection-design.md) 与 [ADR-0001](./adr/0001-auto-model-selection.md) 为准。

## 1. 研究目标与范围

本文基于 HiRoute 提交 `75bd5a707f0ea9a2f55f43c43978cdee54e67e1e` 的官方仓库路由指南、决策扩展文档和 Gateway 源码，梳理模型候选如何配置、每轮请求如何分类、候选如何过滤与排序、失败时如何降级，以及这些机制对 `dsh-router` 的设计启示。报告关注执行模型的选择，决策模型只在承担分类、难度判断和历史评估时出现。HiRoute 将两者分开管理，决策模型不会代替执行模型完成用户任务，也不负责选择工具。HiRoute 后续提交可能改变常量、字段或模块位置，落地 `dsh-router` 时应把文中的版本化协议和策略摘要纳入兼容检查。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

## 2. 结论摘要

- HiRoute 先在已发布的路由计划中确定候选组，再对每个请求做能力和预算过滤，最后按组策略形成一个冻结的候选账本。运行时只消费这个冻结顺序，因而分类、规划和实际执行可以审计和复现。 [planner.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs)
- 路由计划支持固定模型、难度路由、自定义分支和免费优先四种入口。难度路由和自定义分支会在每个新的用户轮次重新判断，工具续接在能够识别为同一轮时复用冻结决策。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)
- 难度路由把当前轮的简单概率与信任阈值比较。默认阈值为 `0.8`，适用的前一阶段低能力评分低于默认 `0.5` 时会保护性地选择 Primary。简单概率表示任务难度判断，不表示执行模型答对的概率。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md) [group_policy.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs)
- 没有决策模型时，内置启发式规则按结构和语义信号累计复杂度分数，默认阈值为 `3`。显式复杂短语直接进入 Primary，纯续接语句会保持未解析状态或继承可复用的既有决定。 [complexity.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs)
- 候选排序与路由分类是两个阶段。候选必须先通过协议、文本图像工具能力、推理配置、上下文投影和成本策略等门槛，之后才应用手工顺序、质量优先或质量保护下的最低成本排序。 [eligibility.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/eligibility.rs) [ranking.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/ranking.rs)
- 候选调用失败只触发同一任务分支内的失败接力，不会被记成能力评分为零。Regular 候选耗尽后可进入同分支的 Primary，Primary 耗尽则明确失败。响应开始发送后，HiRoute 不会在同一响应中静默切换模型。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

### 2.1 术语边界

本文中的 HiRoute `Planner` 是候选资格评估、组内排序和冻结执行账本的规划模块。`Decision model` 负责类别或模型组判断，Gateway runtime 沿冻结账本执行候选接力，Worker executor 只表示外部任务执行进程。`dsh-router` 将这些职责分别映射为 **Eligibility**、**Request classification**、**Selection ledger** 和实际模型调用记录，项目词汇不把它们合并为任务控制角色。

## 3. 总体架构与一次请求的生命周期

### 3.1 计划、发布和运行时版本

HiRoute 把路由编辑状态和运行状态分开。模型顺序、决策连接版本、判断条件和推理配置先保存在草稿中，只有发布后才成为运行时计划。已发布计划携带策略摘要和身份信息，后续规划会把这些摘要与请求事实、候选事实一起计算输入摘要。这样可以把“本次请求依据哪一版配置做出决定”记录下来。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md) [decision-foundation.md](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/docs/code-map/decision-foundation.md)

### 3.2 候选来源与发布编译

候选不是运行时临时拼出来的模型名称。发布编译器会把用户选择解析为候选事实，校验模型能力、协议端点、传输模型、凭据引用、推理配置、评分、排序价格和免费资格，再物化为 Fixed、Smart saving 或 Free first 的模型组。组内排序证据和发布时的评分、价格会进入已发布路由。`CheapestWithRatingGuard` 的成本次序由编译阶段冻结，运行时不会因为最新价格变化而重新排序。 [explicit.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/compiler/explicit.rs) [facts.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/compiler/facts.rs) [ordering.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/domain/src/routing/ordering.rs) [materialize.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/compiler/materialize.rs)

### 3.3 请求规划与冻结

可以把 Gateway 的规划过程概括为以下顺序。

1. 读取已发布计划和当前请求的能力需求。
2. 根据路由类型选择分支或模型组。
3. 对组内候选执行资格评估，记录每个候选的首个排除原因。
4. 对剩余候选应用组排序策略。
5. 将组顺序、候选顺序、能力投影、成本事实和排序原因写入冻结候选账本。
6. 运行时依次消费账本，执行失败时沿账本继续接力。

源码中的 `PlannerOutputV1` 同时返回 `groups`、`ledger`、`evaluations`、`reason_ledger` 和最终结果状态。没有冻结候选时结果为 `NoEligibleCandidates`，否则为 `Ready`。这使得“为什么没有选择某模型”和“为什么实际执行了另一个模型”可以分别追溯。 [planner.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs)

组选择也在冻结阶段完成。Branches 在验证分类结果后，Regular 组按该分支的 Regular 候选再接 Primary 候选，Primary 组只放 Primary 候选。Smart saving 的 Regular 路径包含简单组和简单组耗尽后的回退组，Primary 路径只包含复杂组并记录不可降级原因。Free first 生成免费候选序列，按配置选择 FreeOnly 或 Free 到 Primary 的回退路径。单组 Custom branch 保留该组的精确顺序。 [planner.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs)

规划器对每个请求只运行一次。运行时的 `SelectionState` 只从冻结候选和对应凭据引用中取下一项，并受剩余尝试次数和截止时间约束。它不会回到发布候选集合重新排序。授权会再次校验候选 ID、稳定绑定 ID 和 profile digest，凭据绑定失败会排除当前候选并继续冻结序列。 [core_runtime.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime.rs) [selection.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection.rs)

## 4. 四种路由模式

| 路由模式 | 选择逻辑 | 决策模型要求 | 失败行为 |
| --- | --- | --- | --- |
| Fixed model | 按发布的候选顺序尝试，跳过能力不满足或暂时不可用的候选 | 不需要 | 按候选顺序接力 |
| Difficulty routing | 先在 Regular 与 Primary 之间判断当前轮难度，再在选定组内规划候选 | 可用决策模型、内置规则或自定义扩展 | Regular 耗尽后进入同分支 Primary，Primary 耗尽则失败 |
| Custom branches | 先选择任务类别，再在该类别的 Regular 与 Primary 中判断或执行 | 可用决策模型或自定义扩展 | 决策失败走默认分支，组耗尽按同分支规则处理 |
| Free first | 按固定顺序优先尝试免费候选，可选 Primary 兜底 | 不需要 | 免费候选耗尽后停止或进入配置的 Primary 兜底 |

表中的 Fixed model 是产品层路由模式名称。源码编译路径中它对应显式候选顺序和 `ExplicitOrder` 证据，运行时以物化路由和冻结候选顺序执行，并非一个必须按同名查找的 Rust 枚举变体。 [explicit.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/compiler/explicit.rs) [ordering.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/domain/src/routing/ordering.rs)

同一模型可以作为多个候选来源出现，例如订阅模型和按量 API 模型。HiRoute 将来源作为候选身份的一部分，因此可以在 Fixed model 中明确控制来源顺序。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

## 5. 难度路由的判断逻辑

### 5.1 决策模型的三个时间关系

在存在决策模型时，每个新的用户消息会围绕任务时间线产生独立判断。

- 当前轮任务有多简单，结果表现为简单概率。
- 上一个已完成阶段的能力表现如何，结果表现为能力评分。
- 上一个阶段暴露的问题是否延续到当前轮，结果表现为问题相关性或适用性。

HiRoute 只在前一阶段评估目标完整、归属到当前发布计划和当前分支、评估标准匹配且执行证据完整时，才允许低分保护影响当前轮。缺失、部分可见、跨分支或无法归属的评分不能触发保护。未评分不等于零分，候选调用失败也不会生成零分。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md) [group_policy.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs)

### 5.2 Regular 与 Primary 的选择

对同时存在两组的 Difficulty routing，HiRoute 先检查当前轮的简单概率是否达到配置阈值。默认配置为 `0.8`，达到阈值且没有适用的低分保护时选择 Regular，否则选择 Primary。适用的前一阶段能力评分低于默认 `0.5` 能触发保护。任务复杂度判断和历史能力保护是两个条件，历史问题不延续时只释放历史约束，复杂任务仍然会选择 Primary。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md) [group_policy.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs)

如果当前分支只有一个模型组，则直接执行 Regular，并跳过难度选择。自定义扩展返回的分支如果只有一个组，也会强制使用该组。 [group_policy.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs)

如果当前轮难度结果不可用但分类有效，双组分支会选择 Primary，并记录难度判断失败。整个决策请求失败时，Difficulty routing 回退到启发式规则，Custom branches 使用默认分支的 Primary，默认分支只有一个组时使用 Regular。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

### 5.3 内置启发式规则

`complexity.rs` 中的内置策略使用 `COMPLEXITY_THRESHOLD = 3`。当前实现的主要加分项如下。

| 信号 | 分值 |
| --- | ---: |
| 深度推理或架构、并发、安全、性能、迁移等主题 | 2 |
| 跨文件或宽范围任务 | 2 |
| 两项及以上编号要求 | 1 |
| 实现、修改、修复、调试、重构、测试等动作 | 1 |
| 完整 diff、堆栈或诊断结构 | 1 |
| 规范化文本长度 500–1499 个标量值 | 1 |
| 规范化文本长度至少 1500 个标量值 | 2 |

分数大于等于阈值进入 Primary，否则进入 Regular。用户配置的复杂短语命中时直接进入 Primary，并记录 `UserPhrase` 作为决策来源。`继续`、`按上面做`、`continue` 和 `go on` 等纯续接语句不会重新计算一个独立复杂度，任务根和工具续接在满足关联条件时继承原决定。 [complexity.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs)

启发式模式不生成能力评分，因此不能凭借本地分数触发后续的能力保护。它适合在决策服务不可用时保持可用性，不应被误解为质量评估系统。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

## 6. 自定义分支与扩展决策

### 6.1 分支内的两阶段选择

Custom branches 先按当前请求的主意图选择一个任务类别，再在该类别中选择 Regular 或 Primary。条件重叠时依据当前主意图处理，没有命中时使用单独配置的 Default branch。每个分支可以继承计划级判断设置，也可以复制成独立的阈值、难度问题和能力标准。没有 Primary 的分支不做难度选择，但仍可记录观察性评估。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

前一阶段的低分附着在原任务类别和原执行阶段。当前请求切换到另一个类别时，旧类别的低分不会直接把新类别升级到 Primary。这个约束避免了把写作阶段的问题错误传播到审查阶段。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

### 6.2 自定义决策 API

自定义扩展接收以下核心请求字段。

- `route`，当前发布路由的身份和策略信息。
- `latest_user`，当前用户输入。
- `visible_conversation`，允许发送的执行历史。
- `history_partial`，历史是否被截断或不完整。
- `preceding_stage`，待评估的前一执行阶段。

扩展可以返回 `category`、`group`、`reason` 和可选的 `assessment`。响应必须是严格 JSON，禁止未知成员和重复成员，单次响应上限为 64 KiB。扩展直接拥有类别和组的决定权，附加评估只用于观察，不改变本轮路由。响应无效或调用失败时使用路由规定的回退策略。 [Custom Decision API](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/api/README.md) [OpenAPI](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/api/decision.openapi.json) [扩展实现](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/extension.rs)

## 7. 候选资格过滤

候选排序前会经过 `eligibility.rs` 的资格评估。它产生一个上下文投影、推理配置身份和有效成本，失败时返回结构化排除原因。主要门槛如下。

1. **协议和适配路径**。候选协议版本、入口协议、上游协议、适配器、序列化器、解码器和提供方路径必须完整且一致。
2. **请求能力**。候选必须满足当前请求的文本、图像、工具和其他协议能力要求。
3. **工具投影**。候选的工具调用投影必须能由当前请求和候选协议支持。
4. **推理配置**。请求要求的 reasoning profile 必须存在且与候选配置匹配。
5. **上下文投影**。候选必须能承载当前输入和被保留的执行历史，投影失败会排除候选。
6. **成本和预算**。静态成本策略必须允许候选。预算模式下，付费候选需要可用的预算报价，且报价不能超过本次请求上限。
7. **重复和可执行性**。规划阶段会去重，已被前面冻结位置占用的候选不会重复进入执行序列。

这些门槛说明“模型质量较低”和“模型不能执行当前请求”是两类不同事实。前者参与质量排序，后者直接使候选失去资格。 [eligibility.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/eligibility.rs)

## 8. 组内候选排序

HiRoute 当前实现了三种组策略。

### 8.1 Manual

Manual 保留发布时的候选顺序。它适合需要明确控制来源优先级、故障接力次序或固定成本边界的场景。

### 8.2 QualityFirst

QualityFirst 先按整体评分降序排列。只有当前排序键相同才进入后续比较，依次比较有效成本是否可知、有效成本、缓存或上下文亲和惩罚、成本类别、计算范围顺序、声明顺序和稳定绑定 ID。没有评分的候选被排除，而不是当作零分参与比较。

### 8.3 CheapestWithRatingGuard

CheapestWithRatingGuard 需要一个具有精确推理配置的质量锚点。候选评分低于“锚点评分减最大质量差”时被排除，评分未知的候选也被排除。通过质量保护后，候选按有效成本升序，再按评分降序、亲和惩罚、成本类别、计算范围顺序、声明顺序和稳定绑定 ID 排列。质量锚点不可用时，整个组没有可排序候选。 [ranking.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/ranking.rs)

### 8.4 缓存和上下文亲和

排序会使用缓存成本事实和候选亲和惩罚。在质量、成本等主排序键相同的情况下，具有更好上下文亲和的候选可以获得稳定的次序优势。已确认缓存成本会记录为保持原因，未确认但形成亲和并列时也会记录相应的排序原因。该机制服务于上下文和提示缓存复用，不能替代能力门槛或质量保护。 [ranking.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/ranking.rs)

### 8.5 延迟与截止时间的边界

HiRoute 的组内排序没有独立的 latency 排序键。请求 limits 的 `deadline_cap_ms` 和运行时 transport facts 用于预算与执行，不是 ranking key。`ranking.rs` 的比较器按评分、成本、亲和、成本类别、计算范围、声明顺序和稳定绑定 ID 比较。因而不能把“延迟优化”关键词或 deadline 约束解释为候选质量排序。 [ranking.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/ranking.rs) [types.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/types.rs)

## 9. 历史、续接和上下文边界

Difficulty routing 和 Custom branches 对新的用户消息重新判断。工具续接在 HiRoute 能确认属于同一任务、历史连续且原决定仍可复用时继承冻结决定。新的用户任务可以重新选择，之前选择 Primary 不会永久锁定后续轮次。上一轮选择的模型仍可在同组、上下文匹配且具备请求能力时优先复用，这有助于保持模型上下文和提示缓存。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

决策请求保留受限的完整近期历史，包括用户内容、已接受的助手文本、工具名称顺序和明确的粗粒度结果。在原生 C v4 的固定预算路径中，额外的 `request_context` 重放投影最多保留 16 条消息，最多扫描 256 条消息，并对每条消息最多处理 64 个内容 part，再按消息、内容 part 以及实际 wire 编码字节预算逆序裁剪。只有经过验证的当前 User 边界才会成为扫描起点，非文本内容会跳过，发生裁剪时显式标记为 truncated。系统提示、开发者提示、工具参数、工具结果正文和执行模型凭据不会发送给决策扩展。上下文预算不足时，历史会被截断并显式标记为 partial。历史前缀缺失不等于目标执行阶段本身不完整。 [request_context.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/request_context.rs) [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md) [adaptive_history.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/adaptive_history.rs)

响应一旦开始传输，当前响应不会静默切换模型。模型切换发生在新的用户轮次、工具续接边界或上下文压缩重建等明确边界。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

## 10. 失败、回退与降级语义

HiRoute 把决策失败、候选不可资格和候选调用失败分开处理。

- 决策结果不可用时，Difficulty routing 优先使用启发式规则。Custom branches 使用默认分支的 Primary，单组默认分支使用 Regular。
- 当前分支已选定 Regular 时，Regular 候选耗尽后继续尝试该分支的 Primary。直接选定 Primary 时不会降级到 Regular，也不会跨越其他任务分支。
- Primary 候选全部耗尽时显式失败。单组分支耗尽也显式失败。
- 某次候选调用失败不会生成能力评分为零的历史记录，也不会把该候选自动标记为任务能力不足。
- 响应开始传输后不切换模型，避免同一响应由多个模型拼接。

运行时的游标推进还有更细的边界。可重试的凭据或配额错误优先切换同一候选的下一凭据，其他可重试错误才切换候选。不可重试错误只有在错误类别明确且存在可切换的冻结回退时才推进，否则终止。候选处于冷却或恢复探测占用状态时，选择器记录冷却截止时间或 `Retry-After`，如果所有候选都处于这类临时阻塞，会返回带类型和重试时间的本地 503。授权候选顺序和绑定身份不一致时也不会临时重排。 [selection.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection.rs) [selection tests](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection/tests.rs)

决策服务本身也受成本预算约束。HiRoute 使用实际请求线上的字节数乘以问题数量形成保守输入上界，并在发送前预留预算。未发送的调用以 `Unsent` 结算，有用量的响应按 usage 结算，无法解析用量时记为 `Unknown`。价格或币种未知时，成本事实可以保持未知，不会仅因未知价格拒绝候选。 [spending.rs](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/spending.rs)

## 11. 可观测性与证据链

HiRoute 的记录模型把一次选择拆成三个可独立核对的事实。

1. **轮次选择**。任务类别、简单概率、当时阈值、选定组和选择原因。
2. **实际执行**。真正调用的模型、推理配置、候选位置和失败接力位置。
3. **后续评估**。针对已完成阶段的评分、当时保存的评估标准、覆盖范围和完整性。

草稿不会改写历史选择和历史阈值。查看性能时应把“决策选择了什么”和“实际执行了什么”分开，再判断后续评分是否具有完整证据。一次成功输出或空历史不足以证明跨模型的 A-to-B 评估链成立。 [官方路由指南](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)

## 12. 对 dsh-router 的设计建议

### 12.1 先建立版本化路由计划

建议把候选配置、分类策略、决策连接、阈值、能力标准和排序策略组成不可变的 `PublishedPlan`。编辑端产生 draft，运行端只接受带版本号和摘要的 published plan。每次路由事件记录 `plan_id`、`plan_revision` 和策略摘要，避免配置更新后无法解释旧请求。

### 12.2 将分类平面与执行平面分开

建议定义两个明确接口。

```text
ClassificationResult
  category
  group                 // regular | primary
  simple_probability?
  threshold?
  competence_score?
  protection_applied
  decision_source       // model | heuristic | extension | inherited | fallback
  reason_codes[]

FrozenExecutionPlan
  ordered_candidates[]
  candidate_evaluations[]
  exclusions[]
  fallback_edges[]
  plan_identity
```

分类接口只回答当前轮应该进入哪个类别和组。执行规划接口负责能力过滤、成本报价、排序和冻结。执行器不应在流式响应开始后重新调用分类器。

### 12.3 把候选能力建模为可验证契约

每个候选至少应声明入口协议、上游协议、文本和图像能力、工具能力、推理配置、上下文上限、成本类别、预算报价、稳定绑定 ID 和适配器版本。资格评估必须输出结构化排除码，不能只返回“不可用”。这会让 dsh-router 可以区分协议错误、上下文不足、预算不足和服务暂时不可达。

### 12.4 采用确定性排序并冻结结果

第一版可以实现 Manual、QualityFirst 和 CheapestWithRatingGuard 三类策略。所有排序键都应写入事件，最终用声明顺序和稳定 ID 作为确定性兜底。规划完成后生成冻结候选账本，重试只沿账本前进，避免重试时因为实时评分或成本变化改变已做出的选择。

### 12.5 设计显式的降级图

建议把 Regular 到 Primary 的接力边、单组失败和直接 Primary 选择编码成路由计划的一部分。分类故障、候选资格失败、候选调用失败、预算拒绝和流式响应已开始等状态应分别建模。不要把执行失败写入能力评分，避免一次网络故障污染后续模型选择。

### 12.6 将历史评估绑定到实际执行阶段

能力评分必须绑定执行阶段 ID、计划版本、分支类别、模型候选和评估标准摘要。只有完整、可归属、与当前分支兼容的评分才可触发低分保护。对于工具续接和上下文压缩，显式记录是否继承冻结决定、历史是否 partial，以及评估目标是否仍然完整。

### 12.7 让扩展 API 保持严格和可观测

自定义分类器应使用严格 JSON Schema，拒绝未知字段和重复字段，设置请求大小上限和超时。返回值应同时带有 decision source、reason code、plan revision 和 fallback reason。扩展返回的 assessment 可以进入观测流，但不能在契约中隐式改变本轮路由。

### 12.8 为每次路由生成可解释账本

建议至少记录以下事件字段。

- 请求和轮次 ID、计划版本、分类输入摘要。
- 分类结果、阈值、历史保护状态和决策来源。
- 每个候选的资格结果、首个排除原因和排序键。
- 冻结候选顺序、实际执行候选、失败接力和响应开始时间。
- 后续能力评估的来源、覆盖范围、完整性和是否触发保护。

这些字段足以支持离线重放、成本分析、质量回归和候选策略调参，也能防止把执行故障误判为模型能力问题。

## 13. 建议的最小实现顺序

1. 完成 `PublishedPlan`、候选能力契约和版本摘要。
2. 实现 Fixed model 与 Manual 排序，先验证冻结账本和失败接力。
3. 加入候选资格过滤和结构化排除原因。
4. 加入 Difficulty routing 的启发式分类，固定阈值和 reason code。
5. 接入决策模型，增加简单概率、能力评估和低分保护。
6. 实现 Custom branches 与严格扩展 API。
7. 加入 QualityFirst、CheapestWithRatingGuard、缓存亲和和预算报价。
8. 最后实现跨轮历史、工具续接、上下文压缩和离线重放。

按这个顺序可以先验证执行安全边界，再逐步增加分类质量和成本优化，避免把决策模型、候选规划和故障恢复同时引入而难以定位问题。

## 14. 研究限制

- 本文依据 HiRoute 提交 `75bd5a707f0ea9a2f55f43c43978cdee54e67e1e` 的公开源码和官方文档，未将某个发行版本的二进制行为作为独立证据。
- 排序和资格章节描述了 Gateway 规划模块的实现。具体上游连接器可能还有提供方级限制，落地时需要用对应适配器的能力事实补充验证。
- 报告没有对不同决策模型的准确率、成本和延迟做基准测试。HiRoute 文档也明确区分连接测试和真实任务判断准确率，后续应使用 dsh-router 的实际任务记录进行回放评估。

## 15. 一手资料

- [HiRoute README](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/README.md)
- [Model routing guide](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md)
- [Decision extensions README](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/README.md)
- [Custom Decision API](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/api/README.md)
- [Decision API OpenAPI schema](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/api/decision.openapi.json)
- [HiRoute code map](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/docs/code-map/README.md)
- [Decision foundation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/docs/code-map/decision-foundation.md)
- [Planner implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs)
- [Eligibility implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/eligibility.rs)
- [Ranking implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/ranking.rs)
- [Complexity implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs)
- [Group policy implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs)
- [Custom extension implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/extension.rs)
- [Built-in decision implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/system_one.rs)
- [Protocol implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/protocol.rs)
- [Planner types](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/types.rs)
- [Request context](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/request_context.rs)
- [Spending control](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/spending.rs)
- [Explicit route compiler](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/compiler/explicit.rs)
- [Candidate compilation facts](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/compiler/facts.rs)
- [Route ordering](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/domain/src/routing/ordering.rs)
- [Group materialization](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/application/src/compiler/materialize.rs)
- [Runtime selection](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection.rs)
- [Runtime selection tests](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection/tests.rs)
- [Gateway core runtime](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime.rs)
- [Adaptive history implementation](https://raw.githubusercontent.com/higress-group/HiRoute/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/adaptive_history.rs)
