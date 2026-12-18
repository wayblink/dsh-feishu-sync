# 飞书群消息同步

## 它做什么

- 每 30 秒检查一次，调用 `python/feishu_sync.py due`，**只同步按各自频率到期的群**；默认频率由 `intervalSec`（默认 300 秒）决定，单个群可在弹窗里改成 1 分钟 ~ 1 小时。消息写入本地 SQLite（默认 `~/.feishu-sync/feishu_sync.db`），按 `message_id` 去重。
- 每小时回扫最近 2 天，刷新消息的编辑 / 撤回状态，并补解析新成员的姓名（已解析过的 open_id 不再请求通讯录接口）。
- 在右侧栏注册「飞书群」标签页，两级视图：
  - **群列表**：每个监控群的卡片显示消息数与同步频率（跟随默认时带上实际默认时长，如「跟随默认（5 分钟）」）；「添加群」卡片打开独立弹窗（群 ID + 频率 + 机器人所在群候选列表），卡片右上角「设置」可修改频率或移除群。添加时自动验证可读、补群名、后台回填历史。候选列表来自 `lark-cli im +chat-list --as bot`（接口 `/api/feishu-sync/bot-chats`）：飞书的群分享链接是邀请链接（只有 `link_token`），插件无法据此得到群 ID，但机器人进群后就能在页面里直接选群。
  - **群详情**（点群进入）：按飞书聊天记录的样式渲染——他人消息左侧气泡 + 头像 + 姓名、自己的消息右侧气泡、超过 10 分钟显示时间分隔、连续同一人合并、撤回提示；正文里的链接显示为蓝色可点击外链（新窗口打开）；图片懒加载，点击弹出全屏查看器（多图左右切换、ESC 关闭、可打开原图）。
- 详情页搜索只作用于当前群；返回群列表时自动刷新计数。

## 使用

1. 展开右侧栏（Side card），点「飞书群」标签，进入**群列表**。
2. 点某个群进入**详情**：搜索框支持空格分隔多个关键词（AND 匹配），「同步」按钮触发一次增量拉取，「‹ 群列表」返回。
3. 「+ 添加群」：让 lark-cli 的机器人进群后，从候选列表里选中该群（`oc_` 群 ID 会自动填入）；只有已经从别处拿到 `oc_` 群 ID 时才需展开「手动输入群 ID」。添加后自动验证可读、补群名并在后台回填历史。飞书里复制的群分享链接是邀请链接（`link_token`），不含群 ID，不能用。
4. 插件页右上角的「使用说明」是一份页内使用文档：添加群步骤、为什么不用自己找 `oc_` 群 ID、日常使用和常见问题。
4. 详情页点图片放大，点链接新窗口打开。

## 依赖

- 飞书官方 `lark-cli`（`npm i -g @larksuite/cli`），完成用户授权并具备 `im:message.group_msg:get_as_user`、`im:message:readonly`、`im:resource`；显示姓名另需 `contact:user.basic_profile:readonly`。
- Python 3.9+；同步内核随包分发在 `python/feishu_sync.py`，无需另行安装。
- 右侧栏标签页由 Better Sidebar 插件提供。

## 配置

在 profile 的 `cordis.patch.yml` 里按 id 覆盖 `feishu-sync` 的 config（包内配置保持通用）：

| 项 | 默认值 | 说明 |
|---|---|---|
| `intervalSec` | `300` | 默认增量同步间隔（秒），单群可在页面覆盖 |
| `autoSync` | `true` | 关闭后只能手动同步 |
| `larkCliPath` | 自动探测 | `lark-cli` 路径，非标准安装时指定 |
| `pythonPath` | `python3` | Python 可执行文件 |
| `dbPath` | `~/.feishu-sync/feishu_sync.db` | 数据库 |
| `mediaDir` | `~/.feishu-sync/media` | 图片缓存 |
| `selfOpenId` | 自动获取 | 留空时调用 `whoami` 从 lark-cli 读取 |

也可以用环境变量 `FEISHU_SYNC_HOME` 改数据目录、`LARK_CLI` 指定 CLI。

## 限制

- 读取以你的飞书身份进行；退群或账号被移出群后拉不到新消息，历史仍在本地。
- 发送者姓名来自 `contact:user.basic_profile:readonly`；外部联系人或已离职成员查不到名字时显示 open_id 缩写。
- 编辑 / 撤回只在最近 2 天的回扫范围内刷新，更早的历史不会回写。
- 账号 refresh token 到期后，需要重新执行 `lark-cli auth login` 扫码授权。
- 数据只在本机 SQLite；这是公司内部群，请不要把库文件同步到外部。

## 数据

`~/.feishu-sync/feishu_sync.db`（可用 `dbPath` 或 `FEISHU_SYNC_HOME` 覆盖）：

| 表 | 用途 |
|---|---|
| `chats` | 监控群列表：`chat_id`、`name`、`enabled`、`added_at`、`last_sync_at` |
| `messages` | 消息，按 `message_id` 去重；`chat_id` 区分群；`plain_text` 为归一化文本，`raw_json` 保留飞书原始消息 |
| `senders` | open_id → 姓名映射，解析过的不再请求通讯录接口 |

图片缓存在 `~/.feishu-sync/media/<chat_id>/<message_id>/<image_key>`。

## 自检

面板空态会显示 `doctor` 结果；命令行：`python3 python/feishu_sync.py doctor --verbose`。
检查 Python、lark-cli 路径、登录身份、必需/可选权限、数据目录可写、已监控群数。
