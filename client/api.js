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

/** The session cookie is sent automatically; X-Requested-With is the CSRF guard the server requires on writes. */
export async function api(path, { method = "GET", body, token } = {}) {
  const headers = { "X-Requested-With": "webinar" };
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers["X-Attendee-Token"] = token;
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
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
