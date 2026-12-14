# HAR Replay Check

> 此目录保留 0.1.2 版，用于复现购物评测。最新命令行工具、离线查看器和 GitHub Action 见[独立项目](https://github.com/ingijy/har-replay-check/blob/main/README.zh-CN.md)。

**请求返回 200，拿到的却可能是旧数据。** 这个工具在本地检查 Playwright 的 HAR 录制文件，逐条说明回放可能选中哪条记录，以及哪些状态变化会消失。

[English](README.md) · [公开样本与复现方法](study/README.md) · [反馈问题](CONTRIBUTING.md)

如果完整的轮询响应需要按顺序循环，可以试用 [playwright-advanced-har 适配器](integrations/advanced-har/README.md)。它适用于原版 1.4.1。请先修复缺失正文的录制。遇到必须停留在最终状态的场景，应避免循环。

## 两分钟上手

安装 Node.js 20.12 或更新版本，在终端逐行运行以下命令。检查器不需要额外依赖、浏览器或 API 密钥。

```sh
git clone --depth 1 https://github.com/ingijy/browser-agent-eval.git
cd browser-agent-eval/tools/har-replay-check
node cli.mjs examples/cart.har
node cli.mjs examples/cart-phased.har
node viewer/build.mjs
```

第一条检查命令会按预期返回退出码 1，第二条返回 0。最后一条命令生成可直接双击打开的离线页面 `har-replay-check.html`。点击右上角可以切换语言。

| 购物车示例 | 后三次实际选中 | 响应发生变化 |
|---|---|---:|
| 直接回放 | 第 1、2、3 条 | 3 条 |
| 第 3 条后切换阶段 | 第 4、5、6 条 | 0 条 |

购物车、库存和预订状态变了，接口仍然返回 HTTP 200。原生匹配器可以反复选中较早的记录。示例通过给录制和回放都加入同一个测试阶段标记来区分前后状态。

## 检查自己的文件

```sh
node cli.mjs cart.har
node cli.mjs --json cart.har orders.har > report.json
node cli.mjs --last-header X-Test-Phase cart.har
```

- 文件与行号均从 1 开始，编号指 `log.entries` 中的顺序。最后一个命令只改变模拟请求，按大小写不敏感的字段名保留最后一次出现的值。原始候选记录不变。
- `changed` 表示两条响应的状态码、正文或重定向目标有差异。`equivalent` 表示虽选中了另一条记录，但在比较范围内结果一致。
- `pending` 表示选中了状态为 −1 的响应，Playwright 1.62.1 会让请求保持等待。`incomplete` 表示原始记录未完成，回放却选中了已完成响应。
- `first` 表示第一跳，`selected` 表示最终选中的记录。`absentText` 提示有缺失的正文按空字节处理。无法读取的外部附件标成 `external`。
- 退出码 0 表示未发现会触发失败的结果，仍需留意 `incomplete`。退出码 1 表示存在响应变化、悬停或重定向问题。退出码 2 表示输入错误或缺少可检查的数据，在多个文件中优先级最高。版本 0.1.2 还会在响应正文大小未知时，核对未经编码的响应是否声明了正的 Content-Length 或 bodySize。缺少正文时，`missingAt` 会列出对应的原始行号。若 3 条残缺记录遮住了后面的完整响应，可能有 6 次匹配受影响。请先检查录制是否完整，再考虑更改回放顺序。

只支持纯 JSON HAR，建议录制时使用 `updateContent: 'embed'`。命令行上限为每份 64 MiB，页面上限为 32 MiB。检查器不会上传数据、打开附件或访问录制的网址。报告省略网址、文件名、请求头和正文。提交反馈请用虚构例子，不要公开原始 HAR。

## 可选的浏览器测试

在仓库根目录用 Node.js 24 运行 `npm ci --ignore-scripts` 和 `npx playwright install chromium`。进入工具目录后运行 `npm run check:browser`。测试使用虚构的网店数据，覆盖页面导入导出、旧响应造成的两种误判以及修正后的结果。已安装 Google Chrome 时可设置环境变量 `BROWSER_CHANNEL=chrome`，跳过浏览器下载。

## 判断该怎么改

先对照原文件中的编号，确认测试是否真的需要区分前后状态。如果需要，可以拆分录制，或者在受控测试域名使用阶段标记。录制与回放必须一致，切换点应对应可观察的业务动作。并发请求的顺序可能变化，不能照抄文件行号。

检查器会模拟增加新阶段标记。查看 `remainingCompleted` 中还有哪些已完成请求未解决，以及 `pendingAfter` 是否增加。实际例子中，统一重写阶段标记消除了 4 条差异，却引出了 3 条悬停请求。[完整复现](study/case.mjs)和[结果](study/case-results.json)可供核对。

在 4 个公开仓库的 71 份样本里，634 条请求中有 2 条依赖外部文件，2 次匹配依赖缺失的正文，另有 630 条可直接和 Playwright 1.62.1 匹配引擎对照。两种请求头假设下的可核对结果均一致。样本包含有意构造的边界案例，不能据此推算其他项目的故障率。工具按非导航请求建模，未覆盖浏览器运行时请求头、导航重启、服务工作线程和自定义路由。请在重新录制后运行真实浏览器测试。

[MIT 许可](LICENSE)仅适用于本工具目录。查看[研究说明](study/README.md)可了解计算方法、版本与验证范围。
