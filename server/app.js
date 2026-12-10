import { renderEmail, BLOCK_TYPES } from "../shared/emailRender.js";
import { COUNTRIES } from "./countries.js";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { signLiveKitToken } from "./livekit.js";
import {
  PERMISSIONS, ROLES, PLATFORM_PERMISSIONS, PLATFORM_ROLES, isPlatformRole, normalisePlatformSettings,
  MIN_PASSWORD, SESSION_MS, normaliseSettings, hashPassword, verifyPassword,
  createSession, findSession, destroySessions, createLimiter, parseCookies,
} from "./auth.js";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".mp4": "video/mp4",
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

const MEDIA_URL = /^\/media\/[\w-]+\.mp4$/; // videos shipped with the app
const UPLOAD_URL = /^\/uploads\/[a-f0-9-]{36}\.(png|jpg|webp|gif|mp4|webm)$/;
const IMAGE_TYPES = [["png", [0x89, 0x50, 0x4e, 0x47], "image/png"], ["jpg", [0xff, 0xd8, 0xff], "image/jpeg"], ["gif", [0x47, 0x49, 0x46, 0x38], "image/gif"]];
const UPLOAD_MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", webm: "video/webm" };
const sniffVideo = (b) => (b.length > 12 && b.toString("latin1", 4, 8) === "ftyp" ? "mp4" : b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 ? "webm" : "");
const sniffImage = (b) => {
  for (const [ext, magic] of IMAGE_TYPES) if (magic.every((x, i) => b[i] === x)) return ext;
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
};

