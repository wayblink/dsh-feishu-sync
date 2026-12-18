#!/usr/bin/env python3
"""把飞书群消息同步到本地 SQLite。

依赖：lark-cli 已用用户身份登录，且授权了 im:message.group_msg:get_as_user /
im:message:readonly。本脚本通过 lark-cli 的原始 API 逃逸口拉消息，不改动飞书侧任何数据。

常用命令：
  python3 sync.py init                 # 建库建表
  python3 sync.py backfill             # 全量回填（幂等，可重复跑）
  python3 sync.py incremental          # 增量拉取一次
  python3 sync.py rescan --days 2      # 回扫最近 N 天，刷新编辑/撤回状态
  python3 sync.py watch --interval 300 # 常驻：每 5 分钟增量，每小时回扫一次
  python3 sync.py stats                # 看统计
  python3 sync.py search "关键词"       # 全文关键词搜索（LIKE，可多关键词 AND）
"""
import argparse
import datetime
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time

BASE = os.path.dirname(os.path.abspath(__file__))
# 数据默认放用户目录，随包分发时不带任何人的聊天记录；可用 FEISHU_SYNC_HOME 覆盖。
HOME_DIR = os.path.expanduser(os.environ.get("FEISHU_SYNC_HOME") or "~/.feishu-sync")
DEFAULT_DB = os.path.join(HOME_DIR, "feishu_sync.db")
DEFAULT_MEDIA = os.path.join(HOME_DIR, "media")

REQUIRED_SCOPES = [
    "im:message.group_msg:get_as_user",
    "im:message:readonly",
    "im:resource",
]
OPTIONAL_SCOPES = ["contact:user.basic_profile:readonly", "im:chat:read"]


def find_lark_cli(explicit=None):
    """定位 lark-cli：显式路径 > $LARK_CLI > PATH > 常见安装位置。"""
    for candidate in (explicit, os.environ.get("LARK_CLI")):
        if candidate and os.path.exists(candidate):
            return candidate
    found = shutil.which("lark-cli")
    if found:
        return found
    for candidate in (
        os.path.expanduser("~/.local/bin/lark-cli"),
        "/opt/homebrew/bin/lark-cli",
        "/usr/local/bin/lark-cli",
        os.path.expanduser("~/.bun/bin/lark-cli"),
        os.path.expanduser("~/.npm-global/bin/lark-cli"),
    ):
        if os.path.exists(candidate):
            return candidate
    # npm 全局根：`npm i -g @larksuite/cli` 之后的典型位置
    npm = shutil.which("npm")
    if npm:
        try:
            root = subprocess.run([npm, "root", "-g"], capture_output=True, text=True, timeout=20)
            for base in (root.stdout or "").splitlines():
                candidate = os.path.join(base.strip(), "@larksuite/cli", "bin", "lark-cli")
                if base.strip() and os.path.exists(candidate):
                    return candidate
        except Exception:  # noqa: BLE001
            pass
    return "lark-cli"


LARK_CLI = find_lark_cli()
PAGE_SIZE = 50          # 飞书接口上限 50
PAGE_SLEEP = 0.2        # 每页之间停顿，避免触发频控
OVERLAP_MS = 120_000    # 增量回溯窗口：往前多拉 2 分钟，按 message_id 去重
TZ = datetime.timezone(datetime.timedelta(hours=8))

SCHEMA = """
CREATE TABLE IF NOT EXISTS chats (
  chat_id      TEXT PRIMARY KEY,
  name         TEXT,
  enabled      INTEGER NOT NULL DEFAULT 1,
  interval_sec INTEGER,
  added_at     INTEGER,
  last_sync_at INTEGER,
  updated_at   INTEGER
);

CREATE TABLE IF NOT EXISTS messages (
  message_id   TEXT PRIMARY KEY,
  chat_id      TEXT NOT NULL,
  chat_type    TEXT,
  msg_type     TEXT,
  sender_id    TEXT,
  sender_type  TEXT,
  sender_name  TEXT,
  create_time  INTEGER NOT NULL,
  update_time  INTEGER,
  deleted      INTEGER NOT NULL DEFAULT 0,
  updated      INTEGER NOT NULL DEFAULT 0,
  parent_id    TEXT,
  root_id      TEXT,
  thread_id    TEXT,
  content_json TEXT,
  plain_text   TEXT,
  raw_json     TEXT,
  first_synced_at INTEGER NOT NULL,
  last_synced_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_create_time ON messages(create_time);
CREATE INDEX IF NOT EXISTS idx_messages_sender      ON messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_type        ON messages(msg_type);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS senders (
  open_id    TEXT PRIMARY KEY,
  name       TEXT,
  fetched_at INTEGER
);
"""

UPSERT = """
INSERT INTO messages (
  message_id, chat_id, chat_type, msg_type, sender_id, sender_type, sender_name,
  create_time, update_time, deleted, updated, parent_id, root_id, thread_id,
  content_json, plain_text, raw_json, first_synced_at, last_synced_at
) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(message_id) DO UPDATE SET
  update_time   = excluded.update_time,
  deleted       = excluded.deleted,
  updated       = excluded.updated,
  content_json  = excluded.content_json,
  plain_text    = excluded.plain_text,
  raw_json      = excluded.raw_json,
  last_synced_at = excluded.last_synced_at
"""


def now_ms():
    return int(time.time() * 1000)


def fmt_ms(ms):
    if not ms:
        return "-"
    return datetime.datetime.fromtimestamp(ms / 1000, TZ).strftime("%Y-%m-%d %H:%M:%S")


def connect(db_path):
    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    con = sqlite3.connect(db_path, timeout=30)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA synchronous=NORMAL")
    return con


