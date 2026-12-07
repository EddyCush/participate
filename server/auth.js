import { scrypt, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

// ---------- permission catalogue ----------
export const PERMISSIONS = {
  "webinars.create": "Create webinars",
  "webinars.manage_own": "Edit, start and end webinars they created",
  "webinars.manage_all": "Edit, start and end any webinar",
  "registrants.view": "View and export registrants (webinars they can manage)",
  "stream.broadcast": "Broadcast from the browser (webinars they can manage)",
  "chat.moderate": "Moderate chat and Q&A in any webinar",
  "chat.post": "Post chat messages",
  "questions.ask": "Ask questions",
  "questions.vote": "Upvote questions",
  "events.manage": "Create, edit and delete events (groups of webinars)",
  "users.manage": "Manage users, roles and permission settings",
};
export const ROLES = ["admin", "host", "moderator", "attendee"]; // roles inside an organisation

// Layer 1: platform staff (system developers). Their permissions apply across every organisation.
export const PLATFORM_PERMISSIONS = {
  "platform.view_all": "See every organisation, user, webinar and registrant",
  "platform.manage_orgs": "Create and edit organisations, and act as admin inside any of them",
  "platform.manage_staff": "Manage platform staff accounts and platform permission settings",
};
export const PLATFORM_ROLES = ["platform_admin", "developer", "support"];
export const DEFAULT_PLATFORM_ROLE_PERMISSIONS = {
  platform_admin: Object.keys(PLATFORM_PERMISSIONS),
  developer: ["platform.view_all", "platform.manage_orgs"],
  support: ["platform.view_all"],
};
export const isPlatformRole = (r) => PLATFORM_ROLES.includes(r);

export function normalisePlatformSettings(input = {}) {
  const rp = {};
  for (const role of PLATFORM_ROLES) {
    const given = input.rolePermissions?.[role];
    const list = Array.isArray(given) ? given : DEFAULT_PLATFORM_ROLE_PERMISSIONS[role];
    rp[role] = role === "platform_admin" ? Object.keys(PLATFORM_PERMISSIONS) : [...new Set(list.filter((p) => p in PLATFORM_PERMISSIONS))];
  }
  return { rolePermissions: rp };
}
const ATTENDEE = ["chat.post", "questions.ask", "questions.vote"];
export const DEFAULT_ROLE_PERMISSIONS = {
  admin: Object.keys(PERMISSIONS),
  host: ["events.manage", "webinars.create", "webinars.manage_own", "registrants.view", "stream.broadcast", ...ATTENDEE],
  moderator: ["chat.moderate", ...ATTENDEE],
  attendee: [...ATTENDEE],
};
export const DEFAULT_SETTINGS = {
  allowSignup: true,
  allowGuestRegistration: true,
  rolePermissions: DEFAULT_ROLE_PERMISSIONS,
};

/** Fills gaps and strips unknown values. The admin role always keeps every permission (no lock-outs). */
export function normaliseSettings(input = {}) {
  const rp = {};
  for (const role of ROLES) {
    const given = input.rolePermissions?.[role];
    const list = Array.isArray(given) ? given : DEFAULT_ROLE_PERMISSIONS[role];
    rp[role] = role === "admin" ? Object.keys(PERMISSIONS) : [...new Set(list.filter((p) => p in PERMISSIONS))];
  }
  return {
    allowSignup: input.allowSignup ?? DEFAULT_SETTINGS.allowSignup,
    allowGuestRegistration: input.allowGuestRegistration ?? DEFAULT_SETTINGS.allowGuestRegistration,
    rolePermissions: rp,
  };
}

// ---------- passwords ----------
export const MIN_PASSWORD = 10;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `s1$${salt.toString("base64")}$${hash.toString("base64")}`;
}

const DUMMY = await hashPassword("dummy-password-for-timing");

export async function verifyPassword(password, stored) {
  const [v, salt, hash] = (stored || DUMMY).split("$");
  if (v !== "s1") return false;
  const want = Buffer.from(hash, "base64");
  const got = await scryptAsync(password, Buffer.from(salt, "base64"), want.length);
  return timingSafeEqual(want, got) && !!stored;
}

// ---------- sessions (tokens are stored hashed) ----------
export const SESSION_MS = 14 * 24 * 3600 * 1000;
const sha = (t) => createHash("sha256").update(t).digest("hex");

export function createSession(data, userId, now = Date.now()) {
  data.sessions = (data.sessions || []).filter((s) => s.expires > now);
  const token = randomBytes(32).toString("base64url");
  data.sessions.push({ h: sha(token), userId, expires: now + SESSION_MS });
  return token;
}

export function findSession(data, token, now = Date.now()) {
  if (!token) return null;
  const h = sha(token);
  const s = (data.sessions || []).find((x) => x.h === h && x.expires > now);
  if (!s) return null;
  const user = data.users.find((u) => u.id === s.userId);
  return user && !user.disabled ? { user, h } : null;
}

export function destroySessions(data, { token, userId, except } = {}) {
  const h = token ? sha(token) : null;
  data.sessions = (data.sessions || []).filter((s) => !((h && s.h === h) || (userId && s.userId === userId && s.h !== except)));
}

// ---------- brute-force limiter ----------
export function createLimiter(max, windowMs) {
  const hits = new Map();
  return {
    check(key, now = Date.now()) {
      const e = hits.get(key);
      if (e && e.resetAt > now && e.count >= max) return false;
      return true;
    },
    fail(key, now = Date.now()) {
      const e = hits.get(key);
      if (!e || e.resetAt <= now) hits.set(key, { count: 1, resetAt: now + windowMs });
      else e.count++;
      if (hits.size > 5000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

export const parseCookies = (h = "") =>
  Object.fromEntries(
    h.split(";").map((p) => {
      const i = p.indexOf("=");
      return i < 0 ? [p.trim(), ""] : [p.slice(0, i).trim(), decodeURIComponent(p.slice(i + 1).trim())];
    }),
  );
