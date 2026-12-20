# dsh-router 第八轮状态可访问性

## 改动

在 [router/client.js](../router/client.js) 中补齐 History 非 loaded 状态的可访问语义：

- restricted 状态使用 `role=status`；
- empty 状态使用 `role=status`；
- retry button 增加显式 `aria-label`；
- 保持现有本地化文案和读取/路由行为不变。

## 验证

- client focused tests：11/11 pass；
- npm test：**150 tests / 149 pass / 1 skip / 0 fail**；
- settings integration：exit 0；
- main integration：exit 0；
- npm pack dry-run：通过。

## 发布

本轮将版本 bump 到 `0.3.20`，通过 GitHub Actions trusted publishing 发布。