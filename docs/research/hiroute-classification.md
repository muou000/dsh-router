# HiRoute 如何决定本轮使用哪组模型

对应 dsh-router #14。研究固定在 HiRoute [`75bd5a707f0ea9a2f55f43c43978cdee54e67e1e`](https://github.com/higress-group/HiRoute/tree/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e)。对这个提交直接运行了 `ComplexityV1::decide` 的 11 个中文案例和官方 Jev 扩展的 15 个测试。本文用 **实测** 标明执行结果，用 **源码判读** 标明从调用链推导的行为。

## 分类发生在哪里

`fixed_model` 与 `free_first` 直接使用计划中的组。`smart_saving` 在一个范围内判断难度。`custom_branches` 先选一个已发布类别，再在其中选择 Regular 或 Primary。候选资格、排序和执行接力属于下游，即使组别相同，最终成功响应的候选也可能不同。[上游职责与路由模式][map] · [执行位置归属][position]

进入分类路径后，Gateway 先用本地规则计算可继承决定或备用判断。得到 `Inherited` 或策略为 `LocalRules` 就立即返回。其他情况按配置把原生决策问题或扩展请求发给决策服务，再由组策略消费结果。从远端取得成功响应时，即使本地命中了自定义复杂短语，也以远端结果为准。[实际调度顺序][dispatch] · [远端结果与本地回退][result]

### 原生决策模型的输入、输出与评估

| 所判断的问题 | 原生 C 协议的证据 | 输出怎样影响当前轮 |
| --- | --- | --- |
| 当前请求属于哪个类别、是否简单 | 当前 `latest_user`，已发布的类别条件、难度等级及可用问题。双组类别有难度题，可一次提供多个类别的问题，只消费选中类别的答案 | 类别须为发布 ID。对于难度题，从等级概率分布取 `simple` 概率。键集须完整，各值有限且在 0–1，概率和容差 `1e-6`，再归一化。有效类别中难度不可用时保留类别，双组用 Primary。[问题与解析][answers] · [概率校验][norm] |
| 上一段实际执行完成得怎样 | `assessment_stage` 是按上次实际执行及其冻结标准界定的区间。`prior_context` 用来理解任务。用户这次的话可以含对上轮的反馈 | 能力题取原始 `score`（0–2）除以 2，得到 0–1 的能力评分。缺失、字段无效或阶段不完整时不得当作低能力证据。目标之外的历史前缀被裁剪，仍可保留完整目标。[题目与证据分配][native] · [标准绑定][criteria] · [原始分数转换][score] |
| 上次问题是否影响本轮 | 在存在完整、单一归属的目标时，C 协议才会问历史适用性。测评区间被裁剪会撤下此题 | 读 `applicable` 概率，仅对已符合条件的低分触发器生效。`< 0.5` 解除本次保护，`>= 0.5` 保留。对本应评估的合格低分，适用性缺失或无效时保守保留。[问题准入][native] · [保护条件][protection] |

`System One` 线格式是 `model/state/questions`，按 `q0` 等绑定读取 `answers`。`OpenAI Decisions` 将同一份状态放入 `input[0].content[0].data.state`，将问题转换为带名称的数组，返回后校验重复名称和未知名称，再复用原生 reducer。旧发布版本保留冻结语义。C v4 的请求重放背景与实际捕获的待评阶段分开，模型看见助手说“做完了”不足以证明执行完整。[线格式][codec] · [输出转换][convert] · [冷历史与部分捕获用例][cold]

**三个阈值的具体边界（源码判读）。** 双组、默认策略下 `p(simple)=0.800` 取 Regular，`0.799` 取 Primary。低分门槛严格小于 `0.500`，恰好 `0.500` 不触发。应用低分必须同时满足完整评分和目标、同计划及修订、单一执行归属、选中与实际执行均属当前类别、冻结的执行策略一致。保护解除后回到本轮的基础选择，复杂任务仍是 Primary。先前实际使用 Primary 也可以触发原生保护。单组直接用 Regular。低分、缺少评分、网络失败在记录中含义不同。[阈值默认值][degree] · [能力默认值][floor] · [完整 reducer][protection] · [上游阈值测试][group-tests]

### HTTP 自定义扩展

Gateway 发五个顶层字段 `route`、`latest_user`、`visible_conversation`、`history_partial`、`preceding_stage`。`route` 给出组或 2–16 个类别及条件、默认类别。`preceding_stage` 为空或 `{from,category,group,complete}`，`from` 是保留历史中的起点。Gateway 本地检查计划和修订、实际类别与连接身份。扩展消费这些信息，自行直接返回组别。[请求与前一阶段准入][ext-in] · [公开协议][contract]

