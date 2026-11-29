# Google Antigravity Orchestrator 能力与工作流研究

> 研究时间为 2026-11-29。本文只记录公开的一手资料，包括 Google Antigravity 官方文档、Google 官方博客、官方 GitHub 仓库和官方 SDK 示例。文中的“Wayfinder 建议”属于基于这些资料的设计推断，不代表 Google 对内部实现的确认。

## 1. 研究范围与证据等级

“Google Antigravity Orchestrator”存在名称歧义。官方资料至少使用了三个相近概念。模型选择器中的 **Orchestrator** 在同一对话中组合规划模型和执行模型。`/teamwork` 中的 **Project Orchestrator** 是管理多 Agent 项目的角色。Antigravity SDK、subagents、Swarm 和 Teamwork 则是更广义的 Agent 运行时与并行协作能力。本文的主对象是模型选择器中的 Orchestrator，其他概念只用于界定边界。[模型选择文档](https://antigravity.google/docs/models.md) [Teamwork 文档](https://antigravity.google/docs/teamwork.md) [Subagents 文档](https://antigravity.google/docs/subagents.md)

证据等级按以下方式使用。

- **A 级** 代表官方文档或官方开源代码直接说明的能力、接口和限制。
- **B 级** 代表 Google 官方博客、官方发布说明中的产品描述、性能数据或案例。它们是厂商自述，不能替代独立复现。
- **C 级** 代表本文面向 Wayfinder 的设计推断。它们根据 A、B 级资料提出可复用的接口或状态模型，不是 Antigravity 已公开的实现细节。

官方资料的模型名称和可选项正在演进。当前模型文档的搜索结果列出 `Orchestrator (Neon)`、`Orchestrator (Carbon)` 和 `Orchestrator (Argon)`，并说明个人方案可以自定义规划模型，Gemini Enterprise 固定使用 Gemini 4 Carbon（High）规划和 Gemini 4 Hydrogen（High）执行。官方 CLI 1.5.10 发布说明又记录了多规划器在模型选择器中的合并方式。因此，下文把“规划器加 Hydrogen 执行器”的角色契约视为稳定事实，把具体规划模型名称视为随方案和版本变化的配置。[模型选择文档](https://antigravity.google/docs/models.md) [Antigravity CLI 1.5.10 发布说明](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.10)

## 2. 结论摘要

- Orchestrator 是模型选择器中的一个模式。它在一次对话中把较强的规划模型和较快的 Gemini 4 Hydrogen 执行模型组合起来。较强模型负责规划和审阅，Hydrogen 负责具体实现。[模型选择文档](https://antigravity.google/docs/models.md)
- 官方博客描述的是同一条执行轨迹中的动态、双向协作。规划模型可以先以只读方式探索依赖、消除歧义并设置重规划条件，Hydrogen 随后编辑文件、更新软件包和运行测试。Hydrogen 受阻时控制权返回规划模型，规划模型检查状态并修订计划后继续执行。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)
- Orchestrator 通过阶段性模型切换解决静态路由器的局限。任务开始时和执行中可能需要不同程度的推理能力，固定把整个任务交给一个模型会牺牲速度或配额效率。Google 将该模式定位为在质量、延迟和配额之间取得平衡。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity) [Google 官方 Hydrogen 发布文](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/)
- Orchestrator 保持一个对话中的单个 Agent。它不等于并行多 Agent。官方模型文档明确建议在需要并行工作或互相检查时使用 subagents、Swarm、Boost 或 Teamwork。[模型选择文档](https://antigravity.google/docs/models.md)
- 官方博客报告 Orchestrator 在 Terminal-Bench 4.1 上接近 Carbon 的任务成功率，平均减少 24% 配额消耗并缩短 19% 完成时间。该数字是 Google 的产品宣传数据，测试设置和独立复现材料在所查资料中没有完整公开。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity) [Google 官方 Hydrogen 发布文](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/)
- 订阅方案会影响可用模型。Enterprise 的 Orchestrator 使用固定的 Carbon（High）和 Hydrogen（High）组合，个人 Pro 和 Ultra 才有自定义规划器与执行器选择。具体规划模型、模型 ID 和可用性应由运行时能力目录提供，不宜在 Wayfinder 中硬编码。[模型选择文档](https://antigravity.google/docs/models.md)
- 权限、沙箱和执行模式作用于整个 Agent 运行过程。规划器与执行器之间的切换不会绕过 Deny、Ask、Allow 规则或 CLI 的执行模式。[权限文档](https://antigravity.google/docs/permissions.md) [CLI 执行模式](https://antigravity.google/docs/cli/modes.md)

## 3. 公开能力清单

| 能力 | 公开行为 | 证据 |
| --- | --- | --- |
| 双模型配对 | 一个较强规划模型搭配 Gemini 4 Hydrogen。规划模型负责计划和审阅，Hydrogen 负责实现 | A 级，模型选择文档 |
| 同一对话 | Orchestrator 保持一个对话中的单个 Agent，在每一轮内部于规划和执行之间交接 | A 级，模型选择文档 |
| 只读规划阶段 | 官方博客示例中，Carbon 先探索依赖、厘清歧义并生成带重规划条件的具体计划 | B 级，官方博客 |
| 执行阶段 | Hydrogen 编写修改、更新软件包并运行测试 | B 级，官方博客 |
| 反向回交 | Hydrogen 遇到阻碍时，控制权回到规划模型。规划模型检查当前状态、修复计划并恢复执行 | B 级，官方博客 |
| 单轮模型选择持久性 | 用户选择的推理模型在对话消息之间保持。运行中的回合切换模型，要等当前回合或取消后才生效 | A 级，模型选择文档 |
| 推理级别 | Neon 和 Hydrogen 支持 `Extra`，CLI 对应 `xhigh` 推理预算 | A 级，模型选择文档 |
| 计划可用性 | 方案决定可用模型。Enterprise 使用 Carbon（High）加 Hydrogen（High），自定义规划器只在 Pro 和 Ultra 开放 | A 级，模型选择文档 |
| 多 Agent 边界 | 并行 Agent、互相检查和多工作树属于 subagents、Swarm、Boost 或 Teamwork | A 级，模型选择文档 |
| 运行时基础 | SDK 提供状态化 Agent、工具执行、上下文管理、安全策略和 subagent delegation | A 级，SDK 概览 |
| 自定义 subagent | SDK 支持动态自克隆 subagent，也支持带专用工具和系统指令的静态 subagent | A 级，SDK subagents 文档和官方示例 |

## 4. Orchestrator 的工作流模型

### 4.1 官方资料可以确认的阶段

官方资料没有公布一个可调用的状态机接口，但对执行轨迹给出了足够明确的行为顺序。开始时由规划模型读取任务和代码状态。它可以先做只读探索，确定依赖、约束和歧义，形成具体计划，并声明哪些情况需要重新规划。之后执行模型接管具体文件编辑、包更新、构建和测试。执行模型发现计划无法继续时，控制权反向交给规划模型。规划模型检查最新状态并修复计划，执行模型再继续。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

可以将公开行为表示为下面的最小状态模型。`P` 表示规划模型，`E` 表示执行模型。

```text
请求进入
   |
   v
P_READ_ONLY
   | 形成计划、约束和重规划条件
   v
P_PLAN_READY
   |
   v
E_IMPLEMENT
   | 编辑文件、更新包、构建和测试
   |------------------------------|
   | 验证通过                     | 遇到阻碍或计划条件触发
   v                              v
E_VERIFY ----------------------> P_REPLAN
                                      | 检查工作区和工具结果
                                      | 修订计划或决定终止
                                      v
                                 E_IMPLEMENT
                                      |
                                      v
                                    完成
```

上图中 `P_READ_ONLY`、`P_PLAN_READY`、`E_IMPLEMENT` 和 `P_REPLAN` 是根据官方行为描述抽出的 C 级接口模型。官方没有公开这些状态的内部名称、消息格式或状态持久化格式。公开的 A、B 级事实只保证角色职责、方向和回交条件。[模型选择文档](https://antigravity.google/docs/models.md) [Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

### 4.2 为什么它不是一次性的静态路由

Google 将常见静态模型路由器描述为根据第一条提示词预估难度，然后把整个任务固定交给一个模型。Orchestrator 的产品叙述强调任务在不同阶段可能需要不同的推理能力，因此允许同一执行轨迹在规划和实现阶段切换模型。这个差异说明 Orchestrator 的路由单位是执行阶段，至少不是整个会话的单次分类结果。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

这并不等于模型选择器对每个工具调用都重新选择模型。官方公开资料只说明规划和执行之间的交接，以及执行受阻后的反向交接。它没有说明交接的最小粒度、规划审阅的固定频率、触发器是否由规则引擎判断，或每个工具调用前是否重新路由。[模型选择文档](https://antigravity.google/docs/models.md) [Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

### 4.3 单 Agent 与并行协作的边界

模型文档把 Orchestrator 定义为一个对话中的单个 Agent。subagents 文档则描述多个具有独立上下文的后台 Agent，工作区可以继承、共享或使用隔离 Git worktree。Teamwork 又在项目层引入 Sentinel、Project Orchestrator、Explorers、Workers、Critic、Challenger、Auditor 和 Success Auditor 等角色。它们解决的是任务拆分、并行修改和独立验证，而不是在一个 Agent 的单条执行轨迹中切换规划与执行模型。[模型选择文档](https://antigravity.google/docs/models.md) [Subagents 文档](https://antigravity.google/docs/subagents.md) [Teamwork 文档](https://antigravity.google/docs/teamwork.md)

官方 Google 博客还给出了并行场景的另一种组合。Carbon 可以充当协调器，Hydrogen 可以充当 Worker 和 Verifier，在隔离工作区中同时构建和测试变更。这属于并行 Agent 工作流，不能据此推断模型选择器中的 Orchestrator 会自动创建同样的工作树或验证 Agent。[Google 官方 Hydrogen 发布文](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/)

## 5. 模型、方案与运行约束

### 5.1 模型和订阅方案

官方模型文档按 Free、Google AI Plus、Google AI Pro、Google AI Ultra 和 Enterprise 列出模型可用性。当前页面的 Orchestrator 条目与 Neon、Carbon、Argon 规划器条目随方案变化。Enterprise 的说明明确限制为 Carbon（High）规划和 Hydrogen（High）执行，Pro 和 Ultra 才支持自定义规划器和执行器选择。[模型选择文档](https://antigravity.google/docs/models.md)

官方 CLI 1.5.10 发布说明显示模型选择器会随着可用规划器变化。该版本为 Enterprise 账号加入 Carbon 加 Hydrogen 的 Orchestrator，并在存在多个规划器时把 Carbon 和 Argon 合并到一个 Orchestrator 行中，通过 Planner 选择项切换。这个发布说明支持将具体规划器名称视为版本化产品配置，而非稳定协议。[CLI 1.5.10 发布说明](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.10)

### 5.2 模型选择的会话语义

模型文档说明，用户选择的推理模型会在同一对话的消息之间保持。如果用户在 Agent 正在运行时切换模型，当前回合仍使用此前选择的模型，直到该回合完成步骤或被取消。对于 Wayfinder，这意味着模型配置需要绑定会话和回合边界，不能把正在执行的回合视为可即时改写的全局变量。[模型选择文档](https://antigravity.google/docs/models.md)

### 5.3 权限、沙箱和执行模式

Antigravity 用 `action(target)` 形式的权限资源表示敏感操作，并按 Deny、Ask、Allow 的顺序处理冲突规则。Default 和 Auto 使用终端沙箱，Turbo 允许不受限制的终端和文件操作。权限预设之外，用户配置的规则仍然优先。[权限文档](https://antigravity.google/docs/permissions.md)

CLI 还提供 `default`、`auto`、`accept-edits` 和 `plan` 执行模式。`plan` 会在提示前添加 `/plan`，`auto` 默认在沙箱中执行命令并自动评估沙箱外命令，`accept-edits` 自动接受工作区文件修改但仍询问终端命令。显式权限规则和严格权限设置优先于这些模式。[CLI 执行模式](https://antigravity.google/docs/cli/modes.md)

因此，规划阶段的只读意图和执行阶段的写入意图应当分别映射到权限资源。官方没有说模型切换会获得额外权限，Wayfinder 也不应把“强规划模型”作为越权依据。[权限文档](https://antigravity.google/docs/permissions.md) [Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

### 5.4 SDK 可复用能力与缺口

Antigravity SDK 的公开定位是提供状态化运行时、工具执行、上下文管理、安全策略和 subagent delegation。SDK 示例可以通过 `LocalAgentConfig(model="gemini-4-hydrogen")` 显式选择单个模型，也可以通过 `CapabilitiesConfig(enable_subagents=True)` 开启动态 subagent，或用 `SubagentConfig` 定义带独立工具和系统指令的静态 subagent。[SDK 概览](https://antigravity.google/docs/sdk/overview.md) [SDK subagents](https://antigravity.google/docs/sdk/subagents.md) [官方 subagents 示例](https://github.com/google-antigravity/antigravity-sdk-python/blob/main/examples/getting_started/subagents.py)

在查阅的 SDK 文档、公开示例和 Python 类型定义中，没有看到一个公开的 `OrchestratorConfig` 或规划器到 Hydrogen 执行器的产品级参数契约。现有资料足以证明 SDK 支持模型选择和多 Agent delegation，但不足以证明 SDK 使用者可以直接调用模型选择器中的 Orchestrator。这个判断是对公开材料范围的结论，随着 SDK 版本更新需要重新核对。[SDK 概览](https://antigravity.google/docs/sdk/overview.md) [SDK subagents](https://antigravity.google/docs/sdk/subagents.md) [官方 SDK 仓库](https://github.com/google-antigravity/antigravity-sdk-python)

## 6. 官方资料没有公开的部分

以下内容在本次查阅的官方文档、官方博客、官方 CLI 仓库和官方 SDK 仓库中没有找到足够的直接证据。

- 规划模型选择执行模型的具体路由算法、阈值和分类器输入字段。
- “遇到阻碍”如何被检测。官方没有公开阻碍事件的枚举、工具错误映射或重规划触发器 Schema。
- 规划和执行之间传递的中间表示。公开资料没有给出计划对象、任务 ID、工具结果摘要或版本号格式。
- 每次规划阶段覆盖多少工具步骤，以及执行阶段是否在固定间隔接受规划模型审阅。
- 规划模型和执行模型是否共享完整上下文、压缩后的上下文或结构化状态快照。
- 24% 配额降低和 19% 提速的完整测试配置、样本分布、基线模型、置信区间和独立复现结果。官方页面只提供产品叙述和汇总数字。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity) [Google 官方 Hydrogen 发布文](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/)
- Orchestrator 的内部产品实现是否通过公开 SDK 暴露，以及它与 Gemini API 或 Gemini Enterprise Agent API 的对应参数。SDK 公开文档只描述通用 Agent、模型和 subagent 能力。[SDK 概览](https://antigravity.google/docs/sdk/overview.md) [SDK subagents](https://antigravity.google/docs/sdk/subagents.md)

这些缺口不妨碍复用公开的工作流思想，但不应在 Wayfinder 中伪造为已确认的 Google 协议。

## 7. 对 Wayfinder 的设计启示

以下条目是 C 级设计推断。它们用于把公开行为转化为可验证的 Wayfinder 机制。

### 7.1 用一个逻辑任务承载规划与执行

为一次用户请求建立稳定的 `task_id` 和执行轨迹。规划、执行、回交和重规划都写入同一个事件流，界面显示一个连续任务。模型 ID、回合号、阶段号和当前计划版本应随每次事件记录。这样可以复用 Orchestrator 的单 Agent 语义，同时保留审计能力。[模型选择文档](https://antigravity.google/docs/models.md) [Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

### 7.2 让规划产物带有可执行的重规划条件

规划阶段应输出目标、文件范围、依赖假设、验证命令、成功条件和阻塞条件。执行器只消费结构化计划，不需要把长篇自然语言计划重新解释成隐含规则。阻塞条件应能匹配工具错误、测试失败、依赖不满足和计划假设失效。该结构是根据官方博客所说的“明确重规划触发条件”抽出的设计建议。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

### 7.3 支持双向交接而不是单向降级

执行器遇到阻塞时，应提交带证据的 `blocked` 事件，包括工具调用、错误输出、工作区差异和已完成步骤。规划器收到事件后只能选择修订计划、请求用户决定或终止任务。修订后生成新的计划版本，执行器从未完成步骤恢复。这样可以避免每次失败都重新开始，也可以把“为什么重新规划”作为可观察数据。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

### 7.4 把顺序编排和并行编排分成两种能力

单轨迹模型切换适合一个工作区内需要连续上下文的任务。并行工作应另建 worker、verifier 和隔离工作区模型，显式声明文件所有权和合并策略。不要因为两个阶段使用不同模型就把任务自动拆成两个并行 Agent。[模型选择文档](https://antigravity.google/docs/models.md) [Subagents 文档](https://antigravity.google/docs/subagents.md) [Teamwork 文档](https://antigravity.google/docs/teamwork.md)

### 7.5 把权限绑定到操作和阶段

规划器的只读探索、执行器的文件写入、包管理和测试命令应分别产生权限资源。Deny、Ask、Allow 的决策结果应写入事件流。模型切换只改变推理能力，不改变允许的操作范围。[权限文档](https://antigravity.google/docs/permissions.md) [CLI 执行模式](https://antigravity.google/docs/cli/modes.md)

### 7.6 运行时发现模型能力

Wayfinder 应在任务开始时读取模型目录或运行时能力，得到规划模型、执行模型、推理级别、订阅可用性和速率或配额信息。配置中可以保存角色偏好，但最终选择要经过能力检查。Enterprise 固定配对和个人方案的可选规划器差异说明，静态写入模型名会在升级后失效。[模型选择文档](https://antigravity.google/docs/models.md) [CLI 1.5.10 发布说明](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.10)

### 7.7 用固定强模型建立评估基线

评估双模型编排时，至少应比较固定强模型、固定快速模型和规划加执行模式。指标包括任务成功率、首次通过测试率、总延迟、规划次数、重规划次数、工具错误恢复率、输入输出 token、配额消耗和用户批准次数。Google 的 24% 与 19% 数字只能作为待验证的厂商基准，不能直接写成 Wayfinder 的预期收益。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity) [Google 官方 Hydrogen 发布文](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/)

### 7.8 对外暴露可解释的阶段记录

每次模型交接至少记录当前计划版本、交接原因、模型 ID、推理级别、工作区摘要、最近工具结果、权限结果和下一步。用户应能看到执行器为何回到规划器，以及重规划是否改变文件范围和验证条件。这个观测层是为了让 Wayfinder 可调试和可复现，属于 C 级设计建议。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity) [SDK 概览](https://antigravity.google/docs/sdk/overview.md)

## 8. 推荐的 Wayfinder 最小接口

下面是从公开行为抽象出的 C 级接口草案。字段名称不是 Google API。

```text
OrchestrationTask
  task_id
  conversation_id
  workspace_id
  user_goal
  planner_model
  executor_model
  plan_revision
  phase
  permission_context

PlanRevision
  revision
  goal
  read_only_findings
  steps
  assumptions
  success_conditions
  replan_triggers
  verification_commands

ExecutionEvent
  task_id
  plan_revision
  phase
  actor_model
  event_type
  tool_name
  evidence
  permission_decision
  workspace_delta
  next_action
```

建议的事件类型包括 `plan_started`、`plan_ready`、`execution_started`、`tool_completed`、`verification_failed`、`blocked`、`replan_started`、`plan_revised`、`execution_resumed`、`completed` 和 `terminated`。这一组名称用于表达公开的规划、执行、验证和回交行为，不能视为 Antigravity 的内部事件枚举。[Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity)

## 9. 一手资料索引

- [Google Antigravity 模型选择文档](https://antigravity.google/docs/models.md) 记录 Orchestrator 的模型配对、单 Agent 对话语义、方案可用性和推理级别。
- [Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity) 记录 Carbon 与 Hydrogen 的双向执行轨迹、阻塞后的重规划以及 Google 的基准宣传数据。
- [Google 官方 Hydrogen 发布文](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/) 记录 Orchestrator 的产品定位，以及并行场景中 Carbon 协调器和 Hydrogen worker/verifier 的区别。
- [Google I/O 2026 开发者主题演讲](https://developers.googleblog.com/all-the-news-from-the-google-io-2026-developer-keynote/) 记录 Antigravity 2.0、Antigravity CLI、专业 subagent、跨平台终端沙箱、凭据掩码和 Git 策略。
- [Custom subagents](https://antigravity.google/docs/subagents.md) 记录后台 subagent 的上下文、工作区和发现机制。
- [Teamwork agent teams](https://antigravity.google/docs/teamwork.md) 记录 Project Orchestrator、Workers 和验证角色。
- [Antigravity SDK 概览](https://antigravity.google/docs/sdk/overview.md) 记录状态化运行时、工具执行、上下文管理和安全策略。
- [SDK subagent delegation](https://antigravity.google/docs/sdk/subagents.md) 记录动态自克隆和静态自定义 subagent 配置。
- [官方 SDK subagents 示例](https://github.com/google-antigravity/antigravity-sdk-python/blob/main/examples/getting_started/subagents.py) 展示动态 delegation、工具隔离、嵌套层级和 hooks。
- [Agent permissions](https://antigravity.google/docs/permissions.md) 记录权限资源、Deny/Ask/Allow 优先级、预设和终端沙箱。
- [CLI execution modes](https://antigravity.google/docs/cli/modes.md) 记录 `default`、`auto`、`accept-edits` 和 `plan`。
- [Antigravity CLI README](https://github.com/google-antigravity/antigravity-cli/blob/main/README.md) 记录 CLI 与 Antigravity 2.0 共享核心 Agent 引擎、工具调用、多步推理、多文件编辑和持久历史。
- [Antigravity CLI 1.5.10 发布说明](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.10) 记录 Enterprise Carbon 加 Hydrogen 配对及多个规划器在选择器中的合并。

## 10. 最终判断

公开资料支持把 Antigravity Orchestrator 理解为一种**单任务、单对话、规划器与执行器双向交接的阶段式模型编排**。它的可复用核心是规划器先做只读理解并声明重规划条件，执行器负责高频工具操作，执行器受阻时把带证据的状态交回规划器。公开资料不支持把它描述为并行多 Agent 框架，也不支持声称已经知道 Google 的内部路由算法、触发器协议或 SDK 参数。对于 Wayfinder，最稳妥的落地抽象是显式计划版本、双向交接、阶段权限、结构化阻塞事件、动态模型能力发现和完整执行账本。[模型选择文档](https://antigravity.google/docs/models.md) [Gemini 4 Hydrogen 与 Orchestrator](https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity) [Teamwork 文档](https://antigravity.google/docs/teamwork.md)
