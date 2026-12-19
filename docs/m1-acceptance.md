# M1 验收报告（架构 v1.3 §14.5「可玩一天」）

- 生成时间：2026-12-19
- 工程版本：`0.3.0-m1`，`configVersion = m1-2026-12-19`
- 验收环境：Linux（Node v22.23.4）+ Chromium（swiftshader）+ tt 兼容宿主（H5 预览壳）
- 结论口径：**PASS** = 本环境实测通过；**PARTIAL** = 链路通过但有明确未测范围；**BLOCKED_DEVICE** = 只能真机/抖音工具验证；**PENDING** = 未实施
- 部署：按本轮要求**未接入自动部署**，保留 `deploy:tt` 与 `server/deploy.sh`，仍走人工上传

---

## 0. 一页结论

| 验收项（v1.3 映射） | 结论 | 证据 |
|---|---|---|
| 可玩一天闭环：同意 → 主界面 → 户外 → 哄睡 → 结算 → HUD → 存档 | **PASS** | `reports/m1-gates.json` M1-01~M1-10；`reports/m1-*.png` |
| T-05 哄睡交互（判定 + 表现 + 3/6/9 打断 + 切后台暂停 + 低端降级） | **PASS（真机表现 PARTIAL）** | `tests/sleep.test.ts` 8 例；`tests/sleep-fx.test.ts` 5 例；M1-06/06a/09/11 |
| T-18 户外行动卡 | **PASS** | `tests/outdoor.test.ts` 4 例；M1-05 |
| T-19 状态带 HUD（五维 + 脏值飘字 + 安全区换算） | **PASS（真机刘海 PARTIAL）** | `tests/hud.test.ts` 3 例；`tests/hud-float.test.ts` 5 例；M1-04/05 |
| T-22 渲染内核 / T-23 UI 基础层（6 组件） | **PASS（视觉资产 PARTIAL）** | `tests/ui-components.test.ts` 7 例；M1-02/09/11 |
| §7 存档（双缓冲 + 校验和 + 杀进程 + 篡改 + 迁移） | **PASS** | `tests/save.test.ts` 6 例；M1-07/10 |
| §6.2 时间（dayKey / 05:59 / ±1 天 / 断网启动 / 回拨） | **PASS** | `tests/time.test.ts` 6 例 |
| §13 结算（100 次重放 + clamp） | **PASS** | `tests/settle.test.ts` 12 例（含 100 次重放） |
| T-09/17 事件 DSL、对话、性别对称文本 | **PASS** | `tests/story.test.ts` 13 例；`tests/text.test.ts` 4 例 |
| T-21 自建后端：7 端点 + 三表 + token + 限流 + Dockerfile + 部署脚本 | **PASS（真实登录/容器 PARTIAL）** | `server/test/server.test.mjs` 8 例；`tests/cloud-client.test.ts` 2 例 |
| 构建与包体：`dist/tt` 三件套、主包 ≤4MB | **PASS** | `check-bundle`、`size`、M0-G6 |
| Linux 预览 / 上传结论 | **PARTIAL**：可构建、可 H5 预览、不可上传 | `docs/m0-acceptance.md`、M0-G7 |

本地门禁合计：**单测 96/96**、**后端集成 8/8**、**M1 端到端 13/13 PASS**、**M0 门禁 8 PASS + 1 PARTIAL**。

---

## 1. 本轮交付与变更

### 1.1 新增：自建后端 `server/`

| 文件 | 作用 |
|---|---|
| `server/src/server.mjs` | `node:http` 路由、鉴权、限流、错误封套、请求日志；7 个端点 |
| `server/src/store.mjs` | `node:sqlite`：`account` / `saves` / `reports` 三表 + `tokens` 表；注销事务、埋点 TTL |
| `server/src/token.mjs` | HMAC-SHA256 不透明 token（30 天），服务端只存 SHA-256 哈希 |
| `server/src/rateLimit.mjs` | 固定窗口限流（登录 20/min/IP、取时 600/min/IP、带 token 1200/min） |
| `server/src/session.mjs` | jscode2session 适配：真实模式需 `TT_APPID/TT_APP_SECRET`；本地用 `TT_LOGIN_MOCK=1` |
| `server/src/nameCheck.mjs` | 昵称长度/字符集/违禁词/URL 规则（正式接平台内容安全时只换这一层） |
| `server/src/report.mjs` | 埋点脱敏：事件名白名单、参数禁中文、单批 ≤60 条 |
| `server/Dockerfile`、`server/deploy.sh` | 镜像 + 部署脚本（含健康检查） |
| `server/test/server.test.mjs` | 8 个集成用例：全链路、注销失效、过期 token、413/400、限流、100 并发×3 轮 |

