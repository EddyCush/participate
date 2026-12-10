import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Store } from "./store.js";
import { createApp } from "./app.js";
import { signLiveKitToken } from "./livekit.js";

import { tmpdir } from "node:os";
import { join } from "node:path";
const SETUP = "setup-token";
const PW = "correct horse battery";

/** Minimal HTTP client with a cookie jar, so each instance acts as one signed-in browser. */
class Client {
  constructor(base) {
    this.base = base;
    this.cookie = "";
  }
  async call(path, { method = "GET", body, headers = {}, csrf = true } = {}) {
    const h = { "Content-Type": "application/json", ...headers };
    if (this.cookie) h.Cookie = this.cookie;
    if (csrf && method !== "GET") h["X-Requested-With"] = "webinar";
    const res = await fetch(this.base + path, { method, headers: h, body: body && JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0].replace(/^sid=$/, "");
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, res };
  }
}

let server, base, admin, store, oa, ORG;
const newClient = () => new Client(base);

before(async () => {
  store = new Store(null);
  server = createApp({ store, adminToken: SETUP, uploadDir: join(tmpdir(), `up-${Date.now()}`) });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  admin = newClient();
});
after(() => {
  server.closeAllConnections?.();
  server.close();
});

async function makeUser(role, name = role) {
  const email = `${name}-${Math.random().toString(36).slice(2, 7)}@example.com`;
  const r = await oa.call("/api/users", { method: "POST", body: { name, email, password: PW, role } });
  assert.equal(r.status, 201, r.text);
  const c = newClient();
  const l = await c.call("/api/auth/login", { method: "POST", body: { email, password: PW } });
  assert.equal(l.status, 200);
  return { c, id: r.json.id, email };
}

test("first-run setup creates the admin, then locks", async () => {
  assert.equal((await admin.call("/api/auth/me")).json.needsSetup, true);
  const bad = await admin.call("/api/auth/setup", { method: "POST", body: { setupToken: "nope", name: "A", email: "a@example.com", password: PW } });
  assert.equal(bad.status, 401);
  const weak = await admin.call("/api/auth/setup", { method: "POST", body: { setupToken: SETUP, name: "A", email: "a@example.com", password: "short" } });
  assert.equal(weak.status, 400);
  const ok = await admin.call("/api/auth/setup", { method: "POST", body: { setupToken: SETUP, name: "Ada", email: "Ada@Example.com", password: PW } });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.user.role, "platform_admin");
  assert.equal(ok.json.user.passHash, undefined, "never exposes the password hash");
  const me = (await admin.call("/api/auth/me")).json;
  assert.equal(me.user.email, "ada@example.com");
  assert.equal(me.needsSetup, false);
  assert.ok(me.permissions.includes("platform.manage_staff"));
  assert.equal((await newClient().call("/api/auth/setup", { method: "POST", body: { setupToken: SETUP, name: "B", email: "b@example.com", password: PW } })).status, 409);

  // layer 2: the platform creates an organisation and its first admin
  const org = await admin.call("/api/platform/orgs", { method: "POST", body: { name: "Acme Corp", adminName: "Olga", adminEmail: "olga@acme.test", adminPassword: PW } });
  assert.equal(org.status, 201, org.text);
  assert.equal(org.json.slug, "acme-corp");
  ORG = org.json;
  oa = newClient();
  assert.equal((await oa.call("/api/auth/login", { method: "POST", body: { email: "olga@acme.test", password: PW } })).status, 200);
  assert.equal((await oa.call("/api/auth/me")).json.user.orgId, ORG.id);
});

test("login, logout, wrong password, CSRF header", async () => {
  const u = await makeUser("attendee", "Lou");
  assert.equal((await u.c.call("/api/auth/me")).json.user.name, "Lou");
  const wrong = await newClient().call("/api/auth/login", { method: "POST", body: { email: u.email, password: "wrong-password-1" } });
  assert.equal(wrong.status, 401);
  const unknown = await newClient().call("/api/auth/login", { method: "POST", body: { email: "ghost@example.com", password: "wrong-password-1" } });
  assert.equal(unknown.json.error, wrong.json.error, "same message whether or not the account exists");
  // a signed-in write without the custom header is refused
  assert.equal((await u.c.call("/api/auth/logout", { method: "POST", csrf: false })).status, 403);
  assert.equal((await u.c.call("/api/auth/logout", { method: "POST" })).status, 200);
  assert.equal((await u.c.call("/api/auth/me")).json.user, null);
});

test("login attempts are rate limited per account", async () => {
  const u = await makeUser("attendee", "Rate");
  let last;
  for (let i = 0; i < 9; i++) last = await newClient().call("/api/auth/login", { method: "POST", body: { email: u.email, password: "wrong-password-1" } });
  assert.equal(last.status, 429);
});

test("roles gate who can create and manage webinars", async () => {
  const attendee = await makeUser("attendee", "Al");
  const host1 = await makeUser("host", "Hana");
  const host2 = await makeUser("host", "Hugo");
  const mod = await makeUser("moderator", "Mo");
  const body = { title: "Talk", startsAt: "2030-01-01T10:00:00Z" };

  assert.equal((await newClient().call("/api/admin/webinars", { method: "POST", body })).status, 401);
  assert.equal((await attendee.c.call("/api/admin/webinars", { method: "POST", body })).status, 403);
  assert.equal((await mod.c.call("/api/admin/webinars", { method: "POST", body })).status, 403);

  const w = (await host1.c.call("/api/admin/webinars", { method: "POST", body })).json;
  assert.equal(w.ownerId, host1.id);
  // hosts manage only their own
  assert.equal((await host2.c.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } })).status, 403);
  assert.equal((await host2.c.call(`/api/admin/webinars/${w.id}/registrants`)).status, 403);
  assert.equal((await host2.c.call("/api/admin/webinars")).json.length, 0);
  assert.equal((await host1.c.call("/api/admin/webinars")).json.length, 1);
  // admin manages everything
  assert.equal((await oa.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } })).status, 200);
  // moderator can't manage
  assert.equal((await mod.c.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "ended" } })).status, 403);
  await oa.call(`/api/admin/webinars/${w.id}`, { method: "DELETE" });
});

test("chat, Q&A and moderation by role; moderators work on any webinar", async () => {
  const host = await makeUser("host", "Hal");
  const mod = await makeUser("moderator", "Mia");
  const member = await makeUser("attendee", "Ann");
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "Live", startsAt: "2030-01-01T10:00:00Z" } })).json;

  // account holder must register before entering; then can chat once live
  assert.equal((await member.c.call(`/api/webinars/${w.id}/room`)).status, 401);
  assert.equal((await member.c.call(`/api/webinars/${w.id}/register`, { method: "POST", body: {} })).status, 200);
  assert.equal((await member.c.call(`/api/webinars/${w.id}/room`)).status, 200);
  assert.equal((await member.c.call(`/api/webinars/${w.id}/messages`, { method: "POST", body: { text: "early" } })).status, 400, "chat closed until live");
  await host.c.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } });

  const msg = (await member.c.call(`/api/webinars/${w.id}/messages`, { method: "POST", body: { text: "<b>hi</b>" } })).json;
  assert.equal(msg.name, "Ann");
  const q = (await member.c.call(`/api/webinars/${w.id}/questions`, { method: "POST", body: { text: "Why?" } })).json;
  assert.equal((await member.c.call(`/api/webinars/${w.id}/questions/${q.id}/upvote`, { method: "POST" })).json.votes.length, 1);

  // attendees can't moderate; host (owner) and moderator can
  assert.equal((await member.c.call(`/api/admin/webinars/${w.id}/questions/${q.id}`, { method: "PATCH", body: { answered: true } })).status, 403);
  assert.equal((await mod.c.call(`/api/admin/webinars/${w.id}/questions/${q.id}`, { method: "PATCH", body: { answered: true } })).json.answered, true);
  assert.equal((await mod.c.call(`/api/admin/webinars/${w.id}/messages/${msg.id}`, { method: "DELETE" })).status, 200);
  const room = (await mod.c.call(`/api/webinars/${w.id}/room`)).json;
  assert.equal(room.me.canModerate, true);
  assert.equal(room.me.isHost, false);
  assert.equal((await host.c.call(`/api/webinars/${w.id}/room`)).json.me.isHost, true);
});

