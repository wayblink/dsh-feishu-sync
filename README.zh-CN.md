# feishu-sync-dsh

把飞书群消息同步到本地 SQLite，并在 DeepSeek Harness（DSH）右侧栏用类似飞书聊天的界面浏览、搜索。

- **只读**：只调用飞书的消息读取接口，不发送、不修改任何飞书数据。
- **本地优先**：所有数据落在 `~/.feishu-sync/`，不上传任何服务器。
- **多群**：一个插件可同时监控多个群，页面里切换。
- **增量**：每 30 秒检查一次，只同步「到期的群」——默认 5 分钟一轮，每个群可单独设成 1 分钟到 1 小时；每小时回扫最近两天以刷新编辑/撤回状态。

## 依赖

| 依赖 | 说明 |
|---|---|
| [DSH](https://deepseek.com) 0.2.2-rc.1+ | 宿主 |
| Python 3.9+ | 同步内核（随本包分发，无需额外安装） |
| [飞书官方 CLI](https://open.feishu.cn/document/mcp_open_tools/feishu-cli-let-ai-actually-do-your-work-in-feishu) | `npm i -g @larksuite/cli` |

## 一、准备飞书应用

1. 打开[飞书开放平台](https://open.feishu.cn/app) → 创建**企业自建应用**，记下 App ID / App Secret。
2. 「添加应用能力」→ 添加**机器人**（可选，仅用户身份读取时不必入群）。
3. 「权限管理」里按下面的清单开通，**注意勾选“用户身份”那一列**，然后「版本管理与发布」创建版本并发布，等待企业管理员审批通过。

| 权限 | 用途 | 必需 |
|---|---|---|
| `im:message.group_msg:get_as_user` | 读取我所在群的全部消息 | 是 |
| `im:message:readonly` | 读取消息 | 是 |
| `im:resource` | 下载消息里的图片/文件 | 是（要显示图片） |
| `contact:user.basic_profile:readonly` | 把发送者 open_id 显示成姓名 | 可选 |
| `im:chat:read` | 按群名搜索/列出我加入的群 | 可选 |

4. 用 CLI 完成一次用户授权：

```bash
lark-cli config init          # 首次：填入 App ID / App Secret
lark-cli auth login --scope "im:message.group_msg:get_as_user im:message:readonly im:resource"
```

授权会打开浏览器，用你自己的账号确认即可；需要显示姓名时把 `contact:user.basic_profile:readonly` 也加进 `--scope`。

## 二、安装插件

DSH → **Plugins** → **Add plugin**，选择本目录（或它的 `.tgz` 包）。

安装后刷新页面，右侧栏会出现「飞书群」标签页。

> 本机若 `lark-cli` 不在 `PATH` 上（例如装在 agent 的 npm 目录里），在 profile 的
> `cordis.patch.yml` 里按 id 覆盖 `config.larkCliPath` 指向它的绝对路径即可，不要改包内配置。

## 三、使用

1. 打开右侧栏 →「飞书群」→ 首次进入会显示环境自检结果。
2. 点「添加群」卡片：先把 lark-cli 对应的机器人拉进要监控的群（群设置 → 群机器人 → 添加机器人），再到候选列表里点选该群、选择**同步频率**并确认。群 ID 会自动填好，历史消息在后台回填，不需要自己找 `oc_` 群 ID。详细步骤见插件页右上角的「使用说明」。
3. 群卡片右上角的「设置」可以随时修改该群的同步频率，或移除群。
4. 点某个群进入详情：聊天流、搜索、同步按钮、图片点击放大、链接可点。

群里早期的历史也能拉到（取决于你是否在该群、以及群是否允许新成员查看历史）。

## 命令行

包内自带 CLI，未全局安装时这样用：

```bash
python3 <包目录>/python/feishu_sync.py --help
```

或 `npm link` 之后直接 `feishu-sync <命令>`：

| 命令 | 说明 |
|---|---|
| `doctor` | 环境自检（python / lark-cli / 登录 / 权限 / 数据目录） |
| `whoami` | 当前授权的用户身份 |
| `chats` | 列出监控的群 |
| `chat-add --chat "<群链接或 oc_ID>" [--chat-interval 600]` | 添加群，可同时设频率 |
| `chat-set --chat oc_xxx --chat-interval 600` | 修改单群频率（`--chat-interval 0` 表示跟随默认） |
| `due --default-interval 300` | 只同步按各自频率到期的群（插件定时器调用它） |
| `chat-remove --chat oc_xxx` | 移除群（只停同步，已存消息保留） |
| `backfill` / `incremental` / `rescan --days 2` | 全量回填 / 增量 / 回扫 |
| `messages --chat-id oc_xxx --query 关键词` | 查消息 |
| `stats --json` | 统计 |
| `senders --csv --out senders.csv` | 导出 open_id→姓名 映射 |
| `resolve-senders` | 补解析新增成员的姓名（已解析的不再请求接口） |

## 配置

在 profile 的 `cordis.patch.yml` 里覆盖（通常不需要）：

```yaml
- id: feishu-sync
  config:
    intervalSec: 300        # 默认同步间隔（秒）；单个群可在页面里覆盖
    autoSync: true          # 关闭后只能手动同步
    larkCliPath: ""         # 非标准安装时指定 lark-cli 路径
    pythonPath: python3
    dbPath: ~/.feishu-sync/feishu_sync.db
    mediaDir: ~/.feishu-sync/media
    selfOpenId: ""          # 留空自动从 lark-cli 读取
```

也可以用环境变量 `FEISHU_SYNC_HOME` 改变数据目录、`LARK_CLI` 指定 lark-cli。

## 数据

| 路径 | 内容 |
|---|---|
| `~/.feishu-sync/feishu_sync.db` | 消息、群列表（含每群频率）、姓名映射 |
| `~/.feishu-sync/media/<chat>/<message>/<key>` | 图片缓存（点开才下载） |

删除数据：停止插件后删除 `~/.feishu-sync/` 即可。

## 常见问题

**右侧栏显示“找不到 lark-cli”** —— 先 `npm i -g @larksuite/cli`，或在配置里填 `larkCliPath`。

**环境自检提示缺少权限** —— 开发者后台开通后必须**发布版本并等管理员审批**，然后重新执行 `lark-cli auth login`。权限审批前授权不会生效。

**添加群报 230001 / 230002** —— 群 ID 不正确，或你（用户身份）不在该群里。

**消息不更新** —— 用户授权会过期（refresh token 约 7 天），过期后重新 `lark-cli auth login`；插件每 5 分钟增量，页面刷新即可看到。

**某个群读不到历史** —— 你入群之前的消息需要群开启「新成员可查看历史消息」，否则只能读到入群后的。

## 隐私与合规

- 归档的是你自己有权访问的群聊，请遵守公司制度与当地法律，不要把它共享给无关人员。
- 数据只在本机，插件不上传、不联网（除调用飞书开放平台接口）。
- 建议只在本机使用，不要把 `~/.feishu-sync/` 同步到网盘或公共仓库。

## 许可

MIT