- `smart_saving` 响应省略 `category`。分支路由要求有效 `category`。双组使用 `group`，单组总是 Regular。有效类别而组值缺失或无效，保留类别并标为 `DecisionUnavailable`，双组使用 Primary。有效可选 `reason` 长度为 1–1024 字符。[扩展解码][ext-out] · [结果归因][result]
- 可选 `assessment` 为 `{score,partial}`。跨类别或无效评分单独丢弃；合法评分只供 Gateway 观察。扩展可以在**自己的**策略内用低分直接选 Primary。官方 Jev 实现只把上一段完整、同类别的 Regular 低分用于这种升级，其规则与原生 C 的适用性判断有所区别。[扩展组策略][ext-policy] · [Jev 决策][jev]
- 扩展协议要求 HTTP 200、严格 JSON、响应最多 64 KiB。调用失败、未知类别、未知或重复字段导致整个决定失败。`smart_saving` 使用已算出的本地结果，`custom_branches` 用默认类别，有双组就取 Primary，只有单组就取 Regular。分清分类器自己的超时与总请求超时，后者、用户取消和重放完整性失败终止源请求。[公开失败契约][contract] · [执行与超时][dispatch] · [执行失败归因][fallback] · [单组处理][ext-policy]

## 中文规则、继承与换题

**源码判读。** 纯本地规则按族各计一次。深推理词族、宽范围或至少两个不同文件/模块引用各加 2，多个编号要求、实现/修复/测试等动作、diff 或诊断结构各加 1。规范化非空白长度 500–1499 加 1，1500 起加 2。阈值为 3，等于阈值即 Primary。中文采用短语包含匹配，先做 NFKC、Unicode 折叠与空白规范化，语义匹配剔除围栏代码、识别出的 diff 与诊断行。用户配置的复杂短语可直接取 Primary，优先于累加规则。规则的 `complexity_score` 不能充当模型判断出的简单概率或历史能力评分。[词表][lex] · [阈值][threshold] · [原始规则][heuristic] · [投影与匹配][projection]

**继承判据。** Gateway 以范围、请求边界和可关联的前驱构造历史上下文，新 User 默认重新决定。`decide` 先检查有相同策略 ID、schema 和摘要的 `TaskRoot`，随后识别纯续接短语，再检查 `ToolContinuation`。因此工具回调与用户发“继续。”在入口上有可观察的差别。只有关联成功的决策才跳过新的远端分类调用。继承对象保存类别、组别、原因及评分上下文，实际候选仍受本次请求的授权与资格约束。[历史关联][history] · [继承顺序][inherit] · [匹配与复制][copy] · [早退][dispatch]

**实测矩阵。** 对照默认阈值 3。已关联的前驱来自“修改跨模块接口”（分数 3，Primary）。`Unresolved` 返回的 3 是保守回退时写入的阈值。J 行是本地函数的输出，整条 Gateway 在默认分支只有单组时随后会选 Regular。

| 输入 | 关联 / 策略 | 实测 `group / source / score` | reason codes |
| --- | --- | --- | --- |
| A 今天星期几？ | 新轮 | Regular / BuiltinRules / 0 | 空 |
| B 修改 a.rs 和 b.rs | 新轮 | Primary / BuiltinRules / 3 | MultiFileScope, ImplementationAction |
| C 解释并发安全 | 新轮 | Regular / BuiltinRules / 2 | DeepReasoning |
| D 月末结账 | 配置同名复杂短语 | Primary / UserPhrase / 3 | UserComplexPhrase |
| E 继续。 | 无可信前驱 | Primary / Unresolved / 3 | TaskContextUnresolved |
| F 继续。 | 已匹配 TaskRoot | Primary / Inherited / 3 | InheritedTaskRoot, MultiFileScope, ImplementationAction |
| G 无新用户文本，工具回调 | 已匹配 ToolContinuation | Primary / Inherited / 3 | InheritedToolContinuation, MultiFileScope, ImplementationAction |
| H 同 G | 前驱的策略摘要不同 | Primary / Unresolved / 3 | TaskContextUnresolved |
| I 换个任务，今天星期几？ | 新轮，无关联 | Regular / BuiltinRules / 0 | 空 |
| J 写一段欢迎语 | 自定义类别 `write/review`，默认 `write` | Primary / Unresolved / 3，类别 `write` | TaskContextUnresolved |
| K 继续。 | 提供 ToolContinuation，同时存在纯续接文本 | Primary / Unresolved / 3 | TaskContextUnresolved |

