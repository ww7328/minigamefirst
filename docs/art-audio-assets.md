# 美术与音频资产清单（M2 素材批次）

> 口径：本文所有素材都是**程序化生成的可用占位资产（L0/L1/L2）**，不是真人美术/作曲成品。
> 需要真人补的部分单列在 [art-audio-todo-human.md](./art-audio-todo-human.md)。
> 生成脚本可复现：`npm run gen:art`、`npm run gen:audio`。

## 1. 方向与约束

- 风格：**绘本底 + 表情包魂**（策划 §11.1）——场景温柔、脸夸张；低饱和暖色，单一高饱和点缀（红球/黄星星）。
- L0–L3 分级沿用架构 v1.3 §10.2：
  | 级别 | 定义 | 本批覆盖 | 归属 |
  |---|---|---|---|
  | L0 首屏必需 | 缺了无法完成第一次哄睡 | 房间背景、婴儿角色、UI 面板/按钮、哄睡音效、白噪音 1 种 | 主包 |
  | L1 首日增强 | 前 30 分钟会用到 | 哄睡近景、户外背景、白噪音 3 种、BGM 8 秒循环 | 主包 |
  | L2 阶段/入口 | 进入对应内容才需要 | 幼儿园背景/角色、9 张表情包、分享卡模板 | `stage-kg` / `emoji` / `album` 分包 |
  | L3 按需/二期 | 低频或未来 | 真实 Spine、演出序列帧、付费外观 | 不进本次包体 |

- 技术约束：PixiJS 7.4 渲染；domain 不 import pixi/tt；资源路径只认构建清单（`assets.json`），运行时不猜路径。
- 体积红线：抖音主包 ≤ 4MB；本批实测见 §6。

## 2. 美术资产清单

路径前缀：主包 `assets/art/`，分包 `subpackages/<pkg>/art/`。

### 2.1 背景（JPEG，750×1334，质量 88）

| ID | 文件 | 归属 | 级别 | 用途 | 状态 |
|---|---|---|---|---|---|
| bg.babyRoomDay | `bg/baby-room-day.jpg` | 主包 | L0 | 主界面白天房间 | 程序化占位，已接入 |
| bg.babyRoomNight | `bg/baby-room-night.jpg` | 主包 | L0 | 夜晚房间（备用/事件） | 程序化占位，未接屏 |
| bg.babyRoomSleep | `bg/baby-room-sleep.jpg` | 主包 | L0 | 哄睡近景大床 | 程序化占位，已接入 |
| bg.outdoorPark | `bg/outdoor-park.jpg` | 主包 | L1 | 推车晒太阳（户外行动卡） | 程序化占位，未接屏 |
| bg.kindergarten | `stage-kg/bg/kindergarten.jpg` | `stage-kg` | L2 | 幼儿园事件背景 | 程序化占位，未接屏 |

### 2.2 角色（PNG，透明底）

| ID | 文件 | 尺寸（@2x） | 归属 | 用途 | 状态 |
|---|---|---|---|---|---|
| char.babyIdle | `char/baby-idle.png` | 800×1040 | 主包 | 主界面婴儿坐姿 | 已接入 + 呼吸/点击预留 |
| char.babySleep | `char/baby-sleep.png` | 960×720 | 主包 | 哄睡睡着 | 已接入 + 程序化呼吸 |
| char.kgIdle | `stage-kg/char/kg-idle.png` | 840×1240 | `stage-kg` | 幼儿园孩子 | 占位，未接屏 |
| char.babyFace.* | `char/baby/face-{smile,laugh,sad,proud,sleepy,angry,surprised,cry,guilty,tired,miss,calm}.png` | 480×480 | 主包 | 12 个基础表情 | 已接头像气泡（映射见 m2-share-acceptance.md） |

角色一致性钩子：婴儿保留「捏衣角/踮脚」动作位，真实 Spine 接入后复用同一段动画曲线（策划 §11.2）。

### 2.3 表情包（PNG，240×240 透明底，`emoji` 分包）

| 文件 | 表情 | 用途 |
|---|---|---|
| `emoji-smug.png` | 得意 | 对话差分 / 存图分享 |
| `emoji-guilty.png` | 心虚 | 同上 |
| `emoji-fake-sleep.png` | 装睡 | 同上 |
| `emoji-breakdown.png` | 崩溃 | 同上 |
| `emoji-stubborn.png` | 嘴硬 | 同上 |
| `emoji-sneaky-eat.png` | 偷吃 | 同上 |
| `emoji-perfunctory.png` | 敷衍 | 同上 |
| `emoji-confused.png` | 迷惑 | 同上 |
| `emoji-beg.png` | 求饶 | 同上 |

