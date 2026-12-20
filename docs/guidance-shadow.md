# 离线 guidance shadow A/B

本记录和 [`scripts/guidance-shadow.cjs`](../scripts/guidance-shadow.cjs) 只读取本地 AA 快照，建立离线对照；不调用 `decide()`，不改 `router/decision.cjs`、`benchmark-guidance.cjs` 或 `benchmark-ranking.cjs` 的生产路径，也不写入快照。

## 重现

默认快照是被 `.gitignore` 忽略的 `router/data/aa-router-snapshot-2026-12-19.json`：

```powershell
node scripts/guidance-shadow.cjs
# 需要机器可读的完整 91 组合和覆盖表时：
node scripts/guidance-shadow.cjs --json > guidance-shadow.json
```

脚本按 UTF-8 `Buffer.byteLength(JSON.stringify(...))` 计数。`bodyBytes` 是固定无历史 decision projection fixture（最新用户文本为 `Compare the requested work and verify the result.`），用于让 A/B 使用同一 envelope；不是对真实历史的延迟承诺。

## A/B 定义

- **A / full guidance**：当前 `benchmarkGuidance(plan, catalog)`，15 个 `task_profile_domains`、完整 domain-to-benchmark refs 和 snapshot references。
- **B / conservative domain-only shortlist**：按离线 `requestDomain` 结果只保留该领域与 `general`，并只保留这两个领域的 `task_examples`、benchmark refs 和 benchmark metadata；`task_profile_domains` 也只广告这两个 ID。生产的 `normalizeTaskProfile` 和 `reduceModel` 验证契约没有改变，脚本直接复现“先 normalize，再要求每个 benchmarkMinimum 属于 guidance.domains[domain]”的检查。
- 合法率 corpus 固定为 14 个单领域 profile 加 `C(14,2)=91` 个二领域 profile。每个 profile 都带 A 能看到的全部 `benchmarkMinimums`，因此 B 的拒绝表示 shortlist 会触发 `decision_invalid_output` 风险，而不是把 profile 静默改写成单领域。

## 结果（snapshot 2026-12-19）

快照 SHA-256 为 `f59f95a28ece6012bd94dba326e8c4695c77b7d8d00567ae0e7c5a52e5881ded`。

| 变体 | guidance JSON | projection body | domain 数 | benchmark 数 |
| --- | ---: | ---: | ---: | ---: |
| A full | 7,697 B | 8,155 B | 15 | 26 |
| B coding + general（代表性） | 1,311 B | 1,605 B | 2 | 4 |

coding + general 相对 A 的 guidance/body 分别下降 **82.97% / 80.32%**。按每个领域单独构造 B 时，guidance 为 **1,104–1,631 B**，projection body 为 **1,399–1,931 B**。

### Profile 合法率

| 变体 | 单领域 | 二领域 | 总计 | 接受率 |
| --- | ---: | ---: | ---: | ---: |
| A full | 14/14 | 91/91 | 105/105 | **100.0%** |
| B 动态 requestDomain + general | 14/14 | 0/91 | 14/105 | **13.3%** |
| B 固定 coding + general | 1/14 | 0/91 | 1/105 | **1.0%** |

这里的 13.3% 是可复现的 contract probe 结果（不是模型质量估计）；只有单领域 profile 能在 B 的 allowlist 中完整通过，二领域 profile 会因第二个领域未广告而被拒绝。

### 二领域与图片/PDF 碰撞

- 14 个专业领域两两组合共 **91** 个；`requestDomain` 的 first-match 结果把 **91/91（100%）** 压成一个领域。离线 probe 的分配计数按 DOMAINS 顺序为：`medical_records=13`、`professional_pdf=12`、`vision=11`、`medical=10`、`legal=9`、`automation=8`、`operations=7`、`science=6`、`math=5`、`coding=4`、`professional=3`、`long_document=2`、`instruction=1`、`knowledge=0`。
- 文本 `Please inspect the attached image in the PDF screenshot.` 且 `hasImage=true` 仍得到 `professional_pdf`；纯 `Please inspect this image.` 得到 `vision`。因此 PDF + 图片是可复现的 first-match 碰撞，不能把 B 当成跨域 profile 的等价替代。

### Snapshot 覆盖

快照包含 **1,145 models / 11,794 benchmark entries**。A 引用的 26 个 benchmark IDs 中，model coverage（entries 在本快照中与 model 数相同）为：

| benchmark | models | benchmark | models |
| --- | ---: | --- | ---: |
| mlcr-aa | 0 | healthbench | 52 |
| gdp-pdf | 0 | aa-lcr-v1.1 | 866 |
| mmmu-pro | 452 | mka | 49 |
| harvey-lab-aa-v1.1 | 0 | apex-agents-aa | 60 |
| automationbench-aa | 0 | enterpriseops-gym-aa | 0 |
| terminal-bench-4.1 | 482 | itbench-aa | 74 |
| gpqa-diamond | 875 | critpt | 871 |
| aime-2025 | 382 | math-500 | 0 |
| frontiercode-aa-2.0 | 292 | livecodebench | 464 |
| aa-analystagent | 103 | aa-briefcase-v1.1 | 0 |
| gdpval-aa-v2.1 | 486 | ifbench | 653 |
| aa-omniscience-v1.1 | 316 | mmlu-pro | 0 |
| intelligence-index-v5.0.2 | 0 | intelligence-index-v5.1 | 193 |

按领域聚合的 `modelsWithAny / modelsWithAll` 为：medical_records `52/0`、professional_pdf `866/0`、vision `478/23`、medical `52/52`、legal `60/0`、automation `0/0`、operations `494/62`、science `990/756`、math `382/0`、coding `752/4`、professional `497/0`、long_document `866/0`、instruction `653/653`、knowledge `316/0`、general `0/0`。

## 结论与门槛

B 的 payload 节省是离线可见的，但在保留当前验证 contract 的前提下，二领域 profile 合法率从 100% 降到 0%，总 probe 仅 13.3%，且 first-match 会产生 91/91 跨域碰撞和 PDF/图片碰撞。该结果不满足既定 `>=99%` profile 合法率和跨域等价门槛；shortlist 只能继续 shadow/fallback 记录，不能进入 production decision path。