7 个端点与架构 §5.2 一致：
`POST /auth/login`、`GET /time`、`PUT /save/backup`、`GET /save/backup`、`DELETE /account`、`POST /name/check`、`POST /report`；另加 `GET /health` 供容器健康检查（不计入 7 个业务端点）。

### 1.2 新增：UI 基础层补齐（T-23）

- `src/render/ui/NineSlice.ts`：九宫格面板，几何在 `UiMath.ts`（纯函数可单测）
- `src/render/ui/ScrollView.ts`：拖拽滚动 + 视口裁剪，隐私正文已实际接入
- `src/render/ui/Transition.ts`：180ms 淡入上移转场，Shell 切屏使用
- `src/render/ui/UiMath.ts`：九宫格切分、滚动夹取、缓动（无 Pixi 依赖）
- `src/render/pixi/TextureCache.ts`：新增 `rounded()` 生成圆角占位切图

### 1.3 新增/改造：哄睡表现层与 HUD

- `src/domain/sleep/sleepFx.ts`：粒子预算/生成/推进、呼吸幅度、梦话过期（纯函数）
- `src/ui/screens/SleepScreen.ts`：进度条、粒子、呼吸、梦话、震动（沿 `playSfx`）、打断弹窗、`onHide/onShow` 暂停恢复、低端降级、结算弹窗
- `src/ui/components/HudBar.ts`：五维常驻 + 精力条 + 脏值飘字 + 安全区偏移 + 低端关动画
- `src/domain/hud/HudVM.ts`：新增 `diffHud()` 脏值比较
- `src/ui/screens/BootScreen.ts`：隐私正文滚动、拒绝分支（不可进入）、NineSlice 卡片
- `src/ui/screens/HomeScreen.ts`：接入 HudBar、户外按钮置灰、Toast 自动消失
- `src/app/Shell.ts`：安全区换算、move 事件分发、转场、`onHide` 强写档 / `onShow` 补跨日
- `src/app/App.ts`：`handleHide()` 强写 + 异步云备份；`handleShow()`；结算后异步 `PUT /save/backup`
- `src/platform/web/shim.ts`：localStorage 持久化（刷新/杀进程可复现）、`__LOW_BENCH__` 低端模拟
- `src/configs/text.json`：新增 `boot.privacy.dataList`（权限与数据清单，用于长文滚动与合规说明）

### 1.4 新增：验收与 CI

- `tests/e2e/m1-gates.mjs`：13 项端到端门禁 + 截图 + `reports/m1-gates.json`
- `tests/ui-components.test.ts`、`tests/hud-float.test.ts`、`tests/sleep-fx.test.ts`、`tests/cloud-client.test.ts`
- `.github/workflows/ci.yml`：`npm ci → npm run verify → package → H5 + M1 门禁 → 产物上传`
- `package.json`：新增 `server:start` / `server:test` / `gates:m1`，`verify` 已纳入后端测试

---

## 2. 逐项验收明细

### 2.1 可玩闭环（M1-01~M1-10）

