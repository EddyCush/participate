import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import ImageInput from "./ImageInput.jsx";
import { sanitizeHtml } from "../../shared/emailHtml.js";

const FONTS = ["Arial", "Verdana", "Tahoma", "Trebuchet MS", "Georgia", "Times New Roman", "Courier New"];
const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 40];
const SWATCHES = ["#000000", "#444444", "#888888", "#cccccc", "#ffffff", "#d32f2f", "#f57c00", "#fbc02d", "#388e3c", "#0288d1", "#1a73e8", "#7b1fa2", "#e91e63", "#6b5bff", "#00acc1"];
const SYMBOLS = ["£", "$", "€", "¥", "%", "©", "®", "™", "•", "→", "✓", "★"];
const BLOCKS = {
  "Button": '<table cellpadding="0" cellspacing="0" style="margin:12px 0"><tr><td style="background-color: #1a73e8; border-radius: 6px; padding: 12px 24px"><a href="https://" style="color: #ffffff; font-weight: bold; text-decoration: none">Button text</a></td></tr></table>',
  "Divider": '<hr style="border: 0; border-top: 1px solid #cccccc; margin: 16px 0">',
  "Event details box": '<table width="100%" cellpadding="12" cellspacing="0" style="border: 1px solid #dddddd; border-collapse: collapse"><tr><td style="background-color: #f6f6fb"><b>#webinar_title#</b><br>#webinar_date#<br><a href="#join_link#">Join the webinar</a></td></tr></table>',
  "Two columns": '<table width="100%" cellpadding="8" cellspacing="0" style="border-collapse: collapse"><tr><td width="50%" valign="top">Left column</td><td width="50%" valign="top">Right column</td></tr></table>',
  "Signature": "<p>Kind regards,<br><b>#organisation#</b></p>",
  "Small print": '<p style="font-size: 11px; color: #888888">You are receiving this email because you registered for #event_name#.</p>',
};
const STARTER = "<p>Hi #first_name#,</p><p><br></p><p>Kind regards,<br>#organisation#</p>";
const cellTable = (r, c, border = true) => {
  const td = `<td style="${border ? "border: 1px solid #cccccc; " : ""}padding: 6px" valign="top">&nbsp;</td>`;
  const row = `<tr>${td.repeat(c)}</tr>`;
  return `<table width="100%" cellpadding="6" cellspacing="0" ${border ? 'border="1" ' : ""}style="border-collapse: collapse${border ? "; border: 1px solid #cccccc" : ""}">${row.repeat(r)}</table><p><br></p>`;
};

function Menu({ label, title, children, wide, active }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => { if (!open) return; const h = (e) => { if (!box.current?.contains(e.target)) setOpen(false); }; document.addEventListener("mousedown", h); return () => document.removeEventListener("mousedown", h); }, [open]);
  return (
    <span className="ee-menu" ref={box}>
      <button type="button" className={`ee-btn ${active ? "on" : ""}`} title={title} aria-label={title} aria-expanded={open} onMouseDown={(e) => { e.preventDefault(); setOpen(!open); }}>{label}<span className="ee-chev">▾</span></button>
      {open && <div className={`ee-pop ${wide ? "wide" : ""}`} onMouseDown={(e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); }} onClick={(e) => { if (e.target.closest("[data-pick]")) setOpen(false); }}>{typeof children === "function" ? children(() => setOpen(false)) : children}</div>}
    </span>
  );
}
const Btn = ({ title, onClick, children, on }) => <button type="button" className={`ee-btn ${on ? "on" : ""}`} title={title} aria-label={title} onMouseDown={(e) => { e.preventDefault(); onClick(); }}>{children}</button>;