test("the permission matrix is editable and enforced; admin role is locked", async () => {
  const s = (await oa.call("/api/settings")).json;
  assert.ok(s.catalog["chat.post"]);
  const muted = { ...s.rolePermissions, attendee: s.rolePermissions.attendee.filter((p) => p !== "chat.post"), admin: [] };
  const saved = (await oa.call("/api/settings", { method: "PUT", body: { rolePermissions: muted } })).json;
  assert.equal(saved.rolePermissions.admin.length, Object.keys(s.catalog).length, "admin keeps every permission");
  assert.ok(!saved.rolePermissions.attendee.includes("chat.post"));

  const host = await makeUser("host", "Hera");
  const member = await makeUser("attendee", "Gus");
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "T", startsAt: "2030-01-01T10:00:00Z" } })).json;
  await member.c.call(`/api/webinars/${w.id}/register`, { method: "POST", body: {} });
  await host.c.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } });
  assert.equal((await member.c.call(`/api/webinars/${w.id}/messages`, { method: "POST", body: { text: "hi" } })).status, 403);

  // non-admins can't read or change settings or users
  assert.equal((await host.c.call("/api/settings")).status, 403);
  assert.equal((await host.c.call("/api/users")).status, 403);
  await oa.call("/api/settings", { method: "PUT", body: { rolePermissions: s.rolePermissions } });
});

