/**
 * Email via the Resend HTTP API (no dependency). Returns null when not configured,
 * so the rest of the app simply skips email.
 * Env: RESEND_API_KEY, MAIL_FROM (e.g. "Participate <hello@yourdomain.com>")
 */
export function createMailer({ apiKey, from, fetchImpl = fetch }) {
  if (!apiKey || !from) return null;
  return async function send({ to, subject, text, html }) {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, ...(html ? { html } : {}) }),
    });
    if (!res.ok) throw new Error(`Email provider error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
}