## 外部决策方能看到什么

以虚构会话为例。系统与开发者消息含 `SYS_ONLY`、`DEV_ONLY`。历史用户说“先看测试结果”，`read` 的参数含 `ARG_ONLY`，结果正文含 `RESULT_ONLY`，助手回答“读到了测试摘要。”。推理模型的连接配置含虚构凭据 `EXEC_KEY_ONLY`。新用户消息是“请核对上一轮测试的结论。”。下表依据已发布分支 `writing/review`、已验证输入来源、前一段是完整 `review/regular` 且已有历史快照列出投影。[消息类型][types] · [当前输入][latest] · [官方请求格式][contract]

| 输入位置 | 给外部扩展的值 |
| --- | --- |
| 已发布的路由 | 类别的 ID、文字条件、可选组，以及 `default_category`。原生的阈值、能力标准、内部候选或阶段 ID 留在 Gateway |
| 当前用户输入 | `latest_user=[{"kind":"text","text":"请核对上一轮测试的结论。"}]` |
| 前轮可见记录 | `user=[{"kind":"text","text":"先看测试结果"}]`、`status="completed"`，`steps` 中包含 `{kind:"tool_activity",tool:"read",status:"completed"}` 及助手的摘要文本 |
| 关联 | `history_partial=false`，`preceding_stage={from:0,category:"review",group:"regular",complete:true}` |
| `SYS_ONLY` / `DEV_ONLY` / `ARG_ONLY` / `RESULT_ONLY` / `EXEC_KEY_ONLY` | 上述原始字段都从决策正文排除。若秘密被**写进可见的用户或助手文本**，普通文本会按原样投影到外部服务，按角色与类型过滤不能替代内容脱敏。决策端点本身的认证另行配置 |

**实测扩展接收及下游构包。** 将上述期望投影交给上游 Jev 的 `validate_hiroute_request` 与 `prepare_decision`。逐一额外插入顶层 `system`、`developer`、`credential` 或工具活动的 `arguments`、`result` 时，5 次都抛出 `unexpected or missing field`。合法样例构造的问题类型是 `['choice','score','score','score']`，下游模型的 `state` 包含 `latest_user`、`visible_conversation`、`history_partial:false`、`assessment_from:0`。给模拟回答 `category=review`、`p(simple)=0.8`、能力原始分 `0.6` 后，得到 `review / primary / assessment={score:0.3,partial:false}`。这里实际验证的是接收端校验和构包。入口原始消息到该投影的依据是 Gateway 的投影源码；未从 DSH 捕获网络报文。[Jev 字段校验][validate] · [Jev 构包][jev-input] · [扩展输入][ext-in]

**裁剪分三处。** C 原生请求先保留当前输入和问题，优先容纳 `assessment_stage` 再取背景后缀。固定预算路径以 256 KiB 线长为限，V3 连接有自己的自适应输入预算。只有 C v4 增加按当前 User 边界定位的 `request_context`；固定预算路径最多扫描前 256 消息、保留 16 条，仅取 User/Assistant 文本，遇单条超过 64 个 part 标记截断，最终按实际 codec 字节数验收。此额外背景不能代替上一阶段的执行证据。扩展收到的则是可见执行历史及其 partial 标志，Jev 自己会从最早轮次起裁剪，目标被裁剪才给评分加 `partial`，当前请求本身过大则拒绝。本地启发式无需发送这些数据。[C 分配器][native] · [自适应分配][adaptive] · [C v4 重放边界][replay] · [扩展裁剪][jev-input]

## 给 dsh-router 首版的建议