test("guest registration and sign-up switches", async () => {
  const host = await makeUser("host", "Hope");
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "G", startsAt: "2030-01-01T10:00:00Z" } })).json;
  const guest = newClient();
  assert.equal((await guest.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Gina", email: "gina@example.com" } })).status, 200);

  await oa.call("/api/settings", { method: "PUT", body: { allowGuestRegistration: false, allowSignup: false } });
  assert.equal((await newClient().call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Gus", email: "gus@example.com" } })).status, 403);
  assert.equal((await newClient().call("/api/auth/signup", { method: "POST", body: { name: "X", email: "x@example.com", password: PW, orgId: ORG.id } })).status, 403);

  await oa.call("/api/settings", { method: "PUT", body: { allowGuestRegistration: true, allowSignup: true } });
  const su = newClient();
  const r = await su.call("/api/auth/signup", { method: "POST", body: { name: "Sue", email: "sue@example.com", password: PW, orgId: ORG.id } });
  assert.equal(r.status, 201);
  assert.equal(r.json.user.orgId, ORG.id);
  assert.equal((await newClient().call("/api/auth/signup", { method: "POST", body: { name: "Z", email: "z@example.com", password: PW } })).status, 400, "an organisation is required");
  assert.equal(r.json.user.role, "attendee", "self-signup never grants more than attendee");
  assert.equal((await su.call("/api/auth/signup", { method: "POST", body: { name: "Sue", email: "sue@example.com", password: PW, orgId: ORG.id } })).status, 409);
});

test("user management guards: disable, last admin, self-protection", async () => {
  const u = await makeUser("host", "Dee");
  assert.equal((await u.c.call("/api/auth/me")).json.user.name, "Dee");
  assert.equal((await oa.call(`/api/users/${u.id}`, { method: "PATCH", body: { disabled: true } })).status, 200);
  assert.equal((await u.c.call("/api/auth/me")).json.user, null, "disabling ends their sessions");
  assert.equal((await newClient().call("/api/auth/login", { method: "POST", body: { email: u.email, password: PW } })).status, 401);
  await oa.call(`/api/users/${u.id}`, { method: "PATCH", body: { disabled: false } });
  assert.equal((await u.c.call("/api/auth/login", { method: "POST", body: { email: u.email, password: PW } })).status, 200);

  const me = (await oa.call("/api/auth/me")).json.user;
  assert.equal((await oa.call(`/api/users/${u.id}`, { method: "PATCH", body: { role: "platform_admin" } })).status, 400, "org admins can't hand out platform roles");
  assert.equal((await oa.call(`/api/users/${me.id}`, { method: "PATCH", body: { role: "attendee" } })).status, 400);
  assert.equal((await oa.call(`/api/users/${me.id}`, { method: "DELETE" })).status, 400);
  assert.equal((await oa.call(`/api/users/${u.id}`, { method: "PATCH", body: { role: "wizard" } })).status, 400);

  // changing your own password needs the current one and keeps you signed in
  const bad = await u.c.call("/api/auth/account", { method: "PATCH", body: { currentPassword: "nope-nope-nope", newPassword: "another long password" } });
  assert.equal(bad.status, 403);
  const good = await u.c.call("/api/auth/account", { method: "PATCH", body: { currentPassword: PW, newPassword: "another long password" } });
  assert.equal(good.status, 200);
  assert.equal((await u.c.call("/api/auth/me")).json.user.name, "Dee", "stays signed in after changing password");
  assert.equal((await newClient().call("/api/auth/login", { method: "POST", body: { email: u.email, password: "another long password" } })).status, 200);
});

test("recovery with the server token restores admin access", async () => {
  const me = (await admin.call("/api/auth/me")).json.user;
  const c = newClient();
  assert.equal((await c.call("/api/auth/recover", { method: "POST", body: { setupToken: "wrong", email: me.email, password: "a brand new password" } })).status, 401);
  assert.equal((await c.call("/api/auth/recover", { method: "POST", body: { setupToken: SETUP, email: me.email, password: "a brand new password" } })).status, 200);
  assert.equal((await admin.call("/api/auth/me")).json.user, null, "recovery signs out the account's old sessions");
  const fresh = await admin.call("/api/auth/login", { method: "POST", body: { email: me.email, password: "a brand new password" } });
  assert.equal(fresh.status, 200);
});

test("full webinar flow: guests, SSE, CSV, end", async () => {
  const host = await makeUser("host", "Hank");
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "Intro", startsAt: "2030-01-01T10:00:00Z", streamUrl: "https://www.youtube.com/embed/abc" } })).json;
  assert.equal((await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "x", startsAt: "2030-01-01T10:00:00Z", streamUrl: "http://insecure" } })).status, 400);

  const list = (await newClient().call("/api/webinars")).json;
  assert.ok(list.every((x) => x.streamUrl === undefined), "public list hides stream URLs");

  const g = newClient();
  const reg = (await g.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann", email: "Ann@Example.com" } })).json;
  const again = (await g.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann", email: "ann@example.com" } })).json;
  assert.equal(reg.token, again.token);
  const t = { "X-Attendee-Token": reg.token };

  assert.equal((await g.call(`/api/webinars/${w.id}/room`)).status, 401);
  assert.equal((await g.call(`/api/webinars/${w.id}/room`, { headers: t })).json.webinar.streamUrl, "");
  await host.c.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } });
  assert.equal((await g.call(`/api/webinars/${w.id}/room`, { headers: t })).json.webinar.streamUrl, "https://www.youtube.com/embed/abc");

  const ctrl = new AbortController();
  const sse = await fetch(`${base}/api/webinars/${w.id}/events?token=${reg.token}`, { signal: ctrl.signal });
  const reader = sse.body.getReader();
  await reader.read();
  assert.equal((await g.call(`/api/webinars/${w.id}/messages`, { method: "POST", headers: t, body: { text: "hello" } })).status, 201);
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: message[\s\S]*hello/);
  ctrl.abort();
  assert.equal((await g.call(`/api/webinars/${w.id}/messages`, { method: "POST", headers: t, body: { text: "again" } })).status, 429);

  const csv = (await host.c.call(`/api/admin/webinars/${w.id}/registrants.csv`)).text;
  assert.match(csv, /"ann@example.com"/);
  await host.c.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "ended" } });
  assert.equal((await newClient().call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Bo", email: "bo@example.com" } })).status, 400);
  assert.equal((await host.c.call(`/api/admin/webinars/${w.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await g.call(`/api/webinars/${w.id}`)).status, 404);
});

test("layers: organisations are isolated from each other, platform staff see everything", async () => {
  const beta = (await admin.call("/api/platform/orgs", { method: "POST", body: { name: "Beta Ltd", adminName: "Bea", adminEmail: "bea@beta.test", adminPassword: PW } })).json;
  const ba = newClient();
  await ba.call("/api/auth/login", { method: "POST", body: { email: "bea@beta.test", password: PW } });
  const acmeHost = await makeUser("host", "AcmeHost");
  const w = (await acmeHost.c.call("/api/admin/webinars", { method: "POST", body: { title: "Acme only", startsAt: "2030-01-01T10:00:00Z" } })).json;
  assert.equal(w.orgId, ORG.id);

  // Beta's admin sees nothing of Acme's, and can't touch it
  assert.equal((await ba.call("/api/users")).json.some((u) => u.orgId === ORG.id), false);
  assert.equal((await ba.call("/api/admin/webinars")).json.length, 0);
  assert.equal((await ba.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } })).status, 403);
  assert.equal((await ba.call(`/api/admin/webinars/${w.id}/registrants`)).status, 403);
  assert.equal((await ba.call(`/api/users/${acmeHost.id}`, { method: "PATCH", body: { disabled: true } })).status, 404);
  // ...and spoofing the org header doesn't help an org user
  assert.equal((await ba.call("/api/admin/webinars", { headers: { "X-Org": ORG.id } })).json.length, 0);
  assert.equal((await ba.call("/api/platform/orgs")).status, 403);
  assert.equal((await ba.call("/api/platform/orgs", { method: "POST", body: { name: "Evil" } })).status, 403);
  // Beta's settings are independent of Acme's
  await ba.call("/api/settings", { method: "PUT", body: { allowSignup: false } });
  assert.equal((await newClient().call("/api/auth/signup", { method: "POST", body: { name: "N", email: "n@beta.test", password: PW, orgId: beta.id } })).status, 403);
  assert.equal((await newClient().call("/api/auth/signup", { method: "POST", body: { name: "N", email: "n@acme.test", password: PW, orgId: ORG.id } })).status, 201);

  // layer 1: platform staff
  const all = (await admin.call("/api/admin/webinars", { headers: { "X-Org": "all" } })).json;
  assert.ok(all.some((x) => x.id === w.id), "platform admin sees every organisation's webinars");
  assert.ok((await admin.call("/api/users", { headers: { "X-Org": ORG.id } })).json.some((u) => u.id === acmeHost.id));
  assert.equal((await admin.call("/api/admin/webinars", { method: "POST", body: { title: "x", startsAt: "2030-01-01T10:00:00Z" } })).status, 400, "must choose an org");
  assert.equal((await admin.call("/api/admin/webinars", { method: "POST", headers: { "X-Org": beta.id }, body: { title: "By staff", startsAt: "2030-01-01T10:00:00Z" } })).status, 201);

  const staff = await admin.call("/api/users", { method: "POST", headers: { "X-Org": "platform" }, body: { name: "Sid", email: "sid@platform.test", password: PW, role: "support" } });
  assert.equal(staff.status, 201, staff.text);
  assert.equal(staff.json.scope, "platform");
  const dev = await admin.call("/api/users", { method: "POST", headers: { "X-Org": "platform" }, body: { name: "Dev", email: "dev@platform.test", password: PW, role: "developer" } });
  assert.equal(dev.status, 201);
  assert.equal((await admin.call("/api/users", { method: "POST", headers: { "X-Org": "platform" }, body: { name: "H", email: "h@platform.test", password: PW, role: "host" } })).status, 400, "org roles aren't platform roles");
  assert.ok(!(await admin.call("/api/users", { headers: { "X-Org": "platform" } })).json.some((u) => u.orgId), "platform staff list has no org members");

  const support = newClient();
  await support.call("/api/auth/login", { method: "POST", body: { email: "sid@platform.test", password: PW } });
  assert.equal((await support.call("/api/platform/orgs")).json.length >= 2, true);
  assert.equal((await support.call("/api/admin/webinars", { headers: { "X-Org": "all" } })).json.some((x) => x.id === w.id), true, "support can see everything");
  assert.equal((await support.call(`/api/admin/webinars/${w.id}/registrants`)).status, 200);
  assert.equal((await support.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } })).status, 403, "support is read-only");
  assert.equal((await support.call("/api/platform/orgs", { method: "POST", body: { name: "No" } })).status, 403);
  assert.equal((await support.call("/api/users", { method: "POST", headers: { "X-Org": ORG.id }, body: { name: "x", email: "x@x.test", password: PW, role: "host" } })).status, 403);
  assert.equal((await support.call("/api/users", { method: "POST", headers: { "X-Org": "platform" }, body: { name: "x", email: "x@x.test", password: PW, role: "support" } })).status, 403);

  const developer = newClient();
  await developer.call("/api/auth/login", { method: "POST", body: { email: "dev@platform.test", password: PW } });
  assert.equal((await developer.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } })).status, 200, "developers can act inside any org");
  assert.equal((await developer.call("/api/users", { method: "POST", headers: { "X-Org": "platform" }, body: { name: "x", email: "x@x.test", password: PW, role: "support" } })).status, 403, "but can't manage staff");

  // disabling an organisation signs its people out and hides its webinars
  assert.equal((await admin.call(`/api/platform/orgs/${beta.id}`, { method: "PATCH", body: { disabled: true } })).status, 200);
  assert.equal((await ba.call("/api/auth/me")).json.user, null);
  assert.equal((await ba.call("/api/auth/login", { method: "POST", body: { email: "bea@beta.test", password: PW } })).status, 401);
  assert.ok(!(await newClient().call("/api/webinars")).json.some((x) => x.orgId === beta.id));
  await admin.call(`/api/platform/orgs/${beta.id}`, { method: "PATCH", body: { disabled: false } });
  assert.equal((await ba.call("/api/auth/login", { method: "POST", body: { email: "bea@beta.test", password: PW } })).status, 200);
  assert.equal((await admin.call("/api/platform/orgs", { method: "POST", body: { name: "Acme Corp", adminName: "D", adminEmail: "d@d.test", adminPassword: PW } })).status, 409, "org address must be unique");
  // the last platform admin can't be removed or demoted
  const me = (await admin.call("/api/auth/me")).json.user;
  assert.equal((await admin.call(`/api/users/${me.id}`, { method: "DELETE", headers: { "X-Org": "platform" } })).status, 400);
});

test("an existing single-tenant database is upgraded into a default organisation", async () => {
  const st = new Store(null);
  st.data.users = [
    { id: "u1", name: "Old Admin", email: "old@x.test", role: "admin", passHash: "s1$a$b", disabled: false },
    { id: "u2", name: "Old Host", email: "host@x.test", role: "host", passHash: "s1$a$b", disabled: false },
  ];
  st.data.webinars = [{ id: "w1", ownerId: "u2", title: "Legacy", startsAt: "2030-01-01T10:00:00Z", status: "scheduled" }];
  const srv = createApp({ store: st, adminToken: SETUP });
  assert.equal(st.data.users[0].role, "platform_admin");
  assert.equal(st.data.orgs.length, 1);
  assert.equal(st.data.users[1].orgId, st.data.orgs[0].id);
  assert.equal(st.data.webinars[0].orgId, st.data.orgs[0].id);
  srv.close();
});

test("webinars are fully customisable at creation and afterwards", async () => {
  const host = await makeUser("host", "Cass");
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: {
    title: "Styled", startsAt: "2030-01-01T10:00:00Z", agenda: "10:00 Hi\n10:30 Demo", accent: "#FF6B9D", coverUrl: "https://img.example.com/c.jpg",
    welcomeMessage: "Hello!", thankYouMessage: "Thanks!", replayUrl: "https://example.com/replay", maxAttendees: 1, qaEnabled: false,
  } })).json;
  assert.equal(w.accent, "#ff6b9d");
  const pub = (await newClient().call(`/api/webinars/${w.id}`)).json;
  assert.equal(pub.agenda.split("\n").length, 2);
  assert.equal(pub.spotsLeft, 1);
  assert.equal(pub.qaEnabled, false);
  assert.equal(pub.chatEnabled, true, "defaults stay on");

  // validation
  const bad = (b) => host.c.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: b });
  assert.equal((await bad({ accent: "red" })).status, 400);
  assert.equal((await bad({ coverUrl: "http://insecure.example.com/x.jpg" })).status, 400);
  assert.equal((await bad({ replayUrl: "javascript:alert(1)" })).status, 400);
  assert.equal((await bad({ maxAttendees: -3 })).status, 400);

  // limit and open/closed registration
  const one = newClient();
  assert.equal((await one.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "A", email: "a1@example.com" } })).status, 200);
  assert.equal((await newClient().call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "B", email: "b1@example.com" } })).status, 400, "full");
  assert.equal((await one.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "A", email: "a1@example.com" } })).status, 200, "existing registrant keeps their seat");
  assert.equal((await bad({ maxAttendees: 0, registrationOpen: false })).status, 200);
  assert.equal((await newClient().call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "C", email: "c1@example.com" } })).status, 400, "closed");

  // chat / Q&A switches, and hiding the public count
  await bad({ status: "live", chatEnabled: false, qaEnabled: true, showRegistered: false });
  const t = { "X-Attendee-Token": (await one.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "A", email: "a1@example.com" } })).json.token };
  assert.equal((await one.call(`/api/webinars/${w.id}/messages`, { method: "POST", headers: t, body: { text: "hi" } })).status, 403);
  assert.equal((await one.call(`/api/webinars/${w.id}/questions`, { method: "POST", headers: t, body: { text: "why?" } })).status, 201);
  assert.equal((await newClient().call(`/api/webinars/${w.id}`)).json.registered, null);
  assert.equal((await host.c.call("/api/admin/webinars")).json.find((x) => x.id === w.id).registered, 1, "hosts still see the real count");
});

test("ordinary Vimeo and YouTube page links are converted to embeddable players", async () => {
  const host = await makeUser("host", "Vera");
  const mk = async (streamUrl) => (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "V", startsAt: "2030-01-01T10:00:00Z", streamUrl } })).json.streamUrl;
  assert.equal(await mk("https://vimeo.com/123456789"), "https://player.vimeo.com/video/123456789");
  assert.equal(await mk("https://vimeo.com/123456789/abcdef1234"), "https://player.vimeo.com/video/123456789?h=abcdef1234");
  assert.equal(await mk("https://vimeo.com/channels/staffpicks/123456789"), "https://player.vimeo.com/video/123456789");
  assert.equal(await mk("https://www.youtube.com/watch?v=abc123"), "https://www.youtube.com/embed/abc123");
  assert.equal(await mk("https://youtu.be/abc123"), "https://www.youtube.com/embed/abc123");
  assert.equal(await mk("https://player.vimeo.com/video/42"), "https://player.vimeo.com/video/42");
});

test("events group webinars inside an organisation", async () => {
  const host = await makeUser("host", "Evie");
  const att = await makeUser("attendee", "Ari");
  assert.equal((await att.c.call("/api/admin/events", { method: "POST", body: { name: "Nope" } })).status, 403);
  assert.equal((await host.c.call("/api/admin/events", { method: "POST", body: { name: "" } })).status, 400);
  assert.equal((await host.c.call("/api/admin/events", { method: "POST", body: { name: "Bad", startsOn: "2030-02-02", endsOn: "2030-02-01" } })).status, 400);
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Summit 2030", description: "Two days", startsOn: "2030-03-01", endsOn: "2030-03-02" } })).json;
  assert.equal(ev.orgId, ORG.id);

  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "Keynote", startsAt: "2030-03-01T10:00:00Z", eventId: ev.id } })).json;
  assert.equal(w.eventId, ev.id);
  assert.equal((await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "X", startsAt: "2030-03-01T10:00:00Z", eventId: "nope" } })).status, 400);
  const pub = (await newClient().call(`/api/webinars/${w.id}`)).json;
  assert.equal(pub.eventName, "Summit 2030");
  const page = (await newClient().call(`/api/events/${ev.id}`)).json;
  assert.equal(page.webinars.length, 1);
  assert.equal((await host.c.call("/api/admin/events")).json.find((e) => e.id === ev.id).webinars, 1);

  // another organisation can't see or reuse it
  const other = (await admin.call("/api/platform/orgs", { method: "POST", body: { name: "Other Co", adminName: "Oz", adminEmail: "oz@other.test", adminPassword: PW } })).json;
  const oc = newClient();
  await oc.call("/api/auth/login", { method: "POST", body: { email: "oz@other.test", password: PW } });
  assert.equal((await oc.call("/api/admin/events")).json.length, 0);
  assert.equal((await oc.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { name: "Hijack" } })).status, 403);
  assert.equal((await oc.call("/api/admin/webinars", { method: "POST", body: { title: "Y", startsAt: "2030-03-01T10:00:00Z", eventId: ev.id } })).status, 400);
  assert.equal((await admin.call("/api/admin/events", { headers: { "X-Org": "all" } })).json.some((e) => e.id === ev.id), true, "platform sees all events");
  assert.equal((await admin.call("/api/platform/orgs")).json.find((o) => o.id === other.id).events, 0);

  // deleting an event keeps its webinars
  assert.equal((await host.c.call(`/api/admin/events/${ev.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await newClient().call(`/api/webinars/${w.id}`)).json.eventId, null);
  assert.equal((await newClient().call(`/api/events/${ev.id}`)).status, 404);
});

test("livekit token is a valid HS256 JWT with the right grants", () => {
  const t = signLiveKitToken({ apiKey: "k", apiSecret: "s3cret", room: "r1", identity: "host", name: "Sam", canPublish: true, now: 1_700_000_000_000 });
  const [h, p, sig] = t.split(".");
  assert.equal(sig, createHmac("sha256", "s3cret").update(`${h}.${p}`).digest("base64url"));
  const c = JSON.parse(Buffer.from(p, "base64url"));
  assert.equal(c.iss, "k");
  assert.equal(c.video.room, "r1");
  assert.equal(c.video.canPublish, true);
});

test("email, reminders and browser streaming respect roles", async () => {
  const sent = [];
  const srv = createApp({
    store: new Store(null),
    adminToken: SETUP,
    mailer: async (m) => void sent.push(m),
    livekit: { url: "wss://example.livekit.cloud", apiKey: "k", apiSecret: "s" },
    publicUrl: "https://webinars.example.com/",
  });
  await new Promise((r) => srv.listen(0, r));
  const b = `http://localhost:${srv.address().port}`;
  const adm = new Client(b);
  try {
    await adm.call("/api/auth/setup", { method: "POST", body: { setupToken: SETUP, name: "Root", email: "root@example.com", password: PW } });
    assert.deepEqual((await adm.call("/api/auth/me")).json.config, { livekit: true, email: true });
    const o = (await adm.call("/api/platform/orgs", { method: "POST", body: { name: "Mail Co", adminName: "Ola", adminEmail: "ola@mail.test", adminPassword: PW } })).json;
    const X = { "X-Org": o.id };
    await adm.call("/api/users", { method: "POST", headers: X, body: { name: "Hal", email: "hal@example.com", password: PW, role: "host" } });
    const host = new Client(b);
    await host.call("/api/auth/login", { method: "POST", body: { email: "hal@example.com", password: PW } });

    const start = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const w = (await host.call("/api/admin/webinars", { method: "POST", body: { title: "Live demo", startsAt: start, streamMode: "livekit" } })).json;
    const guest = new Client(b);
    const reg = (await guest.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann", email: "ann@example.com" } })).json;
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, new RegExp(`https://webinars.example.com/#/join/${w.id}/${reg.token}`));
    assert.equal(srv.sendDueReminders(), 1);
    assert.equal(srv.sendDueReminders(), 0);

    const t = { "X-Attendee-Token": reg.token };
    assert.equal((await guest.call(`/api/webinars/${w.id}/livekit-token`, { method: "POST", headers: t })).status, 400);
    const ht = (await host.call(`/api/webinars/${w.id}/livekit-token`, { method: "POST" })).json;
    assert.equal(ht.canPublish, true);
    await host.call(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status: "live" } });
    const at = (await guest.call(`/api/webinars/${w.id}/livekit-token`, { method: "POST", headers: t })).json;
    assert.equal(at.canPublish, false);

    // take broadcast permission away from hosts: they can still manage, but not publish
    const cur = (await adm.call("/api/settings", { headers: X })).json.rolePermissions;
    await adm.call("/api/settings", { method: "PUT", headers: X, body: { rolePermissions: { ...cur, host: cur.host.filter((x) => x !== "stream.broadcast") } } });
    assert.equal((await host.call(`/api/webinars/${w.id}/livekit-token`, { method: "POST" })).json.canPublish, false);
  } finally {
    srv.closeAllConnections?.();
    srv.close();
  }
});

