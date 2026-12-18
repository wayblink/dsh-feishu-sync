# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.1] - 2026-12-18

### Changed

- The **Default** option now shows the actual default interval from the
  plugin's status endpoint (for example “跟随默认（5 分钟）”): in the sync
  interval pills, the interval hint, and the group cards.

## [1.2.0] - 2026-12-18

### Added

- An in-page **How to use** document in the Feishu panel: adding a group (add
  the lark-cli bot to the group, then pick it from the candidate list), why no
  one needs to look up an `oc_` group ID, day-to-day use, and FAQ.
- The add-group dialog links to that document instead of explaining the whole
  invite-link story inline.

### Changed

- The add-group dialog now leads with the bot's groups (including the already
  monitored ones, marked and disabled). The manual `oc_` group-ID input is
  hidden behind **Enter group ID manually (advanced)** and only needed when an
  ID was obtained elsewhere.
- The submit button stays disabled until a candidate is picked or a manual ID
  is typed.

## [1.1.0] - 2026-12-18

### Added

- **Pick from the bot's groups** in the Add-group dialog. Feishu's share links
  (`applink.feishu.cn/client/chat/chatter/add_by_link?link_token=…`) carry no
  `oc_` chat ID, so the dialog now lists the groups the lark-cli bot has been
  added to (new route `GET /api/feishu-sync/bot-chats`), lets you pick one and
  fills its chat ID. Once the bot is in a group, adding it takes one click; no
  extra user-identity scopes are required.
- The dialog says which bot to add and refreshes candidates on demand.

### Changed

- Copy for the Add-group dialog now states that invite links are not group IDs
  and points to the picker instead.

## [1.0.0] - 2026-11-19

First public release.

### Added

- Incremental sync of Feishu group messages into local SQLite, de-duplicated by
  `message_id`, with edited/recalled flags and thread relations.
- Multi-group monitoring: groups are managed in the `chats` table; add, remove and
  edit them from the panel or the CLI.
- **Per-group sync intervals** (1 min – 1 h, or follow the default) driven by a
  30-second scheduler that only pulls groups that are due.
- Chat-style sidebar panel: group card grid, transcript with bubbles and avatars,
  time dividers, recall notices, clickable links, lazy-loaded images with a
  full-screen viewer.
- Sender names resolved from the contact API through a persistent
  `open_id → name` table; already-resolved ids never hit the API again.
- `doctor` environment self-check (Python, `lark-cli`, sign-in, scopes, data dir),
  surfaced both in the CLI and in the panel's empty state.
- CLI (`feishu-sync`) with `doctor`, `whoami`, `chats`, `chat-add`, `chat-set`,
  `chat-remove`, `due`, `backfill`, `incremental`, `rescan`, `messages`, `stats`,
  `senders`, `resolve-senders`.
- Bilingual UI (Chinese / English) following the host locale, and bilingual
  plugin metadata and detail documents.
- Data stored outside the package in `~/.feishu-sync/` (override with
  `FEISHU_SYNC_HOME`); `lark-cli` and Python are auto-detected.
- `scripts/check-client.cjs`: loads the browser half in a stub host so a client
  module that throws during registration fails the build instead of silently
  dropping the sidebar tab.
