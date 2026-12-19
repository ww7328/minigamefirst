# M2 玩法验收（幼儿园 7 节点 / 共读 / 家务 / 商店 / 事件 DSL / 锚点 / 相册 / 埋点）

> 口径：H5 预览 + tt 兼容 shim 实测；**抖音真机未验**，未验项单列在 §6。
> 证据：`tests/e2e/m2-gameplay.mjs`（15/15 PASS）、`reports/m2-gameplay.json`、`reports/m2-gameplay-*.png`。
> 版本：`0.5.0-m2-gameplay`；主包 2.03MB（上限 4MB）；总包 2.50MB。

## 1. 入口与路径

| 入口 | 位置 | 代码 |
|---|---|---|
| 成长面板 | 主界面右上「成长」按钮 | `HomeScreen` → `ctx.goGrowth()` → `GrowthScreen` |
| 共读 | 成长 → 共读 → 选书 → 翻页/讲解 → 读后感 3 选 1 | `BookScreen` → `App.beginBook/turnBookPage/explainBookPage/finishBookReading` |
| 家务 | 成长 → 家务 → 派遣 → 到点领取 | `ChoreScreen` → `App.dispatchChore/claimChore` |
| 商店 | 成长 → 商店 → 购买 | `ShopScreen` → `App.buyItem` |
| 相册 | 成长 → 相册 → 存这一页；锚点列表同页 | `AlbumScreen` → `App.exportAlbumPage` |
| 事件对话 | 成长面板底部（事件引擎入队后在这里出现） | `App.currentDialog/advanceDialog/chooseDialog` |

## 2. 门禁结果（15/15 PASS）

| ID | 项目 | 结论 | 关键证据 |
|---|---|---|---|
| M2-10 | 主界面 → 成长面板（节点/阶段/锚点/相册入口） | PASS | node=1，stage=baby，album=1 |
| M2-11 | 共读进入书页（页计数 + 停留限速） | PASS | page=0/10，系数=1 |
| M2-12 | 停留 ≥1.5s 翻页，按页累计知识 | PASS | page=1，knowledge=2 |
| M2-13 | 讲解扣 1 精力并将该页知识翻倍 | PASS | 精力 100→99，explained=true |
| M2-14 | 讲解页知识 ×2（2 → 6） | PASS | knowledge=6 |
| M2-15 | 读后感 3 选 1，写入知识/日计数/复读记录 | PASS | readToday=1，bookReads.book_01=1 |
| M2-16 | 记忆锚点：读完首本书写入 first_book | PASS | anchors=[an_first_book] |
| M2-17 | 家务派遣只存起止时间、预掷结果、扣精力 | PASS | endAt-startAt=600000ms，精力 99→94 |
| M2-18 | 家务到点领取一次并发奖，grantedAt 落档 | PASS | grantedAt 已写，金币 30→38 |
| M2-19 | 商店价格/效果/限购来自 item.json，错误结构化 | PASS | buyToday=2，金币 38→18，提示「今天买够了」 |
| M2-20 | 相册按节点生成页面并离屏 Canvas 导出 | PASS | 保存计数 0→1，状态「已保存到相册」 |
| M2-21 | 记忆锚点在相册可见 | PASS | first_book / first_smile 两条 |
| M2-22 | 埋点关键事件上报 + 参数无中文 + platform 维度 | PASS | 9 条事件，含中文=false，platform=tt |
| M2-23 | 幼儿园 7 节点：连续 7 天后进入 kindergarten | PASS | node=8，stage=kindergarten |
| M2-24 | 节点上限 mvpMaxNode=12，到顶不再加天 | PASS | node=12 |

> M2-17/18 的「到点」由 `__M0__.devReadyChores()` 把 endAt 拨到当前时间，**不改变预掷结果**；真实等待 10/20 分钟等价，只是不适合自动化门禁。

## 3. 规则与实现落点

