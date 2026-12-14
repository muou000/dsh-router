# 进阶自动路由验收

> 本文记录的是 DSH `0.2.2-rc.5` 与旧 adapter 执行路径的进阶验收。当前版本改为单候选 native AgentLoop 执行；本文的候选接力及决策轨迹场景尚未迁移，不能视为当前实现的验收。

Windows、DSH Desktop `0.2.2-rc.5`、Electron `44.7.0`、Chrome 和 `@local/dsh-router` 0.2.0。测试从真实聊天菜单选中「自动」，通过输入框逐轮发送任务，核对执行端的调用顺序、页面可见的回答和正式路由记录。测试将发布文件和夹具复制到每次创建的临时 Web profile，在独立浏览器目录中运行。决策应答和执行模型均为受控夹具，供应商费用为零。[启动入口](../test/integration/run.ps1) · [进阶场景](../test/integration/advanced.cjs) · [HTTP 夹具](../test/integration/extension-fixture.cjs)

## 运行方法

在 DSH Desktop 的 PowerShell 环境中，从仓库根目录执行：

```powershell
pwsh -NoProfile -File ./test/integration/run.ps1
```

2026-12-06 实测 **30/30 个原生页面请求场景通过**，包括原有 17 个请求和新增 13 个请求，完整命令退出码为 `0`。`CASE` 记录实际执行候选与 Host 的轮次终态，`REPLAY` 记录新 Host 上两次生产命令的输出。进阶用例还会打开会话的「路由记录」标签，检查已保存的决策与排序证据。

只复跑指定套件时，可在子 PowerShell 进程中设置 `ROUTER_TEST_SUITES`，支持逗号分隔的 `main`、`missing`、`empty`、`three-questions`、`free-first`、`guarded-price`、`quality-floor` 和 `http-extension`。

```powershell
pwsh -NoProfile -Command '$env:ROUTER_TEST_SUITES="three-questions,http-extension"; & ./test/integration/run.ps1'
```

## 三问与回放

同一会话的计划包含写作双组和审阅单组。写作 Regular 的声明顺序是 `[p,r]`，质量评分分别是 90 和 95，质量优先选中 `r`。写作 Primary 和审阅单组均指向候选 `p`。每轮由生产插件构建判断请求，通过 DSH 的模型适配器调用一次独立决策模型。夹具指定回答中的类别与三个量，生产代码计算组别和执行顺序。[配置和决策应答](../test/integration/advanced.cjs) · [模型传输断言](../test/integration/candidates.cjs)

| 当前请求 | 目标类别 | 简单概率 | 上一阶段能力分 | 问题延续概率 | 观察到的执行候选 |
|---|---|---:|---:|---:|---|
| 整理表格 | 写作 | 0.90 | — | — | `r`，按质量优先 |
| 继续修复停用账号问题 | 写作 | 0.95 | 0.20 | 0.95 | `p`，历史低分保护生效 |
| 开始独立的列名任务 | 写作 | 0.92 | 0.20 | 0.10 | `r`，保护解除 |
| 审阅材料 | 审阅 | 0.90 | 0.20 | 0.95 | `p`，审阅分支的唯一组 |
| 更新另一份清单 | 写作 | 0.75 | — | — | `p`，低于当前计划阈值 |

首轮决策请求无前驱，后四轮均包含已完成的前一实际阶段。每次决策调用的工具数为零，调用内容只有投影后的用户消息。随后关闭原 Host，从磁盘恢复同一会话，在新的 Host 上用 `commands.execute` 执行 `/router-replay 0.80 en` 和 `/router-replay 0.70 en`。回放期间执行模型和决策模型调用次数均为零。

| 命令阈值 | 纳入 | Regular | Primary | 保护 | 变更 | 排除 |
|---|---:|---:|---:|---:|---:|---|
| 0.80 | 4 | 2 | 2 | 1 | 0 | 1 条单组 |
| 0.70 | 4 | 3 | 1 | 1 | 1 | 1 条单组 |

## 免费、价格与扩展

| 场景 | 计划与输入 | 实测结果 |
|---|---|---|
| 免费优先 | `r.free=true`，`p` 为 Primary | 免费可用时仅调用 `r`。`r` 在输出前返回限流时调用 `r → p`。两轮决策模型调用数均为零 |
| 带质量下限的最低价 | 声明 `[p,r]`。`p` 的评分 90、报价 10；`r` 的评分 85、报价 1。以 `p` 为锚点 | 最大差距设 5 时 `r` 恰好入围并胜出；设 4 时 `r` 被排除，使用 `p`。每个场景只调用一个执行候选 |
| 回环 HTTP 扩展 | 临时端点以 HTTP POST 接收 `route`、`latest_user`、`visible_conversation`、`history_partial` 和 `preceding_stage` | 四轮各调用一次扩展。写作 Regular 首轮 `r` 限流后 `p` 成功；同组下一轮亲和复用使 `p` 成为首选。明确选择审阅 Regular 时仅调用 `r`；端点返回 503 时使用默认审阅 Primary，仅调用 `p` |

完整回放还覆盖 v0.1 的菜单、故障接力、工具续接、取消、手动回切与会话隔离。可控判断验证的是给定决策结果下的路由和回放行为。真实模型对业务任务的分组准确率、交付通过率和计费仍需使用已标注任务及实际连接测量。[基础验收与测评协议](acceptance.md)
