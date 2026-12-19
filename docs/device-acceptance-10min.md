# 十分钟真机验收清单（M2 玩法 / 相册 / 埋点）

> **状态：未执行。** 本文件是操作手册与判定口径，沙箱内没有抖音开发者工具与真机，任何一项都不得写成「已通过」。
> H5 能覆盖的部分已由 `tests/e2e/m2-probe.mjs` 自动验证（P0-01~10），真机项必须在设备上重新采集。
> 探针：`src/dev/deviceProbe.ts`；报告脚本：`scripts/probe-report.mjs`。

## 0. 准备（1 分钟）

1. 抖音开发者工具导入 `release/home-for-dinner-tt-*.zip`，把占位 AppID 换成真实 AppID，生成体验版二维码。
2. 真机扫码进入，打开调试控制台（或 vConsole）。
3. 开启探针：控制台执行 `__PROBE__.enable()` 后重载；或启动参数加 `?probe=1`（H5）。
4. 预期：`__PROBE__` 存在且 `enabled=true`；`[probe] probe_enabled PASS`。

## 1. 十分钟步骤

| # | 时间 | 操作 | 预期结果（判定口径） | 类型 | 记录方式 |
|---|---|---|---|---|---|
| 1 | 1' | 冷启动到主界面 | ≤5s 进主界面；有房间背景与角色；无红屏/白屏 | 真机必测 | `__PROBE__` 步骤 `launch`/`home_visible` |
| 2 | 1' | 进「成长 → 相册」，再看一次表情包页 | 分包首次下载有 `[subpackage] name=... code=LOAD_OK ms=...`；图片正常显示 | 真机必测 | `subpackages` 快照 |
| 3 | 1.5' | 表情包页点「保存到相册」，首次选**允许** | 系统授权弹窗 → 相册出现 1080×1080 图；步骤 `emoji_save=PASS code=OK` | 真机必测 | `snapshot.share.stats` |
| 4 | 1.5' | 分享卡保存 + 相册页「存这一页」 | 两张 1080×1920 图入相册；`card_save`/`album_page=PASS` | 真机必测 | 同上 |
| 5 | 1' | 系统设置里关掉相册权限，再保存一次 | 页面提示「需要相册权限…」；步骤 `emoji_save=FAIL code=AUTH_DENIED`；控制台有 `[album] code=AUTH_DENIED` | 真机必测 | 错误码 + 截图 |
| 6 | 1' | 重新允许权限，再保存 | 恢复成功，不残留拒绝态 | 真机必测 | `emoji_save=PASS` |
| 7 | 1' | 打开开发者工具 Network / 自建 `/report` | 有 `app_start`、`book_*`、`shop_buy` 等事件；参数无中文；`platform=tt` | 真机必测（H5 只验入参） | `snapshot.analytics.lastReport` |
| 8 | 1' | 哄睡进入「打断」状态，切后台 10s 再回来 | 倒计时不减少（暂停）；步骤 `bg_timer` 记录后台时长≈10000ms | 真机必测 | `steps.bg_timer.ms` |
| 9 | 1.5' | 低端机跑主界面 + 哄睡 30s | FPS ≥24（目标 30）；纹理 ≤64MB；判定不降级 | 真机必测 | `steps.fps`/`textures` |
| 10 | 0.5' | 控制台 `await __PROBE__.runSelfCheck()` → `await __PROBE__.copyLog()` | 得到完整 JSON；粘到 `reports/device-probe-raw.json` | 真机必测 | 文件回传 |

> 时间紧时可只跑 1/3/5/8/9/10；但 3/5/8/9 缺一项就不能宣称对应能力通过。

## 2. 回传与出报告

```bash
# 把 copyLog 的 JSON 存成 reports/device-probe-raw.json
node scripts/probe-report.mjs --raw reports/device-probe-raw.json --device
# 输出 reports/device-probe.json；deviceVerified 只有在 --device 且全部步骤 PASS 时才为 YES
```

没有 `--device` 时报告固定写 `source=h5-or-unlabeled`、`deviceVerified=false`，防止把 H5 结果冒充真机。

## 3. 失败判定与日志检索

| 错误码 | 含义 | 用户可见 | 去哪看 |
|---|---|---|---|
| `AUTH_DENIED` | 相册权限被拒 | 「需要相册权限，请在设置里允许」 | `[album] code=AUTH_DENIED` |
| `SAVE_UNSUPPORTED` | 宿主无 `saveImageToPhotosAlbum` | 「当前环境不支持保存」 | 同上 |
| `SAVE_FAILED` | 保存接口失败（非权限） | 「保存失败，请稍后重试」 | `[album] code=SAVE_FAILED` |
| `EXPORT_FAILED` | `toTempFilePath`/`toDataURL` 失败 | 同上 | `[album] code=EXPORT_FAILED` |
| `SUBPACKAGE_FAILED` | 分包下载失败 | 「保存失败」 | `[subpackage] name=... code=LOAD_FAIL` |
| `TEMPLATE_LOAD_FAILED` | 相册/分享卡底图加载失败 | 「保存失败」 | `[album] code=TEMPLATE_LOAD_FAILED` |
| `CANVAS_UNAVAILABLE` / `CTX_UNAVAILABLE` | 宿主画布不可用 | 「保存失败」 | 同上 |
| `NO_HOST` | 平台对象缺失 | 「当前环境不支持」 | `[album] code=NO_HOST` |
| `REPORT_FAIL` | 自建 `/report` 失败 | 不打扰用户 | `[analytics] code=REPORT_FAIL count=n` |
| `LOW_FPS` | FPS < 24 | 无 | `steps.fps.code` |

失败兜底要求：UI 必须给出上述文案之一并打可检索日志，不允许静默；探针步骤必须留 `code`。

## 4. H5 已覆盖 vs 真机必测

| 能力 | H5 已覆盖（自动化） | 真机必测 |
|---|---|---|
| 探针开关与日志落盘 | `gates:probe` P0-01/07 | Storage 实际写入 |
| 保存链路与错误码 | P0-03/08（shim 下载模拟） | 系统相册写入、授权弹窗 |
| 分包加载记录 | P0-04（无 API 时 `API_MISSING`） | 真机 `tt.loadSubpackage` 首次耗时/失败 |
| 埋点清洗与 flush | P0-05、`m2-gameplay` M2-22 | 平台后台/自建接口实际入库 |
| FPS / 纹理内存 | P0-06（headless 参考值，不代表真机） | 低端机实测 |
| 切后台计时 | M1-09（H5 暂停） | 真机 `onHide/onShow` 与倒计时 |
| 相册页版式 | `m2-gameplay` M2-20 | 真机图幅与文字截断 |

## 5. 当前结论

- H5 侧：探针、失败码、日志落盘与回传开关可用（见 `reports/m2-probe.json`）。
- 真机侧：**全部未执行**。填完 §1 并把 `--device` 报告附上后，才能逐项改判。
