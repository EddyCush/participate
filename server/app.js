import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { signLiveKitToken } from "./livekit.js";
import {
  PERMISSIONS, ROLES, MIN_PASSWORD, SESSION_MS, normaliseSettings, hashPassword, verifyPassword,
  createSession, findSession, destroySessions, createLimiter, parseCookies,
} from "./auth.js";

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
  db.users ||= [];
  db.sessions ||= [];
  db.settings ||= {};
  const streams = new Map(); // webinarId -> Set<res>
  const loginIpLimit = createLimiter(40, 15 * 60 * 1000);
  const loginEmailLimit = createLimiter(8, 15 * 60 * 1000);
  const setupLimit = createLimiter(10, 15 * 60 * 1000);

  // ---------- permissions ----------
  const settings = () => normaliseSettings(db.settings);
  const permsOf = (user) => new Set(settings().rolePermissions[user ? user.role : "attendee"]);
  const has = (user, p) => permsOf(user).has(p);
  const need = (user, p) => {
    if (!user) throw new HttpError(401, "Please sign in");
    if (!has(user, p)) throw new HttpError(403, "You don't have permission to do that");
  };
  const canManage = (user, w) => !!user && (has(user, "webinars.manage_all") || (has(user, "webinars.manage_own") && w.ownerId === user.id));
  const canModerate = (user, w) => !!user && (has(user, "chat.moderate") || canManage(user, w));
  const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, disabled: !!u.disabled, createdAt: u.createdAt });
  const activeAdmins = () => db.users.filter((u) => u.role === "admin" && !u.disabled);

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

  /** Who is calling a room endpoint: staff (can manage/moderate), or a registered attendee (account or guest token). */
  const identify = (req, url, w) => {
    const user = req.user;
    const isHost = canManage(user, w);
    const isMod = !isHost && canModerate(user, w);
    if (isHost || isMod) {
      return { name: user.name, isHost, isMod, token: `u:${user.id}`, perms: permsOf(user), canBroadcast: isHost && has(user, "stream.broadcast") };
    }
    const token = req.headers["x-attendee-token"] || url.searchParams.get("token");
    let reg = token && db.registrations.find((r) => r.token === token && r.webinarId === w.id);
    if (!reg && user) reg = db.registrations.find((r) => r.userId === user.id && r.webinarId === w.id);
    if (!reg) throw new HttpError(401, "Please register to join this webinar");
    return { name: reg.name, isHost: false, isMod: false, token: reg.token, perms: permsOf(user), canBroadcast: false };
  };

  const getWebinar = (id) => {
    const w = db.webinars.find((x) => x.id === id);
    if (!w) throw new HttpError(404, "Webinar not found");
    return w;
  };

  const embedUrl = (w) => (w.status === "live" && (w.streamMode || "embed") === "embed" ? w.streamUrl : "");

  // ---------- email ----------
  const when = (iso) => new Date(iso).toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: "UTC" }) + " UTC";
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

  const lastPost = new Map();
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

  // ---------- account helpers ----------
  const secureCookie = (req) => req.headers["x-forwarded-proto"] === "https" || publicUrl.startsWith("https://");
  const setSessionCookie = (req, res, token, maxAgeSeconds) =>
    res.setHeader("Set-Cookie", `sid=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secureCookie(req) ? "; Secure" : ""}`);
  const startSession = (req, res, user) => setSessionCookie(req, res, createSession(db, user.id), Math.floor(SESSION_MS / 1000));
  const clientIp = (req) => String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();

  const checkEmail = (v) => {
    const email = clip(v, 120).toLowerCase();
    if (!EMAIL.test(email)) throw new HttpError(400, "Please enter a valid email");
    return email;
  };
  const checkName = (v) => {
    const name = clip(v, 80);
    if (!name) throw new HttpError(400, "Please enter a name");
    return name;
  };
  const checkPassword = (v) => {
    const pw = String(v ?? "");
    if (pw.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
    if (pw.length > 200) throw new HttpError(400, "Password is too long");
    return pw;
  };
  const checkRole = (r) => {
    if (!ROLES.includes(r)) throw new HttpError(400, "Unknown role");
    return r;
  };
  const addUser = async ({ name, email, password, role }) => {
    if (db.users.some((u) => u.email === email)) throw new HttpError(409, "An account with that email already exists");
    const u = { id: randomUUID(), name, email, role, passHash: await hashPassword(password), disabled: false, createdAt: new Date().toISOString() };
    db.users.push(u);
    store.save();
    return u;
  };
  const leavesNoAdmin = (u, { role, disabled, remove }) =>
    u.role === "admin" && !u.disabled && activeAdmins().length === 1 && (remove || (role && role !== "admin") || disabled === true);

  // ---------- route handlers ----------
  async function handleApi(req, res, url) {
    const path = url.pathname.replace(/\/+$/, "");
    const m = req.method;
    let p;

    const cookieToken = parseCookies(req.headers.cookie).sid;
    const session = findSession(db, cookieToken);
    req.user = session?.user || null;
    // CSRF: cookie-authenticated writes must carry a header a cross-site form cannot send.
    if (m !== "GET" && req.user && req.headers["x-requested-with"] !== "webinar") throw new HttpError(403, "Missing request header");

    // ----- auth -----
    if (m === "GET" && path === "/api/auth/me") {
      const s = settings();
      return send(res, 200, {
        user: req.user ? publicUser(req.user) : null,
        permissions: [...permsOf(req.user)],
        needsSetup: db.users.length === 0,
        settings: { allowSignup: s.allowSignup, allowGuestRegistration: s.allowGuestRegistration },
        config: { livekit: !!livekit, email: !!mailer },
      });
    }

    if (m === "POST" && path === "/api/auth/setup") {
      if (db.users.length) throw new HttpError(409, "Setup is already complete");
      if (!setupLimit.check(clientIp(req))) throw new HttpError(429, "Too many attempts. Try again later.");
      const b = await readBody(req);
      if (!safeEqual(b.setupToken ?? "", adminToken)) {
        setupLimit.fail(clientIp(req));
        throw new HttpError(401, "That setup token is not correct");
      }
      const u = await addUser({ name: checkName(b.name), email: checkEmail(b.email), password: checkPassword(b.password), role: "admin" });
      startSession(req, res, u);
      return send(res, 201, { user: publicUser(u) });
    }

    if (m === "POST" && path === "/api/auth/recover") {
      // Lets whoever controls the server's ADMIN_TOKEN regain an admin account.
      if (!setupLimit.check(clientIp(req))) throw new HttpError(429, "Too many attempts. Try again later.");
      const b = await readBody(req);
      if (!safeEqual(b.setupToken ?? "", adminToken)) {
        setupLimit.fail(clientIp(req));
        throw new HttpError(401, "That token is not correct");
      }
      const u = db.users.find((x) => x.email === clip(b.email, 120).toLowerCase() && x.role === "admin");
      if (!u) throw new HttpError(404, "No admin account with that email");
      u.passHash = await hashPassword(checkPassword(b.password));
      u.disabled = false;
      destroySessions(db, { userId: u.id });
      store.save();
      startSession(req, res, u);
      return send(res, 200, { user: publicUser(u) });
    }

    if (m === "POST" && path === "/api/auth/signup") {
      if (!settings().allowSignup) throw new HttpError(403, "Sign-ups are turned off");
      const b = await readBody(req);
      const u = await addUser({ name: checkName(b.name), email: checkEmail(b.email), password: checkPassword(b.password), role: "attendee" });
      startSession(req, res, u);
      return send(res, 201, { user: publicUser(u) });
    }

    if (m === "POST" && path === "/api/auth/login") {
      const b = await readBody(req);
      const email = clip(b.email, 120).toLowerCase();
      const ipKey = clientIp(req);
      if (!loginIpLimit.check(ipKey) || !loginEmailLimit.check(email)) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
      const u = db.users.find((x) => x.email === email);
      const ok = await verifyPassword(String(b.password ?? "").slice(0, 200), u?.passHash);
      if (!ok || u.disabled) {
        loginIpLimit.fail(ipKey);
        loginEmailLimit.fail(email);
        throw new HttpError(401, u?.disabled && ok ? "This account has been disabled" : "Incorrect email or password");
      }
      loginEmailLimit.reset(email);
      startSession(req, res, u);
      return send(res, 200, { user: publicUser(u) });
    }

    if (m === "POST" && path === "/api/auth/logout") {
      destroySessions(db, { token: cookieToken });
      store.save();
      setSessionCookie(req, res, "", 0);
      return send(res, 200, { ok: true });
    }

    if (m === "PATCH" && path === "/api/auth/account") {
      if (!req.user) throw new HttpError(401, "Please sign in");
      const b = await readBody(req);
      if (b.name !== undefined) req.user.name = checkName(b.name);
      if (b.newPassword !== undefined) {
        if (!(await verifyPassword(String(b.currentPassword ?? ""), req.user.passHash))) throw new HttpError(403, "Your current password is not correct");
        req.user.passHash = await hashPassword(checkPassword(b.newPassword));
        destroySessions(db, { userId: req.user.id, except: session.h });
      }
      store.save();
      return send(res, 200, { user: publicUser(req.user) });
    }

    // ----- user management -----
    if (path === "/api/users" || path.startsWith("/api/users/") || path === "/api/settings") {
      need(req.user, "users.manage");

      if (m === "GET" && path === "/api/users") return send(res, 200, db.users.map(publicUser));

      if (m === "POST" && path === "/api/users") {
        const b = await readBody(req);
        const u = await addUser({ name: checkName(b.name), email: checkEmail(b.email), password: checkPassword(b.password), role: checkRole(b.role || "attendee") });
        return send(res, 201, publicUser(u));
      }

      if ((p = path.match(/^\/api\/users\/([\w-]+)$/))) {
        const u = db.users.find((x) => x.id === p[1]);
        if (!u) throw new HttpError(404, "User not found");
        if (m === "PATCH") {
          const b = await readBody(req);
          const change = { role: b.role !== undefined ? checkRole(b.role) : undefined, disabled: b.disabled };
          if (u.id === req.user.id && (change.disabled === true || (change.role && change.role !== u.role && u.role === "admin"))) {
            throw new HttpError(400, "You can't remove your own admin access or disable yourself");
          }
          if (leavesNoAdmin(u, change)) throw new HttpError(400, "There must be at least one active admin");
          if (b.name !== undefined) u.name = checkName(b.name);
          if (change.role) u.role = change.role;
          if (change.disabled !== undefined) u.disabled = !!change.disabled;
          if (b.password !== undefined) u.passHash = await hashPassword(checkPassword(b.password));
          if (u.disabled || b.password !== undefined || change.role) destroySessions(db, { userId: u.id });
          store.save();
          return send(res, 200, publicUser(u));
        }
        if (m === "DELETE") {
          if (u.id === req.user.id) throw new HttpError(400, "You can't delete your own account");
          if (leavesNoAdmin(u, { remove: true })) throw new HttpError(400, "There must be at least one active admin");
          db.users.splice(db.users.indexOf(u), 1);
          destroySessions(db, { userId: u.id });
          for (const w of db.webinars) if (w.ownerId === u.id) w.ownerId = req.user.id;
          store.save();
          return send(res, 200, { ok: true });
        }
      }

      if (path === "/api/settings") {
        if (m === "GET") return send(res, 200, { ...settings(), catalog: PERMISSIONS, roles: ROLES });
        if (m === "PUT") {
          const b = await readBody(req);
          db.settings = normaliseSettings({ ...settings(), ...b });
          store.save();
          return send(res, 200, { ...settings(), catalog: PERMISSIONS, roles: ROLES });
        }
      }
    }

    // ----- public + attendee endpoints -----
    if (m === "GET" && path === "/api/config") {
      return send(res, 200, { livekit: !!livekit, email: !!mailer });
    }

    if (m === "GET" && path === "/api/webinars") {
      const list = db.webinars.map(publicWebinar).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
      return send(res, 200, list);
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)$/)) && m === "GET") {
      return send(res, 200, publicWebinar(getWebinar(p[1])));
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/register$/)) && m === "POST") {
      const w = getWebinar(p[1]);
      if (w.status === "ended") throw new HttpError(400, "This webinar has ended");
      const b = await readBody(req);
      let name, email;
      if (req.user) {
        ({ name, email } = req.user);
      } else {
        if (!settings().allowGuestRegistration) throw new HttpError(403, "Please sign in or create an account to register");
        name = checkName(b.name);
        email = checkEmail(b.email);
      }
      let reg = db.registrations.find((r) => r.webinarId === w.id && r.email === email);
      if (!reg) {
        reg = { id: randomUUID(), webinarId: w.id, name, email, token: randomBytes(18).toString("hex"), at: new Date().toISOString() };
        db.registrations.push(reg);
        store.save();
        sendConfirmation(w, reg);
      }
      if (req.user && !reg.userId) {
        reg.userId = req.user.id;
        store.save();
      }
      return send(res, 200, { token: reg.token, name: reg.name });
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/room$/)) && m === "GET") {
      const w = getWebinar(p[1]);
      const who = identify(req, url, w);
      return send(res, 200, {
        webinar: { ...publicWebinar(w), streamUrl: embedUrl(w) },
        me: { name: who.name, isHost: who.isHost, canModerate: who.isHost || who.isMod, canBroadcast: who.canBroadcast, permissions: [...who.perms] },
        messages: db.messages.filter((x) => x.webinarId === w.id).slice(-200),
        questions: db.questions.filter((x) => x.webinarId === w.id),
      });
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/livekit-token$/)) && m === "POST") {
      if (!livekit) throw new HttpError(501, "Browser streaming is not configured on this server");
      const w = getWebinar(p[1]);
      const who = identify(req, url, w);
      if ((w.streamMode || "embed") !== "livekit") throw new HttpError(400, "This webinar doesn't use browser streaming");
      if (w.status === "ended" || (w.status !== "live" && !who.isHost)) throw new HttpError(400, "The webinar isn't live");
      const identity = who.canBroadcast ? "host" : `a-${who.token.replace(/[^\w]/g, "").slice(0, 12)}`;
      const token = signLiveKitToken({ apiKey: livekit.apiKey, apiSecret: livekit.apiSecret, room: w.id, identity, name: who.name, canPublish: who.canBroadcast });
      return send(res, 200, { url: livekit.url, token, canPublish: who.canBroadcast });
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/events$/)) && m === "GET") {
      const w = getWebinar(p[1]);
      identify(req, url, w);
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
      const who = identify(req, url, w);
      if (!who.perms.has("chat.post")) throw new HttpError(403, "You don't have permission to chat");
      if (w.status !== "live") throw new HttpError(400, "Chat is open while the webinar is live");
      throttle("m:" + who.token);
      const text = clip((await readBody(req)).text, 500);
      if (!text) throw new HttpError(400, "Empty message");
      const msg = { id: randomUUID(), webinarId: w.id, name: who.name, isHost: who.isHost, isMod: who.isMod, text, at: new Date().toISOString() };
      db.messages.push(msg);
      store.save();
      broadcast(w.id, "message", msg);
      return send(res, 201, msg);
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/questions$/)) && m === "POST") {
      const w = getWebinar(p[1]);
      const who = identify(req, url, w);
      if (!who.perms.has("questions.ask")) throw new HttpError(403, "You don't have permission to ask questions");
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
      const who = identify(req, url, w);
      if (!who.perms.has("questions.vote")) throw new HttpError(403, "You don't have permission to vote");
      const q = db.questions.find((x) => x.id === p[2] && x.webinarId === w.id);
      if (!q) throw new HttpError(404, "Question not found");
      const i = q.votes.indexOf(who.token);
      if (i === -1) q.votes.push(who.token);
      else q.votes.splice(i, 1);
      store.save();
      broadcast(w.id, "question", q);
      return send(res, 200, q);
    }

    // ----- host / moderator endpoints (permission checked per webinar) -----
    if (path.startsWith("/api/admin")) {
      if (!req.user) throw new HttpError(401, "Please sign in");

      if (m === "GET" && path === "/api/admin/webinars") {
        const list = db.webinars.filter((w) => canManage(req.user, w));
        return send(res, 200, list.map((w) => ({ ...publicWebinar(w), streamUrl: w.streamUrl, ownerId: w.ownerId })).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)));
      }

      if (m === "POST" && path === "/api/admin/webinars") {
        need(req.user, "webinars.create");
        const b = await readBody(req);
        const title = clip(b.title, 120);
        if (!title) throw new HttpError(400, "Title is required");
        const startsAt = new Date(b.startsAt);
        if (isNaN(startsAt)) throw new HttpError(400, "A valid start date/time is required");
        const mode = validMode(b.streamMode);
        if (mode === "livekit") need(req.user, "stream.broadcast");
        const w = {
          id: randomUUID().slice(0, 8),
          ownerId: req.user.id,
          title,
          description: clip(b.description, 2000),
          host: clip(b.host, 80) || req.user.name,
          startsAt: startsAt.toISOString(),
          streamUrl: validStreamUrl(clip(b.streamUrl, 500)),
          streamMode: mode,
          status: "scheduled",
        };
        db.webinars.push(w);
        store.save();
        return send(res, 201, w);
      }

      if ((p = path.match(/^\/api\/admin\/webinars\/([\w-]+)$/))) {
        const w = getWebinar(p[1]);
        if (!canManage(req.user, w)) throw new HttpError(403, "You can only manage your own webinars");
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
          if (b.streamMode !== undefined) {
            w.streamMode = validMode(b.streamMode);
            if (w.streamMode === "livekit") need(req.user, "stream.broadcast");
          }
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
          store.save();
          return send(res, 200, { ok: true });
        }
      }

      if ((p = path.match(/^\/api\/admin\/webinars\/([\w-]+)\/registrants(\.csv)?$/)) && m === "GET") {
        const w = getWebinar(p[1]);
        if (!canManage(req.user, w)) throw new HttpError(403, "You can only manage your own webinars");
        need(req.user, "registrants.view");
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
        const w = getWebinar(p[1]);
        if (!canModerate(req.user, w)) throw new HttpError(403, "You don't have permission to moderate this webinar");
        const q = db.questions.find((x) => x.id === p[2] && x.webinarId === w.id);
        if (!q) throw new HttpError(404, "Question not found");
        if (m === "PATCH") {
          q.answered = !!(await readBody(req)).answered;
          store.save();
          broadcast(w.id, "question", q);
          return send(res, 200, q);
        }
        if (m === "DELETE") {
          db.questions.splice(db.questions.indexOf(q), 1);
          store.save();
          broadcast(w.id, "question_removed", { id: q.id });
          return send(res, 200, { ok: true });
        }
      }

      if ((p = path.match(/^\/api\/admin\/webinars\/([\w-]+)\/messages\/([\w-]+)$/)) && m === "DELETE") {
        const w = getWebinar(p[1]);
        if (!canModerate(req.user, w)) throw new HttpError(403, "You don't have permission to moderate this webinar");
        const i = db.messages.findIndex((x) => x.id === p[2] && x.webinarId === w.id);
        if (i === -1) throw new HttpError(404, "Message not found");
        db.messages.splice(i, 1);
        store.save();
        broadcast(w.id, "message_removed", { id: p[2] });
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
    res.setHeader("X-Frame-Options", "DENY");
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
