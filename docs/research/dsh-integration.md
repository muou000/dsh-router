# DSH 模型菜单与请求分派验证（#12、#15）

2026-12-06 在 Windows Desktop 随附的 `@deepseek-ai/dsh` **0.2.2-rc.5**（Electron 44.7.0）上，用原装 `dsh web`、真实 Chromium 页面和全新的临时 `DSH_HOME` 完成验证。同一进程内装入一个临时 Host 插件，它向模型目录声明「自动」、Probe A、Probe B 三项。界面交互、会话 API、Agent、工具执行、流式服务和 JSONL 存取均来自安装包。A、B 的应答、失败时机、资格和固定计划由夹具控制。[复现脚本](../../prototypes/dsh/run.ps1) · [Host 夹具](../../prototypes/dsh/fixture.cjs) · [浏览器操作与断言](../../prototypes/dsh/ui-probe.cjs)

## 从模型菜单到实际请求

| 位置 | 当前安装版的事实 | 对开发方案的影响 |
| --- | --- | --- |
| 浏览器菜单 | `ModelSelect` 把 `buildModelCatalog` 返回的每个 provider/model 显示为可选项。已有会话的菜单与 `/model` 共用 `ModelDirectory.select`。`conversation.input.model.options` 是根菜单的附加控件槽，owner 提供 `locked/dismiss/reportFailure`。有地址的 subagent 会话另有选择限制。 | MVP 可以让一个注册的 provider 发布名为「自动」的目录项，原生搜索和选中态可直接使用。若必须是与 provider 分组平级的模式，还需独立入口及触发器的状态展示。[S1][S2] |
| 保存选择 | wire `ModelSelection` 要求 `provider` 和 `model`，可带 `reasoningEffort`。Host 校验 model catalog 与 `resolveCallConfig`，调用 `agent.model.select` 写入 `model/selection`，同时异步调用 `agentDefaultModel.saveSelection`。`modelSelection` 投影由 `pending` 及最近一次 `request/header` 推导 `next`。 | 原型将意图映射为 `router-probe/auto`。裸 `{mode:"auto"}` 需要新的协议。产品如要求仅影响当前会话，必须处理现行选模连带更新部署默认值的行为。一次实际候选调用不应调用 `selectModel` 写回界面。[S2][S3][S4] |
| 请求开启 | Agent 在 **每个 step** 的 prompt 和 pre-step 之前，读取 `agent.model.current()`，同一 step 的重试持有这组选择。`agent/request` 改动 provider、model 或 effort 会在输入提交前被拒绝。`llm.prepareCall()` 绑定不可重复使用的实例，随后记录 `request/header` 并分派深冻结的请求。 | 插件可以在自己的虚拟模型适配器内创建独立候选调用。本版的 `agent/pre-step` 没有「替换已经选定的当前 route」返回值。若要让 Host 在 prompt、能力投影与 header 生成前使用实际候选，需要更早的 step 接入点。[S5][S6] |
| 本轮、续接及实际候选 | `GenerateOptions.sessionId` 关联 Agent，普通对话请求省略 `purpose`。实验结合 `session/event` 的 `turn/start.seq` 与 session ID 持有本轮计划并在 `turn/end` 释放。工具结果触发下一 step。未绑定会话/轮次或辅助用途的请求需要独立处理。 | 一个 step、一笔 transport 尝试、一轮对话是三种身份。工具续接可以复用同轮账本。若用户在同轮新 step 之前手动改选，DSH 原生将在下一 step 采纳新选择。需要明确原型的续接规则与产品的手动优先级。[S5][S6] |
| 结果与持久化 | 在外层虚拟模型下，Host 请求头和恢复后的虚拟 route 标记 `auto`。DSH 原生记录没有测试侧嵌套调用的 A/B 候选顺序、排除原因和真实模型身份。`sessionPersistence` 可显式 flush、只读 open/read 与 resume。 | MVP 若需要历史回读实际候选，需设计插件自有、按会话/轮次/步骤/尝试索引的持久化记录及授权读接口。外部插件不能用任意新 Session event 或保留的 `appendPluginRecord()` 当稳定账本。若接受核心扩展，可将用户意图与真实请求身份分开持久化。[S3][S4][S7] |