export function createApp({ store, adminToken, staticDir, mailer = null, livekit = null, publicUrl = "", uploadDir = "" }) {
  const db = store.data;
  db.users ||= [];
  db.sessions ||= [];
  db.settings ||= {};
  db.orgs ||= [];
  db.events ||= [];
  db.platform ||= {};
  const streams = new Map(); // webinarId -> Set<res>
  const loginIpLimit = createLimiter(40, 15 * 60 * 1000);
  const loginEmailLimit = createLimiter(8, 15 * 60 * 1000);
  const setupLimit = createLimiter(10, 15 * 60 * 1000);

  const slugify = (s) => clip(s, 60).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const orgOf = (id) => db.orgs.find((o) => o.id === id);

  // One-off upgrade from the single-tenant layout: every existing admin becomes platform staff, and everyone
  // and everything else moves into a "Default organisation".
  if (!db.schema) {
    const legacy = db.users.some((u) => u.role !== "admin") || db.webinars.length > 0;
    if (legacy) {
      const org = { id: randomUUID().slice(0, 8), name: "Default organisation", slug: "default", disabled: false, createdAt: new Date().toISOString(), settings: normaliseSettings(db.settings) };
      db.orgs.push(org);
      for (const u of db.users) if (u.role !== "admin") u.orgId = org.id;
      for (const w of db.webinars) w.orgId ||= org.id;
    }
    for (const u of db.users) if (u.role === "admin" && !u.orgId) u.role = "platform_admin";
    db.schema = 2;
    store.save();
  }
  // Schema 3 adds events between organisations and webinars: hosts of existing organisations get the new permission.
  if (db.schema < 3) {
    for (const o of db.orgs) {
      const host = o.settings?.rolePermissions?.host;
      if (Array.isArray(host) && !host.includes("events.manage")) host.push("events.manage");
    }
    db.schema = 3;
    store.save();
  }
  // Schema 4 stores first and last names separately; existing full names are split at the first space.
  const splitName = (n) => { const p = String(n || "").trim().split(/\s+/); return { firstName: p[0] || "", lastName: p.slice(1).join(" ") }; };
  if (db.schema < 4) {
    for (const x of [...db.users, ...db.registrations]) if (x.firstName === undefined) Object.assign(x, splitName(x.name));
    db.schema = 4;
    store.save();
  }
  // Schema 5 adds pages to forms: each older form becomes a form with one page holding its questions.
  if (db.schema < 5) {
    for (const e of db.events) {
      for (const f of e.forms || []) {
        if (f.pageIds) continue;
        const page = { id: randomBytes(4).toString("hex"), name: f.name, description: "", questionIds: f.questionIds || [] };
        (e.pages ||= []).push(page);
        f.pageIds = [page.id];
        f.questionIds = [];
      }
    }
    db.schema = 5;
    store.save();
  }
  const eventOf = (id) => db.events.find((e) => e.id === id);

  // ---------- permissions ----------
  const orgSettings = (orgId) => normaliseSettings(orgOf(orgId)?.settings);
  const platformSettings = () => normalisePlatformSettings(db.platform);
  const platPerms = (user) => (user && isPlatformRole(user.role) ? new Set(platformSettings().rolePermissions[user.role]) : new Set());
  const hasPlat = (user, p) => platPerms(user).has(p);
  const needPlat = (user, p) => {
    if (!user) throw new HttpError(401, "Please sign in");
    if (!hasPlat(user, p)) throw new HttpError(403, "You don't have permission to do that");
  };
  const ATTENDEE_PERMS = ["chat.post", "questions.ask", "questions.vote"];
  /** Effective organisation-level permissions of a user inside one organisation. */
  const permsOf = (user, orgId) => {
    const attendee = () => new Set(orgSettings(orgId).rolePermissions.attendee);
    if (!user) return attendee();
    if (isPlatformRole(user.role)) {
      const pp = platPerms(user);
      if (pp.has("platform.manage_orgs")) return new Set(Object.keys(PERMISSIONS)); // acts as admin everywhere
      if (pp.has("platform.view_all")) return new Set(["registrants.view", ...ATTENDEE_PERMS]); // read-only
      return attendee();
    }
    if (user.orgId !== orgId) return attendee(); // members of another organisation are just visitors here
    return new Set(orgSettings(orgId).rolePermissions[user.role] || []);
  };
  const has = (user, p, orgId) => permsOf(user, orgId).has(p);
  const need = (user, p, orgId) => {
    if (!user) throw new HttpError(401, "Please sign in");
    if (!has(user, p, orgId)) throw new HttpError(403, "You don't have permission to do that");
  };
  const canManage = (user, w) => !!user && (has(user, "webinars.manage_all", w.orgId) || (has(user, "webinars.manage_own", w.orgId) && w.ownerId === user.id));
  const canModerate = (user, w) => !!user && (has(user, "chat.moderate", w.orgId) || canManage(user, w));
  const canSee = (user, w) => canManage(user, w) || hasPlat(user, "platform.view_all");
  const publicUser = (u) => ({
    id: u.id, name: u.name, firstName: u.firstName || "", lastName: u.lastName || "", email: u.email, role: u.role, disabled: !!u.disabled, createdAt: u.createdAt,
    scope: isPlatformRole(u.role) ? "platform" : "org", orgId: u.orgId || null, orgName: u.orgId ? orgOf(u.orgId)?.name || "" : "",
  });
  const publicOrg = (o) => ({ id: o.id, name: o.name, slug: o.slug, allowSignup: orgSettings(o.id).allowSignup, allowGuestRegistration: orgSettings(o.id).allowGuestRegistration });
  const activeOrgs = () => db.orgs.filter((o) => !o.disabled);

  /** The organisation a staff request is about. Org users are pinned to their own; platform staff pick one with the X-Org header. */
  const ctxOrg = (req, { required = false } = {}) => {
    const u = req.user;
    if (!isPlatformRole(u.role)) return u.orgId;
    const h = String(req.headers["x-org"] || "");
    if (!h || h === "all" || h === "platform") {
      if (required) throw new HttpError(400, "Choose an organisation first");
      return null;
    }
    if (!orgOf(h)) throw new HttpError(404, "Organisation not found");
    return h;
  };
  /** Which group of accounts a user-management request is about: one organisation's members, or platform staff. */
  const userScope = (req, write) => {
    const u = req.user;
    if (!u) throw new HttpError(401, "Please sign in");
    const h = String(req.headers["x-org"] || "");
    if (isPlatformRole(u.role) && (!h || h === "all" || h === "platform")) {
      needPlat(u, write ? "platform.manage_staff" : "platform.view_all");
      return { orgId: null };
    }
    const orgId = isPlatformRole(u.role) ? h : u.orgId;
    if (!orgOf(orgId)) throw new HttpError(404, "Organisation not found");
    if (isPlatformRole(u.role)) needPlat(u, write ? "platform.manage_orgs" : "platform.view_all");
    else need(u, "users.manage", orgId);
    return { orgId };
  };
  const inScope = (u, scope) => (scope.orgId ? u.orgId === scope.orgId && !isPlatformRole(u.role) : isPlatformRole(u.role));
  const scopeRoles = (scope) => (scope.orgId ? ROLES : PLATFORM_ROLES);
  const scopeAdminRole = (scope) => (scope.orgId ? "admin" : "platform_admin");
  const activeAdmins = (scope) => db.users.filter((u) => inScope(u, scope) && u.role === scopeAdminRole(scope) && !u.disabled);

  // Team accounts (added under Accounts with a team role) are not registrants; registrants are people who signed up to a show.
  const teamEmails = (orgId) => new Set(db.users.filter((u) => u.orgId === orgId && u.role !== "attendee" && !isPlatformRole(u.role)).map((u) => u.email));
  const isTeamReg = (r, w, te = teamEmails(w.orgId)) => te.has(r.email) || (r.userId && db.users.some((u) => u.id === r.userId && u.role !== "attendee"));
  const orgRegs = (w) => { const te = teamEmails(w.orgId); return db.registrations.filter((r) => r.webinarId === w.id && !isTeamReg(r, w, te)); };
  const regCount = (w) => orgRegs(w).length;
  /** Standard questions every event has. First name, last name and email map onto the registrant itself (core); a form only asks them if its creator adds them. */
  const SYSTEM_QUESTIONS = [["firstname", "First Name", 1], ["lastname", "Last Name", 1], ["job", "Job"], ["company", "Company"], ["country", "Country"], ["email", "Email Address", 1], ["county", "County"], ["state", "State"], ["postcode", "Post Code"], ["address1", "Address 1"], ["address2", "Address 2"], ["address3", "Address 3"], ["website", "Website"], ["city", "City"], ["title", "Title"], ["phone1", "Phone 1"], ["phone2", "Phone 2"]]
    .map(([k, label, core]) => (k === "country"
      ? { id: `sys-${k}`, label, type: "choice", options: COUNTRIES, required: false, system: true, core: false, fixedOptions: true } // always the ISO 3166-1 list
      : { id: `sys-${k}`, label, type: "text", options: [], required: false, system: true, core: !!core }));
  /** The standard questions for an event, with any edits the organiser has made. */
  const sysList = (ev) => SYSTEM_QUESTIONS.map((q) => ({ ...q, ...((ev?.sysQuestions || {})[q.id] || {}), ...(q.fixedOptions ? { type: q.type, options: q.options, fixedOptions: true } : {}) }));
  const sysById = (id, ev) => sysList(ev).find((q) => q.id === id);
  /** The registration questions a webinar asks: from its chosen form (built under Connecting), else its own custom list. */
  /** The question ids a form asks, in order: the questions of its pages (duplicates dropped), or, on older forms, its own list. */
  const formIds = (ev, form) => (form.pageIds ? [...new Set(form.pageIds.flatMap((pid) => (ev.pages || []).find((p) => p.id === pid)?.questionIds || []))] : form.questionIds || []);
  const fieldsOf = (w) => {
    const ev = w.eventId ? eventOf(w.eventId) : null;
    const form = w.formId && ev ? (ev.forms || []).find((f) => f.id === w.formId) : null;
    if (!form) return (w.regFields || []).map((f) => ({ ...f, type: "text", options: [] }));
    return formIds(ev, form).map((id) => {
      const sq = sysById(id, ev);
      if (sq) return { id: sq.id, label: sq.label, required: id === "sys-email" || !!sq.required || (form.required || []).includes(id), type: sq.type, options: sq.options || [], system: true, core: !!sq.core };
      const q = (ev.questions || []).find((x) => x.id === id);
      return q ? { id: q.id, label: q.label, required: !!q.required || (form.required || []).includes(id), type: q.type, options: q.options || [] } : null;
    }).filter(Boolean);
  };
  const formDriven = (w) => !!(w.formId && w.eventId && (eventOf(w.eventId)?.forms || []).some((f) => f.id === w.formId));
  const findForm = (id) => {
    for (const ev of db.events) { const form = (ev.forms || []).find((f) => f.id === id); if (form) return { ev, form }; }
    throw new HttpError(404, "This form could not be found");
  };
  /** The steps of a registration form: each page with the ids of its questions (a question appears once, on its first page). */
  const regPagesOf = (w) => {
    const ev = w.eventId ? eventOf(w.eventId) : null;
    const form = w.formId && ev ? (ev.forms || []).find((f) => f.id === w.formId) : null;
    if (!form?.pageIds) return [];
    const have = new Set(fieldsOf(w).map((f) => f.id));
    const used = new Set();
    return form.pageIds.map((pid) => (ev.pages || []).find((p) => p.id === pid)).filter(Boolean).map((p) => ({
      id: p.id, name: p.name, description: p.description || "",
      fieldIds: p.questionIds.filter((id) => have.has(id) && !used.has(id) && used.add(id)),
    })).filter((p) => p.fieldIds.length > 0);
  };
  const answerFor = (f, raw) => {
    const v = clip(raw, 300);
    if (f.required && !v) throw new HttpError(400, `Please answer: ${f.label}`);
    if (v && f.type === "choice" && !f.options.includes(v)) throw new HttpError(400, `Please choose one of the options for: ${f.label}`);
    return v;
  };
  const publicWebinar = (w) => ({
    id: w.id,
    orgId: w.orgId,
    orgName: orgOf(w.orgId)?.name || "",
    orgSlug: orgOf(w.orgId)?.slug || "",
    eventId: w.eventId || null,
    eventName: eventOf(w.eventId)?.name || "",
    title: w.title,
    description: w.description,
    host: w.host,
    startsAt: w.startsAt,
    status: w.status,
    streamMode: w.streamMode || "embed",
    registered: w.showRegistered === false ? null : regCount(w),
    agenda: w.agenda || "",
    coverUrl: w.coverUrl || "",
    accent: w.accent || "",
    welcomeMessage: w.welcomeMessage || "",
    thankYouMessage: w.thankYouMessage || "",
    replayUrl: w.replayUrl || "",
    chatEnabled: w.chatEnabled !== false,
    qaEnabled: w.qaEnabled !== false,
    showRegistered: w.showRegistered !== false,
    registrationOpen: w.registrationOpen !== false,
    regFields: fieldsOf(w), regPages: regPagesOf(w), formId: w.formId || "",
    maxAttendees: w.maxAttendees || 0,
    spotsLeft: w.maxAttendees ? Math.max(0, w.maxAttendees - regCount(w)) : null,
  });

  /** The main page of the whole system, shaped like an event so the same page editor and viewer work for it. */
  const siteView = () => {
    const fresh = { arranged: true, blocks: [
      { id: "hero", type: "hero", headline: "Your next webinar is one click away", text: "Find an event, register, and join live with chat and questions. No downloads.", btn1Label: "Find a webinar", btn1Url: "#webinars", btn2Label: "Sign in", btn2Url: "#/login", imageUrl: "" },
      { id: "webinars", type: "webinars", title: "Upcoming webinars", menuLabel: "Webinars" },
    ] };
    const site = { id: "site", orgId: "", name: "Participate", description: "Webinars and events, all in one place.", startsOn: "", endsOn: "", page: db.platform?.site?.page || fresh };
    const list = db.webinars.filter((w) => !orgOf(w.orgId)?.disabled && w.status !== "ended").map(publicWebinar).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)).slice(0, 30);
    return { id: "site", orgId: "", orgName: "Participate", orgSlug: "", name: site.name, description: site.description, startsOn: "", endsOn: "", page: publicPage(site), questions: [], pages: [], forms: [], systemQuestions: [], webinars: list };
  };
  const publicEvent = (e) => ({
    id: e.id, orgId: e.orgId, orgName: orgOf(e.orgId)?.name || "", orgSlug: orgOf(e.orgId)?.slug || "",
    name: e.name, description: e.description || "", startsOn: e.startsOn || "", endsOn: e.endsOn || "",
    page: publicPage(e), questions: e.questions || [], pages: e.pages || [], forms: e.forms || [], systemQuestions: sysList(e),
  });
  /** The editable landing page for an event, with defaults filled in. Pages saved as plain sections become blocks. */
  const publicPage = (e) => {
    const p = e.page || {};
    let blocks = p.blocks;
    if (!blocks) {
      blocks = (p.sections || []).map((x) => ({ id: x.id, type: "text", title: x.title, body: x.body || "", imageUrl: x.imageUrl || "", menuLabel: x.title }));
      blocks.push({ id: "webinars", type: "webinars", title: "Webinars", menuLabel: "Webinars" });
    }
    // Older saved buttons kept their look in "style"; blocks now keep size and spacing there.
    const fix = (b) => (b.type === "button" && typeof b.style === "string" ? { ...b, look: b.style, style: {} } : b.type === "row" ? { ...b, children: (b.children || []).map(fix) } : b);
    blocks = blocks.map(fix);
    // The banner, headline and introduction are blocks too, so they can be moved anywhere. Older pages get them at the top.
    if (!p.arranged && !blocks.some((b) => ["banner", "title", "intro"].includes(b.type))) {
      blocks = [...(p.heroUrl ? [{ id: "banner", type: "banner" }] : []), { id: "title", type: "title" }, { id: "intro", type: "intro" }, ...blocks];
    }
    return {
      arranged: true,
      headline: p.headline || "", intro: p.intro || "", heroUrl: p.heroUrl || "", heroHeight: p.heroHeight || "medium", heroOverlay: !!p.heroOverlay,
      heroFit: p.heroFit === "contain" ? "contain" : "cover", heroZoom: p.heroZoom || 100, heroX: p.heroX ?? 50, heroY: p.heroY ?? 50, heroBrightness: p.heroBrightness || 100, heroBg: p.heroBg || "",
      accent: p.accent || "", theme: p.theme || "dark", font: p.font || "sans", bgUrl: p.bgUrl || "", logoUrl: p.logoUrl || "",
      blocks, menu: p.menu || [], footer: p.footer || { text: "", links: [] },
    };
  };

  const day = (v, label) => {
    const s = clip(v, 10);
    if (!s) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(new Date(s))) throw new HttpError(400, `${label} must be a date`);
    return s;
  };
  const rid = (v) => (/^[\w-]{1,24}$/.test(String(v || "")) ? String(v) : randomBytes(4).toString("hex"));
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const cleanPage = (pg) => {
    const link = (v, label) => { const u = clip(v, 500); if (!u) return ""; if (UPLOAD_URL.test(u) || MEDIA_URL.test(u)) return u; if (!/^https:\/\//i.test(u)) throw new HttpError(400, `${label} must start with https://`); return u; };
    const arr = (v, max, label) => { if (v === undefined || v === null) return []; if (!Array.isArray(v) || v.length > max) throw new HttpError(400, `${label}: up to ${max} items`); return v; };
    const need = (v, msg) => { if (!v) throw new HttpError(400, msg); return v; };
    const accent = clip(pg.accent, 7);
    if (accent && !/^#[0-9a-fA-F]{6}$/.test(accent)) throw new HttpError(400, "Accent colour must look like #8b7cff");
    const TYPES = ["heading", "text", "image", "video", "button", "columns", "gallery", "speakers", "agenda", "countdown", "faq", "contact", "divider", "spacer", "webinars", "banner", "title", "intro", "hero", "row"];
    const block = (x, depth = 0) => {
      const type = pick(x?.type, TYPES, "");
      if (!type) throw new HttpError(400, "Unknown block type");
      const st = x.style && typeof x.style === "object" ? x.style : {};
      const style = {};
      const w = Math.floor(Number(st.width) || 0);
      if (w >= 10 && w <= 100) style.width = w;
      if (st.full === true) style.full = true;
      const hgt = Math.floor(Number(st.height) || 0);
      if (hgt >= 40 && hgt <= 1600) style.height = hgt;
      if (["left", "center", "right"].includes(st.align)) style.align = st.align;
      if (["none", "small", "medium", "large"].includes(st.spaceTop)) style.spaceTop = st.spaceTop;
      if (["none", "small", "medium", "large"].includes(st.spaceBottom)) style.spaceBottom = st.spaceBottom;
      const o = { id: rid(x.id), type, hidden: !!x.hidden, menuLabel: clip(x.menuLabel, 30), style };
      if (type === "heading") Object.assign(o, { text: need(clip(x.text, 120), "A heading needs some text"), size: pick(x.size, ["h1", "h2", "h3"], "h2"), align: pick(x.align, ["left", "center"], "left") });
      if (type === "text") Object.assign(o, { title: clip(x.title, 80), body: clip(x.body, 4000), imageUrl: link(x.imageUrl, "Image") });
      if (type === "image") Object.assign(o, { url: need(link(x.url, "Image"), "An image block needs an image address"), caption: clip(x.caption, 200), link: link(x.link, "Image link"), width: pick(x.width, ["full", "half"], "full") });
      if (type === "video") Object.assign(o, { url: toEmbedUrl(need(link(x.url, "Video"), "A video block needs a video link")), caption: clip(x.caption, 200), autoplay: !!x.autoplay });
      if (type === "button") Object.assign(o, { label: need(clip(x.label, 40), "A button needs a label"), url: need(link(x.url, "Button link"), "A button needs a link"), look: pick(x.look ?? (typeof x.style === "string" ? x.style : undefined), ["solid", "outline"], "solid"), size: pick(x.size, ["small", "medium", "large"], "medium"), align: pick(x.align, ["left", "center"], "left") });
      if (type === "columns") o.cols = arr(x.cols, 3, "Columns").map((c) => ({ title: clip(c?.title, 80), body: clip(c?.body, 2000), imageUrl: link(c?.imageUrl, "Column image") }));
      if (type === "gallery") Object.assign(o, { title: clip(x.title, 80), images: arr(x.images, 8, "Gallery").map((i) => ({ url: need(link(i?.url, "Image"), "Every gallery image needs an address"), caption: clip(i?.caption, 120), link: link(i?.link, "Image link") })) });
      if (type === "speakers") Object.assign(o, { title: clip(x.title, 80), people: arr(x.people, 12, "People").map((p) => ({ name: need(clip(p?.name, 80), "Every person needs a name"), role: clip(p?.role, 80), bio: clip(p?.bio, 500), photoUrl: link(p?.photoUrl, "Photo") })) });
      if (type === "agenda") Object.assign(o, { title: clip(x.title, 80), items: arr(x.items, 20, "Agenda").map((i) => ({ time: clip(i?.time, 30), title: need(clip(i?.title, 120), "Every agenda item needs a title"), detail: clip(i?.detail, 300) })) });
      if (type === "countdown") {
        const target = clip(x.target, 30);
        if (target && isNaN(new Date(target))) throw new HttpError(400, "The countdown date isn't valid");
        Object.assign(o, { label: clip(x.label, 80), target: target ? new Date(target).toISOString() : "" });
      }
      if (type === "faq") Object.assign(o, { title: clip(x.title, 80), items: arr(x.items, 15, "FAQ").map((i) => ({ q: need(clip(i?.q, 200), "Every question needs text"), a: clip(i?.a, 1000) })) });
      if (type === "contact") {
        const email = clip(x.email, 120);
        if (email && !EMAIL.test(email)) throw new HttpError(400, "Please enter a valid contact email");
        Object.assign(o, { title: clip(x.title, 80), text: clip(x.text, 500), email });
      }
      if (type === "hero") {
        const go = (v, label) => { const u = clip(v, 500); if (/^#(webinars|\/[\w/-]{0,80})?$/.test(u)) return u; return link(u, label); }; // an inside link (#webinars, #/login) or a full https address
        Object.assign(o, { headline: need(clip(x.headline, 120), "The hero needs a headline"), text: clip(x.text, 400), btn1Label: clip(x.btn1Label, 40), btn1Url: go(x.btn1Url, "First button link"), btn2Label: clip(x.btn2Label, 40), btn2Url: go(x.btn2Url, "Second button link"), imageUrl: link(x.imageUrl, "Hero image"), videoUrl: x.videoUrl ? toEmbedUrl(link(x.videoUrl, "Hero video")) : "", hideCard: !!x.hideCard, autoplay: !!x.autoplay });
      }
      if (type === "spacer") o.size = pick(x.size, ["small", "medium", "large"], "medium");
      if (type === "webinars") o.title = clip(x.title, 80) || "Webinars";
      if (type === "row") {
        if (depth > 0) throw new HttpError(400, "A row can't go inside another row");
        Object.assign(o, { perRow: Math.min(4, Math.max(1, Math.floor(Number(x.perRow) || 2))), widths: pick(x.widths, ["equal", "wide-left", "wide-right"], "equal"), valign: pick(x.valign, ["top", "center"], "top"), gap: pick(x.gap, ["small", "medium", "large"], "medium"), layout: pick(x.layout, ["grid", "inline"], "grid"), justify: pick(x.justify, ["start", "center", "end", "between"], "start"), children: arr(x.children, 12, "Row").map((c) => block(c, 1)) });
      }
      return o;
    };
    const page = {
      arranged: true,
      headline: clip(pg.headline, 120), intro: clip(pg.intro, 2000), heroUrl: link(pg.heroUrl, "Banner image"),
      heroHeight: pick(pg.heroHeight, ["small", "medium", "large"], "medium"), heroOverlay: !!pg.heroOverlay,
      heroFit: pick(pg.heroFit, ["cover", "contain"], "cover"), heroZoom: Math.min(300, Math.max(100, Math.round(Number(pg.heroZoom) || 100))),
      heroX: Math.min(100, Math.max(0, Math.round(Number(pg.heroX ?? 50)))), heroY: Math.min(100, Math.max(0, Math.round(Number(pg.heroY ?? 50)))),
      heroBrightness: Math.min(160, Math.max(40, Math.round(Number(pg.heroBrightness) || 100))), heroBg: /^#[0-9a-f]{6}$/i.test(String(pg.heroBg || "")) ? String(pg.heroBg).toLowerCase() : "",
      accent: accent.toLowerCase(), theme: pick(pg.theme, ["dark", "light"], "dark"), font: pick(pg.font, ["sans", "serif"], "sans"),
      bgUrl: link(pg.bgUrl, "Background image"), logoUrl: link(pg.logoUrl, "Logo"),
      blocks: arr(pg.blocks, 40, "Blocks").map((x) => block(x)),
      menu: arr(pg.menu, 6, "Menu links").map((x) => ({ id: rid(x?.id), label: need(clip(x?.label, 30), "Every menu link needs a label"), url: need(link(x?.url, "Menu link"), "Every menu link needs an address") })),
      footer: { text: clip(pg.footer?.text, 300), links: arr(pg.footer?.links, 4, "Footer links").map((x) => ({ label: need(clip(x?.label, 30), "Every footer link needs a label"), url: need(link(x?.url, "Footer link"), "Every footer link needs an address") })) },
    };
    if (JSON.stringify(page).length > 90000) throw new HttpError(400, "This page has too much content. Remove some blocks or text.");
    return page;
  };
  const applyEvent = (ev, b, creating) => {
    if (creating || b.name !== undefined) {
      const name = clip(b.name, 120);
      if (!name) throw new HttpError(400, "Event name is required");
      ev.name = name;
    }
    if (b.description !== undefined) ev.description = clip(b.description, 2000);
    if (b.startsOn !== undefined) ev.startsOn = day(b.startsOn, "Start date");
    if (b.endsOn !== undefined) ev.endsOn = day(b.endsOn, "End date");
    if (b.page !== undefined) ev.page = cleanPage(b.page || {});
    if (b.questions !== undefined) {
      if (!Array.isArray(b.questions) || b.questions.length > 40) throw new HttpError(400, "An event can have up to 40 questions");
      const seen = new Set();
      ev.questions = b.questions.map((q) => {
        const label = clip(q?.label, 120);
        if (!label) throw new HttpError(400, "Every question needs some text");
        const type = ["text", "longtext", "choice"].includes(q?.type) ? q.type : "text";
        let id = /^[\w-]{1,24}$/.test(String(q?.id || "")) ? String(q.id) : randomBytes(4).toString("hex");
        while (seen.has(id)) id = randomBytes(4).toString("hex");
        seen.add(id);
        const options = type === "choice" ? (Array.isArray(q.options) ? q.options : []).map((o) => clip(o, 80)).filter(Boolean).slice(0, 20) : [];
        if (type === "choice" && options.length < 2) throw new HttpError(400, `"${label}" needs at least two options`);
        return { id, label, type, options, required: !!q?.required };
      });
      for (const f of ev.forms || []) f.questionIds = (f.questionIds || []).filter((id) => seen.has(id) || id.startsWith("sys-"));
      for (const pg of ev.pages || []) pg.questionIds = pg.questionIds.filter((id) => seen.has(id) || id.startsWith("sys-"));
    }
    if (b.sysQuestions !== undefined) {
      const out = {};
      for (const base of SYSTEM_QUESTIONS) {
        const q = b.sysQuestions?.[base.id];
        if (!q) continue;
        const label = clip(q.label, 120) || base.label;
        const type = base.fixedOptions ? "choice" : base.core ? "text" : ["text", "longtext", "choice"].includes(q.type) ? q.type : "text";
        const options = base.fixedOptions ? [] : type === "choice" ? (Array.isArray(q.options) ? q.options : []).map((o) => clip(o, 80)).filter(Boolean).slice(0, 20) : [];
        if (type === "choice" && !base.fixedOptions && options.length < 2) throw new HttpError(400, `"${label}" needs at least two options`);
        out[base.id] = { label, type, options, required: !base.core && !!q.required };
      }
      ev.sysQuestions = out;
    }
    if (b.pages !== undefined) {
      if (!Array.isArray(b.pages) || b.pages.length > 40) throw new HttpError(400, "An event can have up to 40 pages");
      const known = new Set([...(ev.questions || []).map((q) => q.id), ...SYSTEM_QUESTIONS.map((q) => q.id)]);
      const seen = new Set();
      ev.pages = b.pages.map((p) => {
        const name = clip(p?.name, 80);
        if (!name) throw new HttpError(400, "Every page needs a name");
        let id = /^[\w-]{1,24}$/.test(String(p?.id || "")) ? String(p.id) : randomBytes(4).toString("hex");
        while (seen.has(id)) id = randomBytes(4).toString("hex");
        seen.add(id);
        return { id, name, description: clip(p?.description, 300), questionIds: [...new Set((Array.isArray(p.questionIds) ? p.questionIds : []).map(String).filter((q) => known.has(q)))].slice(0, 40) };
      });
      for (const f of ev.forms || []) if (f.pageIds) f.pageIds = f.pageIds.filter((id) => seen.has(id));
    }
    if (b.forms !== undefined) {
      if (!Array.isArray(b.forms) || b.forms.length > 20) throw new HttpError(400, "An event can have up to 20 forms");
      const known = new Set([...(ev.questions || []).map((q) => q.id), ...SYSTEM_QUESTIONS.map((q) => q.id)]);
      const seen = new Set();
      ev.forms = b.forms.map((f) => {
        const name = clip(f?.name, 80);
        if (!name) throw new HttpError(400, "Every form needs a name");
        const takenElsewhere = (x) => db.events.some((o) => o.id !== ev.id && (o.forms || []).some((g) => g.id === x));
        let id = /^[\w-]{1,24}$/.test(String(f?.id || "")) ? String(f.id) : randomBytes(5).toString("hex");
        while (seen.has(id) || takenElsewhere(id)) id = randomBytes(5).toString("hex");
        seen.add(id);
        const pageKnown = new Set((ev.pages || []).map((p) => p.id));
        const out = { id, name, description: clip(f?.description, 300) };
        if (Array.isArray(f.pageIds)) {
          out.pageIds = [...new Set(f.pageIds.map(String).filter((p) => pageKnown.has(p)))].slice(0, 20);
          out.questionIds = [];
        } else out.questionIds = (Array.isArray(f.questionIds) ? f.questionIds : []).map(String).filter((q) => known.has(q)).slice(0, 60);
        const asked = formIds(ev, out);
        out.required = (Array.isArray(f.required) ? f.required : []).map(String).filter((q) => asked.includes(q));
        return out;
      });
      for (const w of db.webinars) if (w.eventId === ev.id && w.formId && !seen.has(w.formId)) w.formId = "";
    }
    if (ev.startsOn && ev.endsOn && ev.endsOn < ev.startsOn) throw new HttpError(400, "The end date can't be before the start date");
  };
  /** A webinar may sit inside an event of its own organisation (or none). */
  const checkEvent = (id, orgId) => {
    if (!id) return null;
    const ev = eventOf(String(id));
    if (!ev || ev.orgId !== orgId) throw new HttpError(400, "That event doesn't belong to this organisation");
    return ev.id;
  };

  /** Validates and applies the customisation fields (appearance, experience, registration) on create and edit. */
  const httpsLink = (v, label) => {
    const s = clip(v, 500);
    if (!s) return "";
    if (UPLOAD_URL.test(s)) return s;
    try {
      const u = new URL(s);
      if (u.protocol !== "https:") throw 0;
      return u.href;
    } catch {
      throw new HttpError(400, `${label} must be a valid https:// link`);
    }
  };
  const applyCustom = (w, b) => {
    if (b.agenda !== undefined) w.agenda = clip(b.agenda, 3000);
    if (b.coverUrl !== undefined) w.coverUrl = httpsLink(b.coverUrl, "The cover image");
    if (b.replayUrl !== undefined) w.replayUrl = httpsLink(b.replayUrl, "The replay link");
    if (b.accent !== undefined) {
      const a = clip(b.accent, 7);
      if (a && !/^#[0-9a-fA-F]{6}$/.test(a)) throw new HttpError(400, "Accent colour must look like #8b7cff");
      w.accent = a.toLowerCase();
    }
    if (b.welcomeMessage !== undefined) w.welcomeMessage = clip(b.welcomeMessage, 300);
    if (b.thankYouMessage !== undefined) w.thankYouMessage = clip(b.thankYouMessage, 500);
    for (const k of ["chatEnabled", "qaEnabled", "showRegistered", "registrationOpen"]) if (b[k] !== undefined) w[k] = !!b[k];
    if (b.formId !== undefined) {
      const ev = w.eventId ? eventOf(w.eventId) : null;
      const fid = String(b.formId || "");
      if (fid && !(ev?.forms || []).some((f) => f.id === fid)) throw new HttpError(400, "Choose a form from this webinar's event");
      w.formId = fid;
    }
    if (b.regFields !== undefined) {
      if (!Array.isArray(b.regFields) || b.regFields.length > 8) throw new HttpError(400, "You can ask up to 8 registration questions");
      const seen = new Set();
      w.regFields = b.regFields.map((f) => {
        const label = clip(f?.label, 80);
        if (!label) throw new HttpError(400, "Every registration question needs some text");
        let id = /^[\w-]{1,24}$/.test(String(f?.id || "")) ? String(f.id) : randomBytes(4).toString("hex");
        while (seen.has(id)) id = randomBytes(4).toString("hex");
        seen.add(id);
        return { id, label, required: !!f?.required };
      });
    }
    if (b.maxAttendees !== undefined) {
      const n = Math.floor(Number(b.maxAttendees) || 0);
      if (n < 0 || n > 100000) throw new HttpError(400, "Attendee limit must be between 0 and 100000 (0 means no limit)");
      w.maxAttendees = n;
    }
  };

  /** Who is calling a room endpoint: staff (can manage/moderate), or a registered attendee (account or guest token). */
  const identify = (req, url, w) => {
    const user = req.user;
    const isHost = canManage(user, w);
    const isMod = !isHost && canModerate(user, w);
    if (isHost || isMod) {
      return { name: user.name, isHost, isMod, token: `u:${user.id}`, perms: permsOf(user, w.orgId), canBroadcast: isHost && has(user, "stream.broadcast", w.orgId) };
    }
    if (hasPlat(user, "platform.view_all")) {
      return { name: user.name, isHost: false, isMod: false, token: `u:${user.id}`, perms: permsOf(user, w.orgId), canBroadcast: false };
    }
    const token = req.headers["x-attendee-token"] || url.searchParams.get("token");
    let reg = token && db.registrations.find((r) => r.token === token && r.webinarId === w.id);
    if (!reg && user) reg = db.registrations.find((r) => r.userId === user.id && r.webinarId === w.id);
    if (!reg) throw new HttpError(401, "Please register to join this webinar");
    return { name: reg.name, isHost: false, isMod: false, token: reg.token, perms: permsOf(user, w.orgId), canBroadcast: false };
  };

  const getWebinar = (id) => {
    const w = db.webinars.find((x) => x.id === id);
    if (!w || orgOf(w.orgId)?.disabled) throw new HttpError(404, "Webinar not found");
    return w;
  };

  /** Turns normal Vimeo / YouTube page links into their embeddable player URLs (page links refuse to load inside an iframe). */
  const toEmbedUrl = (raw) => {
    let u;
    try { u = new URL(raw); } catch { return raw; }
    const host = u.hostname.replace(/^www\./, "");
    const seg = u.pathname.split("/").filter(Boolean);
    if (host === "vimeo.com") {
      const i = seg.findIndex((s) => /^\d+$/.test(s));
      if (i >= 0) {
        const hash = /^[0-9a-f]{6,}$/i.test(seg[i + 1] || "") ? seg[i + 1] : u.searchParams.get("h");
        return `https://player.vimeo.com/video/${seg[i]}${hash ? `?h=${hash}` : ""}`;
      }
    }
    if (host === "youtu.be" && seg[0]) return `https://www.youtube.com/embed/${seg[0]}`;
    if (host === "youtube.com" || host === "m.youtube.com") {
      if (seg[0] === "watch" && u.searchParams.get("v")) return `https://www.youtube.com/embed/${u.searchParams.get("v")}`;
      if (["live", "shorts"].includes(seg[0]) && seg[1]) return `https://www.youtube.com/embed/${seg[1]}`;
    }
    return raw;
  };
  const embedUrl = (w) => (w.status === "live" && (w.streamMode || "embed") === "embed" && w.streamUrl ? toEmbedUrl(w.streamUrl) : "");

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
      return toEmbedUrl(p.href);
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
  /** First and last name, always kept as separate fields. A single legacy "name" is split for older API clients. */
  const checkPerson = (b, pre = "") => {
    const fk = pre ? `${pre}FirstName` : "firstName", lk = pre ? `${pre}LastName` : "lastName", nk = pre ? `${pre}Name` : "name";
    let firstName, lastName;
    if (b[fk] !== undefined || b[lk] !== undefined) {
      firstName = clip(b[fk], 40);
      lastName = clip(b[lk], 40);
      if (!firstName) throw new HttpError(400, "Please enter a first name");
      if (!lastName) throw new HttpError(400, "Please enter a last name");
    } else {
      ({ firstName, lastName } = splitName(checkName(b[nk])));
      firstName = clip(firstName, 40);
      lastName = clip(lastName, 40);
    }
    return { firstName, lastName, name: `${firstName} ${lastName}`.trim() };
  };
  const checkPassword = (v) => {
    const pw = String(v ?? "");
    if (pw.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
    if (pw.length > 200) throw new HttpError(400, "Password is too long");
    return pw;
  };
  const checkRole = (r, scope) => {
    if (!scopeRoles(scope).includes(r)) throw new HttpError(400, "Unknown role");
    return r;
  };
  const addUser = async ({ name, firstName, lastName, email, password, role, orgId = null }) => {
    if (db.users.some((u) => u.email === email)) throw new HttpError(409, "An account with that email already exists");
    const u = { id: randomUUID(), name, firstName, lastName, email, role, orgId, passHash: await hashPassword(password), disabled: false, createdAt: new Date().toISOString() };
    db.users.push(u);
    store.save();
    return u;
  };
  const leavesNoAdmin = (u, scope, { role, disabled, remove }) =>
    u.role === scopeAdminRole(scope) && !u.disabled && activeAdmins(scope).length === 1 && (remove || (role && role !== u.role) || disabled === true);

  // ---------- route handlers ----------
  async function handleApi(req, res, url) {
    const path = url.pathname.replace(/\/+$/, "");
    const m = req.method;
    let p;

    const cookieToken = parseCookies(req.headers.cookie).sid;
    const session = findSession(db, cookieToken);
    req.user = session?.user || null;
    if (req.user?.orgId && orgOf(req.user.orgId)?.disabled) req.user = null;
    // CSRF: cookie-authenticated writes must carry a header a cross-site form cannot send.
    if (m !== "GET" && req.user && req.headers["x-requested-with"] !== "webinar") throw new HttpError(403, "Missing request header");

    // Image uploads: raw image bytes in, a /uploads/... address out. PNG, JPG, WebP and GIF up to 5 MB.
    if (m === "POST" && path === "/api/uploads") {
      if (!req.user) throw new HttpError(401, "Please sign in");
      if (!uploadDir) throw new HttpError(503, "Uploads aren't available on this server");
      const orgId = isPlatformRole(req.user.role) ? ctxOrg(req) : req.user.orgId;
      if (!(isPlatformRole(req.user.role) ? hasPlat(req.user, "platform.view_all") : has(req.user, "events.manage", orgId) || has(req.user, "webinars.create", orgId))) throw new HttpError(403, "You don't have permission to upload images");
      const buf = await new Promise((resolve, reject) => {
        const chunks = []; let size = 0;
        req.on("data", (c) => { size += c.length; if (size > 5_000_000) { reject(new HttpError(413, "Images can be up to 5 MB")); req.destroy(); } else chunks.push(c); });
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
      });
      const ext = sniffImage(buf);
      if (!ext) throw new HttpError(400, "Please choose a PNG, JPG, WebP or GIF image");
      await mkdir(uploadDir, { recursive: true });
      const name = `${randomUUID()}.${ext}`;
      await writeFile(join(uploadDir, name), buf);
      return send(res, 201, { url: `/uploads/${name}` });
    }

    // Video uploads: raw MP4 or WebM bytes in, a /uploads/... address out. Up to 60 MB.
    if (m === "POST" && path === "/api/uploads/video") {
      if (!req.user) throw new HttpError(401, "Please sign in");
      if (!uploadDir) throw new HttpError(503, "Uploads aren't available on this server");
      const orgId = isPlatformRole(req.user.role) ? ctxOrg(req) : req.user.orgId;
      if (!(isPlatformRole(req.user.role) ? hasPlat(req.user, "platform.view_all") : has(req.user, "events.manage", orgId))) throw new HttpError(403, "You don't have permission to upload videos");
      const buf = await new Promise((resolve, reject) => {
        const chunks = []; let size = 0;
        req.on("data", (c) => { size += c.length; if (size > 60_000_000) { reject(new HttpError(413, "Videos can be up to 60 MB")); req.destroy(); } else chunks.push(c); });
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
      });
      const ext = sniffVideo(buf);
      if (!ext) throw new HttpError(400, "Please choose an MP4 or WebM video");
      await mkdir(uploadDir, { recursive: true });
      const name = `${randomUUID()}.${ext}`;
      await writeFile(join(uploadDir, name), buf);
      return send(res, 201, { url: `/uploads/${name}` });
    }

    // ----- auth -----
    if (m === "GET" && path === "/api/auth/me") {
      const u = req.user;
      const permissions = !u ? ATTENDEE_PERMS : isPlatformRole(u.role) ? [...platPerms(u), ...permsOf(u, null)] : [...permsOf(u, u.orgId)];
      return send(res, 200, {
        user: u ? publicUser(u) : null,
        permissions: [...new Set(permissions)],
        needsSetup: !db.users.some((x) => isPlatformRole(x.role)),
        orgs: activeOrgs().map(publicOrg),
        config: { livekit: !!livekit, email: !!mailer },
      });
    }

    if (m === "POST" && path === "/api/auth/setup") {
      if (db.users.some((x) => isPlatformRole(x.role))) throw new HttpError(409, "Setup is already complete");
      if (!setupLimit.check(clientIp(req))) throw new HttpError(429, "Too many attempts. Try again later.");
      const b = await readBody(req);
      if (!safeEqual(b.setupToken ?? "", adminToken)) {
        setupLimit.fail(clientIp(req));
        throw new HttpError(401, "That setup token is not correct");
      }
      const u = await addUser({ ...checkPerson(b), email: checkEmail(b.email), password: checkPassword(b.password), role: "platform_admin" });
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
      const u = db.users.find((x) => x.email === clip(b.email, 120).toLowerCase() && x.role === "platform_admin");
      if (!u) throw new HttpError(404, "No platform admin account with that email");
      u.passHash = await hashPassword(checkPassword(b.password));
      u.disabled = false;
      destroySessions(db, { userId: u.id });
      store.save();
      startSession(req, res, u);
      return send(res, 200, { user: publicUser(u) });
    }

    if (m === "POST" && path === "/api/auth/signup") {
      const b = await readBody(req);
      const org = orgOf(String(b.orgId ?? ""));
      if (!org || org.disabled) throw new HttpError(400, "Please choose an organisation");
      if (!orgSettings(org.id).allowSignup) throw new HttpError(403, "Sign-ups are turned off for this organisation");
      const u = await addUser({ ...checkPerson(b), email: checkEmail(b.email), password: checkPassword(b.password), role: "attendee", orgId: org.id });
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
      if (!ok || u.disabled || (u.orgId && orgOf(u.orgId)?.disabled)) {
        loginIpLimit.fail(ipKey);
        loginEmailLimit.fail(email);
        throw new HttpError(401, ok && (u.disabled || orgOf(u.orgId)?.disabled) ? "This account has been disabled" : "Incorrect email or password");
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
      if (b.name !== undefined || b.firstName !== undefined || b.lastName !== undefined) Object.assign(req.user, checkPerson(b));
      if (b.newPassword !== undefined) {
        if (!(await verifyPassword(String(b.currentPassword ?? ""), req.user.passHash))) throw new HttpError(403, "Your current password is not correct");
        req.user.passHash = await hashPassword(checkPassword(b.newPassword));
        destroySessions(db, { userId: req.user.id, except: session.h });
      }
      store.save();
      return send(res, 200, { user: publicUser(req.user) });
    }

    // ----- user management (one organisation's members, or platform staff) -----
    if (path === "/api/users" || path.startsWith("/api/users/") || path === "/api/settings") {
      const scope = userScope(req, m !== "GET");

      if (m === "GET" && path === "/api/users") return send(res, 200, db.users.filter((u) => inScope(u, scope)).map(publicUser));

      if (m === "POST" && path === "/api/users") {
        const b = await readBody(req);
        const u = await addUser({ ...checkPerson(b), email: checkEmail(b.email), password: checkPassword(b.password), role: checkRole(b.role || (scope.orgId ? "attendee" : "support"), scope), orgId: scope.orgId });
        return send(res, 201, publicUser(u));
      }

      if ((p = path.match(/^\/api\/users\/([\w-]+)$/))) {
        const u = db.users.find((x) => x.id === p[1] && inScope(x, scope));
        if (!u) throw new HttpError(404, "User not found");
        if (m === "PATCH") {
          const b = await readBody(req);
          const change = { role: b.role !== undefined ? checkRole(b.role, scope) : undefined, disabled: b.disabled };
          if (u.id === req.user.id && (change.disabled === true || (change.role && change.role !== u.role && u.role === scopeAdminRole(scope)))) {
            throw new HttpError(400, "You can't remove your own admin access or disable yourself");
          }
          if (leavesNoAdmin(u, scope, change)) throw new HttpError(400, "There must be at least one active admin");
          if (b.name !== undefined || b.firstName !== undefined || b.lastName !== undefined) Object.assign(u, checkPerson(b));
          if (change.role) u.role = change.role;
          if (change.disabled !== undefined) u.disabled = !!change.disabled;
          if (b.password !== undefined) u.passHash = await hashPassword(checkPassword(b.password));
          if (u.disabled || b.password !== undefined || change.role) destroySessions(db, { userId: u.id });
          store.save();
          return send(res, 200, publicUser(u));
        }
        if (m === "DELETE") {
          if (u.id === req.user.id) throw new HttpError(400, "You can't delete your own account");
          if (leavesNoAdmin(u, scope, { remove: true })) throw new HttpError(400, "There must be at least one active admin");
          db.users.splice(db.users.indexOf(u), 1);
          destroySessions(db, { userId: u.id });
          for (const w of db.webinars) if (w.ownerId === u.id) w.ownerId = req.user.id;
          store.save();
          return send(res, 200, { ok: true });
        }
      }

      if (path === "/api/settings") {
        const view = () =>
          scope.orgId
            ? { ...orgSettings(scope.orgId), catalog: PERMISSIONS, roles: ROLES, scope: "org" }
            : { ...platformSettings(), catalog: PLATFORM_PERMISSIONS, roles: PLATFORM_ROLES, scope: "platform" };
        if (m === "GET") return send(res, 200, view());
        if (m === "PUT") {
          const b = await readBody(req);
          if (scope.orgId) orgOf(scope.orgId).settings = normaliseSettings({ ...orgSettings(scope.orgId), ...b });
          else db.platform = normalisePlatformSettings({ ...platformSettings(), ...b });
          store.save();
          return send(res, 200, view());
        }
      }
    }

    // ----- this organisation's own settings -----
    if (path === "/api/org") {
      const scope = userScope(req, m !== "GET");
      if (!scope.orgId) throw new HttpError(400, "Choose an organisation first");
      const org = orgOf(scope.orgId);
      const view = () => { const { allowSignup, allowGuestRegistration } = orgSettings(org.id); return { id: org.id, name: org.name, slug: org.slug, allowSignup, allowGuestRegistration }; };
      if (m === "GET") return send(res, 200, view());
      if (m === "PATCH") {
        const b = await readBody(req);
        if (b.name !== undefined) {
          const name = clip(b.name, 80);
          if (!name) throw new HttpError(400, "Organisation name is required");
          org.name = name;
        }
        org.settings = normaliseSettings({ ...orgSettings(org.id), ...(b.allowSignup !== undefined && { allowSignup: !!b.allowSignup }), ...(b.allowGuestRegistration !== undefined && { allowGuestRegistration: !!b.allowGuestRegistration }) });
        store.save();
        return send(res, 200, view());
      }
    }

    // ----- organisations (layer 2) -----
    if (m === "GET" && path === "/api/orgs") return send(res, 200, activeOrgs().map(publicOrg));

    if (path === "/api/platform/orgs" || path.startsWith("/api/platform/orgs/")) {
      if (!req.user) throw new HttpError(401, "Please sign in");
      const summary = (o) => ({
        ...publicOrg(o), disabled: !!o.disabled, createdAt: o.createdAt,
        users: db.users.filter((u) => u.orgId === o.id).length,
        admins: db.users.filter((u) => u.orgId === o.id && u.role === "admin").map((u) => ({ name: u.name, email: u.email })),
        events: db.events.filter((e) => e.orgId === o.id).length,
        webinars: db.webinars.filter((w) => w.orgId === o.id).length,
        live: db.webinars.filter((w) => w.orgId === o.id && w.status === "live").length,
        registrations: db.registrations.filter((r) => db.webinars.some((w) => w.id === r.webinarId && w.orgId === o.id)).length,
      });
      if (m === "GET" && path === "/api/platform/orgs") {
        needPlat(req.user, "platform.view_all");
        return send(res, 200, db.orgs.map(summary));
      }
      needPlat(req.user, "platform.manage_orgs");
      if (m === "POST" && path === "/api/platform/orgs") {
        const b = await readBody(req);
        const name = clip(b.name, 80);
        if (!name) throw new HttpError(400, "Organisation name is required");
        let slug = slugify(b.slug || name);
        if (!slug) throw new HttpError(400, "Please use letters or numbers in the name");
        if (db.orgs.some((o) => o.slug === slug)) throw new HttpError(409, "That organisation address is already taken");
        const adminPerson = checkPerson(b, "admin"), adminEmail = checkEmail(b.adminEmail), adminPassword = checkPassword(b.adminPassword);
        if (db.users.some((u) => u.email === adminEmail)) throw new HttpError(409, "An account with that email already exists");
        const org = { id: randomUUID().slice(0, 8), name, slug, disabled: false, createdAt: new Date().toISOString(), settings: normaliseSettings({}) };
        db.orgs.push(org);
        await addUser({ ...adminPerson, email: adminEmail, password: adminPassword, role: "admin", orgId: org.id });
        store.save();
        return send(res, 201, summary(org));
      }
      if ((p = path.match(/^\/api\/platform\/orgs\/([\w-]+)$/)) && m === "PATCH") {
        const org = orgOf(p[1]);
        if (!org) throw new HttpError(404, "Organisation not found");
        const b = await readBody(req);
        if (b.name !== undefined) org.name = clip(b.name, 80) || org.name;
        if (b.disabled !== undefined) {
          org.disabled = !!b.disabled;
          if (org.disabled) for (const u of db.users) if (u.orgId === org.id) destroySessions(db, { userId: u.id });
        }
        store.save();
        return send(res, 200, summary(org));
      }
    }

    // ----- public + attendee endpoints -----
    if (m === "GET" && path === "/api/config") {
      return send(res, 200, { livekit: !!livekit, email: !!mailer });
    }

    if (m === "GET" && path === "/api/webinars") {
      const slug = url.searchParams.get("org");
      const list = db.webinars
        .filter((w) => !orgOf(w.orgId)?.disabled && (!slug || orgOf(w.orgId)?.slug === slug))
        .map(publicWebinar)
        .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
      return send(res, 200, list);
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)$/)) && m === "GET") {
      return send(res, 200, publicWebinar(getWebinar(p[1])));
    }

    // A form has its own public web address (/form/<id>) that anyone can fill in.
    if ((p = path.match(/^\/api\/forms\/([\w-]+)$/)) && m === "GET") {
      const { ev, form } = findForm(p[1]);
      const w = { eventId: ev.id, formId: form.id };
      return send(res, 200, { id: form.id, name: form.name, description: form.description || "", orgName: orgOf(ev.orgId)?.name || "", eventName: ev.name, regFields: fieldsOf(w), regPages: regPagesOf(w) });
    }
    if ((p = path.match(/^\/api\/forms\/([\w-]+)\/submit$/)) && m === "POST") {
      const { ev, form } = findForm(p[1]);
      const b = await readBody(req);
      const w = { eventId: ev.id, formId: form.id };
      const a = b.answers || {};
      const answers = {};
      let firstName = "", lastName = "", email = "";
      for (const f of fieldsOf(w)) {
        const v = answerFor(f, a[f.id]);
        if (!v) continue;
        if (f.id === "sys-firstname") firstName = v;
        else if (f.id === "sys-lastname") lastName = v;
        else if (f.id === "sys-email") email = checkEmail(v);
        else answers[f.id] = v;
      }
      if (!db.formResponses) db.formResponses = [];
      if (db.formResponses.filter((r) => r.formId === form.id).length >= 20000) throw new HttpError(400, "This form is not accepting more responses");
      db.formResponses.push({ id: randomUUID(), formId: form.id, eventId: ev.id, orgId: ev.orgId, firstName, lastName, email, answers, at: new Date().toISOString() });
      store.save();
      return send(res, 200, { ok: true });
    }

    if ((p = path.match(/^\/api\/webinars\/([\w-]+)\/register$/)) && m === "POST") {
      const w = getWebinar(p[1]);
      if (w.status === "ended") throw new HttpError(400, "This webinar has ended");
      const b = await readBody(req);
      let person, email;
      if (req.user) {
        person = { firstName: req.user.firstName || splitName(req.user.name).firstName, lastName: req.user.lastName ?? splitName(req.user.name).lastName, name: req.user.name };
        ({ email } = req.user);
      } else {
        if (!orgSettings(w.orgId).allowGuestRegistration) throw new HttpError(403, "Please sign in or create an account to register");
        if (formDriven(w)) {
          // The form decides what is asked. Name and email come from its questions when it asks them.
          const a = b.answers || {};
          const em = clip(a["sys-email"] ?? b.email, 120);
          if (!em) throw new HttpError(400, "This form has no Email Address question, so guests can't register with it");
          email = checkEmail(em);
          const firstName = clip(a["sys-firstname"] ?? b.firstName, 40), lastName = clip(a["sys-lastname"] ?? b.lastName, 40);
          person = { firstName, lastName, name: [firstName, lastName].filter(Boolean).join(" ") || email.split("@")[0] };
        } else {
          person = checkPerson(b);
          email = checkEmail(b.email);
        }
      }
      if (req.user && (isPlatformRole(req.user.role) || (req.user.orgId === w.orgId && req.user.role !== "attendee"))) return send(res, 200, { token: "", staff: true, name: req.user.name }); // team accounts don't register
      let reg = db.registrations.find((r) => r.webinarId === w.id && r.email === email);
      if (!reg) {
        if (w.registrationOpen === false) throw new HttpError(400, "Registration for this webinar is closed");
        if (w.maxAttendees && regCount(w) >= w.maxAttendees) throw new HttpError(400, "This webinar is full");
        const answers = {};
        for (const f of fieldsOf(w)) {
          if (f.core && req.user) continue; // signed-in people are already known
          const v = answerFor(f, b.answers?.[f.id]);
          if (v && !f.core) answers[f.id] = v;
        }
        reg = { id: randomUUID(), webinarId: w.id, ...person, email, answers, token: randomBytes(18).toString("hex"), at: new Date().toISOString() };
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
      if (w.chatEnabled === false) throw new HttpError(403, "Chat is turned off for this webinar");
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
      if (w.qaEnabled === false) throw new HttpError(403, "Q&A is turned off for this webinar");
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

    // Where a signed-in registrant should land: the event they registered for most recently, else their organisation's latest event.
    if (m === "GET" && path === "/api/me/landing") {
      if (!req.user) return send(res, 200, { eventId: null });
      const regs = db.registrations.filter((r) => r.userId === req.user.id || r.email === req.user.email).sort((a, b) => new Date(b.at) - new Date(a.at));
      for (const r of regs) {
        const w = db.webinars.find((x) => x.id === r.webinarId);
        const ev = w?.eventId && eventOf(w.eventId);
        if (ev && !orgOf(ev.orgId)?.disabled) return send(res, 200, { eventId: ev.id });
      }
      const mine = req.user.orgId ? db.events.filter((e) => e.orgId === req.user.orgId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0] : null;
      return send(res, 200, { eventId: mine?.id || null });
    }

    // ----- events (layer 3): groups of webinars inside an organisation -----
    // The main Participate page (where people land at the bare web address) is edited like an event's public page.
    if (m === "GET" && path === "/api/events/site") return send(res, 200, siteView());
    if (m === "PATCH" && path === "/api/admin/events/site") {
      if (!req.user) throw new HttpError(401, "Please sign in");
      needPlat(req.user, "platform.manage_orgs");
      const b = await readBody(req);
      if (b.reset === true) {
        if (db.platform) delete db.platform.site;
        store.save();
      } else if (b.page !== undefined) {
        if (!db.platform) db.platform = {};
        db.platform.site = { page: cleanPage(b.page || {}) };
        store.save();
      }
      return send(res, 200, siteView());
    }

    if (m === "GET" && (p = path.match(/^\/api\/events\/([\w-]+)$/))) {
      const ev = eventOf(p[1]);
      if (!ev || orgOf(ev.orgId)?.disabled) throw new HttpError(404, "Event not found");
      const list = db.webinars.filter((w) => w.eventId === ev.id).map(publicWebinar).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
      return send(res, 200, { ...publicEvent(ev), webinars: list });
    }

    if (path === "/api/admin/events" || path.startsWith("/api/admin/events/")) {
      if (!req.user) throw new HttpError(401, "Please sign in");
      if (m === "GET" && path === "/api/admin/events") {
        const orgId = ctxOrg(req);
        const list = db.events
          .filter((e) => !orgId || e.orgId === orgId)
          .filter((e) => hasPlat(req.user, "platform.view_all") || (!isPlatformRole(req.user.role) && req.user.orgId === e.orgId && (has(req.user, "events.manage", e.orgId) || has(req.user, "webinars.create", e.orgId) || has(req.user, "webinars.manage_own", e.orgId))))
          .map((e) => ({
            ...publicEvent(e),
            webinars: db.webinars.filter((w) => w.eventId === e.id).length,
            live: db.webinars.filter((w) => w.eventId === e.id && w.status === "live").length,
          }));
        return send(res, 200, list);
      }
      if (m === "POST" && path === "/api/admin/events") {
        const orgId = ctxOrg(req, { required: true });
        need(req.user, "events.manage", orgId);
        const ev = { id: randomUUID().slice(0, 8), orgId, ownerId: req.user.id, createdAt: new Date().toISOString() };
        applyEvent(ev, await readBody(req), true);
        db.events.push(ev);
        store.save();
        return send(res, 201, publicEvent(ev));
      }
      if ((p = path.match(/^\/api\/admin\/events\/([\w-]+)\/email(?:\/(test|templates)(?:\/([\w-]+))?)?$/))) {
        const ev = eventOf(p[1]);
        if (!ev) throw new HttpError(404, "Event not found");
        need(req.user, "events.manage", ev.orgId);
        const hooks = db.webinars.filter((w) => w.eventId === ev.id);
        const people = (webinarId) => {
          const seen = new Map();
          for (const w of hooks) {
            if (webinarId !== "all" && w.id !== webinarId) continue;
            for (const r of orgRegs(w)) if (r.email && !seen.has(r.email.toLowerCase())) seen.set(r.email.toLowerCase(), { name: r.name || "", email: r.email, webinar: w, reg: r });
          }
          return [...seen.values()];
        };
        const colour = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v).toLowerCase() : "");
        const mailUrl = (v) => { const u = clip(v, 500); if (!u || /^\{link\}$/.test(u) || UPLOAD_URL.test(u) || MEDIA_URL.test(u) || /^(https?:\/\/|mailto:)/i.test(u)) return u; throw new HttpError(400, "Links must start with https:// (or be {link})"); };
        const cleanEmail = (d) => {
          d = d && typeof d === "object" ? d : {};
          const blocks = (Array.isArray(d.blocks) ? d.blocks : []).slice(0, 60).filter((b) => b && BLOCK_TYPES.includes(b.type)).map((b) => {
            const o = { id: clip(b.id, 20) || randomUUID().slice(0, 8), type: b.type, hidden: !!b.hidden };
            if (b.type === "heading") Object.assign(o, { text: clip(b.text, 200), size: ["large", "medium", "small"].includes(b.size) ? b.size : "medium", align: ["left", "center", "right"].includes(b.align) ? b.align : "left" });
            if (b.type === "text") Object.assign(o, { body: String(b.body ?? "").slice(0, 6000), align: ["left", "center", "right"].includes(b.align) ? b.align : "left" });
            if (b.type === "image") Object.assign(o, { url: mailUrl(b.url), link: mailUrl(b.link), alt: clip(b.alt, 200), full: !!b.full });
            if (b.type === "button") Object.assign(o, { label: clip(b.label, 60), url: mailUrl(b.url), align: ["left", "center", "right"].includes(b.align) ? b.align : "center" });
            if (b.type === "webinar") Object.assign(o, { label: clip(b.label, 60), button: clip(b.button, 60) });
            if (b.type === "columns") Object.assign(o, { left: String(b.left ?? "").slice(0, 3000), right: String(b.right ?? "").slice(0, 3000) });
            if (b.type === "spacer") o.height = Math.min(120, Math.max(8, Math.round(Number(b.height) || 24)));
            if (b.type === "footer") o.text = String(b.text ?? "").slice(0, 1000);
            return o;
          });
          return { subject: clip(d.subject, 150), preheader: clip(d.preheader, 200), accent: colour(d.accent), bg: colour(d.bg), cardBg: colour(d.cardBg), ink: colour(d.ink), font: ["sans", "serif", "mono"].includes(d.font) ? d.font : "sans", blocks };
        };
        const vars = (x) => ({ name: (x.name || "").split(" ")[0] || "there", webinar: x.webinar?.title || "", date: x.webinar ? when(x.webinar.startsAt) : "", link: x.webinar && x.reg ? joinLink(x.webinar, x.reg) : "" });
        const base = publicUrl;
        const templates = () => (db.emailTemplates || []).filter((t) => t.eventId === ev.id);
        if (p[2] === "templates") {
          db.emailTemplates = db.emailTemplates || [];
          if (m === "GET") return send(res, 200, templates().map((t) => ({ id: t.id, name: t.name, design: t.design, updatedAt: t.updatedAt })));
          const b = m === "POST" || m === "PUT" ? await readBody(req) : {};
          if (m === "POST" && !p[3]) {
            if (templates().length >= 100) throw new HttpError(400, "That's the most saved emails an event can hold");
            const t = { id: randomUUID().slice(0, 8), eventId: ev.id, name: clip(b.name, 80) || "Untitled email", design: cleanEmail(b.design), updatedAt: new Date().toISOString() };
            db.emailTemplates.push(t); store.save();
            return send(res, 201, { id: t.id, name: t.name, design: t.design, updatedAt: t.updatedAt });
          }
          const t = templates().find((x) => x.id === p[3]);
          if (!t) throw new HttpError(404, "Saved email not found");
          if (m === "PUT") { t.name = clip(b.name, 80) || t.name; t.design = cleanEmail(b.design); t.updatedAt = new Date().toISOString(); store.save(); return send(res, 200, { id: t.id, name: t.name, design: t.design, updatedAt: t.updatedAt }); }
          if (m === "DELETE") { db.emailTemplates.splice(db.emailTemplates.indexOf(t), 1); store.save(); return send(res, 200, { ok: true }); }
        }
        if (p[2] === "test" && m === "POST") {
          if (!mailer) throw new HttpError(400, "Email is not set up on this server yet. Ask the platform owner to add the email key.");
          const b = await readBody(req); const d = cleanEmail(b.design);
          const w = hooks.find((x) => x.id === b.audience) || hooks[0];
          const r = renderEmail(d, vars({ name: req.user.name, webinar: w, reg: w ? { token: "sample" } : null }), base);
          await mailer({ to: req.user.email, subject: "[Test] " + (d.subject || "(no subject)"), text: r.text, html: r.html });
          return send(res, 200, { ok: true, to: req.user.email });
        }
        if (m === "GET") {
          return send(res, 200, {
            configured: !!mailer,
            audiences: [{ id: "all", label: "Everyone registered for this event", count: people("all").length }, ...hooks.map((w) => ({ id: w.id, label: w.title, count: people(w.id).length }))],
            log: (db.emailLog || []).filter((x) => x.eventId === ev.id).slice(-30).reverse(),
          });
        }
        if (m === "POST") {
          if (!mailer) throw new HttpError(400, "Email is not set up on this server yet. Ask the platform owner to add the email key.");
          const b = await readBody(req);
          const design = b.design ? cleanEmail(b.design) : null;
          const subject = clip(design ? design.subject : b.subject, 150);
          const text = String(b.body ?? "").trim().slice(0, 8000);
          if (!subject) throw new HttpError(400, "Please add a subject");
          if (design ? !design.blocks.some((x) => !x.hidden) : !text) throw new HttpError(400, "Please add something to the email");
          const aud = String(b.audience || "all");
          if (aud !== "all" && !hooks.some((w) => w.id === aud)) throw new HttpError(400, "Choose who to send to");
          const list = people(aud).slice(0, 2000);
          if (!list.length) throw new HttpError(400, "Nobody has registered yet, so there is nobody to email");
          const jobs = list.map((x) => {
            if (design) { const r = renderEmail(design, vars(x), base); return { to: x.email, subject, text: r.text, html: r.html }; }
            const first = vars(x).name; const link = b.includeLink ? `\n\nYour personal join link for "${x.webinar.title}":\n${joinLink(x.webinar, x.reg)}` : "";
            return { to: x.email, subject, text: text.replaceAll("{name}", first) + link };
          });
          // Providers limit how fast mail can be sent, so a big list goes out steadily in the background.
          (async () => { for (let i = 0; i < jobs.length; i++) { try { await mailer(jobs[i]); } catch (e) { console.error("[email]", e.message); } if (i < jobs.length - 1) await new Promise((r) => setTimeout(r, 550)); } })();
          db.emailLog = db.emailLog || [];
          const entry = { id: randomUUID().slice(0, 8), eventId: ev.id, subject, audience: aud === "all" ? "Everyone in the event" : hooks.find((w) => w.id === aud).title, count: list.length, by: req.user.name, at: new Date().toISOString() };
          db.emailLog.push(entry);
          if (db.emailLog.length > 500) db.emailLog.splice(0, db.emailLog.length - 500);
          store.save();
          return send(res, 200, { ok: true, sent: list.length, entry });
        }
      }
      if ((p = path.match(/^\/api\/admin\/events\/([\w-]+)$/))) {
        const ev = eventOf(p[1]);
        if (!ev) throw new HttpError(404, "Event not found");
        need(req.user, "events.manage", ev.orgId);
        if (m === "PATCH") {
          applyEvent(ev, await readBody(req), false);
          store.save();
          return send(res, 200, publicEvent(ev));
        }
        if (m === "DELETE") {
          for (const w of db.webinars) if (w.eventId === ev.id) w.eventId = null; // webinars are kept, just ungrouped
          db.events.splice(db.events.indexOf(ev), 1);
          store.save();
          return send(res, 200, { ok: true });
        }
      }
    }

    // ----- host / moderator endpoints (permission checked per webinar) -----
    if (path.startsWith("/api/admin")) {
      if (!req.user) throw new HttpError(401, "Please sign in");

      if (m === "GET" && path === "/api/admin/webinars") {
        const orgId = ctxOrg(req);
        const evq = url.searchParams.get("event");
        const list = db.webinars.filter((w) => (!orgId || w.orgId === orgId) && (!evq || w.eventId === evq) && canSee(req.user, w));
        return send(res, 200, list.map((w) => ({ ...publicWebinar(w), registered: regCount(w), streamUrl: w.streamUrl, ownerId: w.ownerId })).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)));
      }

      // Data Hub: every registration across the webinars this person may see.
      if (m === "GET" && path === "/api/admin/registrations") {
        const orgId = ctxOrg(req);
        const evq = url.searchParams.get("event");
        const ws = db.webinars.filter((w) => (!orgId || w.orgId === orgId) && (!evq || w.eventId === evq) && canSee(req.user, w) && has(req.user, "registrants.view", w.orgId));
        const byId = new Map(ws.map((w) => [w.id, w]));
        const tes = new Map(); const rows = db.registrations.filter((r) => { const w = byId.get(r.webinarId); if (!w) return false; if (!tes.has(w.orgId)) tes.set(w.orgId, teamEmails(w.orgId)); return !isTeamReg(r, w, tes.get(w.orgId)); }).map((r) => {
          const w = byId.get(r.webinarId);
          return { id: r.id, canEdit: canManage(req.user, w), name: r.name, firstName: r.firstName ?? splitName(r.name).firstName, lastName: r.lastName ?? splitName(r.name).lastName, email: r.email, answers: r.answers || {}, at: r.at, webinarId: w.id, webinar: w.title, startsAt: w.startsAt, eventId: w.eventId || null, event: w.eventId ? eventOf(w.eventId)?.name || "" : "", orgId: w.orgId, org: orgOf(w.orgId)?.name || "" };
        }).sort((a, b) => new Date(b.at) - new Date(a.at));
        // People who filled in a form on its own web address are registrants of that form's event too.
        const sources = ws.map((w) => ({ id: w.id, title: w.title, startsAt: w.startsAt, status: w.status, eventId: w.eventId || null, regFields: fieldsOf(w).filter((f) => !f.core) }));
        for (const ev of db.events) {
          if ((orgId && ev.orgId !== orgId) || (evq && ev.id !== evq) || !has(req.user, "registrants.view", ev.orgId)) continue;
          if (!isPlatformRole(req.user.role) && req.user.orgId !== ev.orgId) continue;
          const te = teamEmails(ev.orgId);
          for (const form of ev.forms || []) {
            const sid = `form:${form.id}`;
            const mine = (db.formResponses || []).filter((r) => r.formId === form.id && !(r.email && te.has(r.email)));
            if (!mine.length && !evq) continue;
            sources.push({ id: sid, title: `Form: ${form.name}`, startsAt: "", status: "form", eventId: ev.id, regFields: fieldsOf({ eventId: ev.id, formId: form.id }).filter((f) => !f.core) });
            for (const r of mine) rows.push({ id: r.id, canEdit: true, name: [r.firstName, r.lastName].filter(Boolean).join(" "), firstName: r.firstName || "", lastName: r.lastName || "", email: r.email || "", answers: r.answers || {}, at: r.at, webinarId: sid, webinar: `Form: ${form.name}`, startsAt: "", eventId: ev.id, event: ev.name, orgId: ev.orgId, org: orgOf(ev.orgId)?.name || "" });
          }
        }
        rows.sort((a, b) => new Date(b.at) - new Date(a.at));
        return send(res, 200, { rows, webinars: sources });
      }

      // Edit one registration record (all of its data).
      // Edit one form response (someone who filled in a form on its own web address).
      if ((p = path.match(/^\/api\/admin\/form-responses\/([\w-]+)$/)) && m === "PATCH") {
        const r = (db.formResponses || []).find((x) => x.id === p[1]);
        const ev = r && db.events.find((e) => e.id === r.eventId);
        if (!ev || (!isPlatformRole(req.user.role) && req.user.orgId !== ev.orgId)) throw new HttpError(404, "Record not found");
        need(req.user, "registrants.view", ev.orgId);
        const b = await readBody(req);
        if (b.firstName !== undefined) r.firstName = clip(b.firstName, 40);
        if (b.lastName !== undefined) r.lastName = clip(b.lastName, 40);
        if (b.email !== undefined) r.email = clip(b.email, 120) ? checkEmail(b.email) : "";
        if (b.answers !== undefined) {
          const answers = {};
          for (const f of fieldsOf({ eventId: ev.id, formId: r.formId })) {
            if (f.core) continue;
            const v = clip(b.answers?.[f.id], 300);
            if (v) answers[f.id] = v;
          }
          r.answers = answers;
        }
        store.save();
        return send(res, 200, { ok: true });
      }

      if ((p = path.match(/^\/api\/admin\/registrations\/([\w-]+)$/)) && m === "PATCH") {
        const reg = db.registrations.find((x) => x.id === p[1]);
        const w = reg && db.webinars.find((x) => x.id === reg.webinarId);
        if (!w || !canSee(req.user, w)) throw new HttpError(404, "Registration not found");
        need(req.user, "registrants.view", w.orgId);
        if (!canManage(req.user, w)) throw new HttpError(403, "You can only edit registrations for webinars you manage");
        const b = await readBody(req);
        if (b.firstName !== undefined || b.lastName !== undefined) Object.assign(reg, checkPerson({ firstName: b.firstName ?? reg.firstName, lastName: b.lastName ?? reg.lastName }));
        if (b.email !== undefined) {
          const email = checkEmail(b.email);
          if (db.registrations.some((x) => x.webinarId === w.id && x.id !== reg.id && x.email === email)) throw new HttpError(409, "Someone is already registered with that email");
          reg.email = email;
        }
        if (b.answers !== undefined) {
          const answers = {};
          for (const f of fieldsOf(w)) {
            if (f.core) continue;
            const v = answerFor(f, b.answers?.[f.id]);
            if (v) answers[f.id] = v;
          }
          reg.answers = answers;
        }
        store.save();
        return send(res, 200, { ok: true });
      }

      if (m === "POST" && path === "/api/admin/webinars") {
        const orgId = ctxOrg(req, { required: true });
        need(req.user, "webinars.create", orgId);
        const b = await readBody(req);
        const title = clip(b.title, 120);
        if (!title) throw new HttpError(400, "Title is required");
        const startsAt = new Date(b.startsAt);
        if (isNaN(startsAt)) throw new HttpError(400, "A valid start date/time is required");
        const mode = validMode(b.streamMode);
        if (mode === "livekit") need(req.user, "stream.broadcast", orgId);
        const w = {
          id: randomUUID().slice(0, 8),
          orgId,
          ownerId: req.user.id,
          title,
          description: clip(b.description, 2000),
          host: clip(b.host, 80) || req.user.name,
          startsAt: startsAt.toISOString(),
          streamUrl: validStreamUrl(clip(b.streamUrl, 500)),
          streamMode: mode,
          status: "scheduled",
          eventId: checkEvent(b.eventId, orgId),
        };
        applyCustom(w, b);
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
            if (w.streamMode === "livekit") need(req.user, "stream.broadcast", w.orgId);
          }
          applyCustom(w, b);
          if (b.eventId !== undefined) { w.eventId = checkEvent(b.eventId, w.orgId); if (w.formId && !(eventOf(w.eventId)?.forms || []).some((f) => f.id === w.formId)) w.formId = ""; }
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

      if ((p = path.match(/^\/api\/admin\/forms\/([\w-]+)\/responses(\.csv)?$/)) && m === "GET") {
        const { ev, form } = findForm(p[1]);
        need(req.user, "registrants.view", ev.orgId);
        const fields = fieldsOf({ eventId: ev.id, formId: form.id });
        const rows = (db.formResponses || []).filter((r) => r.formId === form.id);
        if (!p[2]) return send(res, 200, { count: rows.length });
        const cell = (v) => `"${String(v ?? "").replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
        const csv = [["first_name", "last_name", "email", ...fields.filter((f) => !f.core).map((f) => f.label), "submitted_at"].map(cell).join(","), ...rows.map((r) => [r.firstName, r.lastName, r.email, ...fields.filter((f) => !f.core).map((f) => r.answers[f.id] || ""), r.at].map(cell).join(","))].join("\n");
        return send(res, 200, csv, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="form-${form.id}.csv"` });
      }
      if ((p = path.match(/^\/api\/admin\/webinars\/([\w-]+)\/registrants(\.csv)?$/)) && m === "GET") {
        const w = getWebinar(p[1]);
        if (!canSee(req.user, w)) throw new HttpError(403, "You can only manage your own webinars");
        need(req.user, "registrants.view", w.orgId);
        const fields = fieldsOf(w).filter((f) => !f.core);
        const rows = orgRegs(w).map(({ name, firstName, lastName, email, at, answers }) => ({ name, firstName: firstName ?? splitName(name).firstName, lastName: lastName ?? splitName(name).lastName, email, at, answers: answers || {} }));
        if (!p[2]) return send(res, 200, rows);
        // Prefix cells starting with = + - @ to avoid spreadsheet formula injection.
        const cell = (v) => {
          let s = String(v);
          if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
          return `"${s.replace(/"/g, '""')}"`;
        };
        const csv = [["first_name", "last_name", "email", ...fields.map((f) => f.label), "registered_at"].map(cell).join(","), ...rows.map((r) => [r.firstName, r.lastName, r.email, ...fields.map((f) => r.answers[f.id] || ""), r.at].map(cell).join(","))].join("\n");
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
      const type = MIME[extname(file)] || "application/octet-stream";
      const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
      if (rg && extname(file) === ".mp4") { // lets videos start quickly and be skipped through
        const start = rg[1] === "" ? Math.max(0, buf.length - Number(rg[2])) : Number(rg[1]);
        const end = rg[1] === "" || rg[2] === "" ? buf.length - 1 : Math.min(Number(rg[2]), buf.length - 1);
        if (start > end || start >= buf.length) { res.writeHead(416, { "Content-Range": `bytes */${buf.length}` }); return res.end(); }
        res.writeHead(206, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${buf.length}`, "Content-Length": end - start + 1 });
        return res.end(buf.subarray(start, end + 1));
      }
      res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes" });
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
      else if (url.pathname.startsWith("/uploads/")) {
        const name = url.pathname.slice(1 + "uploads/".length);
        if (!uploadDir || !UPLOAD_URL.test(`/uploads/${name}`)) return send(res, 404, "Not found");
        try {
          const buf = await readFile(join(uploadDir, name));
          const type = UPLOAD_MIME[extname(name).slice(1)];
          const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
          if (rg && type.startsWith("video/")) {
            const start = rg[1] === "" ? Math.max(0, buf.length - Number(rg[2])) : Number(rg[1]);
            const end = rg[1] === "" || rg[2] === "" ? buf.length - 1 : Math.min(Number(rg[2]), buf.length - 1);
            if (start > end || start >= buf.length) { res.writeHead(416, { "Content-Range": `bytes */${buf.length}` }); return res.end(); }
            res.writeHead(206, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${buf.length}`, "Content-Length": end - start + 1 });
            return res.end(buf.subarray(start, end + 1));
          }
          res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=31536000, immutable" });
          res.end(buf);
        } catch { send(res, 404, "Not found"); }
      }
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