def init_db(con, chat_id=None):
    con.executescript(SCHEMA)
    # 旧库升级：chats 表从 (chat_id,name,updated_at) 扩成带 enabled 的监控列表
    columns = {row[1] for row in con.execute("PRAGMA table_info(chats)")}
    for name, ddl in (
        ("enabled", "INTEGER NOT NULL DEFAULT 1"),
        ("added_at", "INTEGER"),
        ("last_sync_at", "INTEGER"),
        ("interval_sec", "INTEGER"),
    ):
        if name not in columns:
            con.execute(f"ALTER TABLE chats ADD COLUMN {name} {ddl}")
    if chat_id:
        con.execute(
            "INSERT OR IGNORE INTO chats(chat_id, name, enabled, added_at, updated_at) VALUES(?,?,1,?,?)",
            (chat_id, None, now_ms(), now_ms()),
        )
    # 老库补 added_at，避免列表排序/显示为空
    con.execute("UPDATE chats SET added_at = COALESCE(added_at, updated_at, ?)", (now_ms(),))
    con.commit()


def active_chats(con):
    """已启用的监控群；老库若一行 enabled 都没置，则把全部行当作启用。"""
    rows = con.execute(
        "SELECT chat_id FROM chats WHERE enabled IS NULL OR enabled != 0 ORDER BY added_at, chat_id"
    ).fetchall()
    return [row[0] for row in rows]


def chat_add(con, chat_id, name=None, interval_sec=None):
    chat_id = normalize_chat_id(chat_id)
    if not chat_id:
        raise SystemExit("无效的群 ID：需要 oc_ 开头的群 ID 或飞书群链接")
    con.execute(
        "INSERT INTO chats(chat_id, name, enabled, interval_sec, added_at, updated_at) VALUES(?,?,1,?,?,?) "
        "ON CONFLICT(chat_id) DO UPDATE SET enabled=1, updated_at=excluded.updated_at,"
        " interval_sec=COALESCE(excluded.interval_sec, chats.interval_sec)",
        (chat_id, name, interval_sec, now_ms(), now_ms()),
    )
    con.commit()
    # 用一次最小查询验证可读，并顺便拿到群名（消息里带 chat_default_name）
    try:
        items, _, _ = fetch_page(chat_id, page_size=1, sort="ByCreateTimeDesc")
    except Exception as error:  # noqa: BLE001 读不到就被移除，避免留下死群
        con.execute("DELETE FROM chats WHERE chat_id=?", (chat_id,))
        con.commit()
        print(json.dumps({"ok": False, "error": str(error), "chat_id": chat_id}, ensure_ascii=False))
        return
    discovered = None
    if items:
        discovered = items[0].get("chat_default_name") or None
        upsert_messages(con, items, chat_id)
    if discovered and not name:
        con.execute("UPDATE chats SET name=? WHERE chat_id=?", (discovered, chat_id))
        con.commit()
    row = con.execute("SELECT chat_id, name, enabled FROM chats WHERE chat_id=?", (chat_id,)).fetchone()
    print(json.dumps({"ok": True, "chat": {"chat_id": row[0], "name": row[1], "enabled": bool(row[2])}},
                     ensure_ascii=False))


def normalize_chat_id(value):
    """接受 oc_ 群 ID、飞书群链接或带空格的输入，提取 oc_ 开头 ID。"""
    text = str(value or "").strip()
    if not text:
        return ""
    if text.startswith("oc_") and " " not in text:
        return text
    m = re.search(r"(oc_[A-Za-z0-9]+)", text)
    return m.group(1) if m else ""


def chat_set(con, chat_id, interval_sec=None, clear_interval=False, enabled=None):
    """修改单群同步频率（None = 用全局默认）或启用/停用。"""
    chat_id = normalize_chat_id(chat_id)
    row = con.execute("SELECT chat_id FROM chats WHERE chat_id=?", (chat_id,)).fetchone()
    if row is None:
        print(json.dumps({"ok": False, "error": "群不存在"}, ensure_ascii=False))
        return
    if clear_interval:
        con.execute("UPDATE chats SET interval_sec=NULL, updated_at=? WHERE chat_id=?", (now_ms(), chat_id))
    elif interval_sec is not None:
        con.execute("UPDATE chats SET interval_sec=?, updated_at=? WHERE chat_id=?",
                    (int(interval_sec), now_ms(), chat_id))
    if enabled is not None:
        con.execute("UPDATE chats SET enabled=?, updated_at=? WHERE chat_id=?",
                    (1 if enabled else 0, now_ms(), chat_id))
    con.commit()
    print(json.dumps(
        {"ok": True, "chat_id": chat_id, "interval_sec": interval_sec},
        ensure_ascii=False,
    ))


def chat_remove(con, chat_id):
    chat_id = normalize_chat_id(chat_id)
    con.execute("DELETE FROM chats WHERE chat_id=?", (chat_id,))
    con.commit()
    print(json.dumps({"ok": True, "removed": chat_id}, ensure_ascii=False))


def chats_json(con, as_json=True):
    rows = con.execute(
        "SELECT c.chat_id, c.name, c.enabled, c.interval_sec, c.added_at, c.last_sync_at, "
        "  (SELECT count(*) FROM messages m WHERE m.chat_id = c.chat_id) AS total, "
        "  (SELECT max(m.create_time) FROM messages m WHERE m.chat_id = c.chat_id) AS last_msg "
        "FROM chats c ORDER BY c.added_at, c.chat_id"
    ).fetchall()
    payload = [
        {
            "chat_id": chat_id,
            "name": name or "",
            "enabled": bool(enabled),
            "interval_sec": interval_sec,
            "added_at": added_at,
            "last_sync_at": last_sync,
            "last_sync_text": fmt_ms(last_sync) if last_sync else "",
            "total": total,
            "last_message_text": fmt_ms(last_msg) if last_msg else "",
        }
        for chat_id, name, enabled, interval_sec, added_at, last_sync, total, last_msg in rows
    ]
    if as_json:
        print(json.dumps(payload, ensure_ascii=False))
        return
    for item in payload:
        print(f"{item['chat_id']}  {item['name'] or '(未命名)'}  {item['total']} 条  最后消息 {item['last_message_text']}")