## 原生页面与宿主实测

在安装版的真实模型列表中点击「自动」，通过真实输入框发送七轮虚构请求。下表的 `turn` 是一次运行中 `turn/start` 的日志序号，复跑时可能不同。浏览器对消息内容使用场景专属标记，候选调用次数来自测试 transport。固定计划按 A、B 排序，包装 provider 在正式回放中声明 `maxRetries=0`。[固定计划](../../prototypes/dsh/published-plan.json) · [回放脚本](../../prototypes/dsh/ui-probe.cjs)

| 操作 | 观察到的候选与状态 | 可复核的结果 |
| --- | --- | --- |
| 首选输出前返回 `RATE_LIMIT` | turn 5，A×1 → B×1，`completed` | 页面显示 `PROBE_OK_B_early`，Host header 记录 `auto`，夹具记录计划 revision 1 与 A、B 的顺序。 |
| 刷新原页面 | 真实浏览器执行 `Page.reload`，会话菜单恢复「自动」 | 下一次发送仍由虚拟项分派，最近成功的 B 没有替代会话选择。 |
| 首选输出后失败 | turn 22，A×1、B×0，`error` | 浏览器在流中读到 `PROBE_PARTIAL_A`，随后得到失败状态。失败后页面可以收起该次部分输出。 |
| 无已发布计划 / 无合格候选 | turn 30 / 38，A×0、B×0，均 `error` | 页面显示 `PLAN_MISSING` / `NO_ELIGIBLE`，仍可使用模型菜单。这是夹具的原因码，生产需要本地化的配置指引。 |
| 工具续接 | turn 46 内两次模型请求，A×2、B×0，期间真实 `tool/result`×1 | 无参数的 `working_directory` 经过真实工具管道，后一个 `route` 的 `inherited=A`，同轮账本为 `[A,B]`，最终 `PROBE_OK_A_tool`。 |
| 请求中切回手动 | turn 59 A 传输停在测试闸门，原生菜单仍可操作。选中 B 后本轮 A×1、B×0。turn 68 的手动请求 B×1 | A 的本轮请求仍输出 `PROBE_OK_A_switch`。下一轮新 header 是 `B`，页面显示 `PROBE_OK_B_manual`。 |
| 真实会话冷恢复 | 手动请求后再次选「自动」，显式 `sessions.flush`。关闭第一个 Host，在同一临时目录启动全新 Host。第二个 Host 对同一 session ID 执行 `sessionPersistence.open(id,'read')` 和 `sessionController.resolveAgent(id)` | 磁盘读回 `headers=[auto,B]`、`tool/result=1`、最后一次选择 `router-probe/auto`。恢复的 `agent.model.current()` 为 `router-probe/auto`。这覆盖真实的存取与 Agent 恢复，页面刷新另行验证。 |

还用 rc.5 默认重试策略跑过输出后限流：A 共执行 6 次，B 为 0，页面显示重试 5/5。生产须指定由哪一层拥有重试预算，尤其是已经向外传递内容后的失败。当前夹具将第一个向外传递的非失败 chunk 视为不可切换的边界，并沿用原请求 `AbortSignal`。编排层无法用最终 assistant 文本是否为空来判断此前是否已开始流式输出。[S5][S6]

## 可复现的实验条件

从 DSH Desktop 的 PowerShell 会话、在仓库根目录执行：

```powershell
pwsh -File ./prototypes/dsh/run.ps1
```