test("passwords and session tokens are stored hashed, not in plain text", () => {
  const dump = JSON.stringify(store.data);
  assert.ok(!dump.includes(PW));
  assert.ok(!dump.includes("another long password"));
  assert.ok(store.data.users.every((u) => u.passHash.startsWith("s1$")));
  assert.ok(store.data.sessions.every((x) => /^[0-9a-f]{64}$/.test(x.h)), "only SHA-256 digests of session tokens are kept");
});

test("organisation settings", async () => {
  assert.equal((await oa.call("/api/org")).status, 200);
  const p = await oa.call("/api/org", { method: "PATCH", body: { name: "Acme Renamed", allowSignup: false } });
  assert.equal(p.status, 200);
  assert.equal(p.json.name, "Acme Renamed");
  assert.equal(p.json.allowSignup, false);
  await oa.call("/api/org", { method: "PATCH", body: { name: "Acme", allowSignup: true } });
});

test("data hub lists registrations across webinars", async () => {
  const r = await oa.call("/api/admin/registrations");
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.rows));
  assert.equal((await newClient().call("/api/admin/registrations")).status, 401);
});

test("registration questions are stored per webinar", async () => {
  const c = await oa.call("/api/admin/webinars", { method: "POST", body: { title: "Q show", host: "H", startsAt: new Date(Date.now() + 864e5).toISOString(), streamMode: "embed", regFields: [{ label: "Company", required: true }] } });
  assert.equal(c.status, 201, c.text);
  const w = c.json;
  assert.equal(w.regFields.length, 1);
  const g = newClient();
  assert.equal((await g.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Gus", email: "gus@example.com", answers: {} } })).status, 400);
  assert.equal((await g.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Gus", email: "gus@example.com", answers: { [w.regFields[0].id]: "Initech" } } })).status, 200);
  const hub = await oa.call("/api/admin/registrations");
  const row = hub.json.rows.find((r) => r.email === "gus@example.com");
  assert.equal(row.answers[w.regFields[0].id], "Initech");
  const csv = await oa.call(`/api/admin/webinars/${w.id}/registrants.csv`);
  assert.match(csv.text, /Company/);
  assert.match(csv.text, /Initech/);
});

test("event filter limits webinars and registrations", async () => {
  const ev = await oa.call("/api/admin/events", { method: "POST", body: { name: "Only this" } });
  assert.equal(ev.status, 201, ev.text);
  const list = await oa.call(`/api/admin/webinars?event=${ev.json.id}`);
  assert.equal(list.json.length, 0);
  const reg = await oa.call(`/api/admin/registrations?event=${ev.json.id}`);
  assert.equal(reg.json.rows.length, 0);
  assert.equal(reg.json.webinars.length, 0);
});

test("first and last names are stored separately", async () => {
  const c = await oa.call("/api/admin/webinars", { method: "POST", body: { title: "Names show", host: "H", startsAt: new Date(Date.now() + 864e5).toISOString(), streamMode: "embed" } });
  const w = c.json;
  const g = newClient();
  assert.equal((await g.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { firstName: "Clinton", email: "c1@example.com" } })).status, 400);
  assert.equal((await g.call(`/api/webinars/${w.id}/register`, { method: "POST", body: { firstName: "Clinton", lastName: "Cushion", email: "c1@example.com" } })).status, 200);
  const row = (await oa.call("/api/admin/registrations")).json.rows.find((r) => r.email === "c1@example.com");
  assert.equal(row.firstName, "Clinton");
  assert.equal(row.lastName, "Cushion");
  const csv = await oa.call(`/api/admin/webinars/${w.id}/registrants.csv`);
  assert.match(csv.text, /"first_name","last_name"/);
  const u = await oa.call("/api/users", { method: "POST", body: { firstName: "Ann", lastName: "Lee", email: "ann@example.com", password: PW, role: "attendee" } });
  assert.equal(u.status, 201, u.text);
  assert.equal(u.json.lastName, "Lee");
});

test("a registration record can be edited", async () => {
  const c = await oa.call("/api/admin/webinars", { method: "POST", body: { title: "Edit show", host: "H", startsAt: new Date(Date.now() + 864e5).toISOString(), streamMode: "embed", regFields: [{ label: "Job" }] } });
  const w = c.json;
  await newClient().call(`/api/webinars/${w.id}/register`, { method: "POST", body: { firstName: "Al", lastName: "Bee", email: "al@example.com" } });
  const row = (await oa.call("/api/admin/registrations")).json.rows.find((r) => r.email === "al@example.com");
  assert.ok(row.canEdit);
  const p = await oa.call(`/api/admin/registrations/${row.id}`, { method: "PATCH", body: { lastName: "Cee", email: "al2@example.com", answers: { [w.regFields[0].id]: "Chef" } } });
  assert.equal(p.status, 200, p.text);
  const after = (await oa.call("/api/admin/registrations")).json.rows.find((r) => r.id === row.id);
  assert.equal(after.lastName, "Cee");
  assert.equal(after.email, "al2@example.com");
  assert.equal(after.answers[w.regFields[0].id], "Chef");
  assert.equal((await newClient().call(`/api/admin/registrations/${row.id}`, { method: "PATCH", body: {} })).status, 401);
});

test("event landing page blocks and registrant landing", async () => {
  const ev = (await oa.call("/api/admin/events", { method: "POST", body: { name: "Landing event" } })).json;
  const patch = (page) => oa.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page } });
  assert.equal((await patch({ menu: [{ label: "X", url: "http://insecure.example" }] })).status, 400);
  assert.equal((await patch({ blocks: [{ type: "nope" }] })).status, 400);
  assert.equal((await patch({ blocks: [{ type: "button", label: "Go", url: "javascript:alert(1)" }] })).status, 400);
  const ok = await patch({
    headline: "Welcome", intro: "Hi", theme: "light",
    blocks: [
      { type: "heading", text: "Hello", size: "h1", menuLabel: "Top" },
      { type: "video", url: "https://vimeo.com/123456789" },
      { type: "button", label: "Register", url: "https://example.com", style: "outline" },
      { type: "agenda", title: "Agenda", items: [{ time: "10:00", title: "Start" }] },
      { type: "faq", items: [{ q: "Why?", a: "Because" }] },
      { type: "webinars", title: "Webinars" },
    ],
    menu: [{ label: "Help", url: "https://example.com" }],
    footer: { text: "Thanks", links: [{ label: "Privacy", url: "https://example.com/privacy" }] },
  });
  assert.equal(ok.status, 200, ok.text);
  const pub = (await newClient().call(`/api/events/${ev.id}`)).json.page;
  assert.equal(pub.headline, "Welcome");
  assert.equal(pub.theme, "light");
  assert.equal(pub.blocks.length, 6);
  assert.ok(pub.blocks[0].id);
  assert.equal(pub.blocks[1].url, "https://player.vimeo.com/video/123456789");
  assert.equal(pub.footer.links[0].label, "Privacy");
  const att = await makeUser("attendee", "Reg");
  assert.equal((await att.c.call("/api/me/landing")).status, 200);
});