| ID | 用例 | 结果 | 实测数据 |
|---|---|---|---|
| M1-01 | 隐私壳启动（适龄提示 + 隐私） | PASS | 首屏非背景像素 25.2%，`screen=boot`，`consented=false` |
| M1-02 | ScrollView 隐私正文可滚动且不误触 | PASS | 滚动偏移 0 → 160px（内容高 452） |
| M1-03 | 拒绝隐私不可进入 | PASS | `blocked=true`，仍在 `boot`，`consented=false` |
| M1-04 | HUD 五维常驻 + 安全区换算 | PASS | 五维齐全；`safeArea` 由宿主换算（本环境 top/bottom=0） |
| M1-05 | 户外卡：20 精力 → 体魄+6 / 心情+12 / 亲密+4 + 飘字 | PASS | 精力 100→80，体魄 50→56，心情 70→82，飘字 3 条 |
| M1-06a | 教学局 3 下完成并结算 | PASS | 3/3，`tutorialDone=true` |
| M1-07 | 结算写档（双缓冲信封 + 回读校验） | PASS | `energy=65`、`bond=8`、`hash` 8 位、1326B |
| M1-08 | 回主界面 HUD 与存档一致 | PASS | HUD `energy=65`、`bond=8` |
| M1-06 | 完整局 10 次有效抚摸 + 3/6/9 打断 | PASS | 10/10；打断 3/6/9；粒子峰值 16；14.9s |
| M1-06b | 当日重复结算不重复扣精力 | PASS | 完整局结束后 `energy` 仍为 65（`alreadySettled`） |
| M1-09 | 切后台暂停打断倒计时 | PASS | 暂停前 1496ms；后台 1.2s 后 1494ms；切回 1491ms |
| M1-10 | 刷新（杀进程）后存档/同意态一致 | PASS | 刷新前后 `energy=65`、`bond=8`；同意态保留 |
| M1-11 | 低端机粒子降级不掉判定 | PARTIAL→PASS（模拟） | `lowPerf=true`，首下粒子 5（高配 10），3 次判定全 ok |

截图：`reports/m1-boot.png`、`m1-boot-scroll.png`、`m1-boot-blocked.png`、`m1-home.png`、`m1-home-outdoor.png`、`m1-sleep-tutorial.png`、`m1-sleep-interrupt.png`、`m1-sleep-done.png`、`m1-home-after.png`、`m1-pause.png`、`m1-reload-home.png`、`m1-low-end.png`。

### 2.2 哄睡 T-05（9 点）

- 判定内核：`tests/sleep.test.ts` 8 例 —— 10 次有效抚摸 12–20s、>3 次/秒不误判、3/6/9 打断、选错只掉 1 格、切后台暂停、超时恢复、教程 3 下。
- 表现层：`tests/sleep-fx.test.ts` 5 例 —— 低端粒子预算、确定性生成、生命周期、呼吸幅度、梦话过期。
- 端到端：M1-06（10 下 + 3 次打断）、M1-09（暂停）、M1-11（降级）。
- 震动：每次有效抚摸经 `playSfx` 触发 `vibrateShort`；H5 宿主无马达，**真机待验**。

### 2.3 HUD T-19（3 点）

- 五维常驻：`toHudVM` 固定输出 knowledge/bond/character/vitality/mood，体魄 clamp 0–100。
- 脏值刷新：`diffHud` 只返回变化维度；HUD 每次 `save:changed` 调 `update()`，飘字 800ms（低端 600ms 无位移）。
- 安全区：Shell 用 `DeviceService.safeArea()` 换算到 750×1334 设计坐标并夹取；本环境 safeArea=0，**刘海/胶囊真机待验**。

### 2.4 户外 T-18（3 点）

- 数值与设计 v1.1 一致：婴儿 20/6/12/4，幼儿园 25/8/15/3（`outdoor.json`）。
- 日限 1 次、精力不足、节点未解锁均结构化拒绝；纯函数不修改入参。
- RT-22 全天精力预算（哄睡+共读+家务+户外）要等 M2 共读/家务接入后才能做完整自检，**本轮 PENDING**，未伪造结论。

### 2.5 存档 §7（5 点）

- 单键 `save_main_v1` + FNV-1a 信封 + 写入回读。
- 杀进程 10 次无差异、篡改回退 backup、主/备皆坏时新建（`tests/save.test.ts`）。
- `onHide` 强写（Shell 注入）、结算/购买/派遣统一 `apply`。
- v1→v2 迁移单测；迁移前写 backup、成功后清理。
- 端到端刷新一致性 M1-10（H5 宿主用 localStorage 模拟持久化）。

### 2.6 时间 §6.2（3 点）

- `dayKeyOf` 06:00 偏移唯一实现；05:59/06:00、±1 天、跨月跨年、断网沿用缓存 offset、>7 天异常丢弃、回拨跳过（`tests/time.test.ts` 6 例）。
- 云端取时走 `GET /time`，失败不阻塞启动。

### 2.7 后端 T-21（5 点）