def get_meta(con, key, default=None):
    row = con.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    return row[0] if row else default


def set_meta(con, key, value):
    con.execute(
        "INSERT INTO meta(key, value) VALUES(?,?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, str(value)),
    )
    con.commit()


def lark_api(method, path, params=None, data=None, identity="user", timeout=120):
    """调用 lark-cli api，返回解析后的 JSON；失败抛 RuntimeError。"""
    cmd = [LARK_CLI, "api", method, path, "--as", identity]
    if params is not None:
        cmd += ["--params", json.dumps(params, ensure_ascii=False)]
    if data is not None:
        cmd += ["--data", json.dumps(data, ensure_ascii=False)]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise RuntimeError(f"lark-cli 超时: {method} {path}")
    out = (p.stdout or "").strip()
    idx = out.find("{")
    if idx < 0:
        # 部分错误（如无效 container_id）只写在 stderr 的 JSON 里
        err_text = (p.stderr or "").strip()
        err_idx = err_text.find("{")
        if err_idx >= 0:
            out, idx = err_text, err_idx
    if idx < 0:
        tail = (p.stderr or out)[-500:]
        raise RuntimeError(f"lark-cli 没有返回 JSON: {tail}")
    try:
        resp = json.loads(out[idx:])
    except json.JSONDecodeError as e:
        raise RuntimeError(f"lark-cli 输出无法解析: {e}: {out[idx:idx + 300]}")
    if resp.get("ok") is False:
        err = resp.get("error") or {}
        raise RuntimeError(f"飞书 API 错误: {err.get('code')} {err.get('message')}")
    if resp.get("code") not in (None, 0):
        raise RuntimeError(f"飞书 API code={resp.get('code')} msg={resp.get('msg')}")
    return resp


