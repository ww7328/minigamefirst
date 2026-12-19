# M2 分享链路验收（表情差分 / 表情包 / 分享卡）

> 口径：H5 预览 + tt 兼容 shim 实测；**抖音真机未验**，结论单列在 §5。
> 证据：`tests/e2e/m2-share.mjs`（5/5 PASS）、`reports/m2-share.json`、`reports/m2-share-*.png`。

## 1. 范围与入口

| 入口 | 位置 | 代码 |
|---|---|---|
| 主界面 | 底部「表情包 / 分享卡」两个按钮 | `HomeScreen` → `ctx.goShare(tab)` |
| 结算弹窗 | 哄睡完成后弹窗内两个按钮 | `SleepScreen.finish()` → `ctx.goShare(tab)` |
| 表情差分 | 主界面角色右上头像气泡、哄睡右下头像气泡 | `ExpressionPortrait` |
| 保存 | 分享页「保存到相册」 | `ShareScreen.doSave()` → `platform.share` |

## 2. 12 表情差分映射

纯函数：`src/domain/expression/expression.ts`（单测 `tests/share.test.ts`）。

| 玩法状态 | 表情 |
|---|---|
| idle 待机 | calm |
| tap 点击 | smile |
| pat 轻拍成功 | laugh |
| patDeep 深拍 | sleepy |
| dream 梦话 | sleepy |
| interrupt 打断 | surprised |
| correct 答对 | proud |
| wrong 答错/操作失败 | sad |
| done 结算 | smile |
| outdoor 户外成功 | laugh |
| gift 礼物 | miss |

哄睡判定补充：`ok→laugh`、`tooFast→surprised`、`tooShort→sad`、`tooSlow→tired`、`tooSmall/notVertical→guilty`、`outOfPanel→surprised`、未知→calm。

表现层说明：当前是「头像气泡」而不是整张角色换脸，等真人分层/Spine 到位后由 `ExpressionPortrait` 只保留状态选择，换最终表现。

## 3. 导出与保存实现

- 合规路径：`src/platform/tt/album.ts`
  - 表情包：1080×1080 奶油底 + 720px 表情 + 一行配文。
  - 分享卡：1080×1920 模板（`subpackages/album/art/share-card-1080x1920.jpg`）+ 表情叠在图片槽 + 标题/正文/落款。
  - 分包：加载前先 `loadSubpackage('emoji'|'album')`（H5 无 API 视为可用）。
  - 导出：优先 `canvas.toTempFilePath`（抖音），否则 `toDataURL`（H5），返回 `path/bytes`。
  - 授权：`getSetting` → 明确拒绝才 `authorize` → 仍失败 `openSetting` 并复查 → 最后才判定 `authDenied`。
  - 保存：`saveImageToPhotosAlbum({filePath})`；失败按 `errMsg` 分类「授权拒绝 / 其他失败」，不吞错。
- H5 shim（`src/platform/web/shim.ts`）实现同一组 API：`getSetting/authorize/openSetting/saveImageToPhotosAlbum`，保存时触发浏览器下载并写 `__ALBUM_SAVES__` 供门禁取证。
- UI 反馈：保存中有「正在合成…」，成功/拒绝/失败/不支持四类文案；失败不崩、可重试。

## 4. 实测结果（本机 Chromium）

| 编号 | 项 | 结果 | 关键证据 |
|---|---|---|---|
| M2-05 | 主界面 → 表情包，9 张分包贴图 + 3×3 选择 | PASS | tab=emoji，selected=smug |
| M2-06 | 表情包合成保存 | PASS | ok=true，60710 bytes，累计保存 1 |
| M2-07 | 分享卡合成保存（1080×1920） | PASS | ok=true，113345 bytes，累计保存 2 |
| M2-08 | 授权拒绝 | PASS | authDenied=true，保存计数不增加 |
| M2-09 | 结算弹窗 → 表情包 | PASS | finished=true，跳转 tab=emoji |
| 回归 | M1 门禁 | PASS 13/13 | `reports/m1-gates.json` |
| 回归 | M2 素材门禁 | PASS 4/4 | `reports/m2-assets.json` |
| 体积 | 主包 / 总包 | 1.98MB / 2.44MB | `reports/size-report.txt` |

截图：`reports/m2-share-home.png`、`m2-share-emoji.png`、`m2-share-card.png`、`m2-share-denied.png`、`m2-share-settle.png`。

## 5. 真机未验 / 已知缺口

- 抖音真机未验：`tt.createCanvas` 的 `toTempFilePath` 行为、`scope.album` 授权文案、`saveImageToPhotosAlbum` 失败码、emoji/album 分包首次下载耗时。
- 分享卡当前只有 1 张模板；男女宝宝共用同一套表情图（`composeEmoji` 的 gender 参数暂未分图）。
- 表情差分目前是头像气泡，不是角色整脸；未接对话系统。
- H5“保存”是触发下载，不是真正写入系统相册；这只是预览路径，不代表真机。
- 保存成功后的二次分享（`tt.shareAppMessage`）只做了空实现兜底，未做分享图与渠道参数联调。
