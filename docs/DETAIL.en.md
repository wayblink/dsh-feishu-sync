# Feishu group message sync

## What it does

- Every 30 seconds it calls `python/feishu_sync.py due`, which syncs **only the groups whose own interval has elapsed**. The default interval comes from `intervalSec` (300 s); a single group can be set to 1 minute – 1 hour in its dialog. Messages land in local SQLite (default `~/.feishu-sync/feishu_sync.db`), de-duplicated by `message_id`.
- Once an hour it re-scans the last two days to refresh edited/recalled messages and to resolve names for new members (open_ids already resolved never hit the contact API again).
- Registers a **Feishu** tab in the right sidebar with two screens:
  - **Group list**: each monitored group appears as a card with its message count and sync interval (when following the default, the actual default duration is shown, e.g. "Default (5 min)"). The "Add group" card opens a modal (group ID + interval + a picker for the bot's groups). "Settings" on a card changes that group's interval or removes it. Adding validates readability, fills in the group name and backfills history in the background. The picker reads `lark-cli im +chat-list --as bot` through `/api/feishu-sync/bot-chats`: Feishu's share link is an invite link (`link_token` only), so the plugin cannot derive a chat ID from it, but once the bot is in a group the group can be picked directly in the page.
  - **Group detail**: a chat-style transcript — other people's messages as left bubbles with avatar and name, your own on the right in the brand color, a time divider after 10 minutes, consecutive messages from one person merged, recall notices. Links render as blue external links; images are lazy-loaded and open a full-screen viewer (arrow keys to switch, Escape to close, "open original").

## Usage

1. Open the right sidebar and pick the **Feishu** tab to see the group list.
2. "Add group" → add the lark-cli bot to the group, then pick it from the candidates (its `oc_` ID is filled in automatically). Choose an interval, confirm. Manual `oc_` entry is hidden under "Enter group ID manually" and is only for IDs obtained elsewhere; invite links copied from Feishu contain only `link_token` and no `oc_` ID.
3. **How to use** at the top right of the panel opens an in-page document: adding a group, why you never need to find an `oc_` group ID, day-to-day use and FAQ.
3. Click a group for its transcript: search (space-separated words are ANDed), sync, back to the list.

## Requirements

- The official Feishu CLI (`npm i -g @larksuite/cli`), signed in with user identity and granted `im:message.group_msg:get_as_user`, `im:message:readonly`, `im:resource`. Names additionally need `contact:user.basic_profile:readonly`.
- Python 3.9+. The sync core ships inside this package (`python/feishu_sync.py`); nothing else to install.
- The right-sidebar tab is provided by the Better Sidebar plugin.

## Configuration

Override the `feishu-sync` row's config in the profile's `cordis.patch.yml`; the packaged config stays generic.

| Key | Default | Meaning |
|---|---|---|
| `intervalSec` | `300` | Default sync interval in seconds; a group can override it |
| `autoSync` | `true` | When off, only manual sync runs |
| `larkCliPath` | auto-detected | Path to `lark-cli` for non-standard installs |
| `pythonPath` | `python3` | Python executable |
| `dbPath` | `~/.feishu-sync/feishu_sync.db` | SQLite database |
| `mediaDir` | `~/.feishu-sync/media` | Image cache |
| `selfOpenId` | discovered | Left empty, it is read from `lark-cli auth status` |

Environment overrides: `FEISHU_SYNC_HOME` (data directory), `LARK_CLI` (CLI path).

## Limitations

- Reading uses your own Feishu identity. If you leave a group or lose access, history stays local but new messages stop.
- Names come from the contact scope; external contacts or departed members fall back to an open_id fragment.
- Edits and recalls are refreshed only inside the hourly two-day re-scan.
- The user token expires (refresh token ≈ 7 days); re-run `lark-cli auth login` when sync stops.

## Data

| Path | Contents |
|---|---|
| `~/.feishu-sync/feishu_sync.db` | messages, groups (with per-group interval), open_id → name map |
| `~/.feishu-sync/media/<chat>/<message>/<key>` | cached images (downloaded on first view) |

## Self-check

The empty state shows a `doctor` report; from a shell:

```bash
python3 python/feishu_sync.py doctor --verbose [--lang en|zh]
```

It checks Python, the `lark-cli` path, sign-in identity, required/optional scopes, data-directory writability and the number of monitored groups.
