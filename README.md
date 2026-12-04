# dsh-session-workspaces

**中文** · [English](README.en.md)

**DeepSeek Harness 的会话工作区面板。** 一个会话碰过的每个仓库、每个检出，各自停在哪个分支、对应哪个 MR，都摆在会话头部和右侧栏里——不用回头翻会话记录，就知道这次到底动了哪几个工作区。你自己贴过的 TAPD 需求 / 缺陷 / 任务链接也一并列在面板里。

![DSH 右侧栏里的工作区面板](docs/sidebar.png)

*截图里的仓库名、路径与 MR 编号都是示例数据。*

## 它解决什么问题

一个会话经常不止碰一个仓库：后端修接口、前端改文案、顺手再动一下插件本身。等到要写 MR、要回滚、要跟别人说「我改的是哪一支」的时候，得把整段会话往回翻——而当时看到的那些分支名、MR 编号，恰好都不在屏幕上。

dsh-session-workspaces 把这件事做成常驻信息：

- 会话头部的 chip 一直标着这个会话的工作区与分支；
- 点一下，右侧栏展开「工作区」面板，每个工作区一张卡片；
- 卡片上是分支、路径、远端仓库地址和 MR——MR 直接点开；
- 面板底部是这个会话里你发过的 TAPD 链接，按需求 / 缺陷 / 任务标好类型，点开直达。

## 你能得到什么

- **头部 chip**：一个工作区显示 `分支图标 + 仓库名 | 分支`，多个显示 `2 个工作区 | 2 个分支`，有 MR 时带一个小圆点。
- **右侧栏面板**，一个工作区一张卡片：当前分支、检出路径（一键复制）、远端地址（整行是链接）、MR 列表。
- **不想看的仓库可以收起来**：卡片上的眼睛按钮把整个工作区从面板里隐藏，底部「已隐藏」可以逐条恢复（见下文）。
- **一个工作区可以有多个分支**：卡片上的分支是检出自己所在的那一支；会话同时在 service 和 job 上干活时，每条 MR 各自写明自己的源分支，分支行再用 `+N 分支` 提示还有几支没有任何 MR 的分支。
- **MR 是卡片上唯一的动作**：一个分支一条 MR，各占一行（`#128` / `!34` + 源分支名 + 状态），左对齐成列表，编号和状态一竖排就能扫完；没有 MR 才显示虚线边框的 `新建 MR`，两者互斥；已经关掉的 MR 不再出现在卡片上（见下节）。
- **状态写在行上，不用点进去才知道**：等评审的那条整行正常显示、右端是绿色的「待合并」；已合并的整行压暗、右端写「已合并」，并排到列表末尾——一眼就能看出还有哪几条要人。状态查不到时两端都不写，不冒充进行中。
- **同一个仓库的两个检出只显示一个**：组内有检出在工作分支上时，只留那个，master/main 的主检出不再单列（见下节）。
- **本会话的 TAPD 链接**：你在会话里贴过的需求、缺陷、任务，去重后按类型列在面板底部（见下文）。
- **不碰仓库**：只读会话日志、跑 `git` 查询；唯一的写操作是把「隐藏了哪些工作区」记到自己的配置文件里。
- 浅色 / 深色主题，中英文界面。

## 安装

### 从插件市场

被 **dsh-market** 收录后，在 DSH 里 *插件 → 插件市场* 直接安装。

### 手动安装（现在就能用）

```bash
dsh plugin --profile desktop add github:16bh/dsh-session-workspaces
```

锁版本安装：

```bash
dsh plugin --profile desktop add github:16bh/dsh-session-workspaces#v0.3.0
```

本地改代码调试用 `link:`（改动立刻生效，不需要重装）：

```bash
dsh plugin --profile desktop add link:/path/to/dsh-session-workspaces
```

装完重启 DSH，会话头部就会出现工作区 chip。

## 显示内容

宿主侧（`index.js`）读取会话日志里出现过的所有工作目录，逐个做 git 探测，返回：

| 字段 | 含义 |
| --- | --- |
| `name` / `path` | 工作区名与绝对路径（同名工作区会自动加区分后缀） |
| `branch` / `detached` / `commit` | 检出当前所在的分支、是否游离 HEAD、提交 |
| `branches` | 这个工作区涉及的全部分支：检出分支在前，其后是各个 MR 的源分支（去重） |
| `mrBranches` | 各 MR 的源分支集合（不含检出分支本身），去重时用它判断两个工作区是否在盯同一批 MR |
| `isWorktree` / `worktreeName` | 是否 git worktree 及其名字 |
| `remote` | 解析出的托管平台：`host`、`projectPath`、`webBase`、`kind`（gitlab / github / gitee / unknown） |
| `mrCreateUrl` | 新建 MR 的直达链接（带 source_branch） |
| `mrs` | 会话日志里出现过的 MR，解析出 `iid` 后去重，每条附上 `state`（`opened` / `merged` / 空串表示查不到；已关闭的不返回）和它自己的源分支 `branch`（通过远端 `refs/merge-requests/<iid>/head` 反查，GitHub 为 `refs/pull/<iid>/head`） |
| `current` | 是否为会话当前工作目录 |
| `sessionWorkspace` | 是否为 DSH 给这个会话建的检出（来自会话日志里的 worktree 创建记录），去重时优先保留 |
| `cwds` / `sources` | 命中的工作目录与来源 |

