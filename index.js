/**
 * feishu-sync — DeepSeek Harness bundle.
 *
 * Host half: runs an incremental sync of the Feishu group into local SQLite on a
 * timer, and answers the browser panel through three exact web-server routes.
 * All storage work stays in sync.py; this file is scheduling and HTTP plumbing.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const name = "feishu-sync";

/** This bundle ships its own Python sync core; nothing points outside the package. */
const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url));
const DATA_HOME = join(homedir(), ".feishu-sync");

const DEFAULT_INTEGRATION = {
  scriptPath: join(PACKAGE_DIR, "python", "feishu_sync.py"),
  dbPath: join(DATA_HOME, "feishu_sync.db"),
  mediaDir: join(DATA_HOME, "media"),
  pythonPath: "python3",
  larkCliPath: "",
  // Empty means "discover from lark-cli auth status" (whoami).
  selfOpenId: "",
  intervalSec: 300,
  autoSync: true,
};

const STATUS_TTL_MS = 5_000;
const COMMAND_TIMEOUT_MS = 180_000;

/**
 * Run one executable with the given args and collect its output.
 * @param {string} program
 * @param {string[]} args
 * @param {number} [timeoutMs]
 * @returns {Promise<{code: number, stdout: string, stderr: string}>}
 */
function runProgram(program, args, timeoutMs = COMMAND_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(program, args, {
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({ code: -1, stdout: "", stderr: String(error) });
      return;
    }
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(error) });
    });
  });
}

/**
 * Run sync.py with the given argv and collect its output.
 * @param {string} scriptPath
 * @param {string[]} argv
 * @param {number} [timeoutMs]
 * @returns {Promise<{code: number, stdout: string, stderr: string}>}
 */
function runPython(scriptPath, argv, timeoutMs = COMMAND_TIMEOUT_MS, pythonPath = "python3") {
  return runProgram(pythonPath, [scriptPath, ...argv], timeoutMs);
}

/**
 * The CLI prints one JSON value (object or array); tolerate warning lines before
 * it by trying each leading "{" / "[" until one parses to the end.
 * @param {string} text
 */
function parseJson(text) {
  const source = String(text || "");
  const starts = [];
  for (let i = 0; i < source.length && starts.length < 8; i += 1) {
    const ch = source[i];
    if (ch === "{" || ch === "[") starts.push(i);
  }
  for (const start of starts) {
    try {
      return JSON.parse(source.slice(start));
    } catch {
      // try the next candidate bracket
    }
  }
  throw new Error(`no JSON in output: ${source.slice(0, 200)}`);
}

/** @param {string} dateText */
function timeText(dateText) {
  const date = new Date(dateText);
  return Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleString("zh-CN", { hour12: false });
}

