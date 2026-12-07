# Participate

A basic webinar platform: **Node** (no dependencies, plain `http`) + **React**.

## Run
```bash
npm install
npm run build
ADMIN_TOKEN=choose-a-secret npm start     # http://localhost:3000
```
First visit: open `/#/login` and complete **first-time setup**. Enter the server's `ADMIN_TOKEN` once to prove you own it, then choose your own admin email and password. After that, everyone signs in with an account.
Env: `PORT` (3000), `ADMIN_TOKEN` (random per run if unset; used only for first setup and admin recovery), `DATA_FILE` (data/db.json).
Dev: `npm run dev` (rebuilds the client on change). Tests: `npm test`.

## Accounts, roles and permissions
- Email + password accounts (scrypt-hashed passwords, 14-day sign-in sessions in an HttpOnly cookie, login rate limiting, CSRF header on writes).
- Four roles: **admin** (everything, locked so you can't lock yourself out), **host** (creates and runs their own webinars), **moderator** (moderates chat and Q&A in any webinar), **attendee**.
- **Users and permissions** page (`/#/admin/users`, admins only): add users, change roles, reset passwords, disable or delete accounts, and edit a role-by-permission matrix. Two switches control whether anyone can self-sign-up and whether guests can register with just a name and email.
- Guests who register without an account follow the attendee column of the matrix.
- Forgot the admin password? On the sign-in page choose **Admin recovery** and enter the server's `ADMIN_TOKEN`.
- Permissions are per role, not per person: to give one person different rights, change their role.

## Features
- Public webinar list and detail pages; attendee registration (name + email, deduplicated by email)
- Live room: embedded stream, real-time chat and Q&A with upvotes (server-sent events)
- Host console: schedule webinars, Go live / End, view and export registrants (CSV), moderate chat and questions, host can chat in the room; each host sees and manages only their own webinars (admins see all)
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
- Serve behind HTTPS in production (the cookie is marked Secure automatically behind an HTTPS proxy)
- No email-based password reset for ordinary users: an admin resets it from the Users page

## Deploy (Render)
1. Push this folder to a GitHub repo.
2. In Render: New > Blueprint, pick the repo (it reads `render.yaml`).
3. Enter `ADMIN_TOKEN` (a long random secret) when prompted. A 1 GB disk is mounted at `/data` for the database file.
4. Open `https://<your-service>.onrender.com/#/admin` and sign in.

Any Docker host works too: `docker build -t webinar . && docker run -p 3000:3000 -e ADMIN_TOKEN=secret -v webinar-data:/data webinar`

## Layers

1. **Platform staff** (system developers): roles `platform_admin`, `developer`, `support`, each with editable permissions. They see every organisation, user and webinar. Developers can also act as admin inside any organisation; support is read-only.
2. **Organisations** (customers): each has its own users, roles and permission settings, sign-up switches and public page (`#/o/<address>`). One organisation can never see another's data.
3. **Events** group webinars inside an organisation (a conference, a series). **Webinars** sit inside an event and are created by its hosts and admins.

Platform staff create organisations (and each one's first admin) from the Organisations page. An older single-organisation database is upgraded automatically on first start: existing admins become platform admins, and everyone else plus all webinars move into a "Default organisation".