test("rows hold blocks side by side but cannot nest", async () => {
  const ev = (await oa.call("/api/admin/events", { method: "POST", body: { name: "Rows event" } })).json;
  const patch = (blocks) => oa.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page: { blocks } } });
  assert.equal((await patch([{ type: "row", children: [{ type: "row" }] }])).status, 400);
  const ok = await patch([{ type: "row", perRow: 3, widths: "wide-left", children: [{ type: "heading", text: "A" }, { type: "text", body: "B" }, { type: "button", label: "C", url: "https://example.com" }] }]);
  assert.equal(ok.status, 200, ok.text);
  const b = (await newClient().call(`/api/events/${ev.id}`)).json.page.blocks[0];
  assert.equal(b.perRow, 3);
  assert.equal(b.children.length, 3);
  assert.ok(b.children[0].id);
});

test("block size, spacing and inline rows are validated and saved", async () => {
  const ev = (await oa.call("/api/admin/events", { method: "POST", body: { name: "Style event" } })).json;
  const patch = (blocks) => oa.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page: { blocks } } });
  const ok = await patch([{ type: "row", layout: "inline", justify: "center", gap: "small", style: { spaceTop: "large", width: 66, align: "center", bogus: 1 }, children: [
    { type: "button", label: "A", url: "https://example.com", size: "large", look: "outline", style: { width: 25 } },
    { type: "button", label: "B", url: "https://example.com", style: { width: 12345, align: "nope" } },
  ] }]);
  assert.equal(ok.status, 200, ok.text);
  const row = (await newClient().call(`/api/events/${ev.id}`)).json.page.blocks[0];
  assert.equal(row.layout, "inline");
  assert.equal(row.justify, "center");
  assert.deepEqual(row.style, { width: 66, align: "center", spaceTop: "large" });
  assert.equal(row.children[0].size, "large");
  assert.equal(row.children[0].look, "outline");
  assert.equal(row.children[0].style.width, 25);
  assert.deepEqual(row.children[1].style, {});
});

