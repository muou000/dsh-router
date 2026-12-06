# 候选资格、排序和失败接力（#13）

**给原型的结论**：先用两个已配置候选、一条固定顺序和受控失败验证「第一个候选为何被选中，第二个何时才会被调用」。选择时保留计划版本、组、资格与候选顺序；执行时另记实际尝试。这样可以区分“无合格候选”（零次调用）和“合格但尝试耗尽”。HiRoute 的请求入口也先规划一次、检查空账本，再按冻结顺序绑定执行目标。[请求入口](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime.rs#L1088-L1138) · [授权与绑定检查](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime.rs#L1174-L1257)

## 依据与适用范围

本次核对的 HiRoute 工作树位于 `.research/HiRoute`，`git rev-parse HEAD` 为 `75bd5a707f0ea9a2f55f43c43978cdee54e67e1e`，远端为 `higress-group/HiRoute`。以下 HiRoute 行链接均固定到该提交。DSH 目录字段据安装版 `0.2.2-rc.5` 的公开类型与投影代码核对。实测部分运行本仓库合成回放，尚无 DSH 接入或 HiRoute 二进制运行证据。[上游提交](https://github.com/higress-group/HiRoute/commit/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e) · [本项目设计](../auto-model-selection-design.md) · [议题 #13](https://github.com/muou000/dsh-router/issues/13)

## 上游的选择与执行顺序

1. **发布与分组**。草稿在发布后生效。固定顺序与免费优先无需分类模型。难度路由按判断选组，自定义分支先限定类别。Regular 只追加同分支允许的 Primary；直接选 Primary 时不会反向进入 Regular；免费组耗尽后停止或进入显式 Primary。上游已有从同一模型的订阅与按量两个来源中选择的使用示例。[四种模式及来源](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md#L41-L65) · [选择组的代码](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs#L762-L895)
2. **逐候选取首个排除原因**。先验协议路径与请求能力，再查请求特定投影（例如工具接口）、推理档位、上下文投影、静态启用与成本策略。`BudgetedPaid` 的付费候选需要足够的预算上限与报价，缺失报价和超出上限都映射为 `PaidBudgetQuoteUnavailable`。上下文字节估算只是记录的上界：没有精确输出上限或估算器可返回空投影，不能仅因估计过大排除；在付费预算路径，缺失投影会阻止报价。上游的暂时冷却还要在执行时处理。[资格入口](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/eligibility.rs#L19-L47) · [成本策略](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/eligibility.rs#L165-L201) · [上下文估算](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/profiles/context.rs#L80-L113) · [冷却与 Retry-After](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection.rs#L99-L137)
3. **组内排序**。`Manual` 保持声明顺序。`QualityFirst` 排除未知评分，先比较评分降序，随后已知有效成本优先、成本升序。`CheapestWithRatingGuard` 需要具有精确推理档位和评分的质量锚点，排除低于锚点评分减允许差距的候选，随后先比成本、再比评分。两种打分策略并列时依次比缓存亲和惩罚、成本类别、计算范围顺序、声明顺序、稳定绑定 ID。未知价格不是零价。同组复用历史成功模型的 `context_hold` 还有独立资格校验，可在最终冻结前改变首位。[锚点](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs#L255-L269) · [评分过滤](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/ranking.rs#L30-L93) · [完整比较器](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/ranking.rs#L165-L247) · [同组复用条件](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs#L272-L341)
4. **冻结与授权**。已冻结的 `candidate_id` 再出现在后续组会记为 `DuplicateCandidate`。每个入选项带有 `ordinal`、`group_id`、`stable_binding_id`、`profile_digest` 等。入选、被排除、空账本与 `Ready` 均可区分。准备执行时再次核对绑定及 profile 摘要，再解析获准的凭据引用；凭据轮换是同一候选内部的尝试。[生成账本](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planner.rs#L79-L219) · [按已授权绑定选取凭据](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime.rs#L1214-L1278)
5. **接力与终止**。在剩余尝试次数和截止时间内，已标记可重试的凭据/配额错误先换当前候选的下一凭据，再换候选；其他可重试请求错误直接推进候选。不可重试错误通常终止，上游还允许已授权且与冻结第二项匹配的特定 `switch_fallback`，以及专门的推理历史清理。开始向下游交付后，同一响应不拼接另一模型的输出。失败尝试也不记作该模型质量零分。[游标与预算](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection.rs#L59-L96) · [错误决策](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection.rs#L140-L199) · [特例约束及凭据推进](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/runtime/driver/selection.rs#L388-L440) · [响应与质量语义](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/apps/website/content/guides/model-routing.en.md#L229-L233)

## DSH 能提供哪些事实

| 输入 | 来源与限制 | #15 可采用的处理 |
| --- | --- | --- |
| `provider`、`model`、可选 reasoning 档位 | 会话目录返回 provider 组、模型 ID、reasoning、展示字段和 provider 级失败。`routableProviders` 表示至少发现一个模型。 | 仅考虑已配置且目录仍公布的精确 route。发现失败独立记录。不要把能列出模型当作本次调用必定成功。 |
| 模态、上下文容量 | Host 的 `LlmModelInfo.inputModalities` 和 `LlmResolvedModelInfo.context` 可缺失。浏览器目录只投影显示与选模字段。 | 从精确 route 的 Host 元数据解析；缺失的请求必需能力保持 unknown。硬性排除超上下文需要可信的 token 数；粗略估算单列。 |
| 工具和协议能力 | `GenerateOptions.tools` 描述本次实际请求的工具。`toolUpdate` 描述跨轮工具声明机制；这些字段不足以证明某条 route 能表达指定工具协议。 | 用 adapter 文档/验证结果或受控夹具补充能力并记录来源。要求能力但没有证据时排除；不要根据模型名字推测。 |
| 来源、稳定绑定及凭据引用 | 浏览器目录不含计费来源、候选稳定身份或凭据列表。即使 model 字符串相同，独立连接也可能不同。 | 在计划中显式绑定来源到可区分的 Host route。若 DSH 无法分开寻址两个来源，则不能声称能分别执行。样例的 `s1/s2` 仅为假引用；实际凭据继续由 Host 管理。 |
| 质量评分、价格、预算报价 | 上述 DSH 目录类型未定义这些字段。质量评分和本次报价在 HiRoute 中也是不同事实。 | 缺评分可用手工顺序；质量排序中排除并留原因。无成本记录保持未知；付费硬预算需要请求级报价及明确上限。无预算约束与“要求预算但无法报价”分别记录。 |

DSH 证据来自已安装的 `@deepseek-ai/dsh-api-session-controller`、`@deepseek-ai/dsh-llm` 两包源码和同版本包文件。目录检查只确认所列类型与菜单投影，未对配置中的 provider 发起调用。[目录投影 `catalog.ts` L20–72](https://unpkg.com/@deepseek-ai/dsh-api-session-controller@0.2.2-rc.5/src/catalog.ts) · [目录类型 `types.ts` L90–141](https://unpkg.com/@deepseek-ai/dsh-api-session-controller@0.2.2-rc.5/src/types.ts) · [Host 类型 `types.ts` L336–391、453–465、564–585](https://unpkg.com/@deepseek-ai/dsh-llm@0.2.2-rc.5/src/types.ts) · [HiRoute 候选字段](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/types.rs#L291-L316)

## 可重放样例与实际结果

从 `dsh-router` 根目录运行，无第三方依赖、网络请求或真实密钥。脚本逐案从配置计算顺序，消费预先编排的成功/失败事件，与 JSON 中独立写出的预期账本、首个排除原因、调用轨迹和终态比较。不一致即以非零退出码结束。

```sh
python -B examples/routing/replay.py
```

`routing-lab` 第 1 版是一份供研究使用的固定计划快照。其 `snapshot`、`candidates`、`groups`、`paths` 四个成员按 JSON 键排序、紧凑分隔并以 UTF-8 编码后，SHA-256 为 `b818cc741099fb687fa490b5748bb9427034dc6647f8620cb038edf1b0f98e5e`。这是实验基线的摘要，HiRoute 另有自己的规范化与签封规则。`groups` 定义候选声明顺序，`paths` 表示已经确定的组序列，`cases[].facts` 表示该次请求的补充事实。`sub` 与 `api` 都提供虚构模型 `example-mini`，分别通过订阅或按量 provider 和独立 binding 寻址。`pro` 提供 `example-large`。`paid_ceiling`、`quote`、`cost` 是同币种的虚构整数微单位，`quote` 是本次请求的成本上界，`cost` 是排序用的有效成本。[计划、样例和预期](../../examples/routing/candidates.json) · [回放程序](../../examples/routing/replay.py)

实测环境为 Windows、Python 3.14.7；**13/13 通过**。另起两个 Python 进程重复回放，逐行比较输出一致。下表的 `候选/引用` 是实际消费的合成调用。空账本没有发生调用。

| 场景 | 冻结顺序 | 首个排除原因或模拟输入 | 实际调用 → 终态 |
| --- | --- | --- | --- |
| `single` | sub | 单候选，无评分也可用手工顺序 | sub/s1 → success |
| `two-sources` | sub, api | 同模型两来源，传输错误 | sub/s1, api/a1 → success |
| `needs-tools` | api | sub 缺工具能力 | api/a1 → success |
| `tied-rank` | pro, api | sub 缺评分；pro、api 其余排序键相同时声明顺序优先 | pro/p1 → success |
| `all-excluded` | 空 | sub 缺工具能力，api 的报价 7 超过上限 6 | 无 → no_eligible_candidates |
| `regular-to-primary` | sub, pro | Regular 首次传输错误 | sub/s1, pro/p1 → success |
| `primary-exhausted` | pro | 直接 Primary，首选失败 | pro/p1 → exhausted |
| `credential-relay` | sub, pro | 两个引用依次配额错误 | sub/s1, sub/s2, pro/p1 → success |
| `stream-already-visible` | sub, pro | sub 已交付内容后失败 | sub/s1 → interrupted_after_output，pro 调用 0 次 |
| `permanent-error` | sub, api | 输入错误，未授权特殊切换 | sub/s1 → terminal_failure |
| `unknown-facts` | 空 | sub 工具能力未知，api 报价未知 | 无 → no_eligible_candidates |
| `unknown-unit-cost` | api, pro | sub 缺评分，pro 与 api 同分但成本未知 | api/a1 → success |
| `context-limit` | pro | 明确总需求 16000 tokens 超过 sub 的 8000 | pro/p1 → success |

**移植边界**。本回放实现手工顺序、有限的质量排序、首个排除原因与错误游标。上下文用夹具给定的确定 token 总需求；来源、评分、价格、预算、工具能力都由夹具声明；错误名和计划 JSON 是本地示例格式。它不执行 HiRoute 原生 Rust 规划器，也未覆盖已授权的特殊回退、超时/冷却、真实流式交付、质量锚点、缓存亲和与跨轮复用。可对照上游自带的 Regular/Primary 与去重断言。[上游分支测试](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/branch_tests.rs#L86-L129) · [重复候选测试](https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/branch_tests.rs#L225-L256)

## 给 #15 和 #16 的交接

#15 可以直接采用 `fixed` 路径的两候选，以 Host 可控响应验证回切手动、首个候选交付前/后失败、零合格候选，记录请求身份、计划版本、每次真实调用与最终状态。`regular` 和 `primary` 路径可作为未来分类结果的输入契约。#16 再根据原型确定分类、分支、免费资格和质量排序的首版范围；当前原型无需四种模式齐备。涉及真实付费报价、凭据轮换及流式提交点的行为，需要分别拿到 Host 的数据来源和调用证据。[原型 #15](https://github.com/muou000/dsh-router/issues/15) · [首版方案 #16](https://github.com/muou000/dsh-router/issues/16)