function TemplateEditor({ ev, info, tpl, onBack, onSaved }) {
  const ed = useRef(null);
  const wrap = useRef(null);
  const saved = useRef(null);
  const [f, setF] = useState({ name: tpl.name || "", description: tpl.description || "", subject: tpl.subject || "" });
  const [id, setId] = useState(tpl.id || null);
  const [source, setSource] = useState(false);
  const [src, setSrc] = useState("");
  const [device, setDevice] = useState("desktop");
  const [spell, setSpell] = useState(true);
  const [bar, setBar] = useState(null); // floating table toolbar position
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [dirty, setDirty] = useState(false);
  const [link, setLink] = useState({ url: "https://", text: "" });
  const [grid, setGrid] = useState([0, 0]);
  const [imgSel, setImgSel] = useState(null); // the picture being resized: { el, top, left, w, h }

  useEffect(() => { if (ed.current) ed.current.innerHTML = sanitizeHtml(tpl.html || STARTER) || "<p><br></p>"; }, []);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setDirty(true); setNote(""); };
  const touched = () => { setDirty(true); setNote(""); };

  const saveSel = useCallback(() => { const s = getSelection(); if (s.rangeCount && ed.current?.contains(s.anchorNode)) saved.current = s.getRangeAt(0).cloneRange(); }, []);
  const restore = () => { ed.current.focus(); const s = getSelection(); if (saved.current) { s.removeAllRanges(); s.addRange(saved.current); } };
  const cellOf = () => { const s = getSelection(); let n = s.anchorNode; if (!n || !ed.current?.contains(n)) return null; n = n.nodeType === 1 ? n : n.parentElement; return n?.closest("td,th") && ed.current.contains(n.closest("td,th")) ? n.closest("td,th") : null; };
  useEffect(() => {
    const h = () => {
      saveSel();
      const c = cellOf();
      if (!c || !wrap.current) return setBar(null);
      const t = c.closest("table"), tr = t.getBoundingClientRect(), wr = wrap.current.getBoundingClientRect();
      setBar({ top: Math.max(4, tr.top - wr.top - 52), left: Math.min(Math.max(8, tr.left - wr.left + 12), Math.max(8, wr.width - 420)) });
    };
    document.addEventListener("selectionchange", h); return () => document.removeEventListener("selectionchange", h);
  }, []);

  const cmd = (c, v = null) => { restore(); document.execCommand("styleWithCSS", false, true); document.execCommand(c, false, v); touched(); saveSel(); };
  const html = (h) => { restore(); document.execCommand("insertHTML", false, h); touched(); saveSel(); };
  const px = (n) => { restore(); document.execCommand("styleWithCSS", false, true); document.execCommand("fontSize", false, "7"); ed.current.querySelectorAll('font[size="7"], span[style*="xxx-large"]').forEach((el) => { el.removeAttribute("size"); el.style.fontSize = n + "px"; }); touched(); saveSel(); };
  const listStyle = (kind, type) => { cmd(kind === "ul" ? "insertUnorderedList" : "insertOrderedList"); const s = getSelection(); let n = s.anchorNode; n = n?.nodeType === 1 ? n : n?.parentElement; const l = n?.closest(kind); if (l) l.style.listStyleType = type; };
  const align = (a) => cmd({ left: "justifyLeft", center: "justifyCenter", right: "justifyRight", full: "justifyFull" }[a]);
  const useSource = () => { if (!source) { setSrc(ed.current.innerHTML); setSource(true); } else { ed.current.innerHTML = sanitizeHtml(src) || "<p><br></p>"; setSource(false); touched(); } };

  // picture resizing: drag a corner, the picture keeps its shape
  const rectOf = (el) => { const r = el.getBoundingClientRect(), c = wrap.current.getBoundingClientRect(); return { top: r.top - c.top, left: r.left - c.left, w: r.width, h: r.height }; };
  const pickImg = (e) => { if (e.target.tagName === "IMG") { const r = window.getSelection(); r.removeAllRanges(); setImgSel({ el: e.target, ...rectOf(e.target) }); } else setImgSel(null); };
  const dragImg = (corner) => (e) => {
    e.preventDefault(); e.stopPropagation();
    const el = imgSel.el, startX = e.clientX, startW = el.getBoundingClientRect().width, maxW = ed.current.clientWidth - 48, left = corner.includes("l");
    const move = (m) => {
      const w = Math.round(Math.min(maxW, Math.max(24, startW + (left ? startX - m.clientX : m.clientX - startX))));
      el.removeAttribute("width"); el.removeAttribute("height");
      el.style.width = w + "px"; el.style.height = "auto"; el.style.maxWidth = "100%";
      setImgSel({ el, ...rectOf(el) });
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); touched(); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  // table actions
  const T = (fn) => { const c = cellOf(); if (!c) return; const t = c.closest("table"); fn(c, t, c.parentElement, [...c.parentElement.children].indexOf(c)); touched(); setBar(null); };
  const mkCell = (like) => { const n = document.createElement(like.tagName.toLowerCase()); n.setAttribute("style", like.getAttribute("style") || ""); n.setAttribute("valign", "top"); n.innerHTML = "&nbsp;"; return n; };
  const tableOps = {
    borders: () => T((c, t) => { const on = t.getAttribute("border") === "1" || /border:\s*1px/.test(t.getAttribute("style") || ""); t.setAttribute("border", on ? "0" : "1"); t.style.border = on ? "" : "1px solid #cccccc"; t.querySelectorAll("td,th").forEach((x) => { x.style.border = on ? "" : "1px solid #cccccc"; }); }),
    del: () => T((c, t) => t.remove()),
    colBefore: () => T((c, t, tr, i) => t.querySelectorAll("tr").forEach((r) => { const x = r.children[i]; if (x) r.insertBefore(mkCell(x), x); })),
    colAfter: () => T((c, t, tr, i) => t.querySelectorAll("tr").forEach((r) => { const x = r.children[i]; if (x) x.after(mkCell(x)); })),
    colDel: () => T((c, t, tr, i) => { if (tr.children.length <= 1) return t.remove(); t.querySelectorAll("tr").forEach((r) => r.children[i]?.remove()); }),
    rowBefore: () => T((c, t, tr) => { const n = tr.cloneNode(true); n.querySelectorAll("td,th").forEach((x) => { x.innerHTML = "&nbsp;"; }); tr.before(n); }),
    rowAfter: () => T((c, t, tr) => { const n = tr.cloneNode(true); n.querySelectorAll("td,th").forEach((x) => { x.innerHTML = "&nbsp;"; }); tr.after(n); }),
    rowDel: () => T((c, t, tr) => { if (t.querySelectorAll("tr").length <= 1) return t.remove(); tr.remove(); }),
  };

  const current = () => ({ ...f, html: sanitizeHtml(source ? src : ed.current.innerHTML) });
  const guard = async (what, fn) => { setBusy(what); setError(""); setNote(""); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(""); } };
  const save = () => guard("save", async () => {
    if (!f.name.trim()) throw new Error("Please give the template a name");
    if (!f.subject.trim()) throw new Error("Please add a subject");
    const body = current();
    const t = id ? await api(`/api/admin/events/${ev.id}/email/templates/${id}`, { method: "PUT", body }) : await api(`/api/admin/events/${ev.id}/email/templates`, { method: "POST", body });
    setId(t.id); setDirty(false); setNote("Saved."); onSaved();
  });
  const test = () => guard("test", async () => { const r = await api(`/api/admin/events/${ev.id}/email/test`, { method: "POST", body: { template: current() } }); setNote(`Test email sent to ${r.to}.`); });
  const back = () => { if (dirty && !window.confirm("You have changes that aren't saved. Leave without saving?")) return; onBack(); };

  return (
    <section className="stack ee">
      <div className="ee-top">
        <button className="btn ghost" onClick={back}>← Back</button>
        <button className="btn" disabled={!!busy || !info?.configured} onClick={test} title={info?.configured ? "Sends a sample to your own address" : "Email isn't switched on yet"}>{busy === "test" ? "Sending…" : "Send test email"}</button>
        <button className="btn ee-save" disabled={!!busy} onClick={save}>{busy === "save" ? "Saving…" : "✓ Save"}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {note && <p className="notice">{note}</p>}
      <div className="card stack">
        <h1>Select email template</h1>
        <label>Template name *<input value={f.name} onChange={set("name")} maxLength={80} /></label>
        <label>Template description<input value={f.description} onChange={set("description")} maxLength={300} placeholder="Template description" /></label>
        <label>Subject *<input value={f.subject} onChange={set("subject")} maxLength={150} placeholder="#event_name# Information" /></label>
        <div className="ee-toolbar" role="toolbar" aria-label="Formatting">
          <Menu label="Arial" title="Font" wide>{FONTS.map((x) => <button key={x} type="button" data-pick className="ee-item" style={{ fontFamily: x }} onClick={() => cmd("fontName", x)}>{x}</button>)}</Menu>
          <Menu label="14px" title="Font size">{SIZES.map((n) => <button key={n} type="button" data-pick className="ee-item" onClick={() => px(n)}>{n}px</button>)}</Menu>
          <Btn title="Bold" onClick={() => cmd("bold")}><b>B</b></Btn>
          <Btn title="Italic" onClick={() => cmd("italic")}><i>I</i></Btn>
          <Btn title="Underline" onClick={() => cmd("underline")}><u>U</u></Btn>
          <Btn title="Strikethrough" onClick={() => cmd("strikeThrough")}><s>S</s></Btn>
          <Menu label={<span className="ee-a" style={{ borderBottom: "3px solid #d32f2f" }}>A</span>} title="Text colour" wide>
            <div className="ee-sw">{SWATCHES.map((c) => <button key={c} type="button" data-pick className="ee-swatch" style={{ background: c }} aria-label={c} onClick={() => cmd("foreColor", c)} />)}</div>
            <label className="ee-custom">Custom <input type="color" onChange={(e) => cmd("foreColor", e.target.value)} /></label>
          </Menu>
          <Menu label={<span className="ee-a" style={{ background: "#fff176", padding: "0 3px" }}>ab</span>} title="Highlight colour" wide>
            <div className="ee-sw">{["#fff176", "#a5d6a7", "#81d4fa", "#f48fb1", "#ffcc80", "#ce93d8", "#eeeeee", "transparent"].map((c) => <button key={c} type="button" data-pick className="ee-swatch" style={{ background: c === "transparent" ? "#fff" : c }} aria-label={c} onClick={() => cmd("hiliteColor", c)}>{c === "transparent" ? "✕" : ""}</button>)}</div>
            <label className="ee-custom">Custom <input type="color" onChange={(e) => cmd("hiliteColor", e.target.value)} /></label>
          </Menu>
          <Menu label="☰" title="Alignment">{[["left", "Left"], ["center", "Centre"], ["right", "Right"], ["full", "Justify"]].map(([k, l]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => align(k)}>{l}</button>)}</Menu>
          <Menu label="• ≡" title="Bullet list">{[["disc", "● Filled dot"], ["circle", "○ Open circle"], ["square", "■ Square"]].map(([k, l]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => listStyle("ul", k)}>{l}</button>)}</Menu>
          <Menu label="1. ≡" title="Numbered list">{[["decimal", "1. 2. 3."], ["lower-alpha", "a. b. c."], ["upper-alpha", "A. B. C."], ["lower-roman", "i. ii. iii."]].map(([k, l]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => listStyle("ol", k)}>{l}</button>)}</Menu>
          <Menu label="$" title="Insert a symbol"><div className="ee-sw">{SYMBOLS.map((c) => <button key={c} type="button" data-pick className="ee-swatch sym" onClick={() => cmd("insertText", c)}>{c}</button>)}</div></Menu>
          <Menu label="▦" title="Insert table" wide>
            <p className="ee-cap">{grid[0] ? `${grid[0]} × ${grid[1]}` : "Choose size"}</p>
            <div className="ee-grid" onMouseLeave={() => setGrid([0, 0])}>{Array.from({ length: 36 }, (_, i) => { const r = Math.floor(i / 6) + 1, c = (i % 6) + 1; return <button key={i} type="button" data-pick className={`ee-cell ${r <= grid[0] && c <= grid[1] ? "on" : ""}`} aria-label={`${r} by ${c}`} onMouseEnter={() => setGrid([r, c])} onClick={() => html(cellTable(r, c))} />; })}</div>
          </Menu>
          <Menu label="🔗" title="Link" wide>{(close) => (
            <div className="stack" style={{ minWidth: 240 }}>
              <label>Address<input value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} placeholder="https://" /></label>
              <label>Text (if nothing is selected)<input value={link.text} onChange={(e) => setLink({ ...link, text: e.target.value })} /></label>
              <button type="button" className="btn small" onMouseDown={(e) => { e.preventDefault(); const sel = saved.current && !saved.current.collapsed; if (sel) cmd("createLink", link.url); else html(`<a href="${link.url.replace(/"/g, "")}">${(link.text || link.url).replace(/</g, "&lt;")}</a>`); setLink({ url: "https://", text: "" }); close(); }}>Add link</button>
              <button type="button" className="btn small ghost" onMouseDown={(e) => { e.preventDefault(); cmd("unlink"); close(); }}>Remove link</button>
            </div>
          )}</Menu>
          <Menu label="🖼" title="Image" wide>{(close) => (
            <div style={{ minWidth: 280 }}><ImageInput value="" onChange={(url) => { if (url) { html(`<img src="${url.replace(/"/g, "")}" alt="" style="max-width: 100%; height: auto">`); close(); } }} /></div>
          )}</Menu>
          <Btn title="Show or edit the HTML code" on={source} onClick={useSource}>{"</>"}</Btn>
          <span className="ee-sep" />
          <Menu label="#" title="Insert a placeholder (filled in for each person)" wide>{(info?.placeholders || []).map(([k, l]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => cmd("insertText", `#${k}#`)}><code>#{k}#</code> <span className="muted small">{l}</span></button>)}</Menu>
          <Menu label="◧" title="Insert a ready-made block" wide>{Object.entries(BLOCKS).map(([k, h]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => html(h)}>{k}</button>)}</Menu>
          <Btn title="Undo" onClick={() => cmd("undo")}>↶</Btn>
          <Btn title="Redo" onClick={() => cmd("redo")}>↷</Btn>
          <Btn title="Clear formatting" onClick={() => cmd("removeFormat")}>⌫</Btn>
          <Btn title="Insert a layout table without borders" onClick={() => html(cellTable(1, 2, false))}>▥</Btn>
          <Menu label="AB✓" title="Spell check" active={spell}>
            <button type="button" data-pick className="ee-item" onClick={() => setSpell(!spell)}>{spell ? "✓ " : ""}Check spelling as I type</button>
          </Menu>
          <span className="ee-sep" />
          <Btn title="Computer width" on={device === "desktop"} onClick={() => setDevice("desktop")}>🖥</Btn>
          <Btn title="Phone width" on={device === "phone"} onClick={() => setDevice("phone")}>📱</Btn>
        </div>
        <div className="ee-canvas" ref={wrap}>
          {bar && !source && (
            <div className="ee-tbar" style={{ top: bar.top, left: bar.left }} onMouseDown={(e) => e.preventDefault()}>
              {[["borders", "Table borders on or off", "▦"], ["del", "Delete table", "✕"], null, ["colBefore", "Add column before", "⇤+"], ["colAfter", "Add column after", "+⇥"], ["colDel", "Delete column", "|✕"], null, ["rowBefore", "Add row above", "⤒+"], ["rowAfter", "Add row below", "+⤓"], ["rowDel", "Delete row", "—✕"]].map((x, i) => x ? <button key={x[0]} type="button" className="ee-btn" title={x[1]} aria-label={x[1]} onMouseDown={(e) => { e.preventDefault(); tableOps[x[0]](); }}>{x[2]}</button> : <span key={i} className="ee-sep" />)}
            </div>
          )}
          {imgSel && !source && (
            <div className="ee-imgsel" style={{ top: imgSel.top, left: imgSel.left, width: imgSel.w, height: imgSel.h }}>
              {["tl", "tr", "bl", "br"].map((c) => <span key={c} className={`ee-h-${c}`} onPointerDown={dragImg(c)} />)}
              <span className="ee-imgsize">{Math.round(imgSel.w)} px wide</span>
            </div>
          )}
          {source
            ? <textarea className="ee-src" value={src} onChange={(e) => { setSrc(e.target.value); touched(); }} spellCheck={false} aria-label="HTML code" />
            : null}
          <div className="ee-page" style={{ width: device === "phone" ? 375 : "100%", display: source ? "none" : "block" }}>
            <div ref={ed} className="ee-area" contentEditable suppressContentEditableWarning spellCheck={spell} role="textbox" aria-multiline="true" aria-label="Email body" onInput={() => { touched(); setImgSel(null); }} onBlur={saveSel} onKeyUp={saveSel} onMouseUp={saveSel} onClick={pickImg} />
          </div>
        </div>
        <p className="hint">Placeholders such as #first_name# and #event_name# are filled in for each person when the email is sent. Press # in the toolbar for the full list.</p>
      </div>
    </section>
  );
}

