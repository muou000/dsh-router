# 自动模型选择联合验收

> 本文记录当前 DSH native AgentLoop 执行路径的联合验收。旧 adapter 允许在同一轮沿候选账本接力；当前实现把具体 route 写入会话选择后交给原生 AgentLoop，模型错误在该候选结算，不在同一步切换候选。

从仓库根目录运行 `pwsh -NoProfile -File ./test/integration/run.ps1`。需要 Windows 上的 DSH Desktop `0.3.0-rc.4` 或兼容版本、其 shell 提供的 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR`，以及 Chrome。可用 `ROUTER_TEST_BROWSER` 指定其他 Chromium 可执行文件。

## 复现范围

启动器复制包清单声明的生产文件到临时 Web profile，加载 `@local/dsh-router` 的 Host 和浏览器入口。Chromium 使用独立用户目录，Host 和 CDP 只监听回环地址。子进程环境排除模型凭据。两个固定候选应答由本地适配器生成，测试运行产生的供应商账单为零。生产代码承担分类、资格过滤、选模、重试控制和历史记录。集成夹具还核对新根 Agent 默认开启 Team，并使用 `dsh-router/auto` 作为默认路由；已有 Team 选择或会话模型的恢复语义由 DSH 保留。[启动器](../test/integration/run.cjs) · [候选适配器](../test/integration/candidates.cjs) · [页面操作与断言](../test/integration/scenarios.cjs)

| 操作 | 验收标准 |
| --- | --- |
| 普通模型 → 原生菜单「自动」→ 刷新 | 有会话选择事件，刷新后保留自动状态，部署默认模型保留原选项。历史面板可回读实际候选等字段。 |
| 同一会话提简单问题，再要求修改两个文件 | 简单请求只调用 Regular，跨文件修改直接调用 Primary。 |
| 首选限流 | 输出前失败时只调用已选 Regular 一次，页面显示结构化 `RATE_LIMIT` 错误，且不跨候选接力。已经输出再失败时仍只调用一次 Regular，并以当前候选的错误终态结算。 |
| 工具续接 | 真实 `pwsh` 工具以 `Get-Location` 成功一次，两个候选请求使用同一轮次和同一组。 |
| 取消或运行中切回手动 | 取消终止在途请求。手动改选允许当前请求结算，下一轮只调用手动候选。 |
| 缺计划、无合格候选 | 两种状态分别给出可见原因，底层候选调用均为零。回切到手动模型后可继续对话。 |
| Host 冷恢复 | 会话刷盘后启动新 Host，回读同一会话的自动选择、手动部署默认值和已完成工具记录。 |

每条 `CASE` 给出场景标识、实际受控候选调用顺序、Host 终态。native AgentLoop 的错误场景还要求候选调用数为 1、页面显示供应商错误，并禁止 `Fallback used` 之类的旧接力文案。`REOPEN` 为冷恢复时独立读回的会话值，`PASS` 汇总每轮从提交输入到收到 Host 终态的客户端时长。任一断言失败则脚本返回非零状态。

## 实测结果

2026-12-20，在 Windows、DSH `0.3.0-rc.4`、Electron `44.11.5` 与本包 `0.3.16` 下，`ROUTER_TEST_SUITES=settings` 已通过：设置发布、非法/过期 revision 拒绝、Host 冷恢复，以及两次真实 native AgentLoop prompt 的 reasoning route 均通过。旧的 `ctx.llm.stream({ provider: 'dsh-router', model: 'auto' })` 夹具已删除；settings 不再直接调用 Auto adapter。

`ROUTER_TEST_SUITES=main` 首次复现时：简单请求调用 Regular、复杂请求调用 Primary；首选限流、全部限流和输出后失败均各调用 Regular 一次并以 `error` 终态结束；同一个工具轮次保持两次 Primary 调用和同一轮次。原 fixture 发出不存在的 `working_directory`、空参数调用，rc.4 返回 `ToolNotFoundError`/`UNKNOWN_TOOL`（`Error: unknown tool "working_directory"`），所以 `tool/result.isError=true` 触发了 `ok` 断言。现已按 rc.4 Windows 合法契约改为 `pwsh`，必填 `description`/`command` 参数执行 `Get-Location`；复跑已通过工具断言并继续到取消、手动回切，随后在既有冷恢复 `interrupted` 收据断言处失败，不能把整套命令标记为 PASS。

冷恢复验收要求通过正式 `/router-history en` 命令读回自动请求；`regular` 组的实际候选必须保持为 `r`，不会因为 provider 错误伪造 `p` 的跨候选成功记录。同一次冷启动中额外创建的会话使用部署手动默认 `acceptance-models/primary`，其路由历史为空。`run.cjs` 已将这一要求编码为 regular 组所有回读记录均为候选 `r`。

| 合成对照组 | 简单、复杂请求实际调用 | 完成数 | 本次观测耗时 P50 / P95 |
| --- | --- | ---: | ---: |
| 固定 Regular | Regular、Regular | 2/2 | 372 / 668 ms |
| 固定 Primary | Primary、Primary | 2/2 | 375 / 378 ms |
| 自动 | Regular、Primary | 2/2 | 382 / 469 ms |

P50/P95 按两条样本的 nearest-rank 计算；每组供应商收费均为零。`BASELINE` 行会在复跑时重新计算这些值。

## 效果基线协议

每次效果比较先冻结插件版本、计划摘要、规则阈值、候选 provider/model/reasoning 与生成预算，登记计价版本和测试平台。对同一批可公开的脱敏任务建立固定 Regular、固定 Primary、自动三组。三组使用相同任务、初始文件和工具权限，以独立会话并按预先确定的顺序轮换。预先写下每个任务的可执行验收条件。按任务家族分组划分调参与留出样本，保持对应变体在同一组。

逐任务记录验收结果、返工次数、选定组与实际候选、分组原因、工具步数、候选尝试数、完整耗时、取消和失败类型。报告每组的通过数/总数、耗时 P50/P95、保护漏判与额外升级数。费用以所有尝试（含失败、决策与重试）的已知金额总和除以通过交付数，另报未知用量与价格的覆盖率。无验收通过时把每个通过交付的成本标为无法估计。

本套可控应答支持离线对照调用次数、组选择和请求边界。真实模型的生成质量、真实任务接受率、实际成本与供应商时延须通过上述独立测评取得。时间字段受宿主启动、UI 与固定测试等待影响，只用于比较同环境的集成回归。
