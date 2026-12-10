const safeStorage = {
  get: (k) => {
    try { return localStorage.getItem(k); } catch { return null; }
  },
  set: (k, v) => {
    try { localStorage.setItem(k, v); } catch { /* storage unavailable */ }
  },
  del: (k) => {
    try { localStorage.removeItem(k); } catch { /* storage unavailable */ }
  },
};
export { safeStorage as storage };

/** Guest attendees keep a per-webinar token in this browser (signed-in users don't need one). */
export const attendeeToken = (id) => safeStorage.get(`attendee:${id}`);

/** Platform staff choose which organisation they are working in; it is sent with every request (org users are pinned server-side). */
let currentOrg = safeStorage.get("org") || "";
export const getOrg = () => currentOrg;
export const setOrg = (id) => {
  currentOrg = id || "";
  if (currentOrg) safeStorage.set("org", currentOrg);
  else safeStorage.del("org");
};

/** The session cookie is sent automatically; X-Requested-With is the CSRF guard the server requires on writes. */
export async function api(path, { method = "GET", body, token, org } = {}) {
  const headers = { "X-Requested-With": "webinar" };
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers["X-Attendee-Token"] = token;
  const useOrg = org ?? currentOrg;
  if (useOrg) headers["X-Org"] = useOrg;
  const res = await fetch(path, { method, headers, credentials: "same-origin", body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const fmtDate = (iso) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Uploads a video (MP4 or WebM, up to 60 MB) and returns { url }. */
export async function uploadVideo(file) {
  if (file.size > 60_000_000) throw new Error("Videos can be up to 60 MB");
  const headers = { "X-Requested-With": "webinar", "Content-Type": "application/octet-stream" };
  if (currentOrg) headers["X-Org"] = currentOrg;
  const res = await fetch("/api/uploads/video", { method: "POST", headers, credentials: "same-origin", body: file });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  return data;
}
/** Uploads a picture (PNG, JPG, WebP or GIF, up to 5 MB) and returns { url }. */
export async function uploadImage(file) {
  if (file.size > 5_000_000) throw new Error("Images can be up to 5 MB");
  const headers = { "X-Requested-With": "webinar", "Content-Type": "application/octet-stream" };
  if (currentOrg) headers["X-Org"] = currentOrg;
  const res = await fetch("/api/uploads", { method: "POST", headers, credentials: "same-origin", body: file });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  return data;
}