> 只是「能看懂的一张脸」，离策划要求的成品夸张度还有距离。
> 已接入保存：1080×1080 合成 + `tt.saveImageToPhotosAlbum` 授权/拒绝/失败兜底，见 [m2-share-acceptance.md](./m2-share-acceptance.md)。

### 2.4 UI（PNG，九宫格）

| 文件 | 规格 | 九宫格 inset | 用途 |
|---|---|---|---|
| `ui/panel.png` | 240×240（@2x） | 28 | 对话/结算纸面板 |
| `ui/btn-primary.png` / `-down.png` | 320×320 | 28 | 主按钮（暖色） |
| `ui/btn-soft.png` / `-down.png` | 320×320 | 18–28 | 次级按钮（奶油色） |
| `ui/icons.png` | 512×384，4×3 格 @128 | — | 12 个图标：零钱/精力/心/书/月亮/太阳/齿轮/相机/星/锁/钟/家 |
| `ui/icons.json` | — | — | 图标在表里的列行索引 |

按钮皮肤已接 `Button.setSkin()`：正常/按下两张图到位后替换，失败保留纯色圆角底。

### 2.5 粒子与光效

| 文件 | 尺寸 | 用途 | 状态 |
|---|---|---|---|
| `fx/heart.png` | 192×192（@3x） | 哄睡抚摸粒子 | 已接入 Sprite 池 |
| `fx/spark.png` | 192×192 | 每 4 个粒子替换一次 | 已接入 |
| `fx/glow.png` | 256×256 | 夜灯/暖光叠加 | 已产出，未接屏 |
| `fx/zzz.png` | 192×192 | 睡着 Z 字 | 已产出，未接屏 |
| `fx/dust.png` | 96×96 | 灰尘/微光 | 已产出，未接屏 |

### 2.6 分享图模板（`album` 分包）

- `album/share-card-1080x1920.jpg`：1080×1920，顶部标题底板、中部 860×880 虚线图片槽、配文槽、底部品牌条。
- 文字与表情由游戏离屏 Canvas 叠加（架构 O-06），模板本身不含可识别信息。
- 状态：已接入合成为 1080×1920 并保存到相册（模板来自 `album` 分包），见 [m2-share-acceptance.md](./m2-share-acceptance.md)。

## 3. 音频资产清单

格式：MP3 单声道 44.1kHz 64kbps；生成脚本 `scripts/gen-audio.mjs`（Node 合成 PCM → ffmpeg）。

| key | 文件 | 时长 | 循环 | 默认音量 | 用途 |
|---|---|---|---|---|---|
| `bgm.home` | `bgm/home-loop.mp3` | 8.0s | 是 | 0.45 | 主界面八音盒循环（同旋律后续做变奏） |
| `sfx.pat` | `sfx/pat.mp3` | 0.22s | 否 | 1.0 | 哄睡轻拍 |
| `sfx.pat_deep` | `sfx/pat-deep.mp3` | 0.30s | 否 | 1.0 | 深睡重拍 |
| `sfx.interrupt` | `sfx/interrupt.mp3` | 0.62s | 否 | 0.85 | 打断提示 |
| `sfx.correct` | `sfx/correct.mp3` | 0.72s | 否 | 0.8 | 打断选择正确 |
| `sfx.wrong` | `sfx/wrong.mp3` | 0.42s | 否 | 0.7 | 失败/选择错误 |
| `sfx.chime` | `sfx/chime.mp3` | 1.4s | 否 | 0.75 | 奖励/户外结算 |
| `sfx.done` | `sfx/done.mp3` | 2.0s | 否 | 0.85 | 哄睡/一天结算 |
| `sfx.dream` | `sfx/dream.mp3` | 1.6s | 否 | 0.5 | 梦话气泡 |
| `sfx.tap` | `sfx/tap.mp3` | 0.15s | 否 | 0.6 | 按钮点击（全局） |
| `white.rain` | `white/rain.mp3` | 10s | 是 | 0.45 | 白噪音·雨（默认） |
| `white.fan` | `white/fan.mp3` | 10s | 是 | 0.45 | 白噪音·风扇 |
| `white.heartbeat` | `white/heartbeat.mp3` | 10s | 是 | 0.45 | 白噪音·心跳 |

响度实测（ffmpeg volumedetect）：BGM 均值 -14.8dB / 峰值 -3.6dB；音效均值 -10~-16dB；白噪音均值 -19~-20dB。

### 3.1 播放策略（已实现）

