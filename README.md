# Webinar System

A basic webinar platform: **Node** (no dependencies, plain `http`) + **React**.

## Run
```bash
npm install
npm run build
ADMIN_TOKEN=choose-a-secret npm start     # http://localhost:3000
```
Host console: `http://localhost:3000/#/admin` (sign in with `ADMIN_TOKEN`).
Env: `PORT` (3000), `ADMIN_TOKEN` (random per run if unset), `DATA_FILE` (data/db.json).
Dev: `npm run dev` (rebuilds the client on change). Tests: `npm test`.

## Features
- Public webinar list and detail pages; attendee registration (name + email, deduplicated by email)
- Live room: embedded stream, real-time chat and Q&A with upvotes (server-sent events)
- Host console: schedule webinars, Go live / End, view and export registrants (CSV), moderate chat and questions, host can chat in the room
- Chat opens only while live; stream URL is revealed only to registrants while live

## Optional: email and browser broadcasting
Both are off until configured; the host console shows what is available.

| Feature | Env vars | Account |
|---|---|---|
| Confirmation + 1-hour reminder emails (with a personal join link that works on any device) | `RESEND_API_KEY`, `MAIL_FROM`, `PUBLIC_URL` | resend.com (verify your sending domain) |
| Host broadcasts camera / mic / screen share from the browser; attendees watch in the room | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | livekit.io (LiveKit Cloud has a free tier) |

Pick "Broadcast from this browser" when scheduling, click Go live, then open the room and use Start camera / Share screen.
Notes: the LiveKit client library is loaded from a pinned jsDelivr URL when the room opens (`client/pages/LiveVideo.jsx`).
Browser broadcasting suits small to medium audiences; check your LiveKit plan's limits.

## Layout
- `server/app.js` REST + SSE API and static hosting · `server/store.js` JSON-file persistence
- `client/` React app (hash routing): `pages/Home`, `Detail`, `Room`, `Admin`

## Limits (by design, for a basic system)
- Video is either an embedded https stream (YouTube Live, Vimeo, etc.) or LiveKit browser broadcasting (needs a LiveKit account)
- JSON-file storage and in-memory SSE suit a single server instance; use a real database and pub/sub to scale
- Emails are plain text and reminders are sent once, in the hour before start; the join link in the email carries the attendee token, so it works on any device
- Serve behind HTTPS in production

## Deploy (Render)
1. Push this folder to a GitHub repo.
2. In Render: New > Blueprint, pick the repo (it reads `render.yaml`).
3. Enter `ADMIN_TOKEN` (a long random secret) when prompted. A 1 GB disk is mounted at `/data` for the database file.
4. Open `https://<your-service>.onrender.com/#/admin` and sign in.

Any Docker host works too: `docker build -t webinar . && docker run -p 3000:3000 -e ADMIN_TOKEN=secret -v webinar-data:/data webinar`