顶层还带 `cwd`、`gitAvailable`、`generatedAt`，以及 `tapd`——本会话里用户自己发过的 TAPD 链接，形如 `{ url, kind, id }`，`kind` 为 `story` / `bug` / `task`。TAPD 不属于任何一个仓库，所以它跟 `workspaces` 平级，不挂在某个工作区下面。

## 交互

- **打开方式**：点头部 chip，宿主在右侧栏展开本插件的「工作区」标签页；再点一次只是把已打开的标签页重新聚焦（同一时刻只存在一份），不会叠加。标签页常驻挂载，切走再切回来不重置滚动与刷新状态。
- **多个工作区**：标签页里卡片自上而下排列，有 MR 的工作区带小圆点，不占用额外的切换器。
- **没有 git 工作区**：chip 显示 `目录名 | 非 Git`，标签页里给出说明与当前工作目录。
- **去重**：同一个仓库的多个检出只展示一个——master/main 副本让位给工作分支，都盯着同一个 MR 时让位给 DSH 给会话建的那个检出（见下节）。
- **MR 与建 MR 入口互斥**：已有 MR 的卡片上不会再出现建 MR 的入口——两个链接做同一件事，只会让人多选一次。卡片上也没有「打开分支」「仓库首页」这类次要按钮：远端地址那行本身就是链接。
- 卡片内：复制路径、右上角刷新；分支只展示、不提供复制按钮。底部注明数据来源，刷新失败时显示原因。
- 所有外链都是 `target=_blank` + `rel="noreferrer noopener"`。

## 同一个仓库的两个检出只显示一个

同一个项目常常同时存在两个检出：工作分支的（真正干活的，通常是 worktree）和 master/main 的（对照、发版用，主检出）。对使用者来说这是同一个工作区，所以插件在返回结果前做一次去重：

- **判定同一仓库**：优先用解析出的远端（`host/projectPath`，两个克隆共享）；没有远端时退回 `repositoryPath`（主检出与它的 worktree 共享 git 公共目录）。
- **组内只要有检出不在 master/main 上**（dev、feature、`codex/*` 这类任意工作分支，或 detached 的 worktree），就丢掉**其它**停在 master/main 的检出——分支叫什么不影响判定。
- **按检出所在的分支判定，不按 MR 的源分支判定**：master 检出如果也挂着 MR，它的源分支是别处的开发分支；要是拿那支判类别，它就不像 master 了，会和那个分支所属的 worktree 一起留下。
- **会话当前所在的那个检出不会被丢掉**，即使它停在 master；组内全是 master/main 时原样返回，所以两个同名 master 克隆都会显示。
- **盯同一批 MR 的多个检出也只留一个**：MR 的源分支是按检出分别反查的，一个只是路过这个仓库的检出也会被写上同一批分支，读起来就像两个工作区在改同一批 MR。这是 DSH 的面板，所以 **DSH 给这个会话建的检出优先**——它是会话真正在跑的地方，活停在别的检出里只是背景。会话没有自己的检出时（没开 worktree 的老会话），退回保留自身分支就是该 MR 源分支的那一个；两个都没有，分支只算背景信息，原样保留。

去重在命名消歧之前完成，否则两个同名检出会先被加上父目录前缀，反而认不出是同一个仓库。

## 已关闭的 MR 不再显示

卡片上的 MR 是「现在要做的那件事」，已经关掉的那条链接只剩历史意义，所以不再摆在卡片上。

- **状态从哪来**：按 `iid` 用 `glab api`（GitLab）/ `gh api`（GitHub）查一次 `state`，复用本机 CLI 已有的登录态，插件自己不保存任何 token；结果缓存 60 秒。
- **只过滤 `closed`**：`merged` 照常显示——合并后的 MR 仍是这次工作的记录，只是整行压暗、写明「已合并」并排到末尾，和还在等评审的那几条一眼能分开。要不要连它一起隐藏，往 `annotateMergeRequests` 里加一条过滤即可。
- **查不到就不猜**：机器上没有 `glab` / `gh`、没登录、或平台没应答时，状态算作未知，链接原样保留。宁可多一条链接，也不把真实工作藏起来。
- **分支不受影响**：已关闭 MR 的源分支仍然算进 `branches`（显示在 `+N 分支` 里），所以关掉 MR 不会让这个工作区看起来没在那个分支上干过活。

## 本会话的 TAPD 链接

会话里经常散着一堆 TAPD 地址，翻回去找很费劲。面板底部会把它们收成一份清单：一条链接一行，前面是类型徽标（需求 / 缺陷 / 任务），后面是编号，点开直达。