test("a row is allowed anywhere at the top level, not only first", async () => {
  const ev = (await oa.call("/api/admin/events", { method: "POST", body: { name: "Row position event" } })).json;
  const row = { type: "row", children: [{ type: "button", label: "A", url: "https://example.com" }] };
  const ok = await oa.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page: { blocks: [{ type: "heading", text: "Top" }, row, { type: "text", body: "x" }, row] } } });
  assert.equal(ok.status, 200, ok.text);
});

test("event questions and forms drive a webinar's registration", async () => {
  const host = await makeUser("host", "Quinn");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Forms Fest" } })).json;
  const qs = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { questions: [
    { label: "Job", type: "text", required: true },
    { label: "Size", type: "choice", options: ["Small", "Large"] },
  ] } })).json.questions;
  assert.equal(qs.length, 2);
  assert.equal((await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { questions: [{ label: "Bad", type: "choice", options: ["One"] }] } })).status, 400);
  const forms = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: [{ name: "Main", questionIds: qs.map((q) => q.id) }] } })).json.forms;
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "F", startsAt: "2030-01-01T10:00:00Z", eventId: ev.id, formId: forms[0].id } })).json;
  assert.equal((await host.c.call(`/api/webinars/${w.id}`)).json.regFields.length, 2);
  const reg = (b) => newClient().call(`/api/webinars/${w.id}/register`, { method: "POST", body: { firstName: "A", lastName: "B", email: "ab@x.com", answers: b } });
  assert.equal((await reg({ [qs[1].id]: "Huge" })).status, 400);
  assert.equal((await reg({ [qs[0].id]: "Dev", [qs[1].id]: "Large" })).status, 200);
});

test("standard system questions can be put on a form", async () => {
  const host = await makeUser("host", "Sy");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Std" } })).json;
  assert.ok(ev.systemQuestions.some((q) => q.label === "Post Code"));
  const forms = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: [{ name: "F", questionIds: ["sys-job", "sys-company", "sys-firstname", "sys-bogus"], required: ["sys-job"] }] } })).json.forms;
  assert.deepEqual(forms[0].questionIds, ["sys-job", "sys-company", "sys-firstname"]);
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "S", startsAt: "2030-01-01T10:00:00Z", eventId: ev.id, formId: forms[0].id } })).json;
  const f = (await host.c.call(`/api/webinars/${w.id}`)).json.regFields;
  assert.deepEqual(f.map((x) => x.label), ["Job", "Company", "First Name"]);
  const reg = (a) => newClient().call(`/api/webinars/${w.id}/register`, { method: "POST", body: { answers: a } });
  assert.equal((await reg({ "sys-job": "Dev" })).status, 400); // no Email Address question on this form
  assert.equal((await reg({})).status, 400);
});

test("standard questions can be edited per event", async () => {
  const host = await makeUser("host", "Ed");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Edit" } })).json;
  const r = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { sysQuestions: { "sys-job": { label: "Role", type: "choice", options: ["Dev", "Ops"], required: true } } } })).json;
  const job = r.systemQuestions.find((q) => q.id === "sys-job");
  assert.equal(job.label, "Role");
  assert.equal(job.type, "choice");
  assert.equal(r.systemQuestions.find((q) => q.id === "sys-company").label, "Company");
});

test("image uploads: only images, signed-in staff, served back and usable on the page", async () => {
  const host = await makeUser("host", "Upl");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const up = (c, body) => fetch(base + "/api/uploads", { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Requested-With": "webinar", Cookie: c.cookie }, body });
  assert.equal((await up(newClient(), png)).status, 401);
  assert.equal((await up(host.c, Buffer.from("<svg onload=alert(1)>"))).status, 400);
  const ok = await up(host.c, png);
  assert.equal(ok.status, 201);
  const { url } = await ok.json();
  assert.match(url, /^\/uploads\/[\w-]+\.png$/);
  const got = await fetch(base + url);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), "image/png");
  assert.equal((await fetch(base + "/uploads/..%2Fdb.json")).status, 404);
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Up" } })).json;
  const r = await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page: { heroUrl: url, blocks: [{ type: "image", url, caption: "" }] } } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.page.heroUrl, url);
});

test("banner image crop and adjust settings are saved and clamped", async () => {
  const host = await makeUser("host", "Crop");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Crop" } })).json;
  const r = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page: { heroUrl: "https://example.com/a.png", heroFit: "contain", heroZoom: 999, heroX: 20, heroY: -5, heroBrightness: 120, heroBg: "#FFFFFF" } } })).json.page;
  assert.equal(r.heroFit, "contain");
  assert.equal(r.heroZoom, 300);
  assert.equal(r.heroX, 20);
  assert.equal(r.heroY, 0);
  assert.equal(r.heroBrightness, 120);
  assert.equal(r.heroBg, "#ffffff");
});

test("older pages get the banner, headline and introduction as movable blocks; saved pages keep their order", async () => {
  const host = await makeUser("host", "Arr");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Arranged" } })).json;
  const rec = store.data.events.find((e) => e.id === ev.id);
  rec.page = { heroUrl: "https://example.com/a.png", intro: "Hi", blocks: [{ id: "b1", type: "button", label: "Go", url: "https://example.com" }] };
  const old = (await host.c.call(`/api/events/${ev.id}`)).json.page;
  assert.deepEqual(old.blocks.map((b) => b.type), ["banner", "title", "intro", "button"]);
  const moved = [old.blocks[3], old.blocks[1], old.blocks[0], old.blocks[2]];
  const saved = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page: { ...old, blocks: moved } } })).json.page;
  assert.deepEqual(saved.blocks.map((b) => b.type), ["button", "title", "banner", "intro"]);
  const again = (await host.c.call(`/api/events/${ev.id}`)).json.page;
  assert.deepEqual(again.blocks.map((b) => b.type), ["button", "title", "banner", "intro"]);
});

test("a form keeps the creator's chosen questions, order and required flags", async () => {
  const host = await makeUser("host", "Fo");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Choose" } })).json;
  const qs = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { questions: [{ label: "Diet", type: "text" }] } })).json.questions;
  const forms = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: [{ name: "Mine", questionIds: [qs[0].id, "sys-city", "sys-job"], required: [qs[0].id, "sys-city", "sys-phone1"] }] } })).json.forms;
  assert.deepEqual(forms[0].questionIds, [qs[0].id, "sys-city", "sys-job"]);
  assert.deepEqual(forms[0].required, [qs[0].id, "sys-city"]);
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "M", startsAt: "2030-01-01T10:00:00Z", eventId: ev.id, formId: forms[0].id } })).json;
  const f = (await host.c.call(`/api/webinars/${w.id}`)).json.regFields;
  assert.deepEqual(f.map((x) => [x.label, x.required]), [["Diet", true], ["City", true], ["Job", false]]);
});

