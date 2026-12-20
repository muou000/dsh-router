# dsh-router 首轮优化记录

## 范围

本轮以 `0.3.15`（基线提交 `c9666e7`）为对象，先完成 DSH 当前 Desktop profile 的本地目录安装，再选择决策上下文性能和原生路由记录可靠性作为首个改进方向。

## 数据与基线

- AA 输入：`router/data/aa-router-snapshot-2026-12-19.json`，本地忽略文件，1,470,527 字节，SHA-256 `f59f95a28ece6012bd94dba326e8c4695c77b7d8d00567ae0e7c5a52e5881ded`；校验得到 1,145 个模型、32 个榜单、11,794 条评测记录。该文件与用户给出的 `muou000/dsh-router-aa-private-data` Release 资产同 SHA；快照仍不进入 Git 或 npm 包。
- 单元基线：`npm test` 为 140 通过、1 跳过、0 失败（优化后新增边界与原生收据回归，当前为 143 测试、142 通过、1 跳过、0 失败）。
- 性能口径：17 轮用户/助手/工具历史，3000 或 10000 次重复 `projectDecision`，输出负载 10,529 字节；同一环境用 `git show HEAD:router/decision-context.cjs` 运行未优化代码作对照。

## 本轮改动

1. `router/decision-context.cjs`：把每轮完整 `JSON.stringify(body)` 和历史数组头插改为增量 UTF-8 字节计数，并用索引回溯替代历史切片；仍精确保留 64 KiB 输入上限、16 轮可见历史和 `history_partial` 语义。
2. `router/decision.cjs`：明确分支判断必须复制 route 中真实的 `default_category` 值，不能输出字面量哨兵（除非它本身就是已发布分支 ID）。
3. `router/native-selection.cjs`：兼容 DSH 0.3.0-rc.4 在 `session/event` 中提交助手消息而不发旧 `assistant-stream` outcome 的情况；无工具调用的已提交助手消息会在 `turn/end` 完成边界更新为 `success`，晚到 abort 仍可覆盖临时状态。
4. 测试：增加 16 轮历史上限、提示词语义和 session-event 成功收据回归；集成验收展开嵌套路由详情后再读取技术字段。

## 量化结果

| 版本 | 10000 次中位耗时 | 单次 | 输出字节 |
| --- | ---: | ---: | ---: |
| 未优化（HEAD） | 650.2403 ms | 65.0240 µs | 10,529 |
| 当前优化 | 192.3988 ms | 19.2399 µs | 10,529 |

在同一合成历史和同一 Node 进程口径下，决策上下文 CPU 时间下降约 **70.4%**，输出字节不变。额外的 5 个定例与 2,000 个随机 Unicode/tool/image/oversize/delegated/history 对照案例与 HEAD 结果无差异（mismatch=0）。

## 安装与验证

- 已移除原 npm 安装并通过 DSH plugin manager 安装 `D:\code\dsh-router`；结果 `application=applied`，当前 bundle source 为 `link:D:\code\dsh-router`，`enabled=true`，`overrides=[agent-team,agent-default-model]`。
- `npm test` 全绿（142 pass / 1 skip）。
- `ROUTER_TEST_SUITES=main` 已确认三个基础场景和复杂路由场景可以运行；当前仓库集成脚本仍包含旧的跨候选接力断言，后续在限流场景会按当前单候选 native AgentLoop 语义失败，不能把它当成首轮代码回归。历史收据状态已从 `selected` 修复为 `成功`，但 `void recordSafely` 与 Host/UI 读取之间仍存在偶发持久化竞态，下一轮应考虑等待收据写入完成。
- `ROUTER_TEST_SUITES=settings` 仍直接对 Auto 调用 `ctx.llm.stream`；当前 native AgentLoop 明确拒绝该路径并返回 `INVALID_REQUEST`。这是 12 月 14 日 native 路径引入后未迁移的旧验收夹具，不是本轮决策上下文或提示词改动造成的。

## 下一轮候选

1. 让 native route completion 等待路由收据落盘，再修复主集成夹具的持久化竞态。
2. 把 settings 验收迁移到真实 AgentLoop/native preflight，而不是直接调用 Auto adapter。
3. 在不降低跨域正确性的前提下，实验 domain-balanced benchmark guidance 的安全 shortlist，并用同一组分类回放对比输入 token、延迟和 profile 合法率。
4. 继续检查模型权重、决策提示词和路由历史 UI 的可量化改进；验证有效后再决定版本号、GitHub/npm 发布。
