# 中国炸金花 · Chinese Zha Jin Hua

**朋友在，就开桌。** 可以自行部署的 2–6 人炸金花 Web 游戏，使用虚拟积分，支持电脑浏览器和手机竖屏。

发个邀请链接，和朋友选择昵称入座；语音聊天可使用微信，网页提供发牌与落筹音效。

本项目仅提供自行部署的源码，不提供公开试玩服务。新安装的玩家名单为空，玩家和头像由部署者自行配置。

## 功能

- 2–6 人好友房，邀请链接入座，支持掉线重连。
- 手动洗牌、涮牌、切牌，逆时针逐张发牌，多档发牌速度。
- 闷牌、看牌、跟牌、加注、弃牌，私密比牌及最终公开或私密开牌。
- 实体面额虚拟筹码、预付与找零、双方确认的等值换筹、转赠积分。
- 全体同意后撤销上一笔跟注，按规则结算喜钱。
- 个人积分面板、桌布与规则图鉴、手机竖屏操作栏。
- SQLite 持久化牌局与动作流水，管理员后台提供历史与统计。
- 服务端执行规则并过滤私牌；身份选择适用于熟人房，不是实名身份认证。

## 快速启动

需要 **Node.js 22** 和 npm。SQLite 使用 better-sqlite3；没有对应平台预编译包时需要 C/C++ 编译工具。

```bash
git clone https://github.com/suntangshi/chinese-zhajinhua.git
cd chinese-zhajinhua
npm ci
cp .env.example .env
npm test
npm run build
npm start
```

打开 http://localhost:5188 。一人创建牌桌后分享邀请链接，至少两人入座即可开始。首次安装名单为空。在首页“首次使用：添加玩家和头像”填写昵称、选择头像并点击“保存玩家”，会自动选中新玩家；可继续添加朋友，之后直接从下拉列表选择。也可选择“输入昵称”临时入座。

公网部署将 `PUBLIC_URL` 改为玩家可访问的地址。服务同时提供 HTTP 与 WebSocket；建议通过支持 WebSocket 的 HTTPS 反向代理访问，持久保存并备份 `data/`。

## 配置

复制 `.env.example` 为 `.env`。`PORT` 默认 5188；`DATABASE_PATH` 指向 SQLite 文件；`PROFILE_SOURCE_DIR` 默认指向本机 `data/profiles/`，首页添加的名单与头像只保存到该目录，重启后保留。头像在浏览器居中裁切为128×128 PNG；留空使用昵称图标。名单最多100人，同名不可重复添加。

`ADMIN_PASSWORD_HASH` 留空时不初始化管理员。后台路径 `/admin`，用户名由 `ADMIN_USER` 指定。需要后台时，使用 `backend/store.mjs` 导出的 `passwordHash(password)` 生成 scrypt 哈希，填入 `ADMIN_PASSWORD_HASH` 后重启。公网后台设置 `ADMIN_HTTPS_URL` 为完整 HTTPS 地址，并检查反向代理的 HTTPS 配置。不要把明文密码写入代码。

请勿提交 `.env`、数据库、会话凭证或真实玩家资料。

## 规则要点

52 张无王牌，每人三张。豹子 ＞ 顺金 ＞ 金花 ＞ 顺子 ＞ 对子 ＞ 单牌。A23 不算顺子；非同花 235 可胜豹子，因此需要逐对比较。完全同大时发起比牌或开牌者输。详细下注档位、喜钱及操作条件见游戏内规则图鉴和服务端实现。

仅限好友娱乐与虚拟积分，没有充值、提现或真实货币交易。

## 开发与贡献

React 19、TypeScript、Vite、Node.js、WebSocket、SQLite。

```bash
npm test       # 规则、资金一致性、权限与持久化测试
npm run build  # TypeScript 检查、前端构建与资源压缩
npm run dev    # 启动服务端；前端需要先构建 dist
```

- `src/`：牌桌、操作栏与管理界面。
- `backend/`：规则、WebSocket 服务、持久化及测试。
- `public/`：牌面与筹码素材。

欢迎通过 Issues 反馈问题、提出建议，通过 Pull Requests 贡献改进。请提供复现步骤、浏览器版本及隐去个人信息的截图。

牌面人物图形来自公有领域 Vector Playing Cards（Byron Knoll 等贡献者），见 [素材来源](public/cards/SOURCES.txt)。

## 玩家资料与隐私

公开源码不附带任何真实玩家名单、头像、会话或牌局数据库。新安装的 `/api/profiles` 返回空名单。`data/`、`.env` 和数据库文件均被 Git 忽略，请勿强制提交，也不要将 `PROFILE_SOURCE_DIR` 指向要保密的外部资料目录。

首页添加的名单属于当前部署的共享好友名单：能访问该服务的人可以查看和添加玩家；此功能不提供身份认证，也不允许覆盖或删除已有玩家。请仅上传你有权分享的头像。公网私密服务应由部署者配置访问限制。备份时将 `data/profiles/` 与牌局数据库一起保存；这些运行资料不应放进公开仓库。

首页玩家配置的端到端检查（使用临时数据库和5297端口，不读取已有玩家资料）：

```bash
npm run build
npx playwright install chromium
node checks/profile-setup.mjs
# 使用已安装的 Chrome：BROWSER_CHANNEL=chrome node checks/profile-setup.mjs
```
