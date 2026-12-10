// Turns an email design (blocks) into HTML and plain text. Used by the server to send and by the builder to preview, so both match.
export const BLOCK_TYPES = ["heading", "text", "image", "button", "webinar", "columns", "divider", "spacer", "footer"];
export const FONTS = { sans: "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", serif: "Georgia,'Times New Roman',serif", mono: "'Courier New',Courier,monospace" };
export const TOKENS = ["{name}", "{webinar}", "{date}", "{link}"];
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fill = (s, v) => String(s ?? "").replace(/\{(name|webinar|date|link)\}/g, (_, k) => v[k] ?? "");
const absUrl = (u, base) => { const x = fill(u, {}); return /^\//.test(x) ? String(base || "").replace(/\/+$/, "") + x : x; };
const safeHref = (u) => (/^(https?:\/\/|mailto:)/i.test(u) ? u : "#");
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" style="color:inherit;text-decoration:underline">$1</a>');
const paras = (s, v) => fill(s, v).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => inline(p).replace(/\n/g, "<br>"));
const SIZES = { large: 32, medium: 24, small: 19 };
const al = (a) => (["left", "center", "right"].includes(a) ? a : "left");

export function renderEmail(d, v = {}, base = "") {
  d = d || {};
  const accent = d.accent || "#6b5bff", page = d.bg || "#f3f2fb", card = d.cardBg || "#ffffff", ink = d.ink || "#1a1840";
  const font = FONTS[d.font] || FONTS.sans;
  const vars = { name: v.name || "there", webinar: v.webinar || "", date: v.date || "", link: v.link || "" };
  const td = (inner, pad = "12px 32px") => `<tr><td style="padding:${pad};font-family:${font};color:${ink}">${inner}</td></tr>`;
  const btn = (label, url, a, color = accent) => `<table role="presentation" cellpadding="0" cellspacing="0" align="${al(a)}" style="margin:${al(a) === "center" ? "0 auto" : al(a) === "right" ? "0 0 0 auto" : "0"}"><tr><td bgcolor="${esc(color)}" style="border-radius:8px"><a href="${esc(safeHref(absUrl(fill(url, vars), base)))}" style="display:inline-block;padding:14px 28px;font-family:${font};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px">${esc(fill(label, vars))}</a></td></tr></table>`;
  const rows = [];
  for (const b of d.blocks || []) {
    if (b.hidden) continue;
    if (b.type === "heading") rows.push(td(`<h1 style="margin:0;font-size:${SIZES[b.size] || 24}px;line-height:1.25;text-align:${al(b.align)};color:${ink}">${esc(fill(b.text, vars))}</h1>`, "20px 32px 8px"));
    else if (b.type === "text") rows.push(td(paras(b.body, vars).map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;text-align:${al(b.align)}">${p}</p>`).join("")));
    else if (b.type === "image" && b.url) {
      const im = `<img src="${esc(absUrl(b.url, base))}" alt="${esc(b.alt || "")}" width="${b.full ? 600 : 536}" style="display:block;width:100%;max-width:${b.full ? 600 : 536}px;height:auto;border:0;border-radius:${b.full ? 0 : 8}px">`;
      rows.push(`<tr><td style="padding:${b.full ? "0" : "12px 32px"}">${b.link ? `<a href="${esc(safeHref(absUrl(fill(b.link, vars), base)))}">${im}</a>` : im}</td></tr>`);
    } else if (b.type === "button") rows.push(td(btn(b.label || "Open", b.url, b.align), "16px 32px"));
    else if (b.type === "webinar") rows.push(td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3e1f3;border-radius:10px"><tr><td style="padding:20px;font-family:${font};color:${ink}"><div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${esc(accent)};font-weight:700">${esc(fill(b.label || "Your webinar", vars))}</div><div style="font-size:20px;font-weight:700;margin:6px 0 4px">${esc(vars.webinar)}</div><div style="font-size:15px;margin-bottom:16px;opacity:.8">${esc(vars.date)}</div>${btn(b.button || "Join the webinar", "{link}", "left")}</td></tr></table>`, "12px 32px"));
    else if (b.type === "columns") {
      const col = (t) => paras(t, vars).map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55">${p}</p>`).join("");
      rows.push(td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="col" width="50%" valign="top" style="padding-right:10px;font-family:${font};color:${ink}">${col(b.left)}</td><td class="col" width="50%" valign="top" style="padding-left:10px;font-family:${font};color:${ink}">${col(b.right)}</td></tr></table>`));
    } else if (b.type === "divider") rows.push(`<tr><td style="padding:12px 32px"><div style="border-top:1px solid #dcdaf0;font-size:0;line-height:0">&nbsp;</div></td></tr>`);
    else if (b.type === "spacer") rows.push(`<tr><td style="height:${Math.min(120, Math.max(8, +b.height || 24))}px;font-size:0;line-height:0">&nbsp;</td></tr>`);
    else if (b.type === "footer") rows.push(td(`<div style="font-size:12px;line-height:1.5;text-align:center;color:#7a7898">${paras(b.text, vars).join("<br>")}</div>`, "20px 32px 28px"));
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(fill(d.subject, vars))}</title><style>@media(max-width:620px){.wrap{width:100%!important}.col{display:block!important;width:100%!important;padding:0!important}}body{margin:0}</style></head><body style="margin:0;background:${esc(page)}"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(fill(d.preheader, vars))}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${esc(page)}"><tr><td align="center" style="padding:24px 12px"><table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;background:${esc(card)};border-radius:12px;overflow:hidden">${rows.join("")}</table></td></tr></table></body></html>`;
  return { html, text: renderText(d, vars, base) };
}

export function renderText(d, vars, base = "") {
  const out = [];
  for (const b of d.blocks || []) {
    if (b.hidden) continue;
    if (b.type === "heading") out.push(fill(b.text, vars).toUpperCase());
    else if (b.type === "text") out.push(fill(b.body, vars).replace(/\*\*(.+?)\*\*/g, "$1"));
    else if (b.type === "image" && b.link) out.push(absUrl(fill(b.link, vars), base));
    else if (b.type === "button") out.push(`${fill(b.label || "Open", vars)}: ${absUrl(fill(b.url, vars), base)}`);
    else if (b.type === "webinar") out.push(`${vars.webinar}\n${vars.date}\n${fill(b.button || "Join the webinar", vars)}: ${vars.link}`);
    else if (b.type === "columns") out.push(fill(b.left, vars) + "\n\n" + fill(b.right, vars));
    else if (b.type === "divider") out.push("-----");
    else if (b.type === "footer") out.push(fill(b.text, vars));
  }
  return out.filter(Boolean).join("\n\n");
}