1. 先让固定顺序原型验证菜单与响应边界。需要按难度自动分组时，从本地规则与带原因的 Regular/Primary 决定做起。B、C 揭示了这种方案的取舍：同样是技术主题，是否出现跨文件或实现动作会改写结果。用实际、脱敏的中文任务做盲评并记录误分，分别统计简单任务误走 Primary 的额外开销，以及复杂任务误走 Regular 的复工成本。
2. 以 DSH 可验证的会话、轮次、已匹配工具回调和发布计划身份作为继承前置条件。用 E–I 检查歧义续接和用户换题。外部决策作为单独配置项，限制其数据字段和超时，并区分分类故障、执行候选故障和源请求取消。多问题决策可共用一次调用，但消耗受输入大小和题数影响；上游以线长乘问题数估算保守输入上界，实际用量另行结算。[成本估算与结算][spending]
3. 维护者需决定发送可见文本的许可、最大分类等待时间、无可信前驱时的保守组、是否启用历史保护，以及本项目接受的误分与成本水平。`0.8 / 0.5 / 3` 只是固定快照的复现基线。此次没有线上分类准确率、真实模型延迟或账单数据。恢复会话后如何取得同轮身份，须由 DSH 接入原型验证。

## 复现与局限

在 HiRoute checkout 根目录执行 `git rev-parse HEAD`，应为开头列出的 SHA。下列 Python 3.11+ 脚本可复制到系统临时文件，在该根目录用 `python -B -X utf8 <脚本路径>` 运行。它复制原始分类和 canonical digest 源文件、提取同一版本的数据类型，并在临时 crate 中链接 `hiroute-domain`。实际运行使用 Rust `1.97.1-x86_64-pc-windows-gnu`。合成的 `CorrelatedBranchDecisionV1` 是分类函数的输入，因此 F–H 检验的是收到关联之后的行为。网络、请求身份识别、真实模型判断质量需要独立验证。

```python
from pathlib import Path
import shutil, subprocess, tempfile, tomllib

h = Path.cwd().resolve()
assert subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip() == '75bd5a707f0ea9a2f55f43c43978cdee54e67e1e'
p = h / 'crates/gateway/src/planning'
tmp = Path(tempfile.mkdtemp(prefix='hiroute-classify-')); (tmp / 'src').mkdir()
packages = tomllib.loads((h / 'Cargo.lock').read_text('utf8'))['package']
names = ['serde', 'serde_json', 'thiserror', 'sha2', 'unicase', 'unicode-normalization', 'unicode-segmentation']
versions = {k: next(x['version'] for x in packages if x['name'] == k and (k != 'sha2' or x['version'].startswith('0.10'))) for k in names}
manifest = '[package]\nname="classify-probe"\nversion="0.1.0"\nedition="2024"\n[dependencies]\n'
manifest += 'hiroute-domain = {path="' + (h / 'crates/domain').as_posix() + '"}\n'
(tmp / 'Cargo.toml').write_text(manifest + '\n'.join(f'{k} = "={v}"' for k, v in versions.items()), encoding='utf8')
shutil.copy(h / 'Cargo.lock', tmp / 'Cargo.lock')
for f in ['canonical.rs', 'complexity.rs']:
    shutil.copy(p / f, tmp / 'src' / f)
t = (p / 'types.rs').read_text('utf8').splitlines()
main = '\n'.join(t[:2] + t[14:150] + t[615:638]) + '''
mod canonical; use canonical::canonical_digest; mod complexity; use complexity::ComplexityV1 as C;
fn main() {
 let s=C::compile([("flag".into(),"月末结账".into())]).unwrap();
 let alt=C::compile([]).unwrap(); let branch=C::with_branches(alt.clone(),vec!["write".into(),"review".into()],"write".into()).unwrap();
 let first=C::decide(Some("修改跨模块接口"),None,&s).unwrap().0;
 for (id,text,kind,policy) in [
 ("A",Some("今天星期几？"),None,&s), ("B",Some("修改 a.rs 和 b.rs"),None,&s),
 ("C",Some("解释并发安全"),None,&s), ("D",Some("月末结账"),None,&s),
 ("E",Some("继续。"),None,&s), ("F",Some("继续。"),Some(ContinuationKindV1::TaskRoot),&s),
 ("G",None,Some(ContinuationKindV1::ToolContinuation),&s), ("H",None,Some(ContinuationKindV1::ToolContinuation),&alt),
 ("I",Some("换个任务，今天星期几？"),None,&s), ("J",Some("写一段欢迎语"),None,&branch),
 ("K",Some("继续。"),Some(ContinuationKindV1::ToolContinuation),&s)] {
  let c=kind.map(|kind|CorrelatedBranchDecisionV1{kind,decision:first.clone()}); let d=C::decide(text,c.as_ref(),policy).unwrap().0;
  println!("{} {:?} {:?} {:?} {} {:?}",id,d.execution_group,d.decision_source,d.complexity_score,d.branch_id,d.reason_codes);
 }
}
'''
(tmp / 'src/main.rs').write_text(main, encoding='utf8')
subprocess.run(['cargo', '+1.97.1', 'run', '--quiet', '--manifest-path', str(tmp / 'Cargo.toml')], check=True)
```

