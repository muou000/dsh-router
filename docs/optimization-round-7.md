# dsh-router 第七轮 History receipt 可访问性

## 基线

第六轮已提供 `aria-busy` 和稳定 nested list keys。本轮继续检查 receipt 标题与 outcome badge 的可访问关联。原 HistoryReceipt 的 `h3` 只有模型名，状态徽章是同级 sibling，屏幕阅读器标题上下文不包含成功/失败状态。

## 改动

在 [router/client.js](../router/client.js) 中：

- 为每个 receipt 的 requestId 生成唯一 DOM ID；
- 给模型 `h3` 增加 `aria-describedby`；
- 给本地化 outcome badge 增加匹配的 `id`；
- 不改变可见文本、颜色、布局、远程读取或路由语义。

在 [client.test.cjs](../test/client.test.cjs) 中增加静态回归，验证 `h3 -> outcome badge` 的 ARIA 关联。

## 验证

- npm test：**149 tests / 148 pass / 1 skip / 0 fail**；
- settings integration：exit 0；
- main integration：exit 0；
- History pending、stable keys、ARIA outcome association 均通过；
- npm pack dry-run 通过。

## 发布

本轮将版本 bump 到 `0.3.19`，通过 GitHub Actions trusted publishing 发布。