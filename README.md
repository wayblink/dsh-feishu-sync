# dsh-feishu-sync

Sync Feishu (Lark) group messages into local SQLite and browse them in a chat-style panel inside [DeepSeek Harness](https://deepseek.com)'s right sidebar.

[中文说明](README.zh-CN.md)

- **Read-only**: it only calls Feishu's message-read APIs. Nothing is posted or modified in Feishu.
- **Local-first**: everything is stored in `~/.feishu-sync/`; the plugin uploads nothing.
- **Multi-group**: monitor many groups at once and switch between them.
- **Per-group intervals**: 1 minute to 1 hour per group, or follow the default.
- **Chat-style UI**: bubbles, avatars, names, time dividers, recall notices, clickable links, click-to-zoom images.

## Requirements

| Requirement | Notes |
|---|---|
| DeepSeek Harness `>= 0.2.2-rc.1` | Host |
| Python 3.9+ | Sync core ships inside this package; nothing else to install |
| [Feishu CLI](https://open.feishu.cn/document/mcp_open_tools/feishu-cli-let-ai-actually-do-your-work-in-feishu) | `npm i -g @larksuite/cli` |

## 1. Prepare a Feishu app

1. Create an **enterprise self-built app** in the [Feishu developer console](https://open.feishu.cn/app) and note its App ID / App Secret.
2. Optionally add the **Bot** capability (not needed when reading with user identity).
3. Under **Permissions**, enable the scopes below **in the “user identity” column**, then go to **Version management & release**, create a version and publish it. Enterprise-admin approval may be required.

| Scope | Purpose | Required |
|---|---|---|
| `im:message.group_msg:get_as_user` | Read all messages in groups you belong to | Yes |
| `im:message:readonly` | Read messages | Yes |
| `im:resource` | Download images/files in messages | Yes (for images) |
| `contact:user.basic_profile:readonly` | Show sender names instead of open_ids | Optional |
| `im:chat:read` | List/search your groups by name | Optional |

4. Authorize once with the CLI:

```bash
lark-cli config init          # first time: App ID / App Secret
lark-cli auth login --scope "im:message.group_msg:get_as_user im:message:readonly im:resource"
```

The browser opens; confirm with your own account. Add the contact scope to `--scope` if you want names.

## 2. Install the plugin

In DSH: **Plugins → Add plugin**, then pick this directory (or its `.tgz`).

After installing, refresh the page; a **Feishu** tab appears in the right sidebar.

> If `lark-cli` is not on `PATH` (for example it lives inside another tool's npm directory), override `config.larkCliPath` for the `feishu-sync` row in the profile's `cordis.patch.yml`. Do not edit the packaged config.

## 3. Use it

1. Open the right sidebar → **Feishu**. The first visit shows an environment self-check.
2. Click the **Add group** card: add the lark-cli bot to the group you want to monitor (group Settings → Bots → Add bot), then pick the group from the candidate list, choose a sync interval and confirm. The group ID is filled in automatically and history is backfilled in the background — no need to look up an `oc_` group ID. See **How to use** at the top of the panel for the full steps.
3. The **Settings** button on a group card changes that group's interval or removes it.
4. Click a group for its transcript: search, sync, click images to zoom, click links to open.

## CLI

The package ships a CLI; without a global install:

```bash
python3 <package-dir>/python/feishu_sync.py --help
```

Or `npm link` and use `feishu-sync <command>`:

| Command | Purpose |
|---|---|
| `doctor [--lang en\|zh]` | Environment self-check (python / lark-cli / sign-in / scopes / data dir) |
| `whoami` | Current authorized user identity |
| `chats` | List monitored groups |
| `chat-add --chat "<link or oc_ID>" [--chat-interval 600]` | Add a group |
| `chat-set --chat oc_xxx --chat-interval 600` | Change one group's interval (`0` = follow default) |
| `chat-remove --chat oc_xxx` | Stop monitoring (stored messages are kept) |
| `due --default-interval 300` | Sync only groups whose interval has elapsed (used by the timer) |
| `backfill` / `incremental` / `rescan --days 2` | Full backfill / incremental / re-scan |
| `messages --chat-id oc_xxx --query kw` | Query messages |
| `stats --json` | Statistics |
| `senders --csv --out senders.csv` | Export the open_id → name map |
| `resolve-senders` | Resolve names for new members only |

## Configuration

Override the `feishu-sync` row's config in the profile's `cordis.patch.yml`:

```yaml
- id: feishu-sync
  config:
    intervalSec: 300        # default interval (seconds); a group can override it
    autoSync: true          # false: manual sync only
    larkCliPath: ""         # set for non-standard installs
    pythonPath: python3
    dbPath: ~/.feishu-sync/feishu_sync.db
    mediaDir: ~/.feishu-sync/media
    selfOpenId: ""          # empty: discovered from lark-cli
```

Environment variables: `FEISHU_SYNC_HOME` (data directory), `LARK_CLI` (CLI path).

## Data

| Path | Contents |
|---|---|
| `~/.feishu-sync/feishu_sync.db` | messages, monitored groups (with intervals), open_id → name map |
| `~/.feishu-sync/media/<chat>/<message>/<key>` | image cache (downloaded on first view) |

To delete everything: stop the plugin and remove `~/.feishu-sync/`.

## Troubleshooting

**“lark-cli not found”** — run `npm i -g @larksuite/cli`, or set `larkCliPath`.

**Self-check says a scope is missing** — after enabling it in the console you must **publish a version and wait for admin approval**, then run `lark-cli auth login` again. Authorization done before approval does not take effect.

**Adding a group returns 230001 / 230002** — wrong group ID, or your user identity is not a member of that group.

**Messages stop updating** — user authorization expires (refresh token ≈ 7 days); re-run `lark-cli auth login`. Sync normally runs within the configured interval.

**A group shows no history** — messages sent before you joined require the group setting “new members can view history”.

## Privacy and compliance

- You archive only conversations you are entitled to access. Follow your company policy and local law; do not share the archive with people who should not see it.
- Data stays on this machine. The plugin talks to the Feishu Open Platform only.
- Do not sync `~/.feishu-sync/` to cloud drives or public repositories.

## Development

```bash
python3 python/feishu_sync.py doctor --verbose
node --check index.js && node --check client.js
node scripts/check-client.cjs zh   # loads the browser half in a stub host
node scripts/check-client.cjs en
npm pack --dry-run
```

`check-client.cjs` matters: a client module that throws while registering is
dropped silently, and the sidebar tab just disappears. A syntax check does not
catch that.

## License

MIT
