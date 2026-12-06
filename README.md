# DSH Router

DSH Router 给聊天的模型选择器增加「自动」。会话保存这个选择，每次模型请求再根据已发布的计划决定实际候选。首版支持固定顺序和本地难度分组，目标宿主为 DSH `0.2.2-rc.5`。

## 安装与使用

1. 在 DSH 的 **插件 → 添加插件** 中选择这个仓库的包根目录（包含 `package.json`），启用 **自动模型选择**。
2. 在插件设置中保存 `plan`。把[双组配置示例](examples/plan.json)中的 `provider`、`model` 换成宿主已启用的精确标识。候选之间可以使用不同的供应商。API key 等连接凭据由各供应商插件管理。
3. 在会话模型菜单选择 **自动**，也可输入 `/router-auto`。没有活动计划时，会话会提示配置。切换到具体模型后，下次请求使用手动选择。
4. 通过 **路由记录** 或 `/router-history` 查看该会话最近 32 个请求的组别、原因、冻结顺序、尝试及实际候选。历史记录单独保存在 DSH 的存储域中，不保存提示和回答正文。

### 配置计划

`fixed_model` 依次使用 `regular` 中的候选。`smart_saving` 需要声明非空的 `regular` 和 `primary` 两组。本地规则根据用户输入的任务范围、实现动作、结构和复杂短语做判断。例如，“修改 a.rs 和 b.rs”会进入 Primary。工具续接可继承同轮且计划摘要一致的组别，每个请求都会重新检查候选。计划保存后附带内容摘要，已经开始的请求沿用原快照。

每条候选都需要稳定 `id`、`provider`、`model`。需要工具的请求应声明 `tools: true` 并使用确实支持该能力的模型。`inputModalities`、`contextWindow` 可用来声明已核实的输入模态与上下文上限。宿主目录/准备结果与配置中的约束共同决定资格。若设 `budgetMicros`，需要可验证的单次请求报价 `quoteMicros` 或能按输入输出上界计算的价格，所有数字以相同币种的百万分之一为单位。该预算限制针对单次候选准入。发生多个失败尝试时，总计费取决于供应商。

Regular 可以在候选耗尽后进入已配置的 Primary。直接选 Primary 时只尝试该组。每个冻结候选最多分派一次；仅在可接力故障且还未向宿主传出任何流片段时继续。已经传出文本、推理、工具或其他片段的请求在原尝试结算。用户取消会中止本次分派。候选适配器自身的 SDK 重试遵循供应商设置。

### 会话与宿主版本

在 rc.5 中，原生手动选模还会更新部署默认值。插件通过受会话授权的命令保存自动意图，并提供独立的当前选择指示，避免把自动路由设为其他新会话的默认模型。原生请求头保存 `dsh-router/auto`，真实候选由插件记录。使用已有手动模型即可退出自动模式。停用插件前，可先将正在使用自动的会话切回已有模型。

## 开发与验证

- 运行 `node --test test/*.test.cjs`（Node 22+）验证计划发布、分类、资格、失败接力、取消和会话隔离。
- 在 DSH Desktop 的 PowerShell 环境运行 `pwsh -File test/integration/run.ps1`。该测试在临时 Web profile 中使用真实模型菜单和受控模型响应。[验收记录](docs/acceptance.md)
- 选模依据与首版边界见[HiRoute 决策研究](https://github.com/muou000/dsh-router/blob/a8f04588ca70aef3e61ce66561539c4516a3563e/docs/research/hiroute-decisions.md)、[开发方案](https://github.com/muou000/dsh-router/blob/a8f04588ca70aef3e61ce66561539c4516a3563e/docs/research/development-plan.md)和[实现地图](https://github.com/muou000/dsh-router/issues/17)。