官方扩展测试在 `decision-extensions/extensions/jev-decider` 目录运行。`python -B -m unittest -v tests.test_decision` 实测 9/9。系统 Python 单独运行 `discover` 首次因缺少 `aiohttp` 未加载 HTTP 用例，补齐该项目声明的依赖后，以下命令运行完整套件，结果为 `Ran 15 tests in 1.515s / OK`。HTTP 服务与上游回答均使用测试 fixture。覆盖同请求类别与评分共用一次调用、超时、认证、响应大小与格式，以及目标被裁剪的情况。[分类测试][jev-tests] · [HTTP 测试][http-tests]

```sh
uv run --no-project --isolated --with 'aiohttp>=3.11,<4' --python 3.14 python -B -X utf8 -m unittest discover -v
```

同目录运行以下 Python 片段可复现上文的中文扩展输入和五个拒绝结果。

```python
from copy import deepcopy
from types import SimpleNamespace
from jev_decider.protocol import ProtocolError, validate_hiroute_request as check
from jev_decider.decision import prepare_decision, decision_response
from tests.decision_cases import request, answers
v = request(1)
v['latest_user'] = [{'kind':'text', 'text':'请核对上一轮测试的结论。'}]
v['visible_conversation'] = [{'user':[{'kind':'text','text':'先看测试结果'}], 'status':'completed', 'steps':[[{'kind':'tool_activity','tool':'read','status':'completed'}, {'kind':'text','text':'读到了测试摘要。'}]]}]
for field in ('system','developer','arguments','result','credential'):
    bad = deepcopy(v)
    dst = bad['visible_conversation'][0]['steps'][0][0] if field in ('arguments','result') else bad
    dst[field] = 'SECRET'
    try: check(bad)
    except ProtocolError as e: print(field, str(e))
    else: raise RuntimeError(field)
p = prepare_decision(SimpleNamespace(model='fixture', max_request_bytes=262144), check(v))
print(p.body['state'], [q['type'] for q in p.body['questions'].values()], decision_response(p, answers(True,0.6)))
```

[map]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/docs/code-map/decision-foundation.md#L5-L10
[position]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs#L335-L369
[dispatch]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification.rs#L469-L553
[result]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification.rs#L646-L726
[answers]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/system_one.rs#L212-L261
[norm]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/protocol.rs#L180-L198
[native]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/c_request.rs#L15-L127
[criteria]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/protocol.rs#L47-L101
[score]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/system_one.rs#L260-L309
[protection]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs#L113-L211
[codec]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/openai_decisions.rs#L89-L171
[convert]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/openai_decisions.rs#L236-L271
[cold]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/request_context_tests.rs#L48-L101
[degree]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/domain/src/routing/decision.rs#L218-L233
[floor]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/domain/src/routing/decision.rs#L147-L161
[group-tests]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy_tests.rs#L68-L102
[ext-in]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/extension.rs#L12-L98
[ext-out]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/extension.rs#L100-L193
[contract]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/api/README.md#L9-L31
[ext-policy]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/group_policy.rs#L36-L116
[jev]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/extensions/jev-decider/jev_decider/decision.py#L79-L112
[fallback]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification.rs#L599-L625
[lex]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs#L18-L124
[threshold]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/types.rs#L15-L17
[heuristic]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs#L314-L413
[projection]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs#L525-L629
[history]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/decision_history.rs#L167-L247
[inherit]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs#L267-L312
[copy]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/planning/complexity.rs#L439-L517
[types]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/agent_turn_history/types.rs#L13-L59
[latest]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/protocol.rs#L130-L178
[validate]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/extensions/jev-decider/jev_decider/protocol.py#L32-L117
[jev-input]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/extensions/jev-decider/jev_decider/decision.py#L27-L66
[adaptive]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/adaptive_request.rs#L58-L167
[replay]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/request_context.rs#L10-L142
[spending]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/crates/gateway/src/core_runtime/classification/spending.rs#L8-L22
[jev-tests]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/extensions/jev-decider/tests/test_decision.py#L12-L97
[http-tests]: https://github.com/higress-group/HiRoute/blob/75bd5a707f0ea9a2f55f43c43978cdee54e67e1e/decision-extensions/extensions/jev-decider/tests/test_server.py#L24-L70
