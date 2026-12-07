import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Store } from "./store.js";
import { createApp } from "./app.js";

let server, base;
const ADMIN = "test-admin";
const j = (path, { method = "GET", body, headers = {} } = {}) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...headers }, body: body && JSON.stringify(body) });
const adm = { Authorization: `Bearer ${ADMIN}` };

before(async () => {
  server = createApp({ store: new Store(null), adminToken: ADMIN });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.closeAllConnections?.() || server.close());

test("full webinar flow", async () => {
  // admin required
  assert.equal((await j("/api/admin/webinars")).status, 401);

  // validation
  assert.equal((await j("/api/admin/webinars", { method: "POST", headers: adm, body: { title: "x", startsAt: "2030-01-01T10:00:00Z", streamUrl: "http://insecure" } })).status, 400);

  const w = await (await j("/api/admin/webinars", { method: "POST", headers: adm, body: { title: "Intro", host: "Sam", startsAt: "2030-01-01T10:00:00Z", streamUrl: "https://www.youtube.com/embed/abc" } })).json();
  assert.equal(w.status, "scheduled");

  // public list hides the stream url
  const list = await (await j("/api/webinars")).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].streamUrl, undefined);

  // registration
  assert.equal((await j(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann", email: "bad" } })).status, 400);
  const reg = await (await j(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann", email: "Ann@Example.com" } })).json();
  const again = await (await j(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann", email: "ann@example.com" } })).json();
  assert.equal(reg.token, again.token, "duplicate email reuses the registration");
  const t = { "X-Attendee-Token": reg.token };

  // room requires a token; stream hidden until live
  assert.equal((await j(`/api/webinars/${w.id}/room`)).status, 401);
  let room = await (await j(`/api/webinars/${w.id}/room`, { headers: t })).json();
  assert.equal(room.webinar.streamUrl, "");

  // chat closed until live
  assert.equal((await j(`/api/webinars/${w.id}/messages`, { method: "POST", headers: t, body: { text: "hi" } })).status, 400);

  await j(`/api/admin/webinars/${w.id}`, { method: "PATCH", headers: adm, body: { status: "live" } });
  room = await (await j(`/api/webinars/${w.id}/room`, { headers: t })).json();
  assert.equal(room.webinar.streamUrl, "https://www.youtube.com/embed/abc");

  // live SSE delivers chat
  const ctrl = new AbortController();
  const sse = await fetch(`${base}/api/webinars/${w.id}/events?token=${reg.token}`, { signal: ctrl.signal });
  const reader = sse.body.getReader();
  await reader.read(); // retry preamble
  const posted = await j(`/api/webinars/${w.id}/messages`, { method: "POST", headers: t, body: { text: "<b>hello</b>" } });
  assert.equal(posted.status, 201);
  const { value } = await reader.read();
  assert.match(new TextDecoder().decode(value), /event: message[\s\S]*hello/);
  ctrl.abort();

  // flood control
  assert.equal((await j(`/api/webinars/${w.id}/messages`, { method: "POST", headers: t, body: { text: "again" } })).status, 429);

  // Q&A + votes + moderation
  const q = await (await j(`/api/webinars/${w.id}/questions`, { method: "POST", headers: t, body: { text: "Why?" } })).json();
  let v = await (await j(`/api/webinars/${w.id}/questions/${q.id}/upvote`, { method: "POST", headers: t })).json();
  assert.equal(v.votes.length, 1);
  v = await (await j(`/api/webinars/${w.id}/questions/${q.id}/upvote`, { method: "POST", headers: t })).json();
  assert.equal(v.votes.length, 0, "second vote toggles off");
  assert.equal((await j(`/api/admin/webinars/${w.id}/questions/${q.id}`, { method: "PATCH", headers: t, body: { answered: true } })).status, 401);
  const done = await (await j(`/api/admin/webinars/${w.id}/questions/${q.id}`, { method: "PATCH", headers: adm, body: { answered: true } })).json();
  assert.equal(done.answered, true);

  // host can post and export CSV
  const hostMsg = await (await j(`/api/webinars/${w.id}/messages`, { method: "POST", headers: adm, body: { text: "Welcome" } })).json();
  assert.equal(hostMsg.isHost, true);
  const csv = await (await j(`/api/admin/webinars/${w.id}/registrants.csv`, { headers: adm })).text();
  assert.match(csv, /"ann@example.com"/);

  // end + delete
  await j(`/api/admin/webinars/${w.id}`, { method: "PATCH", headers: adm, body: { status: "ended" } });
  assert.equal((await j(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Bo", email: "bo@example.com" } })).status, 400);
  assert.equal((await j(`/api/admin/webinars/${w.id}`, { method: "DELETE", headers: adm })).status, 200);
  assert.equal((await j(`/api/webinars/${w.id}`)).status, 404);
});

import { createHmac } from "node:crypto";
import { signLiveKitToken } from "./livekit.js";

test("livekit token is a valid HS256 JWT with the right grants", () => {
  const t = signLiveKitToken({ apiKey: "k", apiSecret: "s3cret", room: "r1", identity: "host", name: "Sam", canPublish: true, now: 1_700_000_000_000 });
  const [h, p, sig] = t.split(".");
  assert.equal(sig, createHmac("sha256", "s3cret").update(`${h}.${p}`).digest("base64url"));
  const c = JSON.parse(Buffer.from(p, "base64url"));
  assert.equal(c.iss, "k");
  assert.equal(c.video.room, "r1");
  assert.equal(c.video.canPublish, true);
  assert.equal(c.exp - c.nbf, 6 * 3600);
});

test("email, reminders, browser streaming and join links", async () => {
  const sent = [];
  const srv = createApp({
    store: new Store(null),
    adminToken: ADMIN,
    mailer: async (m) => void sent.push(m),
    livekit: { url: "wss://example.livekit.cloud", apiKey: "k", apiSecret: "s" },
    publicUrl: "https://webinars.example.com/",
  });
  await new Promise((r) => srv.listen(0, r));
  const b = `http://localhost:${srv.address().port}`;
  const call = (path, { method = "GET", body, headers = {} } = {}) =>
    fetch(b + path, { method, headers: { "Content-Type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  try {
    assert.deepEqual(await (await call("/api/config")).json(), { livekit: true, email: true });

    const start = new Date(Date.now() + 30 * 60 * 1000).toISOString(); // starts in 30 minutes
    const w = await (await call("/api/admin/webinars", { method: "POST", headers: adm, body: { title: "Live demo", startsAt: start, streamMode: "livekit" } })).json();
    assert.equal(w.streamMode, "livekit");

    const reg = await (await call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann", email: "ann@example.com" } })).json();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, new RegExp(`https://webinars.example.com/#/join/${w.id}/${reg.token}`));

    // re-registering sends no second confirmation
    await call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Ann", email: "ann@example.com" } });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 1);

    // reminder: once only
    assert.equal(srv.sendDueReminders(), 1);
    assert.equal(srv.sendDueReminders(), 0);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 2);
    assert.match(sent[1].subject, /Starting soon/);
    // far from start: nothing to send
    await call(`/api/webinars/${w.id}/register`, { method: "POST", body: { name: "Bo", email: "bo@example.com" } });
    assert.equal(srv.sendDueReminders(Date.now() - 5 * 3600 * 1000), 0);

    // browser streaming tokens: attendee can't publish, host can, not before live for attendees
    const t = { "X-Attendee-Token": reg.token };
    assert.equal((await call(`/api/webinars/${w.id}/livekit-token`, { method: "POST", headers: t })).status, 400);
    const hostTok = await (await call(`/api/webinars/${w.id}/livekit-token`, { method: "POST", headers: adm })).json();
    assert.equal(hostTok.canPublish, true);
    await call(`/api/admin/webinars/${w.id}`, { method: "PATCH", headers: adm, body: { status: "live" } });
    const att = await (await call(`/api/webinars/${w.id}/livekit-token`, { method: "POST", headers: t })).json();
    assert.equal(att.canPublish, false);
    assert.equal(JSON.parse(Buffer.from(att.token.split(".")[1], "base64url")).video.canPublish, false);
    assert.equal((await call(`/api/webinars/${w.id}/livekit-token`, { method: "POST" })).status, 401);
    const room = await (await call(`/api/webinars/${w.id}/room`, { headers: t })).json();
    assert.equal(room.webinar.streamUrl, "");
  } finally {
    srv.closeAllConnections?.();
    srv.close();
  }

  // without LiveKit configured, livekit mode is refused
  assert.equal((await j("/api/admin/webinars", { method: "POST", headers: adm, body: { title: "x", startsAt: "2030-01-01T10:00:00Z", streamMode: "livekit" } })).status, 400);
});
