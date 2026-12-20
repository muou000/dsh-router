# DSH Router

DSH Router 给聊天的模型选择器增加「自动」，支持固定顺序、按难度分组、自定义任务分支及免费优先。每个新用户轮次开始前，插件按请求检查候选资格、执行配置的排序，并把选中的具体 provider/model 写入会话选择；之后由 DSH 原生 AgentLoop 发出请求、执行工具并记录供应商错误。安装插件后，没有已有会话选择的新会话默认使用「自动」，新根会话默认启用 DSH Agent Teams；Auto 父 Agent 创建的本地成员按委派任务独立路由。目标宿主为 DSH `0.3.0-rc.1` 及以上兼容版本。

## 安装与使用

1. 在 DSH 的 **插件 → 添加插件** 中安装并启用 `@muou000/dsh-router`。本地开发也可以选择仓库的包根目录，完成后可通过同一入口用 npm 版本替换本地安装。
2. 打开 **设置 → 自动模型选择**。选择 **智能选模** 时，在统一候选列表中添加模型，并可从 **评测快照 · 导入与状态** 导入本地快照。选择 **分组选模** 时，分别设置常规模型和主力模型。可从供应商目录选择判断模型并设置判断超时，也可使用内置规则。点击 **发布方案** 保存，校验失败时会保留草稿。API key 等连接凭据由各供应商插件管理。
3. 没有已有会话选择的新建会话默认选择 **自动 / Auto**；先发布路由方案再发送请求。没有活动方案时，自动请求会提示配置。需要临时固定模型时，在会话模型菜单中选择具体模型；本地子 Agent 未被单独指定模型时，Auto 父 Agent 会根据委派任务独立路由；手动父模型和显式子模型覆盖保持固定。
4. 在会话顶部选择 **路由记录**，查看最近请求使用的模型、所选组别和执行结果。每条记录的 **路由详情** 包含决策原因、候选顺序及尝试结果。也可以用 `/router-history` 查看文字版。每个会话最多保留 32 条记录，记录内容限于路由与执行信息。

### 配置计划

`fixed_model` 依次使用 `regular` 中的候选。`smart_saving` 需要声明非空的 `regular` 和 `primary` 两组。本地规则根据用户输入的任务范围、实现动作、结构和复杂短语做判断。例如，“修改 a.rs 和 b.rs”会进入 Primary。工具续接可继承同轮且计划摘要一致的组别，每个请求都会重新检查候选。计划保存后附带内容摘要，已经开始的请求沿用原快照。

每条候选都需要稳定 `id`、`provider`、`model`。请为常规模型和主力模型选择支持工具调用的模型。路由器默认允许这些模型处理工具请求，供应商明确声明不支持时会跳过该候选。旧计划中的 `tools` 字段仍可读取，不再影响路由。`inputModalities`、`contextWindow` 可用来声明已核实的输入模态与上下文上限。候选评测和绝对价格不再手工录入，价格基础来自导入的评测快照或供应商能力；使用 `providerPriceMultipliers` 可按供应商调整价格倍率，倍率同时影响请求与每任务成本估算。宿主目录/准备结果与配置中的约束共同决定资格。若设 `budgetMicros`，需要可验证的单次请求报价或能按输入输出上界计算的价格，所有数字以相同币种的百万分之一为单位。

分组选模和智能选模先确定本轮组别，再由资格检查与排序选出一个具体模型。直接选 Primary 时只从该组选择。工具续接沿用 DSH 已捕获的当前 route；每个新的用户任务在 step 执行前重新选择。模型请求失败时，DSH 原生 AgentLoop 记录实际 provider 的结构化错误并结束该轮，不会在同一步切换到 router 的下一个候选。供应商 adapter 自己配置的同模型重试仍按 DSH 策略运行。智能选模的跨组比较和排序规则见[领域选模说明](docs/domain-benchmark-routing.md)。

### 进阶决策与排序

- `custom_branches` 用 `branches` 声明各任务类别的 `id`、`description`、`regular` 以及可选的 `primary`。`defaultBranch` 指向默认类别。类别、候选资格与排序都限于所选分支；每个 DSH 原生 step 执行一个具体模型，失败时记录该模型的错误，不在同一步切换到其他候选。参见[含写作与审阅两个类别的完整计划](examples/advanced-plan.json)。
- `free_first` 先按 `free` 数组尝试已明确标记 `free: true` 的候选，再按可选的 `primary` 列表兜底。若同时配置硬预算，免费来源也应明确给出 `quoteMicros: 0` 或可靠的零费率。免费资格和价格由计划维护者核实。
- `ranking.strategy` 可选 `manual`（默认）、`quality_first`、`cheapest_with_rating_guard` 或 `domain_balanced`。`quality_first` 和 `cheapest_with_rating_guard` 使用候选的 `quality`（0–100）。质量优先先比评分、后比报价；成本优先先排除低于 `anchor` 评分快照减 `maxQualityGap` 的候选，再比报价与评分。缺少必需评分或锚点时记录排除原因，未知报价排在已知报价之后。完全并列时保留声明顺序。`cacheAffinity: true` 可在遵守当前排序策略规则时，让上次成功的合格候选优先。
- `domain_balanced` 可在设置中启用。判断模型给出各领域的难度与权重，路由器按榜单的分档门槛筛选候选，再依次比较每任务耗时和模型价格。同一供应商模型可以按推理档位分别加入候选。[配置和 Artificial Analysis 快照导入](docs/domain-benchmark-routing.md)

