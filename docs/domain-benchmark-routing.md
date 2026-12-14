# 按任务难度和领域自动选模

选中「自动 / Auto」且活动方案使用 `domain_balanced` 时，路由器以任务所需能力筛选模型，再按 Artificial Analysis 的每任务耗时和供应商价格排序。

## 在 DSH 中设置

1. 打开 **设置 → 自动模型选择**，选择 **智能选模（能力、耗时、价格）**，从供应商目录添加候选模型和判断模型。可展开 **主力回退顺序** 核对超时后的候选列表。两组顺序相同时，向统一列表添加模型会同步加入主力组；两组不同时保留原主力组。需要调整回退顺序时，切换至 **分组选模** 编辑分组，再切回 **智能选模** 发布。
2. 添加候选时可选择「自动选择思考程度」，也可指定固定档位。智能选模会分别比较供应商支持且能唯一匹配快照分数的档位，并将选中的档位传给实际请求。指定固定档位、快照变体 ID 或手填评测的候选沿用其已配置的档位或供应商默认档位。
3. 展开 **评测快照 · 导入与状态**，导入授权的 Artificial Analysis 快照。展开 **高级校准与覆盖** 可查看候选匹配，手动填写榜单数据、覆盖价格或校准门槛。核对榜单版次、子集、模型版本、推理档位和统计口径，耗时换算为秒。[Artificial Analysis 评测目录](https://artificialanalysis.ai/evaluations)
4. 发布后在会话选择「自动 / Auto」。从会话顶部的 **路由记录** 打开 **路由详情**，查看领域难度、门槛、候选推理档位、任务耗时和价格来源。

判断模型会收到当前请求和用于判断的少量近期可见对话。新用户轮次最多调用一次判断模型，已验证的同轮工具续接沿用本轮判断。判断调用有单独的用量和耗时。可在 **选模策略 → 判断超时（秒）** 中设置 0.001 到 60 秒，留空使用默认的 5 秒。发布方案后，新请求使用该时限。

## 能力门槛

判断模型为最多六个领域给出难度、权重和必需标记。难度分为常规 `routine`、进阶 `standard` 和高难 `hard`。模型同时按榜单给出最低原始分 `benchmarkMinimums`，例如 `[{"id":"aa-lcr-v1.1","score":70},{"id":"gdp-pdf","score":28}]`。这两个数值用于演示，实际门槛由任务决定。旧格式的 0–100 `requiredCapability` 仍可用于原有榜单。

提示词提供每项评测测量的能力、评分单位，以及同版快照已测记录的样本数、最小值、P10、P50、P90 和最高值。缺测保持未知。同一请求的提示词和筛选使用同一份快照。分位是历史分布参考，任务成功率与可验收的门槛需要通过代表性任务验证。GDP.pdf 使用全部标准同时通过的比例，AA‑LCR 使用长文档问答通过率，AA‑Omniscience 使用有符号净分，Elo 榜单使用各自的相对评级。[Artificial Analysis 评分方法](https://artificialanalysis.ai/methodology/intelligence-benchmarking)

榜单配置中的 `benchmarkThresholds` 可按难度覆盖模型门槛，`qualityFloors` 可再提高下限。路由记录展示模型建议的原始分和实际使用的榜单门槛及其来源。只使用本地规则时，有显式配置就执行配置的门槛，其余情况按可比的评测数据排序。

必需领域分别过线。路由器同时比较候选成绩和门槛的多领域加权余量。设 `q[d]` 和 `t[d]` 为按同一榜单标尺换算后的候选分数和门槛，领域权重归一化为 `w[d]`。多领域余量至少为零方可通过。

```text
Σ w[d] × (ln(1 + q[d]) − ln(1 + t[d])) ≥ 0
```

百分制榜单和 AA 通用综合指数使用固定的 0–100 路由参考标尺。AA‑Omniscience 的原始分门槛使用 −100 至 100 的固定标尺。Elo 榜单可以直接使用原始分门槛，默认用同次候选成绩及门槛的范围计算多领域加权余量。需要独立于候选池的加权标尺时，可为该榜单配置 `benchmarkScales`。所有正权重领域都需要可比证据。[公式研究与参考文献](research/multidomain-routing-formula.md)

## 领域与榜单 ID

每个领域在同一次比较中使用同一版本的榜单，同等覆盖时按表中顺序选用。判断模型为适用榜单分别给出门槛后，路由从有门槛的榜单中按覆盖选用。发布方案显式配置的榜单门槛优先。综合指数可用于通用领域，以及在所有达标候选都有同版数据时提供耗时参考。

| 领域 | 榜单 ID |
|---|---|
| 病历审核 `medical_records` | `mlcr-aa`、`healthbench` |
| 专业 PDF `professional_pdf` | `gdp-pdf`、`aa-lcr-v1.1` |
| 视觉 `vision` | `mmmu-pro`、`mka` |
| 医疗对话 `medical` | `healthbench` |
| 法律 `legal` | `harvey-lab-aa-v1.1`、`apex-agents-aa` |
| 企业自动化与客服 `automation` | `automationbench-aa`、`enterpriseops-gym-aa` |
| 终端运维 `operations` | `terminal-bench-4.1`、`itbench-aa` |
| 科学问答 `science` | `gpqa-diamond`、`critpt`（原版） |
| 数学 `math` | `aime-2025`、`math-500` |
| 编程 `coding` | `frontiercode-aa-2.0`、`livecodebench` |
| 专业分析与交付 `professional` | `aa-analystagent`、`aa-briefcase-v1.1`、`gdpval-aa-v2.1` |
| 长文档 `long_document` | `aa-lcr-v1.1`、`gdp-pdf`（需 GDP.pdf 原始分门槛） |
| 指令遵循 `instruction` | `ifbench` |
| 知识问答 `knowledge` | `aa-omniscience-v1.1`、`mmlu-pro` |
| 通用 `general` | `intelligence-index-v5.0.2` |

## 评测证据不足时的主力回退

智能选模和自定义分支中，有效的模型判断若无法筛出任何证据完整的候选，且未配置显式 `qualityFloors` 或 `benchmarkThresholds`，会按当前分支发布的主力组顺序回退。仅保留因缺测而未能评估的主力候选，包括同时出现在常规组的同一候选；不会改用其他分支或任意常规模型。已知必需领域低于门槛的候选仍被排除，模态、工具、上下文、硬预算和可用性检查照常生效。

路由详情显示 `benchmark_primary_fallback`（评测证据不足，按发布顺序回退主力组），不显示能力达标或虚构综合分。快照尚未覆盖某个领域、推理变体缺少成绩、或榜单缺少固定标尺，都可能导致证据不足。显式门槛保持严格模式，缺测不会绕过它们；固定模型和免费优先模式不采用此回退。

## 任务耗时与模型价格

先按模态、上下文、硬预算和供应商可用性检查候选。有效的模型判断可以比较同一任务分支内常规组和主力组的候选。历史低分保护限制到主力组。判断超时或结果无效时，使用可用的主力组和已发布顺序并记录回退。未配置判断模型时使用本地规则识别一个领域。固定与免费优先方案沿用各自的候选组。完成资格检查和排序后，路由器把首选具体 route 写入 DSH 的会话 model selection，由原生 AgentLoop 执行该 step；运行错误由 DSH 记录，当前插件不在同一步切换到下一个候选。

对达标候选，路由器优先选择权重较高且有完整耗时覆盖的专项榜单。每次比较采用同一榜单和计时方法。没有专项数据时可采用同版综合指数作为耗时参考。秒数相同才比较价格，其次比较能力分和发布顺序。缺少共同计时或价格数据时略过对应指标。评测耗时是对应榜单工作负载的估算或测量。`turnsPerTask` 用于解释迭代和工具开销，任务耗时已按整个榜单任务统计。[任务耗时与成本口径](research/artificial-analysis-task-metrics.md)

| `timingMetric` | 对应数据 |
|---|---|
| `aa-benchmark-estimated` | 专项每任务耗时估计。AA‑Briefcase v1.1 还计入评测记录中的工具执行时间。 |
| `aa-benchmark-wall-clock` | 同一专项榜单和任务范围的实测墙钟秒数。 |
| `aa-index-estimated` | 综合指数的任务推理耗时估计。同一次比较只使用一个版本 ID，例如 `intelligence-index-v5.0` 或 `intelligence-index-v5.0.2`。 |

价格使用统一的微货币单位。`1500000` 表示每百万 token 收费 `1.50`。自定义 `inputPriceMicrosPerMillion` 和 `outputPriceMicrosPerMillion` 分别覆盖候选的默认输入和输出费率。内置 DeepSeek 官方 API 估算采用美元的高峰期、缓存未命中输入价格。覆盖 `deepseek-official/deepseek-flash`（输入 `0.30`，输出 `1.20`）和 `deepseek-official/deepseek-v4-pro`（输入 `1.32`，输出 `3.96`）。供应商自定义端点和订阅计费使用实际费率。若计划采用内置费率和 AA 的美元费用，请统一为美元。未知价格留空，`0` 表示确定免费。[DeepSeek 官方价格，核对于 2026-12-08](https://api-docs.deepseek.com/quick_start/pricing/)

价格比较依次选择全组可用的同一口径。先尝试用评测的每任务输入和输出 token 数乘以有效费率，然后比请求报价、按 1,000 输入加 1,000 输出 token 的参考费率估算，最后比同一 AA 榜单的平均任务费用。固定请求报价用于请求口径，内置费率和 AA 参考费用只参与排序。硬预算依然使用请求报价或由已配置费率得到的请求上界。

旧 `domain_balanced` 方案中的 `weights` 和 `qualityTolerance` 在升级后可读取，重新发布时会自动移除。其他排序策略及手动选模照常使用。

## 导入 Artificial Analysis 快照

在 **设置 → 自动模型选择 → 评测快照 · 导入与状态** 中选择快照 JSON 并导入。文件须为 `schemaVersion: 1`，大小不超过 32 MiB，并包含至少一个有效的模型配置。插件校验后将快照保存在 DSH 本地存储；重新启动后继续使用。导入失败保留上一个快照和当前路由方案。一次路由已冻结的候选顺序不受后续导入影响。旧版直接读取 URL 或本地路径的配置不再生效，升级后请在设置中重新选择文件；原有路由方案可以继续使用。

快照可从自己的私有仓库下载到本机，然后在设置里选择文件。更新数据时重新下载并导入；插件不会从仓库或 URL 直接获取快照。设置预览和自动路由按模型 ID、实际推理档位和可选的 `aaModelId` 匹配，并复用匹配结果。AA 的模型信息和价格是评测参考，不代表供应商账户一定可执行或采用相同价格。手工填写的同榜单记录和价格优先。

### 从已有数据生成快照

已有 `current.json`、`snapshots/<日期>/manifest.json`、`models.json` 和 `model-benchmark-facts.jsonl` 时，可在项目根目录用 Node.js 22 或更新版本转换：

```powershell
node scripts/convert-aa-store.mjs `
  --store ./aa-data-store `
  --output ./aa-router-snapshot.json
```

转换器针对 `2026-12-09` 归档及其榜单版本设计，会校验版本指针和文件摘要，并保留模型变体与已知推理档位；它不覆盖源文件或已有输出。未来快照需要先核对榜单版次及字段口径，再更新转换规则。若供应商模型 ID 无法唯一匹配，可在候选设置中填写快照内的 `id`，或为转换器指定 `--aliases <文件>`。别名文件以 AA UUID 为键，例如 `{"<AA UUID>": {"modelIds": ["<DSH 模型 ID>"], "effort": "high"}}`。

已有授权的 Data API 响应也可用 `scripts/sync-artificial-analysis.mjs --input <文件> --output <新文件>` 转换；多页时分别提供 `--input`。可用 `--measurements <文件>` 合并专项耗时、轮次和费用。生成后在设置中选择该文件。缺测项留空，专项耗时不会用输出 token 速度代替。

## 配置示例

以下数字用于演示。方案使用已有的判断模型配置和固定的榜单评分范围。

```json
{
  "strategy": "domain_balanced",
  "benchmarkThresholds": [{ "id": "frontiercode-aa-2.0", "routine": 30, "standard": 40, "hard": 47 }],
  "benchmarkScales": [{ "id": "intelligence-index-v5.0.2", "minScore": 0, "maxScore": 80 }]
}
```

候选条目可同时保留供应商公布价格和实际使用的覆盖值。输入和输出 token 测量需成对录入。

```json
{
  "id": "example-model",
  "provider": "your-provider",
  "model": "your-exact-model",
  "benchmarks": [
    {
      "id": "frontiercode-aa-2.0",
      "score": 76.2,
      "taskSeconds": 120,
      "timingMetric": "aa-benchmark-estimated",
      "inputTokensPerTask": 12500,
      "outputTokensPerTask": 8800,
      "turnsPerTask": 35.5,
      "taskCostMicros": 25000
    },
    { "id": "aime-2025", "score": 88.7 },
    { "id": "intelligence-index-v5.0.2", "score": 61, "taskSeconds": 45, "timingMetric": "aa-index-estimated" }
  ],
  "defaultInputPriceMicrosPerMillion": 500000,
  "defaultOutputPriceMicrosPerMillion": 1500000,
  "outputPriceMicrosPerMillion": 1200000
}
```