- 7 端点全部本地跑通：登录（mock）→ 取时 → 备份 → 恢复 → 昵称 → 上报 → 注销。
- 注销后旧 token 401、存档删除、`reports.payload` 脱敏为 `{"redacted":true}`。
- 鉴权：无 token / 伪造签名 / 过期 token 均 401；服务端只存 token 哈希。
- 体积与格式：>32KB → 413；坏 JSON → 400；缺 `v` → 400；登录第 21 次 → 429。
- 并发：100 并发 ×3 轮 = 300 请求，**0 个 5xx**，实测 **约 1600 req/s**（本机突发，非长稳压测）。
- 客户端契约：`tests/cloud-client.test.ts` 用真实 HTTP 跑 `TtCloudService` 全链路，并验证无 `apiBase` 时安全降级。

### 2.8 构建与包体

- `npm run build:tt` → `dist/tt/game.js` 748.8KB + 14 项配置资源；24 个文件合计 774.9KB。
- 主包 **0.76MB（红线 4MB 的 18.9%）**，`check-bundle` 通过（2 条 warning：`document/window` 均在保护分支；AppID 仍为占位）。
- `npm run build:web` → H5 预览壳，与 tt 走同一条启动链路。

---

## 3. 未闭环 / 明确未验证（不写成 PASS）

| 项 | 状态 | 说明 |
|---|---|---|
| 抖音开发者工具 / 真机 | **BLOCKED_DEVICE** | Linux 无抖音工具；真机白屏、中文换行、DPR/安全区、震动、iOS 静音键均未验 |
| 低端机 | **PARTIAL** | 仅用 `benchmarkLevel=5` 模拟；未在千元安卓 30fps 实测 |
| 音频 | **PARTIAL** | 仍是 WebAudio 振荡器合成，无真实音频资源；`createInnerAudioContext` 只在 H5 宿主跑过 |
| Spine | **PARTIAL** | 只有测试骨架；无美术资产与同屏 ≤3 的性能数据 |
| 视觉 | **PARTIAL** | UI 仍为色块/圆角占位；NineSlice 用生成纹理，非正式切图 |
| 真实登录 | **PARTIAL** | 未配置 `TT_APPID/TT_APP_SECRET`，`jscode2session` 未联网实测；本地用 `TT_LOGIN_MOCK=1` |
| 后端容器 | **PARTIAL** | 当前环境无 Docker（`docker: command not found`），`Dockerfile/deploy.sh` 未实跑；服务本体已实跑 |
| 部署 | **按需求不接入** | 保持人工上传；`deploy:tt` 保留但不做上传验证 |
| RT-22 精力预算自检 | **PENDING** | 依赖 M2 共读/家务，M1 不做假数据结论 |
| 视频/相册/商店/广告 | **PENDING（M2/M3）** | 不在 M1 范围 |

---

## 4. 复现命令

```bash
cd /workspace/minigamefirst

# 单测 + 后端集成 + 构建 + 门禁（CI 同款）
npm run verify

# 后端本地起服务（默认 :8787，SQLite 落 /data 或 DB_PATH）
TOKEN_SECRET=local-dev-secret-0123456789 TT_LOGIN_MOCK=1 DB_PATH=./server-data/dev.sqlite npm run server:start
node --test server/test/server.test.mjs

# H5 预览 + M1 端到端取证（需要 Chromium）
node scripts/dev-web.mjs 5173
node tests/e2e/m1-gates.mjs
node tests/e2e/m0-gates.mjs

# 可安装包（dist/tt → zip，人工上传抖音）
npm run package
```

后端环境变量：`PORT`、`DB_PATH`、`TOKEN_SECRET`（必填，≥16 字符）、`TT_APPID`、`TT_APP_SECRET`、`TT_LOGIN_MOCK`（仅本地）、`TRUST_PROXY`、`TT_CODE2SESSION_URL`（联调代理用）。

---

## 5. 留给下一里程碑的接口点

- M2：共读/家务/商店 → 直接复用 `settle` 的 `actions` 与 `counters.readToday/choreToday`；相册走离屏 Canvas（不依赖 Pixi）。
- M3：激励视频单实例已在 `platform/tt/ad` 就位；启动三屏可在 `BootScreen` 上加第二、三屏；注销调用 `CloudService.deleteAccount()`。
- 真机阶段优先补：Spine 资产与降级、真实音频池、safeArea 刘海用例、`tt.login` 真机联调。
