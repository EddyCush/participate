// Keeps only safe, email-friendly HTML (used when saving, sending and loading the editor), and fills #placeholders#.
const TAGS = new Set("p div span br b strong i em u s strike sub sup h1 h2 h3 h4 ul ol li a img table thead tbody tfoot tr td th hr blockquote font center".split(" "));
const VOID = new Set(["br", "hr", "img"]);
const COMMON = ["style", "align", "title"];
const ATTRS = {
  a: ["href", "target"], img: ["src", "alt", "width", "height"], font: ["color", "face", "size"],
  table: ["width", "border", "cellpadding", "cellspacing", "bgcolor"], td: ["colspan", "rowspan", "width", "height", "valign", "bgcolor"], th: ["colspan", "rowspan", "width", "height", "valign", "bgcolor"], tr: ["valign", "bgcolor"],
  ul: [], ol: ["type", "start"], li: [],
};
const PROPS = /^(color|background(-color)?|font(-family|-size|-weight|-style)?|text-(align|decoration|transform|indent)|line-height|letter-spacing|margin(-(top|right|bottom|left))?|padding(-(top|right|bottom|left))?|border(-(top|right|bottom|left))?(-(width|style|color|radius))?|border-collapse|width|height|max-width|min-width|display|vertical-align|list-style-type|white-space)$/;
const escAttr = (s) => String(s).replace(/&(?!(?:[a-z]+|#\d+);)/gi, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cleanStyle = (st) => String(st).split(";").map((d) => d.trim()).filter(Boolean).filter((d) => {
  const i = d.indexOf(":"); if (i < 1) return false;
  const k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim();
  return PROPS.test(k) && v && !/url\s*\(|expression|javascript|[<>\\@]|behavior/i.test(v);
}).join("; ");
const okUrl = (u, kind) => {
  const v = String(u).trim();
  if (/^#\w+#$/.test(v)) return true; // a placeholder such as #join_link#
  if (kind === "src") return /^(https:\/\/|\/uploads\/|\/media\/)/i.test(v);
  return /^(https?:\/\/|mailto:|tel:|\/uploads\/|\/media\/)/i.test(v);
};
export function sanitizeHtml(input, max = 200000) {
  let s = String(input ?? "").slice(0, max);
  s = s.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|iframe|object|embed|noscript|template|svg|math|form)\b[\s\S]*?(<\/\1\s*>|$)/gi, "");
  let out = "", last = 0, m;
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  while ((m = re.exec(s))) {
    out += s.slice(last, m.index).replace(/</g, "&lt;").replace(/>/g, "&gt;");
    last = re.lastIndex;
    const tag = m[2].toLowerCase();
    if (!TAGS.has(tag)) continue;
    if (m[1]) { if (!VOID.has(tag)) out += `</${tag}>`; continue; }
    let attrs = "";
    const are = /([a-zA-Z_:][-\w:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g; let a;
    while ((a = are.exec(m[3]))) {
      const name = a[1].toLowerCase(); let val = a[2] ?? a[3] ?? a[4] ?? "";
      if (name.startsWith("on") || !(COMMON.includes(name) || (ATTRS[tag] || []).includes(name))) continue;
      if (name === "style") { val = cleanStyle(val); if (!val) continue; }
      else if (name === "href" || name === "src") { if (!okUrl(val, name)) continue; }
      else if (name === "target") val = "_blank";
      else if (name === "align" && !/^(left|right|center|justify)$/i.test(val)) continue;
      else if (!/^[\w\s%#.,-]{0,60}$/.test(val) && name !== "alt" && name !== "title" && name !== "face") continue;
      attrs += ` ${name}="${escAttr(val)}"`;
    }
    if (tag === "a" && /href=/.test(attrs)) attrs += ' rel="noopener noreferrer"';
    out += `<${tag}${attrs}>`;
  }
  return (out + s.slice(last).replace(/</g, "&lt;").replace(/>/g, "&gt;")).trim();
}
export const PLACEHOLDERS = [
  ["first_name", "First name"], ["last_name", "Last name"], ["full_name", "Full name"], ["email", "Email address"],
  ["event_name", "Event name"], ["webinar_title", "Webinar title"], ["webinar_date", "Webinar date and time"], ["join_link", "Personal join link"], ["organisation", "Organisation name"],
];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const fillPlaceholders = (s, vars, html = true) => String(s ?? "").replace(/#([a-z_]+)#/g, (m, k) => (k in vars ? (html ? esc(vars[k]) : String(vars[k])) : m));
export const htmlToText = (h) => String(h).replace(/<(br|\/p|\/div|\/h[1-4]|\/tr|\/li)\b[^>]*>/gi, "\n").replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();
export const wrapEmail = (inner, base = "") => {
  const body = base ? inner.replace(/(src|href)="(\/[^"]*)"/g, (_, a, u) => `${a}="${base.replace(/\/+$/, "")}${u}"`) : inner;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>img{max-width:100%;height:auto}td p,th p,li p{margin:0}</style></head><body style="margin:0;padding:16px;background:#ffffff"><div style="max-width:640px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222222">${body}</div></body></html>`;
};