需要当前桌面版提供的 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR`，以及 Chrome；使用 Edge 或其他 Chromium 时可通过 `ROUTER_PROBE_BROWSER` 指定可执行文件。此回放按当前中文菜单与首次使用提示操作。它在独立临时目录建立 Web profile、浏览器数据、工作区和会话，通过调用级 `--patch` 装入 fixture；浏览器与两个 Host 都使用回环地址。输出包括 `CASE`、`REFRESH`、`IN_FLIGHT` 和 `REOPEN`，退出 0 表示断言通过。启动凭据仅供该临时浏览器换取自身 cookie。结束后清理所启动的进程并删除临时目录。原型代码只存虚构模型与场景标识。

## 待实现的边界

- **能力与成本。** 固定计划只验证显式候选顺序及布尔资格。外层 `auto` 所声明的输入模态、上下文和工具能力会先参与 DSH 的请求投影。跨异构真实模型时，需要在信息被裁剪之前做能力筛选，并对每个候选准备适配器自己的控制项和历史投影。压缩、图像、费用、推理 effort、分类和质量排序交给后续实现验证。[S2][S5][S6]
- **实际请求审计。** 原型侧 `trace.jsonl` 是单次测试的调用凭证；原生会话冷读验证的是用户最后一次选择和请求头。产品还需设计 A/B、计划身份、排除/接力原因的 durable 读回，刷新时展示最近实际候选，以及 fork、断电、并发 writer 和运行中取消的语义。[S4][S7]
- **权限与交付。** 原生 session 控制、Agent、现有工具管道与取消信号仍在调用路径上；测试只执行无副作用的目录读取。涉及审批的不同权限预设、远程多用户授权、在途取消和真实供应商计费均需后续定向实测。此实验使用独立 `web` composition，而非运行中 Desktop profile 的菜单现场。[S1][S3][S5]

## 当前安装版一手资料

下列引用均以 `@deepseek-ai` 命名空间下 **0.2.2-rc.5** 安装包为定位基准，可用 `dsh-doc` 的安装定位方法在同版本读取。包名、相对路径与符号足以复核，不需要用户目录。

- **[S1]** `dsh-client-ui-model-selection/src/client/index.ts`，`optionsOf`、`selectionOf` 和 `apply`（第 46–101、124–194 行）；`src/client/slots.ts`（第 20–53 行）；`src/client/ModelSelect.tsx`（第 489–510、570–596 行）。
- **[S2]** `dsh-client-ui-model-selection/src/client/directory.ts`，`ModelDirectory.select` 和 `syncInputs`（第 85–128、158–180 行）；`dsh-api-session-controller/src/catalog.ts`，`buildModelCatalog` 与 `modelAvailable`（第 20–90 行）；`dsh-api-session-controller/src/types.ts`，`ModelSelection`（第 90–95 行）。
- **[S3]** `dsh-api-session-controller/src/index.ts`，`resolveAgent`、`selectModel`、`modelCatalog`（第 266–346 行）；`src/commands.ts`，`selectModel`（第 162–195 行）。
- **[S4]** `dsh-agent/src/model-selection.ts`，`modelSelectionProjectionDefinition`、`AgentModel.current/select`（第 58–119 行）。
- **[S5]** `dsh-agent-loop/README.md`，Request headers and adapter defaults、Persistence integration、Turn and step flow、Failure and cancellation（第 91–97、114–132 行）。
- **[S6]** `dsh-llm/src/index.ts`，`llm/stream`、`PreparedLlmCall`、`LlmAdapter.prepareCall/stream`；`dsh-llm/src/types.ts`，`StreamChunk`、`GenerateOptions`；`dsh-llm/src/retry-policy.ts`，`resolveRetryPolicy`（第 15–25、155–190 行）；`dsh-llm/README.md` Model catalog、invariants（第 28、133–141 行）。
- **[S7]** `dsh-session/README.md`，Write experimental plugin records（第 68–78 行）；`dsh-session-persistence/README.md`（第 34–49 行）；`dsh-session-persistence-jsonl/README.md`（第 73–87 行）；`dsh-agent-preset/skills/dsh-doc/references/practices.md`（第 18–26 行）。
