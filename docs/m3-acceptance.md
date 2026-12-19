# M3 验收（变现与合规）

> 口径：H5 + tt shim 实测；**抖音真机与提审未执行**。版本 `0.6.0-m3-monetization`。
> 证据：`tests/e2e/m3-gates.mjs`（11/11 PASS）、`reports/m3-gates.json`、`reports/m3-*.png`。
> 回归：M0 PASS_WITH_DEVICE_PENDING、M1 15/15、M2 素材 4/4、玩法 15/15、分享 5/5、探针 10/10。

## 1. 门禁结果

| ID | 项目 | 结论 | 关键证据 |
|---|---|---|---|
| M3-01 | 启动第 1 屏适龄提示；同意前埋点为空 | PASS | step=age，埋点 0 条 |
| M3-02 | 隐私页拒绝：停在启动壳、不可进入 | PASS | blocked=true，consented=false |
| M3-03 | 用户协议拒绝不可进入；同意后进主界面 | PASS | 最终 screen=home |
| M3-04 | 首日/未达节点广告入口不可见 | PASS | visible=false，reason=node |
| M3-05 | 节点 2 起入口可见（三层同时满足） | PASS | availability=ready，dailyCap=1 |
| M3-06 | 完播发奖 +20 精力，adById=1，入口消失 | PASS | 精力 65→85，visible true→false |
| M3-07 | 单实例 + 回调只注册一次 | PASS | create=1，onClose=1，onError=1 |
| M3-08 | 未看完不发奖、不计数 | PASS | isEnded=false，精力不变，adById=0 |
| M3-09 | 其余 6 个广告位三层不可达 | PASS | 全部 enabled=false + unsupported |
| M3-10 | 注销二次确认、清本地档与同意记录 | PASS | node 3→1，createdAt 变化，consented=false |
| M3-11 | 注销后回三屏，埋点不再新增 | PASS | step=age，consented=false |

## 2. 实现要点

### 2.1 唯一激励视频位（精力补充）

- 配置：`src/configs/ad.json` → 仅 `energy` enabled，`dailyCap=1`；校验器强制 **1..2**（`ConfigValidator`），其余 6 位必须关闭。
- 三层不可达：
  1. 配置层：`enabled=false`（非 energy）；
  2. 平台层：`AdPlacementId` 类型只有 `'energy'`，`TtAdService.availability/show` 对其它 id 返回 `unsupported`；
  3. UI 层：`HomeScreen` 只按 `app.adState('energy').visible` 渲染，入口不满足门禁时 `visible=false` 且不响应点击。
- 门禁：`adGate` 固定短路顺序（policy → silent → offline → unsupported → error → hideUntil → node → 日限 → 全局日限）。
- 单实例：`TtAdService.ensureInstance()` 只创建一次，`onLoad/onClose/onError` 只在创建时注册；每次 `show` 通过 `currentSettle` 转发给当前 Promise。
- 发奖：`App.requestEnergyAd()` 只有 `status === 'rewarded'` 才调用 `grantAdReward`；先计数再发奖，精力溢出丢弃；`isEnded !== true` 一律不发。
- 同意前不初始化广告 SDK：构造时仅在 `hasConsent()` 为真时 `preload`，同意后再预热。

### 2.2 启动三屏

`BootScreen` 改为 3 步（1/3、2/3、3/3）：

1. 适龄提示（8+、内容与广告说明）；
2. 隐私政策（数据清单、第三方/广告 SDK、可撤回）；
3. 用户协议（服务内容、数据与注销、虚拟物品、广告、未成年人）。

任一步「不同意」：`blocked=true`，停留启动屏并提示，`consented=false`。三屏全部同意后才 `grantConsent()` 并进入主界面。同意前 `App.track` 直接丢弃，`AnalyticsService` 不产生队列。

### 2.3 注销与数据删除

入口：成长 → 相册 → 账号与数据。二次确认后 `App.deleteAccount()`：

- 删除：本地存档与备份、隐私同意记录、埋点缓冲、登录 token、探针日志；
- 有后端时：`DELETE /account`（云端存档 + 账号），未配置/未登录时明确返回 `cloudConfigured=false`；
- 不删除：系统相册里已保存的图片（用户自行删除）、抖音账号本身；
- 完成后回到启动三屏，新档从 node 1 开始。

### 2.4 H5 shim

- 激励视频：`createRewardedVideoAd` 模拟创建/加载/展示，`onClose(isEnded)`、`onError`；
  `__AD_OUTCOME__ = 'rewarded' | 'closed' | 'error'` 控制结果，`__AD_STATS__` 记录 create/onLoad/onClose/onError/show，用于验证单实例与回调注册次数。
- 隐私授权：`requirePrivacyAuthorize` 直接成功；拒绝分支由界面按钮模拟。
- 埋点：`__ANALYTICS__` 记录宿主收到的上报，同意前应为空。

## 3. 体积与包

| 项 | 值 |
|---|---|
| 主包 | 2.06MB / 4MB（51.5%） |
| 总包 | 2.52MB |
| 安装包 | `release/home-for-dinner-tt-202612190354.zip`（1843.4KB） |

## 4. 未验 / 待补（如实标注）

1. **抖音真机未验**：真实激励视频拉起、完播判定、onError 错误码、广告 SDK 初始化时机。
2. **平台隐私弹窗未验**：`requirePrivacyAuthorize` 真机表现与拒绝后的再次授权路径。
3. **云端注销未验**：预览未配置 `endpoints.api`，`DELETE /account` 仅代码路径与降级已验证。
4. **提审未执行**：材料清单见 [`docs/m3-review-checklist.md`](./m3-review-checklist.md)，其中主体资质、软著/备案、正式协议文本需用户提供。
5. **协议/政策文案为占位**：上线前需法务确认主体名称、联系方式、数据保留期限与争议解决条款。
6. **广告频次策略**：当前默认 1 次/日；调至 2 需同时评估留存与平台审核口径。

## 5. 复跑

```bash
npm run dev           # 另开终端
npm run gates:m3      # 11 项 M3 门禁
npm run gates:m1      # 三屏启动回归
npm run gates:gameplay
npm run gates:share
npm run gates:probe
npm run verify
```