test("forms are built from pages of questions, in any order, and shown page by page", async () => {
  const host = await makeUser("host", "Pg");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Paged" } })).json;
  const qs = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { questions: [{ label: "Diet", type: "text" }] } })).json.questions;
  const pages = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { pages: [
    { name: "About you", questionIds: ["sys-job", "sys-company"] },
    { name: "Extras", questionIds: [qs[0].id, "sys-job", "sys-bogus"] },
  ] } })).json.pages;
  assert.deepEqual(pages[0].questionIds, ["sys-job", "sys-company"]);
  const [a, b] = pages.map((p) => p.id);
  const forms = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: [{ name: "Reverse", pageIds: [b, a, "nope"], required: ["sys-company", "sys-city"] }] } })).json.forms;
  assert.deepEqual(forms[0].pageIds, [b, a]);
  assert.deepEqual(forms[0].required, ["sys-company"]);
  const w = (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "P", startsAt: "2030-01-01T10:00:00Z", eventId: ev.id, formId: forms[0].id } })).json;
  const pub = (await host.c.call(`/api/webinars/${w.id}`)).json;
  assert.deepEqual(pub.regPages.map((p) => p.name), ["Extras", "About you"]);
  assert.deepEqual(pub.regPages[0].fieldIds, [qs[0].id, "sys-job"]);
  assert.deepEqual(pub.regPages[1].fieldIds, ["sys-company"]);
  assert.deepEqual(pub.regFields.map((f) => f.label), ["Diet", "Job", "Company"]);
  // removing a page drops it from forms; removing a question drops it from pages
  const kept = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { pages: [{ id: a, name: "About you", questionIds: ["sys-job"] }] } })).json;
  assert.deepEqual(kept.forms[0].pageIds, [a]);
});

test("a form only asks what its creator added: no automatic name or email", async () => {
  const host = await makeUser("host", "Auto");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "NoAuto" } })).json;
  const pages = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { pages: [{ name: "Who", questionIds: ["sys-email", "sys-firstname", "sys-job"] }] } })).json.pages;
  const forms = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: [{ name: "F", pageIds: [pages[0].id] }, { name: "Bare", pageIds: [] }] } })).json.forms;
  const mk = async (formId) => (await host.c.call("/api/admin/webinars", { method: "POST", body: { title: "T", startsAt: "2030-01-01T10:00:00Z", eventId: ev.id, formId } })).json;
  const w = await mk(forms[0].id), bare = await mk(forms[1].id);
  const pub = (await host.c.call(`/api/webinars/${w.id}`)).json;
  assert.deepEqual(pub.regFields.map((f) => f.label), ["Email Address", "First Name", "Job"]);
  assert.deepEqual((await host.c.call(`/api/webinars/${bare.id}`)).json.regFields, []);
  const reg = (id, a) => newClient().call(`/api/webinars/${id}/register`, { method: "POST", body: { answers: a } });
  assert.equal((await reg(w.id, { "sys-firstname": "Ann" })).status, 400);
  assert.equal((await reg(w.id, { "sys-email": "not-an-email" })).status, 400);
  assert.equal((await reg(w.id, { "sys-email": "ann@x.com", "sys-firstname": "Ann", "sys-job": "Dev" })).status, 200);
  const rows = (await host.c.call("/api/admin/registrations")).json.rows.filter((r) => r.webinarId === w.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].firstName, "Ann");
  assert.equal(rows[0].email, "ann@x.com");
  assert.equal(rows[0].answers["sys-job"], "Dev");
  assert.equal(Object.keys(rows[0].answers).length, 1);
});

test("every form gets its own public web address that anyone can fill in", async () => {
  const host = await makeUser("host", "Pub");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "Open" } })).json;
  const pages = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { pages: [{ name: "Hello", questionIds: ["sys-email", "sys-firstname", "sys-job"] }] } })).json.pages;
  const forms = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: [{ name: "Survey", pageIds: [pages[0].id], required: ["sys-job"] }] } })).json.forms;
  assert.match(forms[0].id, /^[0-9a-f]{10}$/);
  const anon = newClient();
  const pub = (await anon.call(`/api/forms/${forms[0].id}`)).json;
  assert.equal(pub.name, "Survey");
  assert.deepEqual(pub.regFields.map((f) => f.label), ["Email Address", "First Name", "Job"]);
  assert.equal((await anon.call("/api/forms/nope")).status, 404);
  const send = (a) => anon.call(`/api/forms/${forms[0].id}/submit`, { method: "POST", body: { answers: a } });
  assert.equal((await send({ "sys-email": "a@x.com" })).status, 400); // job required
  assert.equal((await send({ "sys-email": "bad", "sys-job": "Dev" })).status, 400);
  assert.equal((await send({ "sys-email": "a@x.com", "sys-firstname": "Ann", "sys-job": "Dev" })).status, 200);
  assert.equal((await anon.call(`/api/admin/forms/${forms[0].id}/responses.csv`)).status, 401);
  const csv = await host.c.call(`/api/admin/forms/${forms[0].id}/responses.csv`);
  assert.equal(csv.status, 200);
  assert.match(String(csv.text ?? csv.json), /Ann/);
  assert.equal((await host.c.call(`/api/admin/forms/${forms[0].id}/responses`)).json.count, 1);
  // the person shows up in the Data Hub of the form's event, even with no webinar
  const hub = (await host.c.call(`/api/admin/registrations?event=${ev.id}`)).json;
  assert.equal(hub.rows.length, 1);
  assert.equal(hub.rows[0].email, "a@x.com");
  assert.equal(hub.rows[0].firstName, "Ann");
  assert.equal(hub.rows[0].webinar, "Form: Survey");
  const src = hub.webinars.find((w) => w.id === hub.rows[0].webinarId);
  assert.ok(src.regFields.some((f) => f.label === "Job"));
  assert.equal(hub.rows[0].answers["sys-job"], "Dev");
  assert.equal(hub.rows[0].canEdit, true);
  assert.equal((await host.c.call(`/api/admin/form-responses/${hub.rows[0].id}`, { method: "PATCH", body: { firstName: "Anna", answers: { "sys-job": "Chef" } } })).status, 200);
  const hub2 = (await host.c.call(`/api/admin/registrations?event=${ev.id}`)).json;
  assert.equal(hub2.rows[0].firstName, "Anna");
  assert.equal(hub2.rows[0].answers["sys-job"], "Chef");
  assert.equal((await anon.call(`/api/admin/form-responses/${hub.rows[0].id}`, { method: "PATCH", body: { firstName: "X" } })).status, 401);
});

test("the Country question is a drop-down of the ISO 3166-1 list", async () => {
  const host = await makeUser("host", "Ctry");
  const ev = (await host.c.call("/api/admin/events", { method: "POST", body: { name: "World" } })).json;
  const c = ev.systemQuestions.find((q) => q.id === "sys-country");
  assert.equal(c.type, "choice");
  assert.equal(c.options.length, 249);
  assert.ok(c.options.includes("United Kingdom") && c.options.includes("Japan"));
  // organisers can rename it or make it required, but the list stays
  const upd = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { sysQuestions: { "sys-country": { label: "Country of residence", type: "text", options: ["A", "B"], required: true } } } })).json;
  const c2 = upd.systemQuestions.find((q) => q.id === "sys-country");
  assert.equal(c2.label, "Country of residence");
  assert.equal(c2.type, "choice");
  assert.equal(c2.options.length, 249);
  const pages = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { pages: [{ name: "P", questionIds: ["sys-country"] }] } })).json.pages;
  const forms = (await host.c.call(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: [{ name: "F", pageIds: [pages[0].id] }] } })).json.forms;
  const anon = newClient();
  const pub = (await anon.call(`/api/forms/${forms[0].id}`)).json;
  assert.equal(pub.regFields[0].type, "choice");
  const send = (v) => anon.call(`/api/forms/${forms[0].id}/submit`, { method: "POST", body: { answers: { "sys-country": v } } });
  assert.equal((await send("Atlantis")).status, 400);
  assert.equal((await send("United Kingdom")).status, 200);
});