/** Email templates for the selected event: build them in a live, editable preview, save them, test them and send them. */
export default function Email() {
  const { user, can, loading, isPlatform, activeEvent, events } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [info, setInfo] = useState(null);
  const [list, setList] = useState([]);
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const load = () => {
    if (!ev) return;
    api(`/api/admin/events/${ev.id}/email`).then((d) => setInfo((p) => ({ ...p, ...d }))).catch((e) => setError(e.message));
    api(`/api/admin/events/${ev.id}/email/templates`).then((d) => { setList(d.templates); setInfo((p) => ({ ...p, categories: d.categories, placeholders: d.placeholders })); }).catch(() => {});
  };
  useEffect(() => { setInfo(null); setEdit(null); setError(""); setNote(""); load(); }, [activeEvent]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/email" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to send email.</p>;
  if (!ev) return <section><h1>Email</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  if (edit) return <TemplateEditor key={edit.id || "new"} ev={ev} info={info} tpl={edit} onBack={() => { setEdit(null); load(); }} onSaved={load} />;

  async function del(t) { if (!window.confirm(`Delete "${t.name}"?`)) return; try { await api(`/api/admin/events/${ev.id}/email/templates/${t.id}`, { method: "DELETE" }); load(); } catch (e) { setError(e.message); } }

  return (
    <section className="stack ee-list">
      <p className="small"><a href="#/admin">← Events</a></p>
      <h1>Communication · Email</h1>
      <p className="muted small">Email templates for <b>{ev.name}</b>.</p>
      {info && info.configured === false && <p className="notice">Email isn't switched on for this system yet, so emails can't be sent. You can still create and save them.</p>}
      {error && <p className="error">{error}</p>}
      {note && <p className="notice">{note}</p>}
      <div><button className="btn" onClick={() => setEdit({})}>Create email</button></div>
      {list.length > 0 && (
        <div className="card ee-saved">
          {list.map((t) => (
            <div key={t.id} className="ee-row">
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <span><b>{t.name}</b> <span className="muted small">· {t.subject || "no subject"}</span></span>
                <span className="row-wrap">
                  <button className="btn small" onClick={() => setEdit(t)}>Edit</button>
                  <button className="btn small ghost" onClick={() => del(t)}>Delete</button>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      {info?.log?.length > 0 && (
        <div className="card stack"><h2>Sent so far</h2>
          <table><thead><tr><th>When</th><th>Subject</th><th>To</th><th>People</th></tr></thead><tbody>
            {info.log.map((l) => <tr key={l.id}><td>{new Date(l.at).toLocaleString("en-GB")}</td><td>{l.subject}</td><td>{l.audience}</td><td>{l.count}</td></tr>)}
          </tbody></table>
        </div>
      )}
    </section>
  );
}
