# 抖音小游戏自动部署链路验证（Linux）

> 结论口径：**已验证** = 本机实际执行并拿到输出；**推测** = 基于代码/文档推断，未跑通。
> 验证时间：2026-12-19，环境：Debian 13 x86_64 / Node v22.23.4 / 网络仅代理可达（直连被墙）。

## 0. 一句话结论

**工具链可以在 Linux 上安装并运行，preview / upload 命令都真实存在且能执行到"登录校验"这一步；卡点是登录态，不是平台/架构不支持。**
本机没有（也不应该替用户做）登录，所以"上传成功"这一步**未验证**，不能写成可用。

| 环节 | 状态 | 依据 |
| --- | --- | --- |
| `tt-minigame-ide-cli` 在 Linux 安装 | **已验证** | `npm i tt-minigame-ide-cli@2.1.2` 成功（386 包，约 2MB），`tmg --version` → `2.1.2` |
| 支持 preview / upload | **已验证** | `tmg --help` 列出 `preview`、`upload`、`version`、`login`、`login-e`、`set-config`；子命令参数见下表 |
| 项目结构校验 | **已验证** | 在 `dist/tt` 下执行成功读取 `project.config.json`；占位 AppID 时原文报 `Project Error: 请使用正确的 AppId` |
| 网络可达平台 API | **已验证（需显式代理）** | 不传 `-p` 时卡在 `developer.toutiao.com:443` 建连（沙箱直连被封）；传 `-p http://127.0.0.1:18080` 后立即返回业务错误 |
| 未登录时的行为 | **已验证** | `Error: 检测到本地无 Cookie，请重新登录`，**但 exit code = 0** |
| 登录方式 | **已验证（交互入口）/ 未验证（成功态）** | `tmg login` 进交互选择 Mobile / Email / Cancel；Mobile 先问手机号（短信验证码流程）；`login-e <email> <password>` 可非交互，假账号返回 `Login Error: 账号或密码错误，请重试。` |
| 会话持久化位置 | **部分验证** | 配置目录 `~/.tmg-cli/config.json`（`tmg set-config` 会写入）；未登录成功，无法确认会话字段结构 |
| 手工注入 cookie 免登录 | **已验证失败** | 手动写 `cookies: ["sessionid=..."]` 后仍报"无 Cookie" → 不要走这条路 |
| 上传后平台审核 | 不在工具范围 | 仍需在开放平台提审 |

## 1. 实测命令与原文

```bash
# 1) 安装（Linux 可用，纯 Node，无系统依赖、无 os 字段限制）
mkdir -p /tmp/tmg && cd /tmp/tmg && npm init -y && npm i tt-minigame-ide-cli@2.1.2
./node_modules/.bin/tmg --version            # 2.1.2

# 2) 能力与参数
./node_modules/.bin/tmg preview --help
./node_modules/.bin/tmg upload --help
```

关键参数（`--help` 原文整理）：

| 命令 | 参数 |
| --- | --- |
| `tmg preview [entry]` | `-o/--output <path>` 二维码图片路径、`--disable-cache`、`-s/--small`、`-u/--copy`、`-p/--proxy`、`--minigame-query / --minigame-scene / --minigame-launch-from / --minigame-location`、`-n/--android-use-native` |
| `tmg upload [entry]` | `-v/--app-version`（必填）、`-c/--app-changelog`、`--channel`（测试通道）、`-o/--output`、`-p/--proxy`、`-s/--small`、`-u/--copy`、`-b/--background-color`、`-n/--android-use-native` |
| `tmg login` | `-m/--mobile`、`-e/--email`、`-p/--proxy`（交互式） |
| `tmg login-e [email] [password]` | 非交互邮箱登录（**CI 唯一可脚本化的登录入口**） |
| `tmg set-config` | `--allow-report-event <yes|no>`、`--envType online|boe|ppe`、`--proxy` |
| `tmg version [entry]` | 查线上版本（校验登录态最快的方式） |

```bash
# 3) 无登录跑 preview（原文，节选）
$ tmg preview -p http://127.0.0.1:18080
setConfig {"proxy":"http://127.0.0.1:18080"}
Error: 检测到本地无 Cookie，请重新登录
EXIT=0          # ← 注意：失败仍返回 0

# 4) 假 AppID（占位符）
$ tmg preview -p http://127.0.0.1:18080
Project Error: 请使用正确的 AppId

# 5) 有格式但平台不存在的 AppID
$ tmg preview -p http://127.0.0.1:18080
Error: 检测到本地无 Cookie，请重新登录     # 先校验登录，再查 AppID

# 6) 假账号邮箱登录（证明登录 API 可达、流程可脚本化）
$ tmg login-e m0-verify@example.invalid not-a-real-password -p http://127.0.0.1:18080
Login Error: 账号或密码错误，请重试。
EXIT=0

# 7) 不传代理时：连 developer.toutiao.com:443 直接卡死（NODE_DEBUG=http,https 可见 createConnection 后无响应）
```

