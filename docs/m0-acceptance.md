# M0 验收报告（v1.3 PixiJS 路线）

> 里程碑口径：架构 v1.3 §6.1「M0 只做 T-01/T-22/T-24 的技术验证，不承诺哄睡 Demo」。
> 本报告只写**跑过的命令与真实数字**；抖音开发者工具/真机项明确标注"未验证"，不冒充通过。
> 复现：`npm run verify && npm run dev`（另开终端）`CHROME_PATH=/opt/google/chrome/chrome node tests/e2e/m0-gates.mjs`

## 0. 结论

| # | 门禁（v1.3 §14.5） | 结论 | 依据 |
| --- | --- | --- | --- |
| 1 | `dist/tt/game.js` 启动无白屏、无未捕获异常 | **PASS（H5 等价）/ 真机未验证** | 产物在 Chromium + tt 兼容宿主中启动，首帧截图非背景像素 8.9%，主界面 29.0%，`pageerror` 0 条；抖音开发者工具/真机需 Windows/macOS |
| 2 | 中文字体渲染正确，Text 测量与绘制一致 | **PASS** | `"回家吃饭，哄他睡觉…体魄+8"`：Pixi Text 420px vs `canvas.measureText` 419.52px，差 **0.48px**；截图无方块/错位（`reports/m0-boot.png`） |
| 3 | `tt.onTouch*` 四角误差 < 1px | **PASS（本机）/ 真机 DPR 未验证** | 750×1334 设计坐标四角，真实指针事件经 shim → InputRouter，最大误差 **0.000px**（视口 430×932，DPR=2） |
| 4 | `createInnerAudioContext` 能播放并释放，切后台不崩 | **PASS（链路）/ PARTIAL（真机行为）** | 创建→播放→暂停→销毁无异常，播放推进 0.030s；宿主为浏览器 `HTMLAudio`，`tt.createInnerAudioContext` 真机行为未验证 |
| 5 | Spine 能加载并播放一个动作 | **PASS（4.1.24 最小骨架）** | `pixi-spine@4.0.6` + runtime-4.1：骨架解析成功，动画 `["idle"]`，tip 骨骼 x 50→29.389；**真实美术 Spine 资产与真机帧率未验证** |
| 6 | 主包 ≤ 4MB 且 `check-bundle` 通过 | **PASS** | `dist/tt` 主包 **0.739MB**（4MB 红线的 18.5%，目标 3.1MB），总包 0.74MB；`check-bundle` 三件套齐全、分包路径存在、无外链 import/require、无 `wx.*` |
| 7 | Linux 工具链结论落文档 | **能构建 + 能 H5 预览，不能上传** | 本机已实测产出三件套（node v22.23.4 + esbuild 0.28.2）；抖音开发者工具无 Linux 版，预览/上传需 Windows/macOS 或人工 |

**附加：可玩闭环 PASS** — 教学局 3/3、完整局 10/10，第 3/6/9 下各触发一次打断并作答正确，状态 `done`（证据 `reports/m0-gates.json → evidence.play`）。
**总判定：`PASS_WITH_DEVICE_PENDING`** —— 技术路线可行，剩余风险集中在"抖音真机/开发者工具"这一层，不在工程链路。

## 1. Linux 构建与验证命令链路（已实测）

```bash
# 0) 环境
node -v            # v22.23.4
npm -v             # 10.9.9
npx esbuild --version   # 0.28.2

# 1) 安装（lockfile）
npm ci

# 2) 静态检查 + 单测
npm run lint                 # tsc --noEmit
npm run check:imports        # 依赖边界（render 之外禁止 pixi.js；domain/data 禁止 tt.*）
npm run check:imports:selftest
npm run validate:config      # 14 张表 + platform.json
npm run scan:text            # 140 条文案 / 2 条性别双写 / 6 行对话
npm run check:pay            # 无支付 API
npm test                     # 77/77

# 3) 出抖音包（game.js / game.json / project.config.json + assets/）
npm run build:tt             # → dist/tt，game.js 735.5KB，资源 14 项
npm run check:bundle         # 三件套 + 分包路径 + 无外链
npm run size                 # 主包 0.739MB / 4MB

# 4) H5 预览（Linux 本机可玩）
npm run build:web            # → dist/web
npm run dev                  # http://localhost:5173/

# 5) 门禁取证（headless Chrome + tt 兼容宿主）
CHROME_PATH=/opt/google/chrome/chrome node tests/e2e/m0-gates.mjs
# → reports/m0-gates.json / m0-boot.png / m0-home.png / m0-sleep-interrupt.png / m0-sleep-full.png

# 6) 打可安装包
npm run package             # → release/home-for-dinner-tt-<时间>.zip
```

微信/其他平台未接入（`platform/wx` 仍是 NOT_IMPLEMENTED 占位，符合 §17）。

## 2. 工程落地（v1.3 §4.2）

