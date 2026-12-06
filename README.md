# DSH Router

在 DSH 的模型选择器中选择「自动」，由插件根据当前请求选择模型组，过滤候选并按已发布的顺序执行。此分支保存首版开发所依据的研究、样例和隔离原型。[研究地图](https://github.com/muou000/dsh-router/issues/11) · [实施清单](https://github.com/muou000/dsh-router/issues/17)

- **了解 HiRoute 怎么选。** 从同一句中文请求在两段不同历史中分别走 Regular 和 Primary 的例子入手，再看候选资格、重试与真实任务成本。[决策研究](docs/research/hiroute-decisions.md)
- **核对分组和候选。** 中文分类样例直接运行上游规则，候选回放覆盖同名不同来源、工具要求、预算、并列顺序及流中失败。[分类研究](docs/research/hiroute-classification.md) · [候选研究](docs/research/hiroute-candidates.md)
- **查看 DSH 接入和开发范围。** 原型从原生模型菜单开始，使用受控模型端点，记录会话选择、请求和尝试次数。[接入证据](docs/research/dsh-integration.md) · [首版开发方案](docs/research/development-plan.md)

用 `python -B examples/routing/replay.py` 可离线重放候选样例。下载 HTML 后用浏览器打开，可调整简单概率、历史低分和失败时机。[交互回放](prototypes/auto-selection.html)
