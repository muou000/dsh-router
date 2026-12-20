# dsh-router 第二轮收敛记录

## 本轮目标

首轮已完成本地安装和决策上下文性能优化。本轮聚焦 native route 收据持久化/重复事件、Desktop 集成语义迁移，以及 domain-balanced benchmark guidance 的安全 shortlist 评估。

## 收据与轨迹可靠性

在 [router/native-selection.cjs](../router/native-selection.cjs) 中完成：

- 以 session event 的 `seq/type/turn/step/message/call` 身份做有限窗口去重；
- `finishRequest` 增加当前 request identity guard，先从 pending map 删除，再等待 `recordSafely`；
- commit、assistant stream、request-error、agent-error、model-selection、step/end 和 turn/end 写入路径统一等待持久化；
- tool-call 步骤在工具结果完整且 step 结束后收口，下一 step 创建独立 request ID；
- abort 和重复 assistant event 不再把已完成收据覆盖成错误状态。

新增测试覆盖工具续接、延迟 abort、重复 session event；focused native/history 测试 11/11 通过。完整 `npm test` 当前为 **146 tests / 145 pass / 1 skip / 0 fail**。

## Desktop 集成迁移

- [settings.cjs](../test/integration/settings.cjs) 不再直接调用 `ctx.llm.stream({ provider: 'dsh-router', model: 'auto' })`，改用 `sessionController.prompt` 和真实 native AgentLoop；
- [scenarios.cjs](../test/integration/scenarios.cjs) 与 [run.cjs](../test/integration/run.cjs) 删除旧的跨候选 relay 断言，改为验证 native 单候选、RATE_LIMIT/error 终态和冷恢复候选；
- [acceptance.md](acceptance.md) 已同步当前 native AgentLoop 契约。

实测（DSH 0.3.0-rc.4 / Electron 44.11.5）：

- `ROUTER_TEST_SUITES=settings`：exit 0，设置发布、非法/过期 revision、冷恢复和 reasoning route 均通过；
- `ROUTER_TEST_SUITES=main`：基础、复杂、限流、耗尽、输出后失败和工具续接均运行到工具断言；当前唯一阻塞是 `working_directory` fixture 返回 `tool/result.isError=true`，而旧断言要求 `ok=true`。这属于 fixture/环境能力差异，不是路由选择或收据持久化失败。

## Benchmark guidance shortlist 评估

使用 [aa-router-snapshot-2026-12-19.json](../router/data/aa-router-snapshot-2026-12-19.json) 做离线基线：

- 全量 guidance：空 catalog 5,916 B，当前快照 7,697 B；
- 完整 decision body：约 6,101/7,882 B（无历史），16 轮历史约 10,804/12,585 B，均低于 65,536 B；
- 低覆盖快照只含 `intelligence-index-v5.1`，多个领域榜单覆盖为 0；
- `requestDomain` 是 DOMAINS 顺序的 first-match，91/91 个二领域组合都会被压扁为单一领域；混合 PDF/图片还可能先命中 PDF 而不是 vision。

因此本轮没有把 shortlist 直接改进生产。离线 coding+general shadow 可把 body 降到约 1,004/1,496 B（约 81–83.5%），但若删掉其他 domain 的 benchmark refs，理论合法 profile 接受率可能降到 13.8%；下一轮只能采用 full fallback、shadow 记录和 >=99% profile 合法率门槛。

## 发布状态

本轮已通过 GitHub Actions 的 npm trusted publishing 发布 `@muou000/dsh-router@0.3.16`：

1. main 集成在第三轮已通过：工具 fixture 改为 rc.4 合法的 `pwsh` + `Get-Location`，冷恢复断言也按真实 `Failed`/`Cancelled` 语义修正；
2. shortlist 只完成离线评估，尚未证明质量等价，因此没有进入生产路由；
3. 本地 `npm whoami` 曾返回 401，但 GitHub Actions OIDC trusted publishing 成功，registry 下载校验也成功。

第三轮完成后，GitHub `main` 已推送到提交 `0340b13`，标签 `v0.3.16` 已推送；GitHub Actions verify/publish/check-registry 全部成功。