`decision.type` 默认 `heuristic`。设为 `model` 时，`provider` 与 `model` 指定一个已在 DSH 配置的决策模型。每个符合条件的新用户轮次最多发起一次无工具的判定调用，并产生该模型的请求用量。决策模型判断本轮简单概率、上一段实际交付的能力分和历史问题延续概率。三个值的范围均为 0–1。默认 `simpleThreshold` 为 0.8，`competenceFloor` 为 0.5，`timeoutMs` 为 5000；能力分恰好 0.5 已达标。只有完整且匹配的前阶段评分可触发保护。延续概率低于 0.5 时回到本轮基础选择，相关性缺失时保留已成立的保护。

`decision.type: "extension"` 使用自定义 HTTP 决策服务。填写 `endpoint` 的完整 HTTPS 地址，开发时可用回环 HTTP 地址。插件按 HiRoute Custom Decision v1 的请求形状发送 `route`、`latest_user`、`visible_conversation`、`history_partial`、`preceding_stage`。服务响应可选择计划里的 `category` 与 `group`。原生 DSH 决策模型使用结构化 JSON 回答。两种决策方式的输出校验、超时或连接失败都会按路由模式使用本地回退；用户取消会终止整个请求。

例如，将计划中的 `decision` 字段设为下面的对象即可调用本机已运行的扩展。端点的部署与访问权限由维护者配置。

```json
{ "type": "extension", "endpoint": "http://127.0.0.1:9800/v1/decisions", "timeoutMs": 2500 }
```

启用这两种远程判定方式，即允许指定模型或扩展接收当前用户文本和有限的近期可见对话。文本中直接写入的秘密也可能随之发送。投影仅取允许的用户与助手文本、工具名称和粗粒度结果，附件使用占位标记。配置涉及敏感任务时可继续使用本地规则。常规任务的决策输入以当前已确认的用户消息为起点，历史保护使用同一会话中紧邻、可归属到相同计划的完整阶段。宿主重启、阶段中断、混合来源或压缩导致前驱缺失时，从新的已完成阶段重新积累证据。执行候选的硬预算与判定调用分别计费。HTTP 扩展支持 HTTPS 或本机回环 HTTP 的无认证 POST，单次请求和响应分别限 64 KiB。工具续接复用已验证的本轮决定。决策文本和历史正文仅用于本次判断；持久路由记录保留数值、类别、计划摘要、最终顺序和原因码。

### 回放本会话的阈值

在聊天中输入 `/router-replay 0.70`，或 `/router-replay 0.70 en`。它从当前会话最近 32 条记录中筛选同一活动计划下、具有有效简单概率且成功执行的独立模型决策。低分保护沿用当时的判断。结果列出纳入样本数、预计的 Regular/Primary 数量、受保护数量、改变分组的数量和各类排除计数。回放只在本地重新计算历史分组，不修改计划，也不调用模型。可用 `/router-history` 查看单次判定的实际概率和尝试顺序。

### 会话与宿主版本

自动路由的 Auto 意图保留在会话路由记录中；原生 `model/selection` 和 `request/header` 记录本轮实际使用的 provider/model。模型选择器显示最近一次选定的具体模型，后续用户轮次仍由路由器重新决策。手动选择其他模型会退出自动模式；再次选择 Auto 可恢复。停用插件前，可先将自动会话切换到可用模型。

## 发布到 npm

维护者更新 `package.json` 中的版本并提交到 `main` 后，推送同版本的 `vX.Y.Z` 标签。GitHub Actions 运行测试、检查打包内容并核对标签，然后使用 npm 可信发布（OIDC）发布 `@muou000/dsh-router` 和来源证明，再从公共注册表下载该版本进行验证。无需在仓库中保存 npm 令牌。

## 开发与验证

- 运行 `node --test test/*.test.cjs`（Node 22+）验证计划发布、分类、资格、直接/辅助 adapter 分派、取消和会话隔离。该 suite 尚未覆盖新增的 Agent native-route preflight。
- 在 DSH Desktop 的 PowerShell 环境运行 `pwsh -File test/integration/run.ps1`。现有基础和进阶验收记录针对早期 adapter 执行路径，候选接力场景需迁移到新的单候选原生请求语义后才能用于本版验收。[基础验收](docs/acceptance.md) · [进阶验收](docs/advanced-acceptance.md)
- 只验收设置保存时，在 PowerShell 设置 `$env:ROUTER_TEST_SUITES = 'settings'` 后运行同一个脚本。此场景覆盖发布、无效值与过期写入拒绝，以及重启后回读。
- 选模依据与首版边界见[HiRoute 决策研究](https://github.com/muou000/dsh-router/blob/a8f04588ca70aef3e61ce66561539c4516a3563e/docs/research/hiroute-decisions.md)、[开发方案](https://github.com/muou000/dsh-router/blob/a8f04588ca70aef3e61ce66561539c4516a3563e/docs/research/development-plan.md)和[实现地图](https://github.com/muou000/dsh-router/issues/17)。