export function apply(ctx, config) {
  const cfg = { ...DEFAULT_INTEGRATION, ...(config ?? {}) };
  const intervalMs = Math.max(60, Number(cfg.intervalSec) || 300) * 1000;

  const state = {
    running: false,
    lastRunAt: 0,
    lastOk: /** @type {boolean | null} */ (null),
    lastError: "",
    lastOutput: "",
    rounds: 0,
  };

  /** @type {{ at: number, value: any }} */
  const statusCache = { at: 0, value: null };

  const baseArgv = ["--db", cfg.dbPath];
  if (cfg.larkCliPath) baseArgv.push("--lark-cli", cfg.larkCliPath);
  const invoke = (argv) =>
    runPython(cfg.scriptPath, [...argv, ...baseArgv], COMMAND_TIMEOUT_MS, cfg.pythonPath);
  const invokeLark = (args, timeoutMs = 45_000) =>
    runProgram(cfg.larkCliPath || "lark-cli", args, timeoutMs);

  /** Cache the signed-in user's open_id so own messages render on the right. */
  const selfId = { value: cfg.selfOpenId || "", at: 0 };
  const resolveSelfId = async () => {
    if (selfId.value !== "" && Date.now() - selfId.at < 10 * 60_000) return selfId.value;
    try {
      const result = await invoke(["whoami"]);
      if (result.code === 0) {
        const payload = parseJson(result.stdout);
        if (payload && payload.self_open_id) {
          selfId.value = payload.self_open_id;
          selfId.at = Date.now();
        }
      }
    } catch {
      // Keep the configured or previously discovered value.
    }
    return selfId.value;
  };

  const runIncremental = async (chatId) => {
    if (state.running) return { skipped: true, running: true };
    state.running = true;
    try {
      const argv = ["incremental"];
      if (typeof chatId === "string" && chatId !== "") argv.push("--chat-id", chatId);
      const result = await invoke(argv);
      state.lastRunAt = Date.now();
      state.lastOk = result.code === 0;
      state.lastError = result.code === 0 ? "" : (result.stderr || result.stdout).slice(-800);
      state.lastOutput = (result.stdout || "").trim().slice(-400);
      state.rounds += 1;
      // The status route caches for a few seconds; a manual run must be visible.
      statusCache.at = 0;
      statusCache.value = null;
      return {
        skipped: false,
        ok: result.code === 0,
        code: result.code,
        output: state.lastOutput,
      };
    } finally {
      state.running = false;
    }
  };

  /** Sync only the groups whose own interval has elapsed. */
  const runDue = async () => {
    if (state.running) return { skipped: true, running: true };
    state.running = true;
    try {
      const result = await invoke(["due", "--default-interval", String(cfg.intervalSec)]);
      if (result.code !== 0) {
        state.lastError = (result.stderr || result.stdout).slice(-800);
        return { skipped: false, ok: false, code: result.code };
      }
      const payload = parseJson(result.stdout);
      if (payload && payload.due > 0) {
        state.lastRunAt = Date.now();
        state.lastOk = payload.ok !== false;
        state.lastOutput = `${payload.due} 个群 · ${payload.synced_messages} 条`;
        state.rounds += 1;
        statusCache.at = 0;
        statusCache.value = null;
      }
      return { skipped: false, ok: true, due: payload.due, synced: payload.synced_messages };
    } finally {
      state.running = false;
    }
  };

  const runRescan = async () => {
    try {
      await invoke(["rescan", "--days", "2"]);
      // Names come from a persistent open_id → name table; only senders not seen
      // before reach the contact API, and a covered table returns in ~0.2s.
      await invoke(["resolve-senders", "--limit", "200"]);
    } catch (error) {
      ctx.logger?.warn?.(`[feishu-sync] rescan failed: ${String(error)}`);
    }
  };

  if (cfg.autoSync !== false) {
    ctx.effect(() => {
      // A short tick lets each group follow its own interval; the expensive part
      // (pulling pages) only runs for groups that are actually due.
      const TICK_MS = 30_000;
      let lastRescan = 0;
      const tick = () => {
        runDue()
          .then(() => {
            if (Date.now() - lastRescan > 3600_000) {
              lastRescan = Date.now();
              return runRescan();
            }
            return undefined;
          })
          .catch((error) => ctx.logger?.warn?.(`[feishu-sync] sync cycle failed: ${String(error)}`));
      };
      const timer = setInterval(tick, TICK_MS);
      const kick = setTimeout(tick, 5_000);
      return () => {
        clearInterval(timer);
        clearTimeout(kick);
      };
    });
  }

  ctx.inject(["webServer"], (scope) => {
    const webServer = scope.webServer;

    /** @param {unknown} value @param {number} [status] */
    const jsonResponse = (value, status = 200) =>
      new Response(JSON.stringify(value), {
        status,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });

    const failure = (error, status = 500) =>
      jsonResponse({ error: error instanceof Error ? error.message : String(error) }, status);

    const readStatus = async () => {
      if (statusCache.value !== null && Date.now() - statusCache.at < STATUS_TTL_MS) {
        return statusCache.value;
      }
      const [statsResult, chatsResult] = await Promise.all([
        invoke(["stats", "--json"]),
        invoke(["chats"]),
      ]);
      if (statsResult.code !== 0) {
        throw new Error((statsResult.stderr || statsResult.stdout).slice(-500) || `exit ${statsResult.code}`);
      }
      const data = parseJson(statsResult.stdout);
      data.chats = chatsResult.code === 0 ? parseJson(chatsResult.stdout) : [];
      const value = {
        ...data,
        self_open_id: await resolveSelfId(),
        sync: {
          running: state.running,
          lastRunAt: state.lastRunAt,
          lastRunText: state.lastRunAt === 0 ? "" : timeText(state.lastRunAt),
          lastOk: state.lastOk,
          lastError: state.lastError,
          lastOutput: state.lastOutput,
          rounds: state.rounds,
          intervalSec: Math.round(intervalMs / 1000),
        },
      };
      statusCache.at = Date.now();
      statusCache.value = value;
      return value;
    };

    const readMessages = async (request) => {
      const url = new URL(request.url, "http://localhost");
      const query = url.searchParams.get("query") ?? "";
      const chatId = url.searchParams.get("chat_id") ?? "";
      const limit = String(
        Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "30", 10) || 30)),
      );
      const offset = String(Math.max(0, Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0));
      const argv = ["messages", "--query", query, "--limit", limit, "--offset", offset];
      if (chatId !== "") argv.push("--chat-id", chatId);
      const result = await invoke(argv);
      if (result.code !== 0) {
        throw new Error((result.stderr || result.stdout).slice(-500) || `exit ${result.code}`);
      }
      return parseJson(result.stdout);
    };

    ctx.effect(() =>
      webServer.register({
        kind: "exact",
        path: "/api/feishu-sync/status",
        resource: async () => {
          try {
            return jsonResponse(await readStatus());
          } catch (error) {
            return failure(error);
          }
        },
      }),
    );

    ctx.effect(() =>
      webServer.register({
        kind: "exact",
        path: "/api/feishu-sync/doctor",
        resource: async (request) => {
          try {
            let lang = "zh";
            try {
              const asked = new URL(request.url, "http://localhost").searchParams.get("lang");
              if (asked === "en" || asked === "zh") lang = asked;
            } catch {
              lang = "zh";
            }
            const result = await invoke(["doctor", "--lang", lang]);
            if (result.code !== 0) {
              return failure(
                new Error((result.stderr || result.stdout).slice(-500) || `doctor exit ${result.code}`),
              );
            }
            const payload = parseJson(result.stdout);
            return jsonResponse(payload);
          } catch (error) {
            return failure(error);
          }
        },
      }),
    );

    ctx.effect(() =>
      webServer.register({
        kind: "exact",
        path: "/api/feishu-sync/chats",
        handler: async (request, response) => {
          const send = (status, value) => {
            response.writeHead(status, {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
            });
            response.end(JSON.stringify(value));
          };
          try {
            const url = new URL(request.url, "http://localhost");
            if (request.method === "GET") {
              const result = await invoke(["chats"]);
              if (result.code !== 0) throw new Error((result.stderr || result.stdout).slice(-300));
              send(200, parseJson(result.stdout));
              return;
            }
            if (request.method !== "POST" && request.method !== "DELETE" && request.method !== "PATCH") {
              response.writeHead(405, { allow: "GET, POST, PATCH, DELETE" });
              response.end();
              return;
            }
            const origin = typeof request.headers.origin === "string" ? request.headers.origin : "";
            if (origin !== "") {
              let host = "";
              try {
                host = new URL(origin).host;
              } catch {
                host = "";
              }
              if (host !== request.headers.host) {
                send(403, { error: "cross-origin request rejected" });
                return;
              }
            }
            const target = url.searchParams.get("chat_id") ?? "";
            const interval = url.searchParams.get("interval");
            let result;
            if (request.method === "DELETE") {
              result = await invoke(["chat-remove", "--chat", target]);
            } else if (request.method === "PATCH") {
              const argv = ["chat-set", "--chat", target];
              if (interval !== null) argv.push("--chat-interval", interval);
              result = await invoke(argv);
            } else {
              const argv = ["chat-add", "--chat", target];
              if (interval !== null) argv.push("--chat-interval", interval);
              result = await invoke(argv);
            }
            const payload =
              result.code === 0
                ? parseJson(result.stdout)
                : { ok: false, error: (result.stderr || result.stdout).slice(-300) };
            if (request.method === "POST" && payload.ok !== false && payload.chat) {
              // First sync of a new group: pull its history in the background so
              // the panel can open immediately while pages stream in.
              const added = payload.chat.chat_id;
              runPython(
                cfg.scriptPath,
                ["backfill", "--chat-id", added, ...baseArgv],
                COMMAND_TIMEOUT_MS,
                cfg.pythonPath,
              )
                .then((res) => {
                  if (res.code !== 0) {
                    ctx.logger?.warn?.(`[feishu-sync] backfill ${added} failed: ${(res.stderr || "").slice(-300)}`);
                  }
                })
                .catch(() => {});
              payload.backfilling = true;
            }
            send(payload.ok === false ? 400 : 200, payload);
          } catch (error) {
            send(500, { error: error instanceof Error ? error.message : String(error) });
          }
        },
      }),
    );

    // The group links Feishu shows today are invite links (`link_token=...`)
    // with no oc_ chat id in them, so they cannot seed a sync. The lark-cli
    // bot token can list the groups the bot was added to; that gives the page
    // a real chat_id without asking the user to grant extra user scopes.
    ctx.effect(() =>
      webServer.register({
        kind: "exact",
        path: "/api/feishu-sync/bot-chats",
        resource: async () => {
          try {
            const listed = await invokeLark(
              ["im", "+chat-list", "--as", "bot", "--page-all", "--format", "json"],
              45_000,
            );
            const raw = (listed.stdout || listed.stderr || "").trim();
            let payload = null;
            try {
              payload = parseJson(raw);
            } catch {
              payload = null;
            }
            if (payload === null) {
              return jsonResponse({
                ok: false,
                error: raw.slice(-400) || `lark-cli exit ${listed.code}`,
              });
            }
            if (payload.ok === false) {
              const detail = payload.error;
              const message =
                detail && typeof detail === "object"
                  ? detail.message || detail.subtype || JSON.stringify(detail)
                  : String(detail || "lark-cli could not list the bot's groups");
              return jsonResponse({ ok: false, error: message });
            }
            const rows =
              payload.data && Array.isArray(payload.data.chats) ? payload.data.chats : [];
            const chats = rows
              .filter((item) => item && typeof item.chat_id === "string")
              .map((item) => ({
                chat_id: item.chat_id,
                name: item.name || "",
                chat_mode: item.chat_mode || "",
              }));
            let botName = "";
            try {
              const info = await invokeLark(
                ["api", "GET", "/open-apis/bot/v3/info", "--as", "bot"],
                15_000,
              );
              if (info.code === 0) {
                const parsed = parseJson(info.stdout);
                botName = (parsed && parsed.data && parsed.data.app_name) || "";
              }
            } catch {
              // The name only decorates the instructions; the list works without it.
            }
            return jsonResponse({ ok: true, bot: { name: botName }, chats });
          } catch (error) {
            return failure(error);
          }
        },
      }),
    );

    ctx.effect(() =>
      webServer.register({
        kind: "exact",
        path: "/api/feishu-sync/messages",
        resource: async (request) => {
          try {
            return jsonResponse(await readMessages(request));
          } catch (error) {
            return failure(error);
          }
        },
      }),
    );

    const MESSAGE_ID_RE = /^om_[A-Za-z0-9_-]+$/;
    const IMAGE_KEY_RE = /^img_[A-Za-z0-9_-]+$/;

    // The media files have no extension (the key is the file name), so sniff the
    // signature instead of trusting a suffix.
    const contentTypeOf = (bytes) => {
      if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
      if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
      if (bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x49) return "image/webp";
      if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49) return "image/gif";
      return "image/jpeg";
    };

    ctx.effect(() =>
      webServer.register({
        kind: "exact",
        path: "/api/feishu-sync/image",
        handler: async (request, response) => {
          try {
            if (request.method !== "GET" && request.method !== "HEAD") {
              response.writeHead(405, { allow: "GET" });
              response.end();
              return;
            }
            const url = new URL(request.url, "http://localhost");
            const messageId = url.searchParams.get("message_id") ?? "";
            const imageKey = url.searchParams.get("image_key") ?? "";
            const chatId = url.searchParams.get("chat_id") ?? "";
            if (!MESSAGE_ID_RE.test(messageId) || !IMAGE_KEY_RE.test(imageKey)) {
              response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
              response.end("invalid image reference");
              return;
            }
            // The key becomes a file name, so the regex above is the only gate.
            const bucket = /^oc_[A-Za-z0-9]+$/.test(chatId) ? chatId : "_shared";
            const file = join(cfg.mediaDir, bucket, messageId, imageKey);
            if (!existsSync(file)) {
              const result = await runPython(
                cfg.scriptPath,
                [
                  "download-image",
                  "--message-id", messageId,
                  "--image-key", imageKey,
                  "--out", file,
                  ...baseArgv,
                ],
                COMMAND_TIMEOUT_MS,
                cfg.pythonPath,
              );
              if (result.code !== 0 || !existsSync(file)) {
                response.writeHead(502, { "content-type": "application/json; charset=utf-8" });
                response.end(
                  JSON.stringify({
                    error: "image download failed",
                    code: result.code,
                    stderr: (result.stderr || "").slice(-400),
                    stdout: (result.stdout || "").slice(-400),
                  }),
                );
                return;
              }
            }
            const bytes = await readFile(file);
            response.writeHead(200, {
              "content-type": contentTypeOf(bytes),
              "content-length": String(bytes.length),
              "cache-control": "public, max-age=86400",
            });
            response.end(bytes);
          } catch {
            response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
            response.end("image proxy error");
          }
        },
      }),
    );

    ctx.effect(() =>
      webServer.register({
        kind: "exact",
        path: "/api/feishu-sync/sync",
        handler: (request, response) => {
          const send = (status, value) => {
            response.writeHead(status, {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
            });
            response.end(JSON.stringify(value));
          };
          if (request.method !== "POST") {
            response.writeHead(405, { allow: "POST" });
            response.end();
            return;
          }
          // Same-origin only: a cross-origin page must not be able to trigger runs.
          const origin = typeof request.headers.origin === "string" ? request.headers.origin : "";
          if (origin !== "") {
            let host = "";
            try {
              host = new URL(origin).host;
            } catch {
              host = "";
            }
            if (host !== request.headers.host) {
              send(403, { error: "cross-origin request rejected" });
              return;
            }
          }
          let chatId = "";
          try {
            chatId = new URL(request.url, "http://localhost").searchParams.get("chat_id") ?? "";
          } catch {
            chatId = "";
          }
          runIncremental(chatId)
            .then((value) => send(200, value))
            .catch((error) => send(500, { error: error instanceof Error ? error.message : String(error) }));
        },
      }),
    );
  });
}