- 池：`AudioPool` 上限 **4 并发**，超出丢最旧并 `destroy()`；短音效播完自动释放。
- BGM：单轨，进入主界面 300ms 淡入；进入哄睡 300ms 淡出（让位白噪音）；白噪音单轨，可切雨/风扇/心跳/关。
- 降级：宿主没有 `createInnerAudioContext`，或单条播放 `onError`，回退 M0 合成器并计入 `stats.sfxFallback`，不静默假播。
- 震动：`playSfx` 成功路径调用一次 `vibrateShort`（受设置开关控制）。
- 真机待确认：iOS 静音键、快速切后台的 `play()` 抛错、4 并发上限的实际表现。

## 4. 打包与加载

- 构建：`node build/build.mjs --target tt` 会把：
  - `assets/art/**` → `dist/tt/assets/art/**`（主包）
  - `assets/art/{stage-kg,emoji,album}/**` → `dist/tt/subpackages/<pkg>/art/**`
  - `assets/audio/**` → `dist/tt/assets/audio/**`（主包）
- 清单：主包 `dist/tt/assets/assets.json`，分包各自 `<root>assets.json`，含 `path/bytes/sha256/bundle`；`tools/check-bundle.mjs` 校验「文件存在 + sha256 匹配 + 无未登记资源」。
- 运行时：
  - `src/ui/artKeys.ts` 是唯一路径表；`ArtService` 异步加载，`when(path, cb)` 到位回调，失败只 warn 并保留色块兜底。
  - `subpackages/**` 路径会先 `tt.loadSubpackage(name)`（H5 预览直接视为可用）。
  - `src/ui/skin.ts` 统一给按钮套九宫格皮肤。

## 5. Spine 现状与替代方案

**结论：真实 Spine 骨骼动画本次未替换。** 原因：

1. 仓库/共享目录没有可用的 `.spine`/`.json + .atlas + .png` 角色工程，只有 M0 自造的 64×64 测试骨架；
2. 当前 Linux 环境没有 Spine Editor 授权与绑定/动画产能，程序化生成无法产出带权重、网格变形、符合 Spine 4.1 规范的角色；
3. M0 已证明 `pixi-spine` 4.1 运行时能加载并推进动画（门禁 5），缺的是**资产**而不是**能力**。

替代方案（已落地一半）：

- **方案 A（当前）**：整图 PNG + 程序化动画。已实现呼吸缩放、位置浮动、表情切片（12 张）与粒子；哄睡/主界面已在用。
- **方案 B（M2 内可做）**：分层贴图 + 程序化骨骼（推荐先做）。
  - 部件：`body`、`head`、`hair`、`eyes-open`、`eyes-closed`、`mouth-{smile,open,frown}`、`arm-l`、`arm-r`、`blanket`。
  - 画布：单层 1024×1024（@2x 512 设计），透明 PNG；锚点：head (0.5, 0.85)、arm (0.15, 0.1)、eyes (0.3/0.7, 0.42)。
  - 动画：呼吸 = body/head 反向 1.5% 缩放；眨眼 = eyes-open/closed 每 3–6s 切换 120ms；拍背反馈 = arm 轻微旋转 + 粒子。
  - 命名：`char/baby/layer/{part}-{state}.png`，图集可放 `assets/art/char/baby/atlas.json`。
- **方案 C（真人）**：Spine 4.1 导出 `.json + .atlas + .png`，1 套骨架 + 12 表情 + 3 个待机动作（站/坐/睡）+ 关键演出序列帧；规格见真人清单 P0。

## 6. 体积与验收（本批实测）

命令：`npm run build && npm run check:bundle && npm run size`

| 项 | 数值 |
|---|---|
| 主包 | ≈1.96MB / 4MB（49%） |
| `stage-kg` 分包 | ≈126KB |
| `emoji` 分包 | ≈300KB |
| `album` 分包 | ≈47KB |
| 总包 | ≈2.42MB / 20MB |

> 实测数字以 `reports/size-report.txt` 为准（每次构建覆盖）。

门禁证据：

- `tests/e2e/m2-assets.mjs`：4/4 PASS（主界面贴图、哄睡贴图、mp3 真实请求、心形粒子），截图 `reports/m2-*.png`，证据 `reports/m2-assets.json`。
- `tests/e2e/m1-gates.mjs`：13/13 PASS（布局调整后回归）。
- 单测：`tests/audio-assets.test.ts` 校验 13 条音频、41 项美术路径真实存在，4 并发池淘汰逻辑。

## 7. 未闭环 / 不要当成成品的东西

- 所有美术与音频都是**程序化占位**：没有手绘质感、没有专业混音与母带、没有角色表演设计。
- 未接：对话系统内的表情差分、户外/幼儿园实际场景切换、图标接入 HUD。
- 未验：抖音真机音频（静音键/并发/切后台）、分包下载、低端机纹理内存。
- 真机与主观听感必须由人复验；不得用本文档代替验收。