def fetch_page(chat_id, start_ms=None, end_ms=None, page_token=None,
               sort="ByCreateTimeAsc", page_size=PAGE_SIZE):
    params = {
        "container_id_type": "chat",
        "container_id": chat_id,
        "page_size": str(page_size),
        "sort_type": sort,
    }
    if start_ms is not None:
        params["start_time"] = str(int(start_ms) // 1000)
    if end_ms is not None:
        params["end_time"] = str(int(end_ms) // 1000)
    if page_token:
        params["page_token"] = page_token
    resp = lark_api("GET", "/open-apis/im/v1/messages", params)
    data = resp.get("data") or {}
    items = data.get("items") or []
    return items, bool(data.get("has_more")), data.get("page_token") or ""


def extract_text(msg):
    """把各种消息类型归一化成可搜索的纯文本；原始 JSON 另存 raw_json。"""
    msg_type = msg.get("msg_type") or "unknown"
    raw = (msg.get("body") or {}).get("content") or ""
    try:
        c = json.loads(raw) if raw else {}
    except (TypeError, json.JSONDecodeError):
        c = {}

    def from_post(d):
        parts = []
        if d.get("title"):
            parts.append(d["title"])
        for block in d.get("content") or []:
            for el in block or []:
                tag = el.get("tag")
                if tag == "text":
                    parts.append(el.get("text", ""))
                elif tag == "a":
                    parts.append(el.get("text") or el.get("href", ""))
                    href = el.get("href")
                    if href and href != parts[-1]:
                        parts.append(href)
                elif tag == "at":
                    parts.append("@" + (el.get("user_name") or el.get("user_id") or ""))
                elif tag in ("img",):
                    parts.append("[图片]")
                elif tag in ("media",):
                    parts.append("[视频]")
                elif tag == "code_block":
                    parts.append(el.get("text", ""))
        return " ".join(x for x in parts if x).strip()

    if msg_type == "text":
        return str(c.get("text", ""))
    if msg_type == "post":
        text = from_post(c) if isinstance(c, dict) else ""
        if not text and isinstance(c, dict):
            text = from_post(c.get("content_v2") or {})
        return text
    if msg_type == "image":
        return "[图片]"
    if msg_type == "file":
        return "[文件] " + str(c.get("file_name", ""))
    if msg_type == "audio":
        return "[语音]"
    if msg_type == "media":
        return "[视频]"
    if msg_type == "sticker":
        return "[表情]"
    if msg_type == "merge_forward":
        return "[合并转发]"
    if msg_type == "interactive":
        return "[卡片]"
    if msg_type == "share_chat":
        return "[群名片]"
    if msg_type == "share_user":
        return "[个人名片]"
    if msg_type == "system":
        return str(c.get("text") or "[系统消息]")
    if isinstance(c, dict) and c.get("text"):
        return str(c["text"])
    return f"[{msg_type}]"


def upsert_messages(con, items, chat_id):
    ts = now_ms()
    count = 0
    for m in items:
        mid = m.get("message_id")
        if not mid:
            continue
        create = int(m.get("create_time") or 0)
        update = int(m.get("update_time") or create)
        sender = m.get("sender") or {}
        content = (m.get("body") or {}).get("content") or ""
        chat_name = m.get("chat_default_name")
        if chat_name:
            con.execute(
                "INSERT INTO chats(chat_id, name, updated_at) VALUES(?,?,?) "
                "ON CONFLICT(chat_id) DO UPDATE SET name=excluded.name, updated_at=excluded.updated_at",
                (chat_id, chat_name, ts),
            )
        con.execute(
            UPSERT,
            (
                mid, chat_id, m.get("chat_type"), m.get("msg_type"),
                sender.get("id"), sender.get("sender_type"), None,
                create, update, 1 if m.get("deleted") else 0, 1 if m.get("updated") else 0,
                m.get("parent_id"), m.get("root_id"), m.get("thread_id"),
                content, extract_text(m), json.dumps(m, ensure_ascii=False), ts, ts,
            ),
        )
        count += 1
    con.commit()
    return count


def pull_range(con, chat_id, start_ms, label, max_pages=0):
    token = ""
    page = 0
    total = 0
    t0 = time.time()
    while True:
        items, has_more, token = fetch_page(chat_id, start_ms=start_ms, page_token=token)
        total += upsert_messages(con, items, chat_id)
        page += 1
        if not has_more:
            break
        if not token:
            print(f"[{label}] has_more=true 但无 page_token，停止", file=sys.stderr, flush=True)
            break
        if max_pages and page >= max_pages:
            print(f"[{label}] 达到 max_pages={max_pages}，停止（可重复执行续跑）", flush=True)
            return total
        if page % 10 == 0:
            print(
                f"[{label}] page={page} 累计={total} 用时={time.time() - t0:.0f}s",
                flush=True,
            )
        time.sleep(PAGE_SLEEP)
    print(
        f"[{label}] 完成：page={page} 累计={total} 用时={time.time() - t0:.0f}s",
        flush=True,
    )
    return total


def backfill_chat(con, chat_id, max_pages=0):
    total = pull_range(con, chat_id, 0, f"backfill {chat_id[-6:]}", max_pages=max_pages)
    con.execute("UPDATE chats SET last_sync_at=? WHERE chat_id=?", (now_ms(), chat_id))
    con.commit()
    if not max_pages:
        set_meta(con, f"backfill_done:{chat_id}", "1")
        set_meta(con, f"backfill_done_at:{chat_id}", now_ms())
    return total


def incremental_chat(con, chat_id):
    row = con.execute(
        "SELECT MAX(create_time) FROM messages WHERE chat_id=?", (chat_id,)
    ).fetchone()
    max_ms = row[0] or 0
    start_ms = max(0, max_ms - OVERLAP_MS) if max_ms else 0
    total = pull_range(con, chat_id, start_ms, f"incremental {chat_id[-6:]}")
    con.execute("UPDATE chats SET last_sync_at=? WHERE chat_id=?", (now_ms(), chat_id))
    con.commit()
    set_meta(con, "last_incremental_at", now_ms())
    return total


def rescan_chat(con, chat_id, days=2):
    start_ms = now_ms() - days * 86_400_000
    return pull_range(con, chat_id, start_ms, f"rescan({days}d) {chat_id[-6:]}")


def due_chats(con, default_interval=300):
    """按每个群自己的频率（未设置则用全局默认）判断哪些群该同步了。"""
    now = now_ms()
    rows = con.execute(
        "SELECT chat_id, interval_sec, last_sync_at FROM chats WHERE enabled IS NULL OR enabled != 0"
    ).fetchall()
    due = []
    for chat_id, interval_sec, last_sync in rows:
        effective = int(interval_sec) if interval_sec else int(default_interval)
        if effective < 30:
            effective = 30
        if last_sync is None or (now - int(last_sync)) >= effective * 1000:
            due.append(chat_id)
    return due


def run_due(con, default_interval=300):
    due = due_chats(con, default_interval)
    total = 0
    failures = []
    for chat_id in due:
        try:
            total += incremental_chat(con, chat_id)
        except Exception as error:  # noqa: BLE001 单群失败不影响其他群
            failures.append({"chat_id": chat_id, "error": str(error)})
            print(f"[due] {chat_id} 失败: {error}", file=sys.stderr)
    print(json.dumps(
        {"ok": not failures, "due": len(due), "synced_messages": total, "failures": failures},
        ensure_ascii=False,
    ))


def target_chats(con, chat_id=None):
    """--chat-id 给了就只同步那一个，否则同步全部启用中的群。"""
    if chat_id:
        return [normalize_chat_id(chat_id)]
    return active_chats(con)


def backfill(con, chat_id=None, max_pages=0):
    total = 0
    for target in target_chats(con, chat_id):
        total += backfill_chat(con, target, max_pages=max_pages)
    return total


def incremental(con, chat_id=None):
    total = 0
    for target in target_chats(con, chat_id):
        total += incremental_chat(con, target)
    return total


def rescan(con, chat_id=None, days=2):
    total = 0
    for target in target_chats(con, chat_id):
        total += rescan_chat(con, target, days=days)
    return total


def stats(con, db_path=DEFAULT_DB, as_json=False):
    total, first, last = con.execute(
        "SELECT count(*), min(create_time), max(create_time) FROM messages"
    ).fetchone()
    deleted = con.execute("SELECT count(*) FROM messages WHERE deleted=1").fetchone()[0]
    edited = con.execute("SELECT count(*) FROM messages WHERE updated=1").fetchone()[0]
    types = con.execute(
        "SELECT msg_type, count(*) FROM messages GROUP BY msg_type ORDER BY count(*) DESC"
    ).fetchall()
    chat = con.execute("SELECT chat_id, name FROM chats LIMIT 1").fetchone()
    last_inc = int(get_meta(con, "last_incremental_at", 0) or 0)
    db_size = os.path.getsize(db_path) if os.path.exists(db_path) else 0
    if as_json:
        print(json.dumps({
            "total": total,
            "first_time": first,
            "last_time": last,
            "first_text": fmt_ms(first),
            "last_text": fmt_ms(last),
            "deleted": deleted,
            "edited": edited,
            "db_size": db_size,
            "last_incremental_at": last_inc,
            "last_incremental_text": fmt_ms(last_inc),
            "backfill_done": get_meta(con, "backfill_done") == "1",
            "types": [{"type": t, "count": n} for t, n in types],
            "chat": {"chat_id": chat[0], "name": chat[1]} if chat else None,
        }, ensure_ascii=False))
        return
    print(f"消息总数: {total}")
    print(f"时间范围: {fmt_ms(first)} ~ {fmt_ms(last)}")
    print(f"已撤回: {deleted}  已编辑: {edited}")
    print("\n消息类型分布:")
    for t, n in types:
        print(f"  {t:<14} {n}")
    print("\n发送者 Top 10:")
    for sid, n in con.execute(
        "SELECT sender_id, count(*) FROM messages GROUP BY sender_id ORDER BY count(*) DESC LIMIT 10"
    ):
        print(f"  {sid}  {n}")
    print("\n最近 5 条:")
    for ts, sid, mt, text in con.execute(
        "SELECT create_time, sender_id, msg_type, plain_text FROM messages "
        "ORDER BY create_time DESC LIMIT 5"
    ):
        print(f"  {fmt_ms(ts)}  {mt:<8} {str(text)[:80]}")
    print(f"\n数据库大小: {db_size / 1024 / 1024:.1f} MB")


def messages_json(con, query, limit=30, offset=0, chat_id=None):
    """给插件面板用的消息列表/搜索，输出 JSON；chat_id 为空时跨群。"""
    terms = [t for t in (query or "").split() if t]
    clauses = ["m.plain_text LIKE ?"] * len(terms)
    params = [f"%{t}%" for t in terms]
    if chat_id:
        clauses.append("m.chat_id = ?")
        params.append(normalize_chat_id(chat_id))
    where = " AND ".join(clauses) if clauses else "1=1"
    total = con.execute(
        f"SELECT count(*) FROM messages m WHERE {where}", params
    ).fetchone()[0]
    rows = con.execute(
        f"SELECT m.message_id, m.chat_id, m.create_time, m.msg_type, m.sender_id, s.name, m.plain_text, "
        f"m.deleted, m.updated, m.thread_id, m.content_json "
        f"FROM messages m LEFT JOIN senders s ON s.open_id = m.sender_id "
        f"WHERE {where} ORDER BY m.create_time DESC LIMIT ? OFFSET ?",
        params + [limit, offset],
    ).fetchall()
    items = [
        {
            "message_id": mid,
            "chat_id": chat_id_of_msg,
            "create_time": ts,
            "create_time_text": fmt_ms(ts),
            "msg_type": mt,
            "sender_id": sid,
            "sender_name": name or "",
            "plain_text": text,
            "image_keys": image_keys_of(mt, content_json),
            "deleted": bool(del_flag),
            "updated": bool(upd_flag),
            "thread_id": thread,
        }
        for mid, chat_id_of_msg, ts, mt, sid, name, text, del_flag, upd_flag, thread, content_json in rows
    ]
    print(json.dumps({
        "total": total,
        "items": items,
        "limit": limit,
        "offset": offset,
        "has_more": offset + len(items) < total,
    }, ensure_ascii=False))


def image_keys_of(msg_type, content_json):
    """从消息 content JSON 里提取图片 key（image 消息或 post 富文本内嵌图）。"""
    try:
        content = json.loads(content_json) if content_json else {}
    except (TypeError, json.JSONDecodeError):
        return []
    keys = []
    if msg_type == "image":
        if content.get("image_key"):
            keys.append(content["image_key"])
    elif msg_type == "post":
        for field in ("content", "content_v2"):
            for block in content.get(field) or []:
                for el in block or []:
                    if isinstance(el, dict) and el.get("image_key"):
                        keys.append(el["image_key"])
    seen = set()
    return [k for k in keys if not (k in seen or seen.add(k))]


def list_senders(con, limit=2000, out=None, as_csv=False):
    """查看/导出 open_id → 姓名映射表；--out 写文件，--as-csv 输出 CSV。"""
    rows = con.execute(
        "SELECT open_id, name, fetched_at FROM senders ORDER BY name LIMIT ?", (limit,)
    ).fetchall()
    if out:
        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        with open(out, "w", encoding="utf-8") as handle:
            if as_csv:
                handle.write("open_id,name,fetched_at\n")
                for open_id, name, fetched in rows:
                    handle.write(f"{open_id},\"{str(name or '').replace(chr(34), chr(34) * 2)}\",{fetched}\n")
            else:
                json.dump(
                    [{"open_id": o, "name": n, "fetched_at": f} for o, n, f in rows],
                    handle, ensure_ascii=False, indent=2,
                )
        print(json.dumps({"ok": True, "count": len(rows), "out": out}, ensure_ascii=False))
        return
    print(json.dumps(
        [{"open_id": o, "name": n, "fetched_at": f} for o, n, f in rows],
        ensure_ascii=False,
    ))


def whoami(con):
    """当前授权的用户身份（用于把“我”的消息靠右显示），结果缓存到 meta。"""
    cached = get_meta(con, "self_open_id") or ""
    if shutil.which(LARK_CLI) is None and not os.path.exists(LARK_CLI):
        print(json.dumps(
            {"ok": False, "error": "找不到 lark-cli，请先安装：npm i -g @larksuite/cli",
             "self_open_id": cached},
            ensure_ascii=False,
        ))
        return
    try:
        proc = subprocess.run([LARK_CLI, "auth", "status"], capture_output=True, text=True, timeout=30)
    except Exception as error:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": str(error), "self_open_id": cached}, ensure_ascii=False))
        return
    out = (proc.stdout or "").strip()
    idx = out.find("{")
    if idx >= 0:
        try:
            data = json.loads(out[idx:])
            user = (data.get("identities") or {}).get("user") or {}
            open_id = user.get("openId") or ""
            if open_id:
                set_meta(con, "self_open_id", open_id)
                print(json.dumps(
                    {"ok": True, "self_open_id": open_id, "user_name": user.get("userName") or ""},
                    ensure_ascii=False,
                ))
                return
        except json.JSONDecodeError:
            pass
    print(json.dumps({"ok": False, "error": "未登录或无法读取 lark-cli 身份", "self_open_id": cached},
                     ensure_ascii=False))


DOCTOR_TEXT = {
    "zh": {
        "python": "python", "cli": "lark-cli", "user": "用户身份", "req": "必需权限",
        "opt": "可选权限", "home": "数据目录", "db": "数据库",
        "not_logged_in": "未登录",
        "all_granted": "全部已授权",
        "missing": "缺少 {list}",
        "opt_missing": "未授权（不影响同步）：{list}",
        "need_py": "需要 Python 3.9+",
        "need_cli": "安装飞书官方 CLI：npm i -g @larksuite/cli",
        "need_login": "lark-cli auth login --domain im",
        "need_scope": '在开发者后台开通并发布，然后重新执行 lark-cli auth login --scope "…"',
        "need_home": "检查目录权限，或用 FEISHU_SYNC_HOME 指定可写目录",
        "need_db": "运行 feishu-sync init 初始化",
        "groups": "{n} 个群",
    },
    "en": {
        "python": "python", "cli": "lark-cli", "user": "User identity", "req": "Required scopes",
        "opt": "Optional scopes", "home": "Data directory", "db": "Database",
        "not_logged_in": "not signed in",
        "all_granted": "all granted",
        "missing": "missing {list}",
        "opt_missing": "not granted (sync still works): {list}",
        "need_py": "Python 3.9+ is required",
        "need_cli": "Install the Feishu CLI: npm i -g @larksuite/cli",
        "need_login": "lark-cli auth login --domain im",
        "need_scope": 'Enable and publish the scopes in the developer console, then run lark-cli auth login --scope "…"',
        "need_home": "Check permissions, or point FEISHU_SYNC_HOME at a writable directory",
        "need_db": "Run feishu-sync init",
        "groups": "{n} group(s)",
    },
}


def doctor(con, as_json=True, lang="zh"):
    """环境自检：python、lark-cli、登录状态与权限、数据库、已监控群。"""
    checks = []
    text = DOCTOR_TEXT["en" if str(lang).lower().startswith("en") else "zh"]

    def tr(key, **kwargs):
        return text[key].format(**kwargs)

    def add(name, ok, detail, fix=""):
        checks.append({"name": name, "ok": bool(ok), "detail": detail, "fix": fix})

    py_ok = sys.version_info >= (3, 9)
    add(tr("python"), py_ok, sys.version.split()[0], "" if py_ok else tr("need_py"))

    cli_path = LARK_CLI
    cli_exists = os.path.exists(cli_path) or shutil.which(cli_path) is not None
    version_text = ""
    if cli_exists:
        try:
            proc = subprocess.run([cli_path, "--version"], capture_output=True, text=True, timeout=20)
            version_text = (proc.stdout or proc.stderr or "").strip().splitlines()[0][:60]
        except Exception:  # noqa: BLE001
            version_text = ""
    add(tr("cli"), cli_exists, f"{cli_path} {version_text}".strip(),
        "" if cli_exists else tr("need_cli"))

    identities = {}
    if cli_exists:
        try:
            proc = subprocess.run([cli_path, "auth", "status"], capture_output=True, text=True, timeout=30)
            out = (proc.stdout or "").strip()
            idx = out.find("{")
            if idx >= 0:
                identities = json.loads(out[idx:])
        except Exception:  # noqa: BLE001
            identities = {}
    user = ((identities.get("identities") or {}) if identities else {}).get("user") or {}
    user_ok = bool(user.get("openId"))
    add(tr("user"), user_ok,
        f"{user.get('userName') or ''} {user.get('openId') or ''}".strip() or tr("not_logged_in"),
        "" if user_ok else tr("need_login"))

    granted_scopes = set()
    if cli_exists and user_ok:
        try:
            proc = subprocess.run([cli_path, "auth", "scopes"], capture_output=True, text=True, timeout=30)
            out = (proc.stdout or "").strip()
            idx = out.find("{")
            if idx >= 0:
                granted_scopes = set(json.loads(out[idx:]).get("userScopes") or [])
        except Exception:  # noqa: BLE001
            granted_scopes = set()
    missing = [scope for scope in REQUIRED_SCOPES if scope not in granted_scopes]
    add(tr("req"), not missing,
        tr("all_granted") if not missing else tr("missing", list=", ".join(missing)),
        "" if not missing else tr("need_scope"))
    opt_missing = [scope for scope in OPTIONAL_SCOPES if scope not in granted_scopes]
    if opt_missing:
        add(tr("opt"), True, tr("opt_missing", list=", ".join(opt_missing)), "")

    home_ok = True
    home_detail = HOME_DIR
    try:
        os.makedirs(HOME_DIR, exist_ok=True)
        probe = os.path.join(HOME_DIR, ".doctor-probe")
        with open(probe, "w", encoding="utf-8") as handle:
            handle.write("ok")
        os.remove(probe)
    except Exception as error:  # noqa: BLE001
        home_ok = False
        home_detail = f"{HOME_DIR}: {error}"
    add(tr("home"), home_ok, home_detail, "" if home_ok else tr("need_home"))

    table_ok = True
    try:
        con.execute("SELECT count(*) FROM chats").fetchone()
    except Exception as error:  # noqa: BLE001
        table_ok = False
        home_detail = str(error)
    groups = con.execute("SELECT count(*) FROM chats").fetchone()[0] if table_ok else 0
    add(tr("db"), table_ok,
        f"{os.path.abspath(os.environ.get('FEISHU_SYNC_DB') or DEFAULT_DB)} ({tr('groups', n=groups)})",
        "" if table_ok else tr("need_db"))

    optional_label = tr("opt")
    ready = all(check["ok"] for check in checks if check["name"] != optional_label)
    payload = {"ok": ready, "checks": checks, "home": HOME_DIR, "lark_cli": cli_path}
    if as_json:
        print(json.dumps(payload, ensure_ascii=False))
        return
    for check in checks:
        mark = "OK  " if check["ok"] else "FAIL"
        print(f"[{mark}] {check['name']}: {check['detail']}")
        if not check["ok"] and check["fix"]:
            print(f"       -> {check['fix']}")


def download_image(message_id, image_key, out_path):
    """下载一条消息的资源图片到 out_path（已存在则跳过）。"""
    if os.path.exists(out_path) and os.path.getsize(out_path) > 0:
        print(json.dumps({"ok": True, "path": out_path, "cached": True}, ensure_ascii=False))
        return
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    # lark-cli 的 -o 只允许写到 cwd / /tmp / ~/files，先落 /tmp 再搬过去。
    tmp_dir = tempfile.mkdtemp(prefix="feishu-img-", dir="/tmp")
    tmp_path = os.path.join(tmp_dir, "image")
    try:
        cmd = [
            LARK_CLI, "api", "GET",
            f"/open-apis/im/v1/messages/{message_id}/resources/{image_key}",
            "--params", json.dumps({"type": "image"}),
            "--as", "user", "-o", tmp_path,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        out = proc.stdout or ""
        start = out.find("{")
        if start >= 0:
            try:
                parsed = json.loads(out[start:])
            except json.JSONDecodeError:
                parsed = {}
            if parsed.get("ok") is False:
                err = parsed.get("error") or {}
                raise RuntimeError(f"下载失败: {err.get('code')} {err.get('message')}")
        if not (os.path.exists(tmp_path) and os.path.getsize(tmp_path) > 0):
            tail = (proc.stderr or out)[-400:]
            raise RuntimeError(f"下载失败: {tail}")
        shutil.move(tmp_path, out_path)
        print(json.dumps({"ok": True, "path": out_path, "size": os.path.getsize(out_path)}, ensure_ascii=False))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


BATCH = 10  # basic_batch 实测上限


def resolve_senders(con, limit=2000):
    """把消息里的 open_id 批量解析成姓名，写入 senders 表（需要通讯录 scope）。

    用 POST /contact/v3/users/basic_batch（实测每批上限 10 个，超过报 99992402）——GET /users/batch 对用户身份
    返回空列表，GET /users/{id} 报 41050，只有 basic_batch 可用。
    查不到的用户（外部联系人等）留空，下次再试。
    """
    ids = [
        row[0]
        for row in con.execute(
            "SELECT DISTINCT m.sender_id FROM messages m "
            "LEFT JOIN senders s ON s.open_id = m.sender_id "
            "WHERE m.sender_id IS NOT NULL AND m.sender_id <> '' AND m.sender_id NOT LIKE 'cli_%' "
            "AND (s.open_id IS NULL OR s.name IS NULL) LIMIT ?",
            (limit,),
        )
    ]
    if not ids:
        # 映射表已覆盖全部发送者：直接返回，不发起任何飞书接口调用。
        print(json.dumps(
            {"ok": True, "resolved": 0, "failed": 0, "remaining": 0, "skipped": True},
            ensure_ascii=False,
        ))
        return
    resolved = 0
    failed = 0
    for start in range(0, len(ids), BATCH):
        chunk = ids[start:start + BATCH]
        try:
            resp = lark_api(
                "POST", "/open-apis/contact/v3/users/basic_batch",
                {"user_id_type": "open_id"}, {"user_ids": chunk},
            )
            users = (resp.get("data") or {}).get("users") or []
        except Exception as error:  # noqa: BLE001 一批失败不影响其余
            failed += len(chunk)
            print(f"[resolve] batch failed: {error}", file=sys.stderr)
            continue
        found = 0
        for user in users:
            open_id = user.get("user_id") or ""
            name = user.get("name") or ""
            if open_id and name:
                con.execute(
                    "INSERT INTO senders(open_id, name, fetched_at) VALUES(?,?,?) "
                    "ON CONFLICT(open_id) DO UPDATE SET name=excluded.name, fetched_at=excluded.fetched_at",
                    (open_id, name, now_ms()),
                )
                resolved += 1
                found += 1
        failed += max(0, len(chunk) - found)
        con.commit()
        print(
            f"[resolve] {min(start + BATCH, len(ids))}/{len(ids)} resolved={resolved} 未返回={len(chunk) - found}",
            file=sys.stderr, flush=True,
        )
    remaining = con.execute(
        "SELECT count(*) FROM (SELECT DISTINCT m.sender_id FROM messages m "
        "LEFT JOIN senders s ON s.open_id = m.sender_id "
        "WHERE m.sender_id IS NOT NULL AND m.sender_id <> '' AND m.sender_id NOT LIKE 'cli_%' "
        "AND (s.open_id IS NULL OR s.name IS NULL))"
    ).fetchone()[0]
    print(json.dumps(
        {"ok": True, "resolved": resolved, "failed": failed, "remaining": remaining},
        ensure_ascii=False,
    ))


def search(con, query, limit=20):
    terms = [t for t in query.split() if t]
    if not terms:
        print("请输入关键词")
        return
    where = " AND ".join(["plain_text LIKE ?"] * len(terms))
    params = [f"%{t}%" for t in terms] + [limit]
    rows = con.execute(
        f"SELECT create_time, sender_id, msg_type, plain_text, message_id "
        f"FROM messages WHERE {where} ORDER BY create_time DESC LIMIT ?",
        params,
    ).fetchall()
    print(f"命中 {len(rows)} 条（最多 {limit}）：")
    for ts, sid, mt, text, mid in rows:
        print(f"\n{fmt_ms(ts)}  {mt}  {sid}")
        print(f"  {str(text)[:300]}")
        print(f"  message_id: {mid}")


def watch(con, chat_id=None, interval=300, rescan_hours=1):
    pid_file = os.path.join(BASE, "data", "sync.pid")
    with open(pid_file, "w") as f:
        f.write(str(os.getpid()))
    last_rescan = 0.0
    print(f"[watch] 启动 pid={os.getpid()} interval={interval}s 回扫间隔={rescan_hours}h", flush=True)
    try:
        while True:
            try:
                n = incremental(con, chat_id)
                print(f"[watch] {fmt_ms(now_ms())} 增量 {n} 条（{len(target_chats(con, chat_id))} 个群）", flush=True)
                if time.time() - last_rescan > rescan_hours * 3600:
                    r = rescan(con, chat_id, days=2)
                    print(f"[watch] {fmt_ms(now_ms())} 回扫 {r} 条", flush=True)
                    # 新成员进群后补名字；没有新 sender 时立即返回，不调接口。
                    try:
                        resolve_senders(con, limit=200)
                    except Exception as error:  # noqa: BLE001 名字解析失败不影响同步
                        print(f"[watch] resolve-senders 失败: {error}", file=sys.stderr, flush=True)
                    last_rescan = time.time()
            except Exception as e:  # noqa: BLE001 常驻进程不能因单次失败退出
                print(f"[watch] {fmt_ms(now_ms())} ERROR: {e}", file=sys.stderr, flush=True)
            time.sleep(interval)
    finally:
        try:
            os.remove(pid_file)
        except OSError:
            pass


def main():
    ap = argparse.ArgumentParser(description="飞书群消息同步到 SQLite")
    ap.add_argument(
        "command",
        choices=[
            "init", "backfill", "incremental", "rescan", "watch",
            "stats", "search", "messages", "resolve-senders", "senders", "download-image",
            "chats", "chat-add", "chat-remove", "chat-set", "due", "whoami", "doctor",
        ],
    )
    ap.add_argument("keyword", nargs="?", help="search 的关键词")
    ap.add_argument("--chat-id", default=None, help="只处理指定群（默认全部已启用群）")
    ap.add_argument("--chat", help="chat-add / chat-remove 的群 ID 或飞书群链接")
    ap.add_argument("--name", help="chat-add 时可选的群名（通常留空，同步后自动补）")
    ap.add_argument("--chat-interval", type=int, dest="chat_interval",
                    help="chat-add / chat-set：该群的同步间隔秒数（0 表示清除、跟随全局默认）")
    ap.add_argument("--default-interval", type=int, default=300, help="due：未单独设置频率的群使用的默认间隔秒数")
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--max-pages", type=int, default=0, help="最多拉多少页（0=全部）")
    ap.add_argument("--interval", type=int, default=300, help="watch 间隔秒数")
    ap.add_argument("--days", type=int, default=2, help="rescan 回溯天数")
    ap.add_argument("--limit", type=int, default=None, help="结果上限（messages 默认 30、search 20、resolve-senders 2000）")
    ap.add_argument("--offset", type=int, default=0, help="messages 偏移")
    ap.add_argument("--query", default="", help="messages 搜索关键词")
    ap.add_argument("--message-id", help="download-image 的消息 ID")
    ap.add_argument("--image-key", help="download-image 的图片 key")
    ap.add_argument("--out", help="download-image / senders 的输出路径")
    ap.add_argument("--lark-cli", dest="lark_cli", help="lark-cli 可执行文件路径（默认自动探测）")
    ap.add_argument("--verbose", action="store_true", help="doctor 输出人类可读表格")
    ap.add_argument("--lang", default="zh", help="doctor 输出语言：zh | en")
    ap.add_argument("--csv", dest="as_csv", action="store_true", help="senders 输出 CSV")
    ap.add_argument("--rescan-hours", type=float, default=1.0, help="watch 回扫间隔小时")
    ap.add_argument("--json", dest="as_json", action="store_true", help="stats / chats 输出 JSON")
    args = ap.parse_args()

    global LARK_CLI
    if getattr(args, "lark_cli", None):
        LARK_CLI = find_lark_cli(args.lark_cli)

    con = connect(args.db)
    init_db(con, args.chat_id)

    if args.command == "init":
        print(json.dumps({"ok": True, "db": args.db}, ensure_ascii=False))
    elif args.command == "backfill":
        backfill(con, args.chat_id, max_pages=args.max_pages)
    elif args.command == "incremental":
        incremental(con, args.chat_id)
    elif args.command == "rescan":
        rescan(con, args.chat_id, days=args.days)
    elif args.command == "watch":
        watch(con, args.chat_id, interval=args.interval, rescan_hours=args.rescan_hours)
    elif args.command == "stats":
        stats(con, args.db, as_json=args.as_json)
    elif args.command == "messages":
        messages_json(con, args.query, limit=args.limit or 30, offset=args.offset,
                      chat_id=args.chat_id)
    elif args.command == "chats":
        chats_json(con, as_json=True)
    elif args.command == "whoami":
        whoami(con)
    elif args.command == "doctor":
        doctor(con, as_json=not args.verbose, lang=args.lang)
    elif args.command == "chat-add":
        interval = args.chat_interval if args.chat_interval and args.chat_interval > 0 else None
        chat_add(con, args.chat or args.chat_id or "", name=args.name, interval_sec=interval)
    elif args.command == "chat-set":
        interval = args.chat_interval
        chat_set(
            con,
            args.chat or args.chat_id or "",
            interval_sec=interval if interval and interval > 0 else None,
            clear_interval=(interval == 0),
        )
    elif args.command == "due":
        run_due(con, default_interval=args.default_interval)
    elif args.command == "chat-remove":
        chat_remove(con, args.chat or args.chat_id or "")
    elif args.command == "search":
        search(con, args.keyword or args.query, limit=args.limit or 20)
    elif args.command == "resolve-senders":
        resolve_senders(con, limit=args.limit or 2000)
    elif args.command == "senders":
        list_senders(con, limit=args.limit or 2000, out=args.out, as_csv=args.as_csv)
    elif args.command == "download-image":
        if not (args.message_id and args.image_key and args.out):
            print("download-image 需要 --message-id --image-key --out", file=sys.stderr)
            sys.exit(2)
        download_image(args.message_id, args.image_key, args.out)


if __name__ == "__main__":
    main()