test("the main Participate page is public and only platform staff can edit it", async () => {
  const anon = newClient();
  const site = (await anon.call("/api/events/site")).json;
  assert.equal(site.id, "site");
  assert.ok(site.page.blocks.some((b) => b.type === "webinars"));
  assert.equal(site.page.blocks[0].type, "hero");
  const page = { ...site.page, headline: "Welcome to Participate", blocks: site.page.blocks };
  assert.equal((await anon.call("/api/admin/events/site", { method: "PATCH", body: { page } })).status, 401);
  assert.equal((await oa.call("/api/admin/events/site", { method: "PATCH", body: { page } })).status, 403);
  const r = await admin.call("/api/admin/events/site", { method: "PATCH", body: { page } });
  assert.equal(r.status, 200, r.text);
  assert.equal((await anon.call("/api/events/site")).json.page.headline, "Welcome to Participate");
  const bad = { ...page, blocks: [{ type: "hero", headline: "H", btn1Label: "Go", btn1Url: "javascript:alert(1)" }] };
  assert.equal((await admin.call("/api/admin/events/site", { method: "PATCH", body: { page: bad } })).status, 400);
});

test("hero block can show a video instead of the webinar card", async () => {
  const page = (await admin.call("/api/events/site")).json.page;
  const blocks = page.blocks.map((b) => (b.type === "hero" ? { ...b, videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } : b));
  const r = await admin.call("/api/admin/events/site", { method: "PATCH", body: { page: { ...page, blocks } } });
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.page.blocks.find((b) => b.type === "hero").videoUrl, /youtube(-nocookie)?\.com\/embed\/dQw4w9WgXcQ/);
});

test("a video shipped with the app can be used on the home page", async () => {
  const page = (await admin.call("/api/events/site")).json.page;
  const blocks = page.blocks.map((b) => (b.type === "hero" ? { ...b, videoUrl: "/media/participate-explainer.mp4" } : b));
  const r = await admin.call("/api/admin/events/site", { method: "PATCH", body: { page: { ...page, blocks } } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.page.blocks.find((b) => b.type === "hero").videoUrl, "/media/participate-explainer.mp4");
});

test("MP4 videos can be uploaded and played back with range requests", async () => {
  const host = await makeUser("host", "Vid");
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(300, 1)]);
  const up = (c, body) => fetch(base + "/api/uploads/video", { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Requested-With": "webinar", Cookie: c.cookie }, body });
  assert.equal((await up(newClient(), mp4)).status, 401);
  assert.equal((await up(host.c, Buffer.from("not a video at all, sorry"))).status, 400);
  const ok = await up(host.c, mp4);
  assert.equal(ok.status, 201);
  const { url } = await ok.json();
  assert.match(url, /^\/uploads\/[a-f0-9-]{36}\.mp4$/);
  const part = await fetch(base + url, { headers: { Range: "bytes=0-99" } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-type"), "video/mp4");
  assert.equal((await part.arrayBuffer()).byteLength, 100);
});

test("hero can hide the webinar card", async () => {
  const page = (await admin.call("/api/events/site")).json.page;
  const blocks = page.blocks.map((b) => (b.type === "hero" ? { ...b, hideCard: true } : b));
  const r = await admin.call("/api/admin/events/site", { method: "PATCH", body: { page: { ...page, blocks } } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.page.blocks.find((b) => b.type === "hero").hideCard, true);
});

test("videos can be set to play automatically", async () => {
  const page = (await admin.call("/api/events/site")).json.page;
  const blocks = [...page.blocks, { type: "video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", autoplay: true }].map((b) => (b.type === "hero" ? { ...b, videoUrl: "/media/participate-explainer.mp4", autoplay: true } : b));
  const r = await admin.call("/api/admin/events/site", { method: "PATCH", body: { page: { ...page, blocks } } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.page.blocks.find((b) => b.type === "hero").autoplay, true);
  assert.equal(r.json.page.blocks.find((b) => b.type === "video").autoplay, true);
});

test("any width and height can be set on a block", async () => {
  const page = (await admin.call("/api/events/site")).json.page;
  const blocks = page.blocks.map((b) => (b.type === "hero" ? { ...b, style: { width: 57, height: 480 } } : b));
  const r = await admin.call("/api/admin/events/site", { method: "PATCH", body: { page: { ...page, blocks } } });
  assert.equal(r.status, 200, r.text);
  const st = r.json.page.blocks.find((b) => b.type === "hero").style;
  assert.equal(st.width, 57);
  assert.equal(st.height, 480);
});

test("a block can be stretched to the full width of the screen", async () => {
  const page = (await admin.call("/api/events/site")).json.page;
  const blocks = page.blocks.map((b) => (b.type === "hero" ? { ...b, style: { full: true } } : b));
  const r = await admin.call("/api/admin/events/site", { method: "PATCH", body: { page: { ...page, blocks } } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.page.blocks.find((b) => b.type === "hero").style.full, true);
});

test("event email goes to registrants, personalised, and is logged", async () => {
  const sent = [];
  const srv = createApp({ store: new Store(null), adminToken: SETUP, mailer: async (m) => void sent.push(m), publicUrl: "https://x.example.com" });
  await new Promise((r) => srv.listen(0, r));
  const b = `http://localhost:${srv.address().port}`;
  const adm = new Client(b);
  try {
    await adm.call("/api/auth/setup", { method: "POST", body: { setupToken: SETUP, name: "Root", email: "root@example.com", password: PW } });
    await adm.call("/api/platform/orgs", { method: "POST", body: { name: "Mail Co", adminName: "Ola", adminEmail: "ola@mail.test", adminPassword: PW } });
    const oa = new Client(b);
    await oa.call("/api/auth/login", { method: "POST", body: { email: "ola@mail.test", password: PW } });
    const ev = (await oa.call("/api/admin/events", { method: "POST", body: { name: "Summit" } })).json;
    const w = (await oa.call("/api/admin/webinars", { method: "POST", body: { title: "Keynote", startsAt: "2030-03-01T10:00:00Z", eventId: ev.id } })).json;
    await new Client(b).call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann Lee", email: "ann@example.com" } });
    await new Promise((r) => setTimeout(r, 20));
    sent.length = 0;
    const p = `/api/admin/events/${ev.id}/email`;
    const info = (await oa.call(p)).json;
    assert.equal(info.configured, true);
    assert.equal(info.audiences[0].count, 1);
    assert.equal((await oa.call(p, { method: "POST", body: { audience: "all", subject: "", body: "x" } })).status, 400);
    const r = await oa.call(p, { method: "POST", body: { audience: "all", subject: "Hello", body: "Hi {name}, see you soon.", includeLink: true } });
    assert.equal(r.json.sent, 1);
    await new Promise((x) => setTimeout(x, 20));
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /^Hi Ann, see you soon\./);
    assert.match(sent[0].text, /#\/join\//);
    assert.equal((await oa.call(p)).json.log.length, 1);
    assert.equal((await new Client(b).call(p)).status, 401);

    // designed emails: saved, validated, rendered as HTML per person
    const design = { subject: "News for {name}", accent: "#112233", blocks: [{ id: "a", type: "heading", text: "Hello <b>" }, { id: "b", type: "webinar", label: "Next up", button: "Join" }, { id: "c", type: "button", label: "Go", url: "https://example.com" }, { id: "d", type: "bogus" }] };
    assert.equal((await oa.call(p + "/templates", { method: "POST", body: { name: "Bad", design: { blocks: [{ type: "button", label: "x", url: "javascript:alert(1)" }] } } })).status, 400);
    const t = (await oa.call(p + "/templates", { method: "POST", body: { name: "News", design } })).json;
    assert.equal(t.design.blocks.length, 3, "unknown block types are dropped");
    assert.equal((await oa.call(p + "/templates")).json.length, 1);
    sent.length = 0;
    assert.equal((await oa.call(p, { method: "POST", body: { audience: "all", design: t.design } })).json.sent, 1);
    await new Promise((x) => setTimeout(x, 30));
    assert.equal(sent.length, 1);
    assert.match(sent[0].html, /Hello &lt;b&gt;/);
    assert.match(sent[0].html, /#\/join\//);
    assert.match(sent[0].text, /Join: https:\/\/x\.example\.com\/#\/join\//);
    assert.equal((await oa.call(p + "/test", { method: "POST", body: { design: t.design } })).json.to, "ola@mail.test");
    assert.equal((await oa.call(p + `/templates/${t.id}`, { method: "DELETE" })).status, 200);
  } finally { srv.closeAllConnections?.(); srv.close(); }
});
