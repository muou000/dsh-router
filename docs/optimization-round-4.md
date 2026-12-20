# dsh-router 第四轮优化记录

## 本轮范围

第四轮在已发布 `0.3.16` 基础上，检查用户授权的 AA 数据仓库、建立 guidance shortlist shadow，并实施一个不改变决策语义的缓存优化。

## AA 数据仓库审计

`D:\code\data` 当前 `main` 与 `origin/main` 同步、工作树干净，HEAD 为 `5b2be594`。当前快照和 Release 均通过 dsh-router gate：

- 1,145 models；11,794 benchmark entries；
- Intelligence Index `v5.1`；
- aliases 1,262 / resolved 1,262 / resolveRate 100%；
- `autoEffortMissing=0`；
- GitHub Release 资产 SHA-256 与本地快照语义一致。

本轮没有修改 AA 数据仓库。仓库当前快照的 coverage provenance 仍是 local site archive，而非 verified API export；下次正式更新应通过 `tools/update.ps1` 传播最新 `intelligence_index_version_source`，不手改历史快照。

## Guidance shadow 结论

新增离线脚本 [guidance-shadow.cjs](../scripts/guidance-shadow.cjs) 和 [guidance-shadow.md](guidance-shadow.md)。当前快照结果：

| 变体 | Guidance | Projection body | Profile 合法率 |
| --- | ---: | ---: | ---: |
| Full | 7,697 B | 8,155 B | 105/105 = 100% |
| 动态 domain-only | 约 1.1–1.6 KB | 约 1.4–1.9 KB | 14/105 = 13.3% |
| Coding + general | 1,311 B | 1,605 B | 1/105 = 1.0% |

91/91 个二领域组合都会被 `requestDomain` 的 first-match 压缩为单领域；PDF+图片会优先命中 `professional_pdf`，图片单独请求才命中 `vision`。因此 shortlist 只保留为 shadow，未进入生产决策路径。

## 新增生产优化：benchmark guidance identity cache

在 [benchmark-guidance.cjs](../router/benchmark-guidance.cjs) 中按 immutable plan + benchmark catalog identity 使用嵌套 `WeakMap` 缓存：

- plan 发布生成新对象时自动 miss；
- snapshot import 原子替换 catalog 对象时自动 miss；
- cached guidance 深冻结，避免调用方 mutation 污染；
- prompt 字段、wire bytes、候选排序、profile 合法性和路由结果保持不变。

独立 guidance-only microbench（100,000 次、同一 1,145-model catalog）：

| 实现 | 中位耗时 | 单次 |
| --- | ---: | ---: |
| 未缓存 HEAD | 481.5844 ms | 4.815844 µs |
| identity cache warm hit | 2.3239 ms | 0.023239 µs |

缓存命中下 guidance 生成 CPU 约下降 **99.5%**；完整 decision projection 仍占主要成本，因此端到端收益取决于同一 plan/catalog 的重复决策比例。缓存测试覆盖：cold/warm identity、catalog 替换失效、深冻结和 mutation 防护。

## 验证与发布

- `npm test`：147 tests / 146 pass / 1 skip / 0 fail；
- `ROUTER_TEST_SUITES=settings`：exit 0；
- `ROUTER_TEST_SUITES=main`：完整 PASS，包含 BASELINE、REOPEN、工具续接、取消和冷恢复；
- `npm pack --dry-run --ignore-scripts`：通过；
- 第四轮版本从 `0.3.16` bump 到 `0.3.17`，接下来通过 GitHub Actions trusted publishing 发布。

## 下一轮候选

1. 观察 0.3.17 实际用户/集成中的 guidance cache hit ratio；
2. 继续保持 shortlist shadow，只有 profile 合法率 >=99% 且 group/ledger 等价 >=99.5% 才考虑生产门控；
3. 等 AA snapshot 出现可靠 timing/taskCost coverage 后，再评估模型权重和 speed/cost ranking。