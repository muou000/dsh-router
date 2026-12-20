# dsh-router 第五轮评估记录

## AA 数据更新审计

本轮只读审计用户授权的 `D:\code\data`：

- `main` 与 `origin/main` 同步且 clean，HEAD `5b2be594`；
- 最新 snapshot 仍为 `2026-12-19`，changelog latest 为 `2026-12-18`；
- 官方 Intelligence Index 仍为 `v5.1`；
- 当前 router snapshot gate：1145 models、11794 entries、1262/1262 aliases、100%、无 problems；
- 没有证据表明存在 2026-12-20/21 的新抓取，因此本轮没有 relabel 或手工修改快照。

下次确有新数据时，应完整运行 `tools/update.ps1`，不要使用 `-SkipCrawl` 把旧 archive 伪装成新日期。

## Guidance cache 可观测性评估

当前 identity cache 的预期行为是每个 plan/catalog pair 一次 miss，后续 hit；计划发布和 snapshot import 通过对象 identity 自动失效。新增运行时计数会引入额外分配、侧写调用活动和长期 API 契约，因此本轮没有加入生产 diagnostics channel。

若未来需要内部诊断，推荐默认关闭的 `diagnostics_channel`：只发布 `{ outcome: 'hit'|'miss', hasCatalog }`，不包含 plan/catalog/digest、model ID、用户文本或持久化记录；目标是 disabled overhead ≤5%。

## History UI 审查

只读审查 [router/client.js](../router/client.js) 的 History 组件：

- 当前有 cleanup guard，tab 切换不会把旧请求写入新视图；
- loading 使用 `role=status`，错误使用 `role=alert`，详情使用原生 `details/summary`；
- `running` 状态变化会触发重新读取，保持 freshness 但可能重复 remote read；
- 当前没有 `aria-busy` pending 状态、延迟读取验收、retry focus 或快速 tab 切换测试；
- 32 条收据、每条最多 576 个候选位置，未来应先测量 DOM 成本再决定分页；
- 可访问性低风险候选是给 history section 增加 pending/aria-busy 语义和更完整的 card heading context，但本轮没有贸然修改 UI。

## 第五轮结论

本轮没有发现需要立即修改 AA 数据、缓存观测或 History UI 的高置信低风险项。当前生产版本 `0.3.17` 继续保持稳定；下一轮可在有真实新 AA 抓取后更新数据，或先为 History UI 建立 aria-busy/延迟读取的验收基线，再决定是否实施。