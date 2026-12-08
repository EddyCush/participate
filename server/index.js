import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { Store } from "./store.js";
import { createApp } from "./app.js";
import { createMailer } from "./mail.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;
const port = Number(env.PORT) || 3000;
let adminToken = env.ADMIN_TOKEN;
if (!adminToken) {
  adminToken = randomBytes(9).toString("hex");
  console.log(`No ADMIN_TOKEN set. Using a temporary one for this run: ${adminToken}`);
}

const mailer = createMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM });
const livekit =
  env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
    ? { url: env.LIVEKIT_URL, apiKey: env.LIVEKIT_API_KEY, apiSecret: env.LIVEKIT_API_SECRET }
    : null;
const publicUrl = env.PUBLIC_URL || `http://localhost:${port}`;
if (mailer && !env.PUBLIC_URL) console.warn("PUBLIC_URL is not set: email links will point at localhost.");

const store = new Store(env.DATA_FILE || join(root, "data", "db.json"));
const server = createApp({ store, adminToken, staticDir: join(root, "dist"), mailer, livekit, publicUrl, uploadDir: join(dirname(env.DATA_FILE || join(root, "data", "db.json")), "uploads") });

if (mailer) setInterval(() => server.sendDueReminders(), 60_000).unref();

server.listen(port, () => {
  console.log(`Webinar system running at http://localhost:${port}  (host console: /#/admin)`);
  console.log(`Email: ${mailer ? "on" : "off"} · Browser streaming: ${livekit ? "on" : "off"}`);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    store.flush();
    process.exit(0);
  });
}
