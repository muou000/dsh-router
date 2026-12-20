# dsh-router 第六轮 History UI 优化

## 基线

在 `0.3.17` HEAD 上，History 面板已有 loading `role=status`、error `role=alert`、loaded `role=list` 和原生 `details/summary`，但没有 `aria-busy`；HistoryItems 的 nested `li` 使用 index key。

基线测试：

- npm test：147 tests / 146 pass / 1 skip / 0 fail；
- focused history/session/native-selection：17/17 pass；
- durable history 上限：32 条；
- running refresh 会重新读取，但已有 ready records 保留。

## 改动

在 [router/client.js](../router/client.js) 中：

1. History section 增加 `aria-busy="true|false"`；初始读取、retry 和后台 refresh 都能表达 pending 状态；
2. 后台刷新期间保留已有 ready records，避免面板闪回 loading；
3. HistoryItems 使用基于 item identity 字段和 occurrence 的稳定 composite key，移除 index-only key，减少刷新/重排时错误复用 nested DOM 节点。

测试新增：

- [client.test.cjs](../test/client.test.cjs)：pending、aria-busy 和 stable key 静态回归；
- [scenarios.cjs](../test/integration/scenarios.cjs)：History 读取完成后必须为 `aria-busy="false"`。

## 验证

- npm test：**148 tests / 147 pass / 1 skip / 0 fail**；
- settings integration：exit 0；
- main integration：exit 0；
- tool continuation、cancel、cold recovery 和 History read 均通过；
- 未修改 remote API 或路由选择语义。

## 发布

本轮将版本 bump 到 `0.3.18`，通过 GitHub Actions trusted publishing 发布 npm。