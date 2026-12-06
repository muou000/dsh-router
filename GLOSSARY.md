# DSH Router

这个上下文描述 DSH 中按请求能力、任务难度、成本和可用性自动选择模型或模型组合的路由能力。用户可以保留明确的单模型选择，也可以在模型选择器中使用 **自动** 模式。

## 路由配置

**Route plan**:
一组经过校验并发布的模型候选、分类规则、资格条件、排序策略和回退关系。运行时只消费带版本和摘要的已发布 **Route plan**。
_Avoid_: 执行计划, 任务图

**Model candidate**:
一个可执行的 provider、source、model、reasoning 配置及其能力、上下文、成本和稳定绑定身份的完整候选。同一模型从不同 provider、source 或 stable binding 进入时属于不同的 **Model candidate**，多个凭据属于候选内部的连接尝试。
_Avoid_: 模型名称, 模型池

**Route mode**:
定义一次自动路由如何得到候选组和候选顺序的策略。当前支持 `fixed_model`、`smart_saving`、`custom_branches` 和 `free_first`，其中 `regular` 与 `primary` 主要用于 **smart_saving** 和 **custom_branches**。
_Avoid_: 阶段模式, 编排模式

**Candidate group**:
共享路由规则的一组 **Model candidate**。**smart_saving** 和 **custom_branches** 默认使用 `regular` 与 `primary`，**fixed_model** 和 **free_first** 可以直接使用单组或免费候选序列。
_Avoid_: 阶段角色组, 并行工作组

**Model combination**:
按顺序定义的候选执行链，包含首选候选和可选回退候选或候选组。它表达故障接力和能力分层，不创建并行 Agent，也不在响应开始后切换模型。
_Avoid_: 多 Agent 组合, 并行协作

**Route draft**:
尚未生效的候选和规则编辑状态。只有通过校验并发布后，才会形成运行时可消费的 **Route plan**。
_Avoid_: 临时配置, 计划草稿

## 运行时选择

**Auto selection**:
模型选择器中的 `自动` 模式。每个新的用户轮次按 **Route mode** 得到候选组，每次模型请求按当前需求校验候选并冻结本次的 **Selection ledger**。
_Avoid_: 默认模型

**Manual selection**:
用户直接指定 provider、model 和可选 reasoning 配置的模式。它绕过自动分类，但仍应遵守当前模型的能力和可用性检查。
_Avoid_: 固定路由计划

**Request classification**:
在需要分类的 **Route mode** 中，根据当前用户输入、受限的近期对话和可复用的上一轮事实，确定任务类别及候选组的过程。分类可以来自决策模型、内置启发式、扩展或继承结果。
_Avoid_: 任务规划, 计划生成

**Decision model**:
只负责为 **Request classification** 提供类别、难度或置信信息的模型。它不执行用户任务，不调用任务工具，也不替代实际执行候选。
_Avoid_: 总控模型

**Eligibility**:
对候选执行协议、文本或多模态能力、工具投影、reasoning 配置、上下文容量、预算和可用性的资格检查。失败必须留下结构化排除原因。
_Avoid_: 质量评分, 模型能力排名

**Selection ledger**:
一次自动选择在请求开始前冻结的候选顺序、资格结果、排序原因、回退边和计划身份。运行时沿账本消费候选，不因实时价格、评分或状态变化重新排序。
_Avoid_: 执行日志, 模型列表

**Fallback edge**:
从当前候选或候选组指向下一个可尝试候选或候选组的明确回退关系。回退只发生在响应尚未开始传输且错误允许接力时。
_Avoid_: 自动重试, 降级到任意模型

**Selection record**:
描述一次路由决定和实际执行的持久记录，包括轮次、计划版本、决策来源、选定组、冻结顺序、实际候选、回退位置和失败原因。
_Avoid_: 最终回复, 模型评分

**New user turn**:
由新的用户消息开始、需要重新判断自动路由的轮次。同轮工具续接可复用已关联的分组决定，实际候选仍按当前请求检查。
_Avoid_: 每次工具调用, 每个 token