```
src/
├─ boot.ts / boot.web.ts     # tt 入口 / H5 入口（同一套 bootCore）
├─ app/       App.ts Shell.ts（路由 + 输入分发 + DI）
├─ core/ data/ domain/       # 从 v1.2 原样搬迁，仅改 import 路径
├─ configs/                   # 14 张配置表（12 业务 + platform + 文本）
├─ platform/
│  ├─ interfaces.ts          # 端口；新增 TouchSource
│  ├─ tt/                    # 平台实现 + touch.ts + innerAudio.ts
│  ├─ web/shim.ts            # H5 的 tt 兼容宿主（预览 + 门禁用）
│  └─ wx/                    # NOT_IMPLEMENTED 占位
├─ render/                   # 唯一允许 import pixi.js 的层
│  ├─ pixi/  App TextFactory TextureCache SpineView
│  ├─ input/ InputRouter HitArea
│  ├─ assets/ loader manifest
│  └─ ui/    Label Button PopupStack
└─ ui/       theme + screens（Boot / Home / Sleep）
build/build.mjs              # esbuild 单文件 + 清单 + 三件套 + H5 壳
tools/                       # check-imports / validate-config / check-bundle / size-budget / scan-*
tests/unit（77）+ tests/e2e/m0-gates.mjs
```

**复用边界**：`domain/`（结算、哄睡判定、事件 DSL、户外、广告门禁、HUD VM）、`data/`（存档、迁移、校验器）、`configs/` 全部原样复用，单测 77/77 未改断言；`render/` 与 `ui/` 按 Pixi 重写（v1.2 的 DOM 版删除）。

**依赖规则已由 CI 卡住**：`render/` 之外的 `pixi.js` import 会失败；`domain/data/core` 出现 `tt.` 或 `render/` 依赖会失败；`game.js` 出现 `import`/`require`/`wx.` 会被 `check-bundle` 拦下。

## 3. 与 v1.3 目标的差距（如实列出）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| `game.js` 在抖音开发者工具/真机启动 | **未验证** | Linux 无开发者工具；H5 等价环境已通过，但 Pixi 的 `tt.createImage`/`WebGL` 在真机上仍可能出问题（C-23/RT-28） |
| 真机四角触摸 / safeArea | **未验证** | 本机 DPR=2、四角 0px 误差；iPhone 刘海与安卓挖孔需真机校准（RT-31） |
| 音频切后台恢复 / iOS 静音键 | **未验证** | 只验证了创建/播放/暂停/销毁链路（T-16 在 M1 补） |
| 真实 Spine 资产 | **未验证** | 只验证了 4.1.24 最小骨架 + 色块纹理；美术资产、换肤、帧率未测 |
| 分包下载（`tt.loadSubpackage`） | 未实现 | M0 只生成分包目录与 `game.json` 声明；下载/校验留 M1 |
| 纹理图集 / 音频池 / 九宫格 / 滚动容器 | 未实现 | T-23 的 M1/M2 部分 |
| 主包预算 | 富余极大 | 0.74MB/4MB；后续美术资源才是主要体积来源 |

## 4. Plan B 评估（未触发）

当前 7 项在 H5 等价环境全部通过，**不启动 Plan B**。触发条件与代价提前写清：

- **触发**：真机/开发者工具出现下面任一硬失败 —— ① `tt.createCanvas` 与 Pixi 的 WebGL 上下文不兼容；② `tt.createImage` 无法作为纹理源且 canvas 中转也失败；③ 中文 Text 在真机出现方块/错位且换字体无效；④ Spine 纹理/蒙皮在真机错乱。
- **方案**：按 v1.3 §3.1 Plan B 自研 Canvas 2D 微内核（`render/canvas2d/`），保持与 `render/pixi/` 相同签名（Stage/Sprite/Text/Graphics），业务与 UI 不动。
- **代价**：+10~15 点；表现降级（无批处理/着色器，Spine 需降级序列帧，需美术补帧）；主包可再省约 0.4MB。
- **为什么现在不切**：Plan B 会把"图集/文本/Spine/粒子"全部自研，工期多 3–4 周；而当前风险集中在一次性的适配层，domain/data/配置全部可复用，切回成本可控。

## 5. 下一步（M1 建议顺序）

1. 拿到抖音开发者工具（Windows/macOS）后，用 `dist/tt` 走一遍：导入 → 真机预览 → 四角点击 → 音频 → 音频切后台，回填本报告第 3 节。
2. T-02/T-03/T-04：存档双缓冲、`/time` 取时、结算重放测试（domain 已就绪，接平台即可）。
3. T-05：把当前哄睡屏的色块替换为 Spine/序列帧，补粒子与震动分层。
4. T-23：NineSlice/ScrollView/PopupStack 扩容 + 截图回归（Playwright）。
5. 资源管线：图集打包 + `assets.json` sha256 校验 + `tt.loadSubpackage` 下载与失败重试。