- **只认你自己发的**：只读 `user/message` 且 `source.kind === 'user'` 的消息——助手回答里复述的链接、工具结果里带出来的地址、AGENTS.md / 定时任务这类注入消息都不算。
- **只认完整链接**：必须以 `tapd.cn` 结尾的域名（`www.tapd.cn` 及其子域）；裸编号不算，别的站点路径里带 `tapd.cn` 字样也不算。
- **两种界面都认**：`tapd_fe/<空间>/story/detail/<id>` 与老版 `<空间>/prong/stories/view/<id>` 是同一个东西，缺陷（`bug/detail`、`bugtrace/bugs/view`）、任务（`task/detail`、`prong/tasks/view`）同理。
- **去重按「类型 + 编号」**：同一个需求贴了新旧两种链接，只出一条，链接用的是你最后一次贴的那个地址。
- **认不出类型的链接直接丢掉**：迭代卡片、需求列表视图这类地址不是需求 / 缺陷 / 任务，不塞进「其他」凑数。
- **只做链接**：插件不持有任何 TAPD 凭据，所以不显示标题、状态、处理人——那不是它能负责任地说出来的东西。

## 隐藏不相关的工作区

一个会话里常常混着真正在改的仓库和只是顺带看一眼的仓库。卡片上的眼睛按钮把整个工作区收起来，面板底部随即出现一行折叠的「已隐藏 N 个」——展开能看到被隐藏的条目，逐条点回来。

隐藏记录是**全局的**，存在 `~/.dsh/session-workspaces/config.json`（目录可用环境变量 `DSH_SESSION_WORKSPACES_DIR` 覆盖）：

```json
{ "hidden": ["acme/design-system", "playground", "/Users/<user>/project/scratch"] }
```

每一项可以是远端项目路径（`acme/design-system`）、`<host>/<projectPath>`、绝对路径，或者仓库名——目录名（`ds`）和远端项目名（`design-system`）都算；工作区命中其中任意一项就被隐藏，所以手写和面板按钮写的是同一份东西。开头的 `~` 会展开，写坏文件时按「什么都没隐藏」处理，面板不会变空。

## 工作区是怎么找出来的

按证据强度依次收集，命中后统一用 `git rev-parse --show-toplevel` 归并成仓库（子目录、worktree 会自动收敛）：

1. 会话头部的 `cwd`，以及会话日志里的 `working-directory/change`、`plugin:worktree/created` 事件；
2. 工具参数里显式的目录：`workdir`、`cwd`、`directory` 等（bash / shell / worktree 类工具）；
3. 文件类工具（read / write / edit / grep / glob）的 `file_path`，取其所属仓库；
4. shell 命令里的 `cd <dir>`。

只 `git -C <dir> log` 看一眼、既没 `cd` 进去也没读写文件的目录不算工作区——那只是查了别人的仓库。同理不会把命令里出现的任意绝对路径都算成工作区（否则 `/opt/homebrew`、`node_modules` 之类会被误收），临时目录（`/tmp`、`/private/tmp`）下的一次性克隆/工作树也不算。工作树的显示名会带上工作树标识，例如 `storefront-admin · 277c`。

## 接口

宿主注册两个路由：

```
GET  /session-workspaces/api/state?sessionId=<id>
POST /session-workspaces/api/hidden      body: {"key": "acme/design-system", "hidden": true}
```

GET 成功返回 `{ ok: true, value: { ... } }`，失败返回 `{ ok: false, error: { code, message } }`（例如会话不存在返回 404 `not_found`）。响应按 `sessionId + session.seq` 缓存。

POST 把 `key` 加进或移出隐藏列表，返回 `{ ok: true, value: { hidden: [...] } }`；它只写配置文件，不碰任何仓库。

## 它是怎么挂上去的

插件通过 `cordis.patch.yml` 挂到宿主路由；`client.js` 注册两个客户端插槽：

- `conversation.session.header.utilities`：会话头部的 chip；
- `sidebar.right.pane.tab`：右侧栏的面板本体，同时用 `sidebarRightTabs.register` 注册
  `kind: 'session-workspaces'`，chip 点击时 `sidebarRight.openTab('session-workspaces')`。

因此 `package.json` 的 `dsh.client.inject` 需要包含 `@deepseek-ai/dsh-client-ui-sidebar-right`，侧栏服务才会先于本插件注册。

## 限制

- 工作区来源是上面的证据，不扫描整个磁盘；只在命令里「看一眼」、既没 `cd` 过也没读写过的仓库不会显示。
- MR 只从会话文本里识别链接（`/-/merge_requests/<id>`、`/pull/<id>`）；为了过滤已关闭的 MR，会按 `iid` 用 `glab` / `gh` 查一次状态，查不到时照常显示。
- TAPD 只显示链接、类型和编号，不拉标题与状态：那需要 TAPD Open API 的 personal token，插件不接管你的凭据。
- 依赖本机 `git` 命令；没有 git 时降级为「非 Git」提示。
- 识别不了远端时（无 origin / 自建域名）只显示分支，不显示 MR 入口。

## License

MIT
