# DSH Orchestrator 扩展点研究

> 研究对象是 DSH Desktop profile `0.2.2-rc.5` 当前安装中的 Orchestrator 类插件扩展面。研究时间为 2026-11-29。本文只记录已读取的 DSH 官方安装文档、安装包源码和当前 Host Cordis Inspect 结果。结论分为运行时确认、安装包源码确认和设计推断三类。

关联议题为 [dsh-router issue #3](https://github.com/muou000/dsh-router/issues/3)。

## 结论摘要

DSH 已经提供了组成 Orchestrator 所需的大部分低层能力。Host 插件可以创建和恢复带持久 Session 的 Agent，注册 Agent-scoped 工具和 Prompt，接入模型适配器，管理本地或外部 Subagent，订阅 Agent 生命周期事件，并通过 Session Projection 向 Client 发布派生状态。Agent preset 还可以把工具、人格、Prompt 和策略组合成可复用的作用域。

当前安装没有发现一个现成的 Orchestrator 模式。现有 `agent/pre-step`、模型选择、工具限制和 Session 日志可以承载一个实验性实现，但阶段切换、计划版本、阻塞与重规划、同一 Agent 内的规划器与执行器交接、阶段级权限边界都需要插件自己建模。需要长期稳定的实现时，DSH 应增加一组一等扩展点，见“需要新增 DSH 支持的能力”。

Client 的槽位和 Remote 设计可以支持 Orchestrator UI。安装包源码给出了可用的槽位注册契约和 Client 服务依赖，但本次 Client Cordis Inspect 均在 10 秒后超时，当前报告不能把源码中的槽位树、运行时 Props 或主题 Token 当作本次运行的现场事实。

## 证据等级和运行时范围

| 标记 | 含义 |
| --- | --- |
| Host Inspect | 通过当前运行实例的 Host Cordis Inspect Provider 读取。查询使用 `Service/listService`、`Event/listEvents`、`Tool/listTools`。 |
| Source | 从已安装的 `app.asar` 解包源码、README 或 DSH 文档读取。 |
| Inference | 基于前两类证据对 Orchestrator 设计的推断。 |

当前安装和源码位置如下。

- DSH profile 版本为 `0.2.2-rc.5`。
- 安装归档为 `D:\DeepSeek Harness\resources\app.asar`。
- 解包源码根目录为 `D:\tmp\dsh-research-asar`。
- 工作区为 `D:\code\dsh-router`。
- Host Cordis Inspect Provider 为 `Service`、`Event`、`Config` 和 `Tool`。
- Client Cordis Inspect Provider 为 `Service`、`Event`、`Builtin`、`Slots` 和 `Theme`。
- Client Inspect 查询返回 `Client inspect query ... timed out after 10000ms. Open or reconnect the Harness page, then retry.`，因此 Client 的现场证据仍待补采。

## 现有 Host 扩展面

### Host 插件生命周期和配置

**Source** `@deepseek-ai/dsh-agent-preset/skills/dsh-doc/references/host-plugin.md` 说明 Host bundle manifest、patch、`apply(ctx, config)`、可选 `inject` 和 `Config` 声明。插件注册通过 Cordis context 归属，注册的 Service、Tool、Prompt、Event listener 和 Projection 在作用域卸载时回收。

**Host Inspect** `Service/listService` 显示了以下服务的 hard dependency 注入表达式，例如 `ctx.agentLoop`、`ctx.agents` 和 `ctx.subagents`。同一查询也给出了可选服务表达式 `ctx.get("...")`。Orchestrator 应声明真实依赖并使用 context-owned 注册，避免把全局单例或手工清理作为生命周期方案。

**Host Inspect** `Config/listConfigs` 是当前安装的插件 Config 目录和 JSON Schema 入口。配置可以通过插件 Config schema 暴露，但 Config 目录和 schema 属于运行时 Loader entry，不能用静态假设替代精确 entry 查询。

### Agent 创建、恢复和 Agent-scoped 作用域

**Host Inspect** `Service/listService({ service: "agentLoop" })` 确认了以下接口。

- `create(id, options, meta)` 创建一个带指定 Session identity 的 Agent。
- `createAgent(ownerCtx, options)` 创建由调用方 context 结构性拥有的 Agent handle。
- `resume(ownerCtx, options)` 从已配置持久化服务恢复 Agent。
- `AgentOptions` 包含可选 `provider`、`model`、`reasoningEffort` 和 `maxTokens`。
- `AgentCancelCause` 包含 `user`、`parent`、`hook` 和 `disposed`。
- `AgentHandle.dispose()` 结束拥有的 Agent 生命周期。

**Source** `@deepseek-ai/dsh-agent-loop/src/index.ts` 和 `src/agent.ts` 进一步确认，Agent loop 在每个模型 step 前解析模型选择、工具集和系统 Prompt，之后通过 `agent/pre-step` 进入扩展链。模型流经过 `ctx.llm.stream()`，工具调用经过 `ctx.tools.execute()`。Agent 会在终端 assistant stream frame 公开前完成 durable assistant message 或 assistant attempt 的结算。

**Source** `@deepseek-ai/dsh-agent/src/runtime-types.ts` 确认 Agent 公开 `options`、`session`、`model`、`inbox`、`status`、`ctx`、`cancel`、`whenIdle`、`runMaintenance`、`send` 和 `followup` 等运行时面。Agent 的 `ctx` 是 Agent-scoped Cordis context，工具、Prompt sections 和 listeners 可以挂在这个作用域，Agent 释放时一起回收。

**Source** `@deepseek-ai/dsh-agent/src/dispatch.ts` 确认 Agent-scoped event dispatch 同时携带 Agent subject 和作用域 carrier。Orchestrator 可以为一个 Agent 安装自己的生命周期和策略，但应让注册归属 Agent context。

### Agent 生命周期事件

**Host Inspect** `Event/listEvents` 确认以下事件和模式。

| 事件 | 模式 | Orchestrator 可用信息 |
| --- | --- | --- |
| `agent/created` | serial | Agent 已完成 factory setup，可安装每个 Agent 的策略和派生状态。 |
| `agent/pre-step` | waterfall | 接收当前 Agent、messages、turn、step、AbortSignal 和只读 `modelSelection`，可以拒绝 step 或替换进入 step 的 messages。没有接管决策时必须调用 `next()`。 |
| `agent/request-error` | waterfall | 在一次模型请求失败后选择 retry 或结束处理。没有接管时必须调用 `next()`。 |
| `agent/turn-stopping` | serial | 当前 turn 即将结束，可以执行预算或策略检查。 |
| `agent/assistant-stream` | emit | 发布已经满足 durable settlement 语义的实时 assistant stream frame。适合 Client 的实时 token 展示。 |
| `agent/status` | emit | `idle` 与 `running` 状态变化。 |
| `agent/error` | emit | step 或 turn 错误。 |
| `agent/inbox/inserted`、`claimed`、`discarded` | emit | inbox 生命周期。 |
| `agent/disposed` | emit | Agent driver quiescence 和 scoped registration unwind 后的释放通知。 |

**Source** `@deepseek-ai/dsh-agent-loop/src/agent.ts` 说明当前 Agent loop 没有内建 turn budget。预算、阶段超时或重规划次数需要通过 `agent/turn-stopping`、取消 API 或插件状态自行执行。

### 模型路由和模型适配器

**Host Inspect** `Service/listService({ service: "llm" })` 确认以下接口。

- `registerAdapter(providers, adapter)` 为 provider route 注册流式适配器，重复 provider 会以 `DUPLICATE_ADAPTER` 失败，注册属于当前 fiber。
- `registerConfigurableProviders(entries)` 声明可由配置激活的 provider route。
- `registerModelDiscovery(settingsNs, discover)` 为设置页面提供模型发现能力。
- `listProviders()` 和 `listConfigurableProviders()` 是 `@Remote` 目录接口。
- `discoverModels(settingsNs, request, signal)` 读取 provider endpoint 的候选模型。
- `llm/stream` 是可以被拦截的 waterfall。

**Source** `@deepseek-ai/dsh-agent/src/model-selection.ts` 确认 `Agent.model.current()` 解析下一步使用的 route，`Agent.model.select(selection)` 持久化记录 `provider`、`model` 和可选 `reasoningEffort`。这提供了模型选择的 durable 基础，但没有定义规划阶段和执行阶段的交接语义。

**Host Inspect** `Service/listService({ service: "sessionController" })` 确认 `modelCatalog()`、`selectModel(request)` 和 `resolveAgent(sessionId)`。普通 Session 的 Client 模型选择应通过这些 Host Remote 入口完成。

### Preset 和作用域组合

**Host Inspect** `Service/listService({ service: "agentPresets" })` 确认以下接口。

- `register(definition)` 注册并加载一个 preset definition。
- `list()`、`resolve(id)` 和 `remoteExportList()` 读取 preset roster。
- `mount(ctx, id)` 把当前 Agent 绑定到 preset revision。
- `composeFrom(ctx, parent)` 和 `composedPreset(ctx)` 读取嵌套 composition。
- `inspectCompositions(ctx)` 查看 Agent 保留的 preset revision 和隔离诊断。
- `readDocument(agentPreset)` 读取声明文档，供 Client 展示。
- `select(agent, agentPreset)` 记录 Agent 的 preset 选择。

**Source** `@deepseek-ai/dsh-agent-preset/src/index.ts` 和 `dsh-agent-preset/skills/dsh-doc/references/compositions.md` 说明 preset 是 bundle patch composition。Preset 可以贡献 scoped tools、persona、Prompt sections 和 policies。它适合表达“规划器 preset”和“执行器 preset”的静态组成，不能单独表达一个 Agent 内部的动态 phase state。

### Subagent 后端和树控制

**Host Inspect** `Service/listService({ service: "subagents" })` 确认以下接口。

- `startActivation(spec)` 启动 local 或 external child。传入 `childId` 的重载用于本地 child 的预留 identity。
- `resolveMaxDepth(configured)` 解析用户设置和 provider-managed 深度策略。
- `rootOf(agent)` 解析共享 subagent tree root。
- `namesOf(agent)` 返回模型可见的树成员名称和直接 creator。
- `resolveName(caller, name, signal)` 在 caller 的树中解析模型提供的引用。
- 另外提供 send、interrupt、drain、wait 和 descendant 查询接口，具体实现见安装源码。

**Source** `@deepseek-ai/dsh-subagent/src/index.ts`、`src/manager.ts` 和 `src/client.ts` 确认 `SubagentRuntime` 是命名 provider registry，配置包含 volatile `maxActiveSubagents` 默认值 8 和 `maxDepth` 默认值 1。Provider 可以声明 `agentOptions`、`outputSchema`、`depthLimit` 和独立 Agent preset。Local provider 创建可恢复 Agent，external provider 返回一次执行 handle。能力不匹配时抛出 `SubagentError`，错误码为 `UNSUPPORTED_CAPABILITY`。

**Host Inspect** `Service/listService({ service: "agentTeams" })` 确认 Agent Teams 已经以 Lead Session log 为后端，提供 `isEnabled`、`setEnabled`、`createTask`、`getTask`、`listTasks` 和 compare-and-set `updateTask`。任务请求包含 subject、description、blockedBy 和 writeScopes。任务视图包含 revision、status、owner、ready 和 writeScopeWarnings。

这些接口适合把 Orchestrator 的执行步骤委派成独立 child 或 Team task。它们没有提供规划器和执行器在同一个 Agent step 内的专用交接协议。

### 工具注册、限制和执行策略

**Host Inspect** `Service/listService({ service: "tools" })` 确认以下接口。

- `register(definition, options)` 注册 global 或 Agent-scoped Tool。Scoped definition 可以 shadow global definition。
- `restrict(filter)` 在当前 Agent scope 内限制 global tools。多个 restriction 求交集，scoped registration 仍可见。
- `get`、`executable` 和 `resolve` 分别读取可见、可执行和本 step 已准入的 Tool set。
- `setExecutor` 安装执行器，`execute` 调度一次调用。
- `guard` 安装同步拒绝检查，`checkGuards` 返回第一个拒绝原因。

**Source** `@deepseek-ai/dsh-tools/src/contracts.ts` 确认 `ToolDefinition` 要求 `output.schema`、`output.render` 和异步 `execute(args, exec)`。`tools.register()` 返回精确 disposer。`tools.restrict()` 要求 Agent-scoped context，会拒绝未知工具和保留名 `run_code`。`tools.guard()` 是同步接口，因此不能用异步 listener 顺序代替它建立可靠的拒绝边界。

**Host Inspect** `Event/listEvents` 确认 `tools/pre-execute`、`tools/execute`、`tools/post-execute` 是 waterfall，`tools/result` 和 `tools/change` 是 emit。规划阶段可以使用 scoped restriction 和 guard 建立只读面，执行阶段再使用允许编辑的作用域或动态 guard。整个过程的 phase 状态需要由插件维护。

### Prompt 组装

**Host Inspect** `Service/listService({ service: "systemPrompt" })` 确认以下接口。

- `section(section)` 注册有序 Prompt section。
- `context(context)` 注册动态 runtime context。
- `tools(provider)` 注册 Tool schema provider。
- `variable(name, provider)` 注册 Prompt 变量。
- `suppressRuntimeContext()` 抑制可选 runtime context。
- `refreshContext()` 和 `assemble()` 触发或读取当前组装。

**Source** `@deepseek-ai/dsh-system-prompt/src/index.ts` 和 `dsh-doc/references/practices.md` 说明 scoped Prompt section 会随 Agent context 释放，section name 在同一 layer 中必须唯一。Orchestrator 的计划、当前 phase、重规划条件可以先以 scoped Prompt section 或变量注入，但 durable state 应来自 Session log 或 Projection。

### Session、日志和派生状态

**Host Inspect** `Service/listService({ service: "sessions" })` 明确指出普通 `sessions.create()` 是内存 store 操作，Session persistence 由 Agent lifecycle 绑定的 session-log writer 负责。需要和 Agent loop 按顺序卸载时应使用 `prepare`、`enter` 和 `announce` 组合，而不是把 `create()` 当作持久创建接口。

**Host Inspect** `Service/listService({ service: "sessionProjections" })` 确认以下接口。

- `register(definition)` 注册事件折叠单元，必须 `await` ready handle。
- Projection unit 的 `init` 和 `apply` 由 `session/event` 驱动。
- Host-only projection 可以使用不进入 Client snapshot 的 key。
- `onChanged` 监听 Client-visible view 的变化。
- `onEventChanged` 监听每个 committed event 的 unit drive 完成。

**Source** `@deepseek-ai/dsh-session/src/`、`@deepseek-ai/dsh-session-projections` 相关安装源码和 `dsh-doc/references/practices.md` 确认 Session log 是事实来源，Projection 是派生 cache。`agent.inject()` 和 inbox mutation 会写入 `agent/inbox/spliced` 等已有日志事件。任意追加未声明的 Session event type 会破坏 restore 和 projection 契约。`appendPluginRecord()` 当前属于 experimental best-effort，不能作为 Orchestrator 的唯一 durable 状态来源。

**Source** `@deepseek-ai/dsh-session-projections` 和 `dsh-doc/references/practices.md` 还要求 Client 派生值通过 Host projection 和 `wire.view` 发布。实时 token 应使用 `agent/assistant-stream`，不能把 token 流直接当作 durable Session event。

### 权限、沙箱和 approval

**Host Inspect** `Service/listService({ service: "permissionPresets" })` 确认 `catalog()`、`current(session)`、`resolve(name)`、`optionOf(name)`、`set(session, name)` 和 `registerAuto(admit)`。Preset 改变会记录选择并更新各自 knob。

**Host Inspect** `Service/listService({ service: "sandboxPolicy" })` 确认 `resolve(request)`、`registerWritableRoot(session, directory)` 和 `overrideOf(session)`。策略根据显式 approved mode、Session 最近的 `sandbox/mode` 事件和 deployment default 解析，Session cwd 和 writable roots 会进入每次 capability call。

**Source** 安装的 approval、shell 和 sandbox provider 说明，工具执行和进程执行分别经过 policy、approval 和 sandbox 约束。规划器与执行器之间的模型切换不会自动得到一套新的安全边界，插件必须显式选择 tool restriction、guard、permission preset、sandbox mode 或独立 Agent scope。

### Host Event 和 session lifecycle 目录

**Host Inspect** `Event/listEvents` 还确认了 Session、workspace 和工具事件目录。可用于 Orchestrator 观测的事件包括 `session/event`、`session/created`、`session/closed`、`workspace/session-start`、`workspace/session-stop`、`tools/pre-execute`、`tools/post-execute`、`tools/result` 和 `agent/assistant-stream`。Event 名称、模式和 payload 应以当前 Event provider 返回为准，插件不应自行猜测未列出的事件签名。

## Client 和 Preset 扩展面

### Client bundle 入口

**Source** `dsh-doc/references/ui-plugin.md` 规定 Client bundle 使用 `dsh.client` metadata、`./client` export、lazy factory 和 Client context。Client body 通过 `apply(ctx)` 取得浏览器服务，依赖写在导出的 `inject` 数组中，插件卸载由 context effect 负责。

**Source** `@deepseek-ai/dsh-api-remotes/README.md` 和 `src/client/index.ts` 说明 Client Remote 能力由显式值 import 和 `ctx.remote.$mount()` 组成。当前 assembly 选择性挂载 agent presets、agent teams、llm、subagents、Session Controller、workspace、plugin manager、permission presets 等 Remote contribution。README 明确列出两项限制。

- Client capability set 由 build-time value imports 固定。
- 新增 Host Remote capability 需要显式增加 `/remote` value import 并挂载到这个 assembly。

因此，Orchestrator UI 不能假定任意新 Host Service 会自动出现在 `ctx.remote`。需要新增一个 Remote package 或修改已有 `api-remotes` assembly。

### Slot registry 和注册方式

**Source** `@deepseek-ai/dsh-client-ui-renderer/src/client/index.ts` 确认 Client renderer 提供 `ctx.slots` 和 `ctx.uiRenderer`。Renderer 在 `apply(ctx)` 中安装 `SlotRegistry`，应用通过 `renderSlot('root', {})` 启动。

**Source** `@deepseek-ai/dsh-client-ui-renderer/src/client/registry.ts` 说明 slot registration、declaration injection 和 renderer installation 都由调用方 context effect 归属，unload 会撤销 declaration 和 entry。Slot key 通过 `@deepseek-ai/dsh-client-ui-slots` 的 `SlotMap` declaration merge 定义，entry 需要匹配 scope、kind 和 owner Props。

已读取的 Client package 直接给出了以下 Orchestrator 可复用槽位。

| 槽位 | 来源 | 用途 |
| --- | --- | --- |
| `conversation.session.header.lineage` | `dsh-client-ui-subagent/src/client/index.ts` | Session lineage 或子 Agent 关系。 |
| `conversation.session.header.actions` | `dsh-client-ui-subagent/src/client/index.ts` | Session header action。 |
| `conversation.session.header.actions.subagent.footer` | `dsh-client-ui-subagent/src/client/slots.ts` | Subagent tree 或 Team board 下方扩展。 |
| `conversation.composer` | `dsh-client-ui-subagent/src/client/index.ts` | 根据 Session 状态选择 composer。 |
| `conversation.chat.commandview` | `dsh-client-ui-agent-team/src/client/mount.ts` | Agent Team 或 Orchestrator command view。 |
| `conversation.input.model.options` | `dsh-client-ui-model-selection/src/client/slots.ts` | 在现有模型菜单中增加 phase 或 route 选项。 |
| `conversation.input.model.label` | `dsh-client-ui-model-selection/src/client/slots.ts` | 为当前 provider/model 渲染附加标签。 |
| `conversation.view` | `dsh-client-ui-conversation/src/client/apply.ts` 和 `contract/views.ts` | 增加一个计划、轨迹或 orchestrator view tab。 |
| `shell.overlay` | `dsh-client-ui-agent-team/src/client/mount.ts` | 全局 overlay 或确认面板。 |
| `sidebar.panellist` | `dsh-client-ui-sidebar/src/client/index.ts` | 增加根级面板入口。 |
| `sidebar.right.pane.tab` | `dsh-client-ui-sidebar-right/src/client/index.ts` | 增加右栏 tab body。 |

**Source** `dsh-client-ui-renderer/src/client/registry.ts` 对 `root` slot 给出明确警告。`root` 是 single slot，动态注册 entry 会覆盖 AppFrame，导致其子 seat 消失。全局浮层应使用 `shell.overlay`。

**Source** `dsh-client-ui-conversation/src/client/contract/slots.ts` 给出了 conversation slot 的 owner Props、scope 和 component injection 类型。注册前需要读取目标 slot 的完整 contract，不能只凭 slot 名称注册。

### Client Session、Remote 和本地状态

**Source** `dsh-client-ui-subagent/src/client/index.ts` 展示了典型 Client 插件。它声明 `inject = ['sessions', 'uiWorkspace', 'slots', 'locale', 'sidebarRight']`，通过 `ctx.sessions.refreshProjections()` 读取 Session projection，通过 `ctx.uiWorkspace.openSession()` 和 `ctx.sidebarRight.openResource()` 导航，并把 slot registration 交给 `ctx.slots.inject()`。

**Source** `dsh-client-ui-agent-team/src/client/mount.ts` 展示了 Client 对 Host Remote 的调用方式。它声明 type-only `@deepseek-ai/dsh-api-remotes/client`，再通过 `scope.remote.agentTeams.setEnabled(sessionId, enabled)` 调用生成的 Remote。这个例子还说明远端方法调用应放在实际读取该 namespace 的 scope 中声明 `remote` 和 `remote.agentTeams` 依赖。

**Source** `dsh-client-ui-model-selection/src/client/index.ts` 展示了模型目录和 durable Session selection 的组合。`session.modelCatalog` 提供 Host-generation catalog，`session.selectModel` 提交 `ModelSelection`，同一个 directory store 被 `/model` popup 和 composer seat 共享。它把 addressed subagent Session 标记为不可选，防止调用不适用的 Agent-bound RPC。

### Locale、theme 和 render contract

**Source** `@deepseek-ai/dsh-client-locale/src/client/index.ts` 确认 Client 插件通过 `ctx.locale.register(namespace, dictionaries)` 注册字典，通过 `ctx.locale.bind(namespace)` 获取稳定的翻译函数。插件应把用户可见文本放入自己的 locale namespace。

**Source** `dsh-client-ui-slots` 类型在各个 UI package 的 slot contract 中定义 `PropsLocale`、`PropsRuntime`、`PropsRenderSlots`、`PropsRenderFactories`、snapshot selector 和 store handles。Orchestrator UI 应使用这些注入 Props、现有 primitive 和 Host theme tokens。

**Client Inspect** `Theme/listTokens`、`Slots/listSubTree`、`Service/listService` 和 `Event/listEvents` 本次均超时。安装源码能确认意图和类型，不能确认当前页面实际安装了哪些 slot occupant、factory、theme token 或 service。

## Orchestrator 需求与现有能力的映射

| Orchestrator 需求 | 已有能力 | 结论 |
| --- | --- | --- |
| 规划器和执行器使用不同模型 | `AgentOptions`、LLM adapter registry、`Agent.model.select()`、Session model catalog | 可以做静态 route 或在 step 边界切换。没有一等的 planner/executor handoff。 |
| 在同一任务内进入规划、执行和重规划阶段 | `agent/pre-step`、`agent/turn-stopping`、Agent context、Prompt sections | 可以由插件维护 phase state。持久 phase、计划版本和交接原因需要新建稳定模型。 |
| 规划阶段只读 | `tools.restrict()`、`tools.guard()`、sandbox policy、permission presets | 可以通过 Agent-scoped restriction 和 guard 实现。阶段切换的策略一致性由插件负责。 |
| 执行阶段可编辑和运行测试 | Tool registry、sandbox、approval、shell providers | 已有执行面足够，仍需显式配置安全策略。 |
| 受阻后向规划器回交 | `agent/request-error`、tool result events、inbox、subagent messaging | 可以捕获错误并发起下一步。没有统一的 structured blocked/replan event。 |
| 保留完整执行账本 | Session log、Agent events、Session projections、assistant stream | Durable log 和 derived views 已有，任意 plugin event 仍需遵守 Session projection contract。 |
| 展示计划、phase、阻塞和重规划 | Host projection、`wire.view`、conversation/sidebar slots、Remote | 能实现 UI。需要为 Orchestrator projection 和 Remote 定义稳定 schema。 |
| 使用子 Agent 或并行执行 | `subagents`、Agent Teams、Task CAS、local/external providers | 已有树控制和任务板。外部 provider 的 handle 与本地可恢复 Agent 的生命周期不同。 |
| 让用户切换模型或 preset | `sessionController.selectModel`、`agentPresets.select`、permission preset catalog | 已有入口。Orchestrator 自己的 phase route 仍需 Host policy。 |

## 需要新增 DSH 支持的能力

这些项目不是现有 API 的简单拼接，长期实现需要 DSH 公开稳定契约。

### 一等 Orchestrator phase 和交接状态

当前 Agent 只有普通 turn/step、inbox、model selection 和 lifecycle event。插件可以在内存中维护 `planning`、`executing`、`blocked` 和 `replanning`，但恢复、fork、跨进程和 Client 显示都需要持久定义。DSH 需要提供带版本的 Orchestrator state event、Session Projection schema 和恢复规则。

### 一个 step 内的 route handoff

`preStep()` 在当前 step 准备阶段解析模型选择和 Tool set，`agent/pre-step` 的 `modelSelection` 是当前请求的输入。`Agent.model.select()` 的职责是记录之后的 Session-local selection。现有接口没有声明“本 step 先调用规划模型，再把 planner output 交给执行模型”的原子 handoff，也没有提供 handoff 的取消、重试和 durable settlement 语义。

### 结构化计划、阻塞和重规划协议

工具失败和请求错误可以从 Event 得到，但 DSH 没有通用的 plan item、evidence、blocked reason、replan condition 或 planner decision schema。Orchestrator 可以把它们编码进一个 Host-only projection 或实验性 record，长期使用需要由 DSH 定义 namespaced event 和迁移规则。

### 阶段级工具和权限策略

`restrict`、`guard`、sandbox 和 approval 都可用，但它们是现有 Agent 或 Session 作用域的通用机制。DSH 没有一个由 phase 状态驱动、可审计、可恢复的 policy transaction。若规划与执行共享 Agent，插件必须保证 phase 变化和工具准入之间没有竞态。一个公开的 phase-aware tool policy API 会减少这类实现风险。

### 稳定的插件 Session event namespace

Session log 是事实来源，Projection 依赖已声明的 event interpreter。当前实践禁止任意追加未声明 event type，`appendPluginRecord()` 又是 experimental best-effort。Orchestrator 需要一个正式的插件事件注册、版本、restore、fork、wire view 和迁移契约。

### Orchestrator Remote 和 Client assembly

Host Service 可以注册 `@Remote` 方法，但当前 Client Remote set 是 `@deepseek-ai/dsh-api-remotes` 的显式 build-time assembly。要让 Orchestrator UI 在 Client 中调用它，DSH 或 profile composition 必须提供远端声明、Client type export、runtime contribution mount 和 forwarded event 选择。

### 可观察的 turn budget 和运行策略

Agent loop 没有内建 turn budget。Orchestrator 若需要最大规划轮数、最大重规划次数、总 wall-clock 或 token budget，需要自行在 lifecycle event 中实现。一个稳定的 turn policy service 会让取消、恢复和 UI 解释保持一致。

## 不安全的假设

- `agents.currentInitiator()` 或 `requireInitiator()` 只提供同进程因果归属。它们不证明 liveness、ownership 或授权。授权仍需使用明确 Agent、Session、task revision 或 Remote scope。
- `subagents.resolveName()` 只负责在 caller 的树中解析名称。解析结果不会自动授予 send、interrupt 或 task assignment 权限。
- `Agent.model.select()` 可以记录 Session-local route，但不能假设它会替换已经开始的当前模型请求，也不能假设它自动触发 planner/executor handoff。
- `agent/pre-step` 和 `agent/request-error` 是 waterfall。没有接管决策的 listener 必须调用 `next()`，否则会改变其他插件和 Agent loop 的处理链。
- `tools.guard()` 是同步拒绝接口。异步检查放在普通 Event listener 中不能提供同等的执行前拒绝保证。
- `ctx.tools.restrict()` 会移除全局工具，scoped registration 仍可见。不能把 restrict 当作禁止所有同名 scoped tool 的全局 deny。
- `sessions.create()` 已经进入内存 store，但不等于 Agent lifecycle 的持久创建。需要按 Agent loop 的 `prepare + enter + announce` 顺序建立持久 Session。
- 任意字符串形式的 Session event 不会自动成为可恢复 projection。插件不能把自定义 phase event 直接追加到日志后再期待 restore 正常工作。
- `appendPluginRecord()` 不能当作强一致 Orchestrator ledger。
- `agent/assistant-stream` 是实时显示面。它在 durable settlement 之后发布，但它本身不替代 Session log。
- Client `ctx.remote` 不会动态发现 Host 新 Service。新增 Remote 必须进入 `api-remotes` assembly 或由另一个已加载 assembly 明确挂载。
- Client package 源码中出现的 slot key 不代表当前页面一定安装了该 slot occupant。当前 live Client Inspect 超时，使用前应重新连接页面并查询 `Slots/listSubTree`。
- `root` 是 single slot。Orchestrator UI 注册到 `root` 会覆盖 AppFrame，导致整个 shell 的其他 seat 消失。浮层应注册到 `shell.overlay`，面板应使用 sidebar 或 right-pane slot。
- Preset 是 scoped composition，不能直接当作动态模型路由器或 phase state store。
- External Subagent provider 返回 execution handle，不能默认按 local provider 的可恢复 Agent 处理。
- Session projection 的 `register()` 是 awaitable。插件必须等待 ready handle 后再发布依赖该 projection 的 Agent 或 Client 状态。
- Client 可以通过生成的 Remote 调用 Host capability，但不能绕过 Host 的 Session、approval、sandbox 或 authorization policy。

## 建议的最小可行组合

这是基于现有 API 的实现推断，尚未在运行时实现。

1. Host bundle 声明独立 Config，配置 planner route、executor route、最大 phase 次数和每阶段工具策略。
2. 通过 `agent/created` 为目标 Agent 安装 Host-only projection、Prompt sections、tool guards 和 phase-aware lifecycle listener。
3. 用已声明的 Session event 或新增 DSH plugin event contract 记录 phase、plan revision、handoff、blocked reason 和 completion outcome。
4. 在 step 边界使用模型选择 API，避免把当前请求中的 model selection 当成可变变量。若需要同一 turn 内双模型，优先使用两个有明确父子关系和持久 identity 的 Agent 或等待 DSH 提供 handoff API。
5. 需要并行工作时使用 `subagents.startActivation()` 或 Agent Teams task CAS，保留 parent-child identity、depth policy 和 result recipient。
6. 通过 `sessionProjections.register()` 暴露 Client-visible plan summary、phase、blockers 和 child catalog。实时文本使用 `agent/assistant-stream`。
7. Client 仅依赖 `sessions`、`remote.orchestrator`、`slots`、`locale` 和现有 workspace/sidebar services。UI 通过已声明的 conversation、sidebar、right-pane 或 overlay slot 注册。
8. 在加入 profile 前，重新运行 Client Inspect，确认目标 slot tree、Remote namespace 和 theme token。当前现场 Client 查询超时，无法替代这一步。

## 来源索引

### DSH 文档和技能

- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-preset\skills\dsh-doc\references\host-plugin.md`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-preset\skills\dsh-doc\references\ui-plugin.md`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-preset\skills\dsh-doc\references\practices.md`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-preset\skills\dsh-doc\references\compositions.md`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-preset\skills\dsh-doc\references\user-actions.md`

### Agent、loop、subagent、tools 和 session 源码

- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-loop\src\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-loop\src\agent.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-loop\src\assistant-stream.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-loop\README.md`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent\src\runtime-types.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent\src\dispatch.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent\src\model-selection.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-subagent\src\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-subagent\src\manager.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-subagent\src\client.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-tools\src\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-tools\src\contracts.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-tools\src\events.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-session\src\`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-system-prompt\src\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-agent-preset\src\index.ts`

### Client UI 和 Remote 源码

- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-api-remotes\README.md`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-api-remotes\src\client\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-renderer\src\client\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-renderer\src\client\registry.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-conversation\src\client\contract\slots.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-conversation\src\client\contract\views.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-conversation\src\client\apply.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-subagent\src\client\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-subagent\src\client\slots.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-agent-team\src\client\mount.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-model-selection\src\client\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-model-selection\src\client\slots.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-sidebar\src\client\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-ui-sidebar-right\src\client\index.ts`
- `D:\tmp\dsh-research-asar\dsh\node_modules\@deepseek-ai\dsh-client-locale\src\client\index.ts`

## Host Inspect 查询记录

本次现场查询使用以下精确 Provider、method 和 input。Provider 名称来自 `cordis_inspect_list`。

- Host `Service/listService({})` 获取 Service catalog。
- Host `Service/listService({ service: "agentLoop" })`。
- Host `Service/listService({ service: "agents" })`。
- Host `Service/listService({ service: "agentPresets" })`。
- Host `Service/listService({ service: "agentTeams" })`。
- Host `Service/listService({ service: "llm" })`。
- Host `Service/listService({ service: "subagents" })`。
- Host `Service/listService({ service: "tools" })`。
- Host `Service/listService({ service: "sessions" })`。
- Host `Service/listService({ service: "sessionProjections" })`。
- Host `Service/listService({ service: "sessionController" })`。
- Host `Service/listService({ service: "systemPrompt" })`。
- Host `Service/listService({ service: "permissionPresets" })`。
- Host `Service/listService({ service: "sandboxPolicy" })`。
- Host `Service/listService({ service: "sessionLogDeepSeek" })`。
- Host `Event/listEvents({})` 获取 Event catalog。
- Host `Tool/listTools({})` 获取当前 Agent 可调用 Tool schema。

Client 侧尝试过 `Service/listService({})`、`Event/listEvents({})`、`Slots/listSubTree({})` 和 `Theme/listTokens({})`。这些请求均因 10 秒 Client 页面响应超时而未形成现场事实。