| 系统 | 纯函数 | 关键口径 |
|---|---|---|
| 共读 T-06 | `src/domain/book/book.ts` | 单页停留 `minPageStayMs=1500`；讲解 `cost=1`、`multiplier=2`；每日 `dailyCap=3`；复读 `repeatFalloff=[1,0.5,0.25,0.1]`；气泡按 `everyPages=[2,3]`、`timeoutMs=4000` |
| 家务 T-07 | `src/domain/chore/chore.ts` | 只存 `startAt/endAt`；派遣时用 `rngState` 预掷 `ok/fail`；`grantedAt` 非空不可再领；`maxConcurrent=4`、`dailyCap=4`；复读系数 `[1,0.8,0.6]`；失败 `failMood=-3`；糖果可提前结束 |
| 商店 T-08 | `src/domain/economy/shop.ts` | 价格/效果/限购全在 `item.json`；错误枚举 `unknown/stage/coin/limitDay/limitTotal/owned`；当日计数 `counters.buyToday`，总量 `flags.buyTotal_<id>` |
| 锚点 T-10 | `src/domain/anchor/anchor.ts` | 9 类定义，MVP 产出 5 类（first_night/word/step/smile/book）；上限 18 条，按优先级最低→最早淘汰；同 id 去重 |
| 相册 T-11 | `src/domain/album/album.ts` + `platform/tt/album.ts` | 规则来自 `album.json`（阶段/节点/cond/模板池），页面生成幂等；导出走离屏 Canvas 1080×1920，`layout=polaroid/wide` 参数化；载荷白名单仅 childName/node/template/title/body/footer |
| 埋点 T-14 | `src/domain/analytics/analyticsPolicy.ts` + `platform/tt/analytics.ts` | 事件名/参数键只允许 ASCII；中文值编码为 `_码点`；缓冲 20 条或 10s；`tt.reportAnalytics` + 自建 `/report`；崩溃 `reportCrash` 立即 flush；补 `platform` 维度 |
| 事件 DSL | `src/configs/event.json` + `src/domain/story/*` | 新增 7 个幼儿园/首读/首家务事件；条件支持 `flags.xxx_yyy` 扁平键；`anchor` 效果统一走锚点模块 |

## 4. 配置变更

- `book.json`：新增 `book_03`（幼儿园，12 页）、`reward`。
- `chore.json`：新增 `feed_pet`、`wash_cup`（幼儿园）。
- `item.json`：新增 `book_03`、`sticker`、`kite`。
- `album.json`：新增 `tpl_kg` 与幼儿园 node 6/9/12 规则。
- `event.json` / `dialog.json`：幼儿园节点 6/9/11/12 事件与首读/首家务事件。
- `text.json`：新增 110 个文本键（成长面板、共读、家务、商店、相册、锚点、事件对话）。
- `SaveSchema`：`counters.buyToday`；节点到 `mvpMaxNode` 封顶。

## 5. 体积与包

| 项 | 值 |
|---|---|
| 主包 | 2.03MB（4MB 的 50.8%，目标 3.1MB） |
| 分包 stage-kg / emoji / album | 126.3KB / 300.1KB / 47.2KB |
| 总包 | 2.50MB |
| 安装包 | `release/home-for-dinner-tt-202612190154.zip`（1835.6KB） |
| 构建 | `npm run verify` 全绿；`check:bundle` OK（2 条既有 warning：document./window. 探测、AppID 占位） |

## 6. 未验 / 待补（如实标注）

1. **抖音真机未验**：`tt.saveImageToPhotosAlbum` 授权文案与失败码、`tt.reportAnalytics` 实际入库、后台切回时间校准、低端机帧率，均只有 H5 shim 结论。真机操作与判定见 [`docs/device-acceptance-10min.md`](./device-acceptance-10min.md)，用 `__PROBE__` 采集后跑 `npm run probe:report -- --raw <导出文件> --device`。
2. **相册真机权限**：预览用 shim 下载模拟；真机 `scope.album` 拒绝后 `openSetting` 回跳行为未验。
3. **读后感题面**：`book.json` 的 quiz 只有 `textKey/correct`，3 个选项复用通用文案（`book.quiz.opt.0/1/2`），正式题面与选项需策划补。
4. **共读页文案**：书页正文当前为通用提示（`book.hint`），没有逐页文案；需内容补齐。
5. **事件对话 UI**：只在成长面板底部露出，主界面/哄睡流程不弹层；若要求全屏弹层需另排期。
6. **埋点自建通道**：预览环境未配置 `app.endpoints.api`，`cloud.report` 走空实现；门禁只验证了 `tt.reportAnalytics` 入参与清洗规则。
7. **家务真实等待**：自动化用调试拨表验证状态机，未做 10/20 分钟真实等待与切后台计时。
8. **商店支付**：仅金币购买；`paidCurrency` 与内购按合规要求保持关闭，未接支付。
9. **节点 10-12 事件**：只配了 6/9/11/12 四个节点事件，7-8/10 仍靠通用事件池，内容密度待补。

## 7. 复跑命令

```bash
npm run dev            # 另开终端，http://localhost:5173
npm run gates:gameplay # 15 项 M2 玩法门禁
npm run gates          # M0
npm run gates:m1       # M1
npm run gates:m2       # M2 素材 4/4
npm run gates:share    # M2 分享 5/5
npm run gates:probe    # 真机探针 H5 覆盖 10/10
npm run probe:report -- --raw reports/device-probe-raw.json --device  # 真机回传后出报告
npm run verify         # lint/配置/文本/支付扫描/单测/server/build/清单/体积
```
