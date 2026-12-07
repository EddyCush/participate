import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { signLiveKitToken } from "./livekit.js";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json",
  ".svg": "image/svg+xml",
};

const clip = (v, n) => String(v ?? "").trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createApp({ store, adminToken, staticDir, mailer = null, livekit = null, publicUrl = "" }) {
  const db = store.data;
  const streams = new Map(); // webinarId -> Set<res>

  const publicWebinar = (w) => ({
    id: w.id,
    title: w.title,
    description: w.description,
    host: w.host,
    startsAt: w.startsAt,
    status: w.status,
    streamMode: w.streamMode || "embed",
    registered: db.registrations.filter((r) => r.webinarId === w.id).length,
  });

  const isAdmin = (req) => {
    const h = req.headers.authorization || "";
    return h.startsWith("Bearer ") && safeEqual(h.slice(7), adminToken);
  };
  const requireAdmin = (req) => {
    if (!isAdmin(req)) throw new HttpError(401, "Admin token required");
  };

  /** Resolves who is calling a room endpoint: an admin or a registered attendee. */
  const identify = (req, url, webinarId) => {
    if (isAdmin(req)) return { name: "Host", isHost: true, token: "host" };
    const token = req.headers["x-attendee-token"] || url.searchParams.get("token");
    const reg = db.registrations.find((r) => r.token === token && r.webinarId === webinarId);
    if (!reg) throw new HttpError(401, "Please register to join this webinar");
    return { name: reg.name, isHost: false, token: reg.token };
  };

  const getWebinar = (id) => {
    const w = db.webinars.find((x) => x.id === id);
    if (!w) throw new HttpError(404, "Webinar not found");
    return w;
  };

  const embedUrl = (w) => (w.status === "live" && (w.streamMode || "embed") === "embed" ? w.streamUrl : "");

  const when = (iso) =>
    new Date(iso).toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: "UTC" }) + " UTC";
  const joinLink = (w, reg) => `${publicUrl.replace(/\/+$/, "")}/#/join/${w.id}/${reg.token}`;

  const sendMail = (msg) => {
    if (!mailer) return;
    mailer(msg).catch((e) => console.error("[email]", e.message));
  };

  const sendConfirmation = (w, reg) =>
    sendMail({
      to: reg.email,
      subject: `You're registered: ${w.title}`,
      text: `Hi ${reg.name},\n\nYou're registered for "${w.title}".\nWhen: ${when(w.startsAt)}\n\nYour personal join link (works on any device):\n${joinLink(w, reg)}\n\nPlease don't share this link: it is tied to your registration.`,
    });

  /** Emails a reminder to each registrant once, within the hour before a scheduled webinar starts. */
  function sendDueReminders(now = Date.now(), windowMs = 60 * 60 * 1000) {
    if (!mailer) return 0;
    let n = 0;
    for (const w of db.webinars) {
      const start = new Date(w.startsAt).getTime();
      if (w.status === "ended" || now >= start + windowMs || now < start - windowMs) continue;
      for (const reg of db.registrations) {
        if (reg.webinarId !== w.id || reg.reminded) continue;
        reg.reminded = true; // mark first so a slow provider never causes duplicates
        n++;
        sendMail({
          to: reg.email,
          subject: `Starting soon: ${w.title}`,
          text: `Hi ${reg.name},\n\n"${w.title}" starts at ${when(w.startsAt)}.\n\nJoin here:\n${joinLink(w, reg)}`,
        });
      }
    }
    if (n) store.save();
    return n;
  }

  const broadcast = (webinarId, event, payload) => {
    const set = streams.get(webinarId);
    if (!set) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of set) res.write(frame);
  };

  const lastPost = new Map(); // token -> timestamp, simple flood control
  const throttle = (token, ms = 1000) => {
    const now = Date.now();
    if (now - (lastPost.get(token) || 0) < ms) throw new HttpError(429, "Slow down a little");
    lastPost.set(token, now);
  };

  const validStreamUrl = (u) => {
    if (!u) return "";
    try {
      const p = new URL(u);
      if (p.protocol !== "https:") throw 0;
      return p.href;
    } catch {
      throw new HttpError(400, "Stream URL must be a valid https:// link (e.g. a YouTube or Vimeo embed URL)");
    }
  };

  const validMode = (m) => {
    const mode = m || "embed";
    if (!["embed", "livekit"].includes(mode)) throw new HttpError(400, "Invalid stream mode");
    if (mode === "livekit" && !livekit) throw new HttpError(400, "Browser streaming isn't configured on this server (set the LIVEKIT_* variables)");
    return mode;
  };

  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on("data", (c) => {
        size += c.length;
        if (size > 50_000) {
          reject(new HttpError(413, "Body too large"));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => {
        if (!chunks.length) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(new HttpError(400, "Invalid JSON"));
        }
      });
      req.on("error", reject);
    });

  const send = (res, status, body, headers = {}) => {
    const isStr = typeof body === "string";
    res.writeHead(status, {
      "Content-Type": isStr ? "text/plain; charset=utf-8" : "application/json",
      "Cache-Control": "no-store",
      ...headers,
    });
    res.end(isStr ? body : JSON.stringify(body));
  };

  // ---------- route handlers ----------
  async function handleApi(req, res, url) {
    const path = url.pathname.replace(/\/+$/, "");
    const m = req.method;
    let p;

    if (m === "GET" && path === "/api/webinars") {
      const list = db.webinars
        .map(publicWebinar)
        .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
      return send(res, 200, list);
    }

    if (m === "GET" && path === "/api/config") {
      return send(res, 200, { livekit: !!livekit, email: !!mailer });
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/livekit-token$/)) && m === "POST") {
      if (!livekit) throw new HttpError(501, "Browser streaming is not configured on this server");
      const w = getWebinar(p[1]);
      const who = identify(req, url, w.id);
      if ((w.streamMode || "embed") !== "livekit") throw new HttpError(400, "This webinar doesn't use browser streaming");
      if (w.status === "ended" || (w.status !== "live" && !who.isHost)) throw new HttpError(400, "The webinar isn't live");
      const identity = who.isHost ? "host" : `a-${who.token.slice(0, 12)}`;
      const token = signLiveKitToken({ apiKey: livekit.apiKey, apiSecret: livekit.apiSecret, room: w.id, identity, name: who.name, canPublish: who.isHost });
      return send(res, 200, { url: livekit.url, token, canPublish: who.isHost });
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)$/)) && m === "GET") {
      return send(res, 200, publicWebinar(getWebinar(p[1])));
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/register$/)) && m === "POST") {
      const w = getWebinar(p[1]);
      if (w.status === "ended") throw new HttpError(400, "This webinar has ended");
      const b = await readBody(req);
      const name = clip(b.name, 80);
      const email = clip(b.email, 120).toLowerCase();
      if (!name) throw new HttpError(400, "Please enter your name");
      if (!EMAIL.test(email)) throw new HttpError(400, "Please enter a valid email");
      let reg = db.registrations.find((r) => r.webinarId === w.id && r.email === email);
      if (!reg) {
        reg = { id: randomUUID(), webinarId: w.id, name, email, token: randomBytes(18).toString("hex"), at: new Date().toISOString() };
        db.registrations.push(reg);
        store.save();
        sendConfirmation(w, reg);
      }
      return send(res, 200, { token: reg.token, name: reg.name });
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/room$/)) && m === "GET") {
      const w = getWebinar(p[1]);
      const who = identify(req, url, w.id);
      return send(res, 200, {
        webinar: { ...publicWebinar(w), streamUrl: embedUrl(w) },
        me: { name: who.name, isHost: who.isHost },
        messages: db.messages.filter((x) => x.webinarId === w.id).slice(-200),
        questions: db.questions.filter((x) => x.webinarId === w.id),
      });
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/events$/)) && m === "GET") {
      const w = getWebinar(p[1]);
      identify(req, url, w.id);
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      });
      res.write("retry: 2000\n\n");
      if (!streams.has(w.id)) streams.set(w.id, new Set());
      streams.get(w.id).add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
      req.on("close", () => {
        clearInterval(ping);
        streams.get(w.id)?.delete(res);
      });
      return;
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/messages$/)) && m === "POST") {
      const w = getWebinar(p[1]);
      const who = identify(req, url, w.id);
      if (w.status !== "live") throw new HttpError(400, "Chat is open while the webinar is live");
      throttle("m:" + who.token);
      const text = clip((await readBody(req)).text, 500);
      if (!text) throw new HttpError(400, "Empty message");
      const msg = { id: randomUUID(), webinarId: w.id, name: who.name, isHost: who.isHost, text, at: new Date().toISOString() };
      db.messages.push(msg);
      store.save();
      broadcast(w.id, "message", msg);
      return send(res, 201, msg);
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/questions$/)) && m === "POST") {
      const w = getWebinar(p[1]);
      const who = identify(req, url, w.id);
      if (w.status === "ended") throw new HttpError(400, "Q&A is closed");
      throttle("q:" + who.token, 2000);
      const text = clip((await readBody(req)).text, 300);
      if (!text) throw new HttpError(400, "Empty question");
      const q = { id: randomUUID(), webinarId: w.id, name: who.name, text, votes: [], answered: false, at: new Date().toISOString() };
      db.questions.push(q);
      store.save();
      broadcast(w.id, "question", q);
      return send(res, 201, q);
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/questions\/([\w-]+)\/upvote$/)) && m === "POST") {
      const w = getWebinar(p[1]);
      const who = identify(req, url, w.id);
      const q = db.questions.find((x) => x.id === p[2] && x.webinarId === w.id);
      if (!q) throw new HttpError(404, "Question not found");
      const i = q.votes.indexOf(who.token);
      if (i === -1) q.votes.push(who.token);
      else q.votes.splice(i, 1);
      store.save();
      broadcast(w.id, "question", q);
      return send(res, 200, q);
    }

    // ---------- admin ----------
    if (path.startsWith("/api/admin")) {
      requireAdmin(req);

      if (m === "GET" && path === "/api/admin/check") return send(res, 200, { ok: true });

      if (m === "GET" && path === "/api/admin/webinars") {
        return send(
          res,
          200,
          db.webinars.map((w) => ({ ...publicWebinar(w), streamUrl: w.streamUrl }))
            .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)),
        );
      }

      if (m === "POST" && path === "/api/admin/webinars") {
        const b = await readBody(req);
        const title = clip(b.title, 120);
        if (!title) throw new HttpError(400, "Title is required");
        const startsAt = new Date(b.startsAt);
        if (isNaN(startsAt)) throw new HttpError(400, "A valid start date/time is required");
        const w = {
          id: randomUUID().slice(0, 8),
          title,
          description: clip(b.description, 2000),
          host: clip(b.host, 80),
          startsAt: startsAt.toISOString(),
          streamUrl: validStreamUrl(clip(b.streamUrl, 500)),
          streamMode: validMode(b.streamMode),
          status: "scheduled",
        };
        db.webinars.push(w);
        store.save();
        return send(res, 201, w);
      }

      if ((p = path.match(/^\/api\/admin\/webinars\/([\w-]+)$/))) {
        const w = getWebinar(p[1]);
        if (m === "PATCH") {
          const b = await readBody(req);
          if (b.title !== undefined) w.title = clip(b.title, 120) || w.title;
          if (b.description !== undefined) w.description = clip(b.description, 2000);
          if (b.host !== undefined) w.host = clip(b.host, 80);
          if (b.startsAt !== undefined) {
            const d = new Date(b.startsAt);
            if (isNaN(d)) throw new HttpError(400, "Invalid date");
            w.startsAt = d.toISOString();
          }
          if (b.streamUrl !== undefined) w.streamUrl = validStreamUrl(clip(b.streamUrl, 500));
          if (b.streamMode !== undefined) w.streamMode = validMode(b.streamMode);
          if (b.status !== undefined) {
            if (!["scheduled", "live", "ended"].includes(b.status)) throw new HttpError(400, "Invalid status");
            w.status = b.status;
          }
          store.save();
          broadcast(w.id, "status", { status: w.status, streamUrl: embedUrl(w) });
          return send(res, 200, w);
        }
        if (m === "DELETE") {
          db.webinars = db.webinars.filter((x) => x.id !== w.id);
          db.registrations = db.registrations.filter((x) => x.webinarId !== w.id);
          db.messages = db.messages.filter((x) => x.webinarId !== w.id);
          db.questions = db.questions.filter((x) => x.webinarId !== w.id);
          store.data = Object.assign(store.data, db);
          store.save();
          return send(res, 200, { ok: true });
        }
      }

      if ((p = path.match(/^\/api\/admin\/webinars\/([\w-]+)\/registrants(\.csv)?$/)) && m === "GET") {
        const w = getWebinar(p[1]);
        const rows = db.registrations.filter((r) => r.webinarId === w.id).map(({ name, email, at }) => ({ name, email, at }));
        if (!p[2]) return send(res, 200, rows);
        // Prefix cells starting with = + - @ to avoid spreadsheet formula injection.
        const cell = (v) => {
          let s = String(v);
          if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
          return `"${s.replace(/"/g, '""')}"`;
        };
        const csv = ["name,email,registered_at", ...rows.map((r) => [r.name, r.email, r.at].map(cell).join(","))].join("\n");
        return send(res, 200, csv, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="registrants-${w.id}.csv"` });
      }

      if ((p = path.match(/^\/api\/admin\/webinars\/([\w-]+)\/questions\/([\w-]+)$/))) {
        const q = db.questions.find((x) => x.id === p[2] && x.webinarId === p[1]);
        if (!q) throw new HttpError(404, "Question not found");
        if (m === "PATCH") {
          q.answered = !!(await readBody(req)).answered;
          store.save();
          broadcast(p[1], "question", q);
          return send(res, 200, q);
        }
        if (m === "DELETE") {
          db.questions.splice(db.questions.indexOf(q), 1);
          store.save();
          broadcast(p[1], "question_removed", { id: q.id });
          return send(res, 200, { ok: true });
        }
      }

      if ((p = path.match(/^\/api\/admin\/webinars\/([\w-]+)\/messages\/([\w-]+)$/)) && m === "DELETE") {
        const i = db.messages.findIndex((x) => x.id === p[2] && x.webinarId === p[1]);
        if (i === -1) throw new HttpError(404, "Message not found");
        db.messages.splice(i, 1);
        store.save();
        broadcast(p[1], "message_removed", { id: p[2] });
        return send(res, 200, { ok: true });
      }
    }

    throw new HttpError(404, "Not found");
  }

  async function handleStatic(req, res, url) {
    if (!staticDir) return send(res, 404, "Not found");
    let rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    if (rel === "/" || rel === "\\" || rel === ".") rel = "/index.html";
    const file = join(staticDir, rel);
    if (!file.startsWith(staticDir)) return send(res, 403, "Forbidden");
    try {
      const buf = await readFile(file);
      res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" });
      res.end(buf);
    } catch {
      // Unknown path: serve the app shell (client uses hash routing, so this is just a fallback).
      try {
        const buf = await readFile(join(staticDir, "index.html"));
        res.writeHead(200, { "Content-Type": MIME[".html"] });
        res.end(buf);
      } catch {
        send(res, 404, "Run `npm run build` first");
      }
    }
  }

  const server = createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
      else await handleStatic(req, res, url);
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: "Server error" });
    }
  });
  server.sendDueReminders = sendDueReminders;
  return server;
}
