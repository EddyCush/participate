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

export const attendeeToken = (id) => safeStorage.get(`attendee:${id}`);
export const adminToken = () => safeStorage.get("adminToken");

export async function api(path, { method = "GET", body, admin, token } = {}) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (admin) headers.Authorization = `Bearer ${admin}`;
  if (token) headers["X-Attendee-Token"] = token;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

export const fmtDate = (iso) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