**两个坑（都已实测）**：
1. **tmg 失败时退出码仍是 0** —— CI 不能只看 exit code，必须匹配输出关键字（`scripts/deploy-tt.mjs` 已实现）。
2. **不读 `HTTPS_PROXY` 环境变量**（`NODE_DEBUG` 显示 `agents: { https: undefined }`），必须显式 `-p`；同时它会向 `http://` 统计接口上报导致 `400 The plain HTTP request was sent to HTTPS port`，用 `tmg set-config --allow-report-event no` 关闭。

## 2. 完整命令链路（Linux，已验证到登录前一步）

```bash
# 0) 一次性：装 CLI + 关统计
npm i -D tt-minigame-ide-cli@2.1.2
npx tmg set-config --allow-report-event no

# 1) 构建（AppID 从环境变量进产物）
TT_APPID=ttxxxxxxxxxxxxxxxx npm run build:tt
npm run check:bundle && npm run size

# 2) 首次登录（必须有人的账号，交互式）
npx tmg login          # Mobile→手机号+短信验证码 / Email→邮箱+密码
npx tmg version        # 应返回线上版本而不是"无 Cookie"

# 3) 预览（拿到二维码图片，真机扫码自测）
npm run deploy:tt -- --output reports/tt-preview.png
#   等价：tmg preview -o reports/tt-preview.png

# 4) 上传测试版本
npm run deploy:tt:upload -- --version 0.3.0 --changelog "M0 技术验证"
#   等价：tmg upload -v 0.3.0 -c "M0 技术验证"

# 5) 平台提审（工具不做，需人工在开放平台操作）
```

> 网络受限环境追加 `--proxy http://your-proxy:port`（或 `TMG_PROXY=...`）。

## 3. 需要用户提供什么

| 项 | 用途 | 说明 |
| --- | --- | --- |
| AppID | 写入 `project.config.json`、上传目标 | 抖音开发者平台 → 开发管理 → 开发设置；占位值会被 tmg 拒绝（已验证） |
| 一次交互式登录 | 换取会话 | 手机号+短信验证码，或邮箱+密码；**必须账号本人操作**，代码不代替 |
| 会话缓存 | 后续无人值守 | 落在 `~/.tmg-cli/`；建议整目录备份/恢复（字段结构未验证，勿手工拼 cookie —— 实测无效） |
| 版本号 / 变更说明 | `upload` 必填 | `-v 0.3.0 -c "..."` |

**过期处理（推测，未跑通成功态）**：会话失效时 tmg 报"无 Cookie/请重新登录"，重新执行一次 `tmg login` 即可；CI 里可在 deploy 前跑 `tmg version` 做探活，失败则标记 `NEED_LOGIN` 并通知人工，而不是重试上传。

## 4. 最大自动化程度

- **Linux 可自动完成**：构建 → 包体/结构校验 → preview 二维码生成 → upload 测试版本（前提：网络可达 + 会话有效 + 真实 AppID）。
- **必须人工**：首次登录（账号+验证码）、平台提审、隐私/适龄配置。
- **本环境结论**：工具链验证到 `检测到本地无 Cookie` 为止，`upload` 成功链路 **未验证**。

## 5. 替代路径

| 方案 | 前提 | 自动化上限 |
| --- | --- | --- |
| 本地 Windows/macOS + 抖音开发者工具 | 装工具 + 登录 | 全手动，但可扫码调试分包/真机 |
| 自建 Windows 构建机 + `tmg` | 代理直连、一次登录后保留 `~/.tmg-cli` | 可做到"提交代码 → 自动构建 → 自动传测试版"，提审仍人工 |
| GitHub Actions | 托管 runner 在海外，访问 `developer.toutiao.com` 需实测（未验证）；自托管 runner 最稳 | 同构建机；建议把登录态放 Secret，恢复 `~/.tmg-cli` 后再跑 |
| 纯人工上传 | 任意系统 | 最低，但零维护 |

## 6. 仓库内已留好的位置

```bash
npm run deploy:tt                       # preview（默认）
npm run deploy:tt:upload -- --version 0.3.0 --changelog "M0"
node scripts/deploy-tt.mjs upload --dry-run   # 只做前置检查，不联网
```

`scripts/deploy-tt.mjs` 的行为（已验证）：
- 检查 `dist/tt` 三件套、AppID 非占位、tmg 可执行文件；
- **不自动登录**，未登录时退出码 10 并打印修复命令；
- 按输出特征映射退出码（10 未登录 / 11 AppID 非法 / 12 登录失败 / 13 平台无此应用 / 14 项目结构 / 15 网络）；
- 支持 `--proxy`、`TT_APPID`、`TMG_BIN`、`--output`。
