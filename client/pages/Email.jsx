import { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent, useEditorState } from "@tiptap/react";
import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextStyleKit } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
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
  "Button": '<table cellpadding="0" cellspacing="0" style="margin:12px 0"><tr><td style="background-color: #1a73e8; border-radius: 6px; padding: 12px 24px"><p style="margin: 0"><a href="https://" style="color: #ffffff; font-weight: bold; text-decoration: none">Button text</a></p></td></tr></table>',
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


// Keeps the inline styles and table attributes that email HTML depends on (TipTap would otherwise drop them).
const KeepStyle = Extension.create({
  name: "keepStyle",
  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading", "bulletList", "orderedList", "listItem", "horizontalRule", "table", "tableRow", "tableCell", "tableHeader"],
      attributes: {
        style: {
          default: null,
          parseHTML: (el) => (el.getAttribute("style") || "").split(";").filter((d) => d.trim() && !/^\s*text-align\s*:/i.test(d)).join(";").trim() || null,
          renderHTML: (a) => (a.style ? { style: a.style } : {}),
        },
      },
    }, ...[
      ["table", ["border", "cellpadding", "cellspacing", "width", "bgcolor", "align"]],
      ["tableCell", ["valign", "width", "bgcolor", "align", "height"]],
      ["tableHeader", ["valign", "width", "bgcolor", "align", "height"]],
      ["tableRow", ["valign", "bgcolor"]],
    ].map(([type, names]) => ({ types: [type], attributes: Object.fromEntries(names.map((n) => [n, { default: null, parseHTML: (el) => el.getAttribute(n), renderHTML: (a) => (a[n] ? { [n]: a[n] } : {}) }])) })),
    { types: ["link"], attributes: { style: { default: null, parseHTML: (el) => el.getAttribute("style") || null, renderHTML: (a) => (a.style ? { style: a.style } : {}) } } }];
  },
});
const extensions = [
  StarterKit.configure({ link: { openOnClick: false, autolink: false, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } }, codeBlock: false, code: false, blockquote: false }),
  TextStyleKit.configure({ lineHeight: false }),
  TextAlign.configure({ types: ["paragraph", "heading"] }),
  Image.extend({
    addAttributes() {
      const px = (v) => (/^\d+(\.\d+)?px$/.test(v || "") ? Math.round(parseFloat(v)) : null);
      return { ...this.parent?.(), width: { default: null, parseHTML: (el) => Number(el.getAttribute("width")) || px(el.style.width) }, height: { default: null, parseHTML: (el) => Number(el.getAttribute("height")) || null } };
    },
  }).configure({ inline: true, resize: { enabled: true, minWidth: 24, minHeight: 24, alwaysPreserveAspectRatio: true } }),
  TableKit.configure({ table: { resizable: false } }),
  KeepStyle,
];

function TemplateEditor({ ev, info, tpl, onBack, onSaved }) {
  const wrap = useRef(null);
  const [f, setF] = useState({ name: tpl.name || "", description: tpl.description || "", subject: tpl.subject || "" });
  const [id, setId] = useState(tpl.id || null);
  const [source, setSource] = useState(false);
  const [src, setSrc] = useState("");
  const [device, setDevice] = useState("desktop");
  const [spell, setSpell] = useState(true);
  const [bar, setBar] = useState(null); // floating table toolbar position
  const [ibar, setIbar] = useState(null); // floating picture toolbar
  const [sbar, setSbar] = useState(null); // floating toolbar over selected text
  const [tlink, setTlink] = useState(null); // address typed in the selected-text toolbar
  const tlinkOn = useRef(false); tlinkOn.current = tlink !== null;
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [dirty, setDirty] = useState(false);
  const [link, setLink] = useState({ url: "https://", text: "" });
  const [grid, setGrid] = useState([0, 0]);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setDirty(true); setNote(""); };
  const touched = () => { setDirty(true); setNote(""); };

  const editor = useEditor({
    extensions,
    content: sanitizeHtml(tpl.html || STARTER) || "<p></p>",
    editorProps: { attributes: { class: "ee-area", role: "textbox", "aria-multiline": "true", "aria-label": "Email body", spellcheck: "true" } },
    onUpdate: () => touched(),
  });
  useEffect(() => { if (editor) editor.view.dom.setAttribute("spellcheck", String(spell)); }, [editor, spell]);
  const inTable = useEditorState({ editor, selector: (s) => !!s.editor?.isActive("table") });
  useEffect(() => {
    if (!editor) return;
    const place = () => {
      if (!wrap.current || !editor.view) return;
      const wr = wrap.current.getBoundingClientRect(), sel = editor.state.selection;
      const at = (r, w, up = 52) => ({ top: Math.max(4, r.top - wr.top - up), left: Math.min(Math.max(8, r.left - wr.left), Math.max(8, wr.width - w)) });
      // table
      let tb = null;
      if (editor.isActive("table")) {
        const { node } = editor.view.domAtPos(sel.from);
        const t = (node.nodeType === 1 ? node : node.parentElement)?.closest("table");
        if (t) tb = at({ top: t.getBoundingClientRect().top, left: t.getBoundingClientRect().left + 12 }, 640);
      }
      // picture
      let ib = null;
      if (sel.node?.type.name === "image") { const d = editor.view.nodeDOM(sel.from); if (d?.getBoundingClientRect) { const r = d.getBoundingClientRect(); ib = at({ top: r.top, left: r.left + r.width / 2 - 150 }, 320); } }
      // selected text
      let sb = null;
      if (!sel.empty && !sel.node && !sel.$anchorCell && (editor.isFocused || tlinkOn.current)) { try { const a = editor.view.coordsAtPos(sel.from), z = editor.view.coordsAtPos(sel.to); sb = at({ top: Math.min(a.top, z.top), left: (a.left + z.left) / 2 - 130 }, 300, 46); } catch { /* off screen */ } }
      // only one floating bar at a time: picture, then selected text, then table
      if (ib) sb = null;
      setIbar(ib); setSbar(sb); setBar(ib || sb ? null : tb);
      if (!sb && !tlinkOn.current) setTlink(null);
    };
    editor.on("selectionUpdate", place); editor.on("transaction", place); editor.on("blur", () => setTimeout(() => { if (!document.activeElement?.closest?.(".ee-sbar")) { setSbar(null); setTlink(null); } }, 150)); place();
    return () => { editor.off("selectionUpdate", place); editor.off("transaction", place); };
  }, [editor, inTable]);


  const run = (fn) => { if (editor) fn(editor.chain().focus()).run(); };
  const insert = (h) => run((c) => c.insertContent(h));
  const listStyle = (kind, type) => run((c) => (kind === "ul" ? c.toggleBulletList() : c.toggleOrderedList()).updateAttributes(kind === "ul" ? "bulletList" : "orderedList", { style: `list-style-type: ${type}` }));
  const useSource = () => {
    if (!source) { setSrc(editor.getHTML()); setSource(true); }
    else { editor.commands.setContent(sanitizeHtml(src) || "<p></p>"); setSource(false); touched(); }
  };

  // table actions
  const tableNode = () => { const { $from } = editor.state.selection; for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === "table") return { node: $from.node(d), pos: $from.before(d) }; return null; };
  const alignBlock = (a) => { const { $from } = editor.state.selection; const pos = $from.before($from.depth), n = $from.parent; editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, textAlign: a })); editor.view.focus(); };
  const sizeImage = (frac) => {
    const sel = editor.state.selection, d = editor.view.nodeDOM(sel.from)?.querySelector?.("img") || editor.view.nodeDOM(sel.from);
    const img = d?.tagName === "IMG" ? d : d?.querySelector?.("img"); if (!img) return;
    const full = editor.view.dom.clientWidth - 48, w = Math.round(full * frac), h = Math.round(w * (img.naturalHeight / img.naturalWidth || img.getBoundingClientRect().height / img.getBoundingClientRect().width));
    editor.chain().focus().updateAttributes("image", { width: w, height: h }).run();
  };
  const toggleBorders = () => {
    const t = tableNode(); if (!t) return;
    const on = t.node.attrs.border === "1" || /border:\s*1px/.test(t.node.attrs.style || "");
    const tr = editor.state.tr;
    const strip = (st) => String(st || "").split(";").filter((d) => d.trim() && !/^\s*border(?!-collapse)\b/i.test(d)).join(";").trim();
    const withB = (st) => `${strip(st)}${strip(st) ? "; " : ""}border: 1px solid #cccccc`;
    tr.setNodeMarkup(t.pos, undefined, { ...t.node.attrs, border: on ? "0" : "1", style: on ? strip(t.node.attrs.style) || null : withB(t.node.attrs.style) });
    t.node.descendants((n, p) => { if (n.type.name === "tableCell" || n.type.name === "tableHeader") tr.setNodeMarkup(t.pos + 1 + p, undefined, { ...n.attrs, style: on ? strip(n.attrs.style) || null : withB(n.attrs.style) }); });
    editor.view.dispatch(tr); editor.view.focus();
  };
  // after adding a row or column, give the new cells the same look as the others (borders and padding)
  const fixCells = () => {
    const t = tableNode(); if (!t || (t.node.attrs.border !== "1" && !/border:\s*1px/.test(t.node.attrs.style || ""))) return;
    const tr = editor.state.tr; let changed = false;
    t.node.descendants((n, p) => { if ((n.type.name === "tableCell" || n.type.name === "tableHeader") && !/border/.test(n.attrs.style || "")) { tr.setNodeMarkup(t.pos + 1 + p, undefined, { ...n.attrs, valign: n.attrs.valign || "top", style: `${n.attrs.style ? n.attrs.style + "; " : ""}border: 1px solid #cccccc; padding: 6px` }); changed = true; } });
    if (changed) editor.view.dispatch(tr);
  };
  const grow = (fn) => () => { run(fn); fixCells(); };
  const tableOps = {
    borders: toggleBorders,
    del: () => run((c) => c.deleteTable()),
    merge: () => run((c) => c.mergeCells()), split: () => run((c) => c.splitCell()), header: () => run((c) => c.toggleHeaderRow()),
    top: () => run((c) => c.setCellAttribute("valign", "top")), middle: () => run((c) => c.setCellAttribute("valign", "middle")),
    colBefore: grow((c) => c.addColumnBefore()), colAfter: grow((c) => c.addColumnAfter()), colDel: () => run((c) => c.deleteColumn()),
    rowBefore: grow((c) => c.addRowBefore()), rowAfter: grow((c) => c.addRowAfter()), rowDel: () => run((c) => c.deleteRow()),
  };

  const current = () => ({ ...f, html: sanitizeHtml(source ? src : editor.getHTML()) });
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
          <Menu label="Arial" title="Font" wide>{FONTS.map((x) => <button key={x} type="button" data-pick className="ee-item" style={{ fontFamily: x }} onClick={() => run((c) => c.setFontFamily(x))}>{x}</button>)}</Menu>
          <Menu label="14px" title="Font size">{SIZES.map((n) => <button key={n} type="button" data-pick className="ee-item" onClick={() => run((c) => c.setFontSize(n + "px"))}>{n}px</button>)}</Menu>
          <Btn title="Bold" onClick={() => run((c) => c.toggleBold())}><b>B</b></Btn>
          <Btn title="Italic" onClick={() => run((c) => c.toggleItalic())}><i>I</i></Btn>
          <Btn title="Underline" onClick={() => run((c) => c.toggleUnderline())}><u>U</u></Btn>
          <Btn title="Strikethrough" onClick={() => run((c) => c.toggleStrike())}><s>S</s></Btn>
          <Menu label={<span className="ee-a" style={{ borderBottom: "3px solid #d32f2f" }}>A</span>} title="Text colour" wide>
            <div className="ee-sw">{SWATCHES.map((c) => <button key={c} type="button" data-pick className="ee-swatch" style={{ background: c }} aria-label={c} onClick={() => run((x) => x.setColor(c))} />)}</div>
            <label className="ee-custom">Custom <input type="color" onChange={(e) => run((x) => x.setColor(e.target.value))} /></label>
          </Menu>
          <Menu label={<span className="ee-a" style={{ background: "#fff176", padding: "0 3px" }}>ab</span>} title="Highlight colour" wide>
            <div className="ee-sw">{["#fff176", "#a5d6a7", "#81d4fa", "#f48fb1", "#ffcc80", "#ce93d8", "#eeeeee", "transparent"].map((c) => <button key={c} type="button" data-pick className="ee-swatch" style={{ background: c === "transparent" ? "#fff" : c }} aria-label={c} onClick={() => run((x) => (c === "transparent" ? x.unsetBackgroundColor() : x.setBackgroundColor(c)))}>{c === "transparent" ? "✕" : ""}</button>)}</div>
            <label className="ee-custom">Custom <input type="color" onChange={(e) => run((x) => x.setBackgroundColor(e.target.value))} /></label>
          </Menu>
          <Menu label="☰" title="Alignment">{[["left", "Left"], ["center", "Centre"], ["right", "Right"], ["justify", "Justify"]].map(([k, l]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => run((c) => c.setTextAlign(k))}>{l}</button>)}</Menu>
          <Menu label="• ≡" title="Bullet list">{[["disc", "● Filled dot"], ["circle", "○ Open circle"], ["square", "■ Square"]].map(([k, l]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => listStyle("ul", k)}>{l}</button>)}</Menu>
          <Menu label="1. ≡" title="Numbered list">{[["decimal", "1. 2. 3."], ["lower-alpha", "a. b. c."], ["upper-alpha", "A. B. C."], ["lower-roman", "i. ii. iii."]].map(([k, l]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => listStyle("ol", k)}>{l}</button>)}</Menu>
          <Menu label="$" title="Insert a symbol"><div className="ee-sw">{SYMBOLS.map((c) => <button key={c} type="button" data-pick className="ee-swatch sym" onClick={() => insert(c)}>{c}</button>)}</div></Menu>
          <Menu label="▦" title="Insert table" wide>
            <p className="ee-cap">{grid[0] ? `${grid[0]} × ${grid[1]}` : "Choose size"}</p>
            <div className="ee-grid" onMouseLeave={() => setGrid([0, 0])}>{Array.from({ length: 36 }, (_, i) => { const r = Math.floor(i / 6) + 1, c = (i % 6) + 1; return <button key={i} type="button" data-pick className={`ee-cell ${r <= grid[0] && c <= grid[1] ? "on" : ""}`} aria-label={`${r} by ${c}`} onMouseEnter={() => setGrid([r, c])} onClick={() => insert(cellTable(r, c))} />; })}</div>
          </Menu>
          <Menu label="🔗" title="Link" wide>{(close) => (
            <div className="stack" style={{ minWidth: 240 }}>
              <label>Address<input value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} placeholder="https://" /></label>
              <label>Text (if nothing is selected)<input value={link.text} onChange={(e) => setLink({ ...link, text: e.target.value })} /></label>
              <button type="button" className="btn small" onMouseDown={(e) => { e.preventDefault(); const url = link.url.replace(/"/g, ""); if (!editor.state.selection.empty) run((c) => c.setLink({ href: url })); else insert(`<a href="${url}">${(link.text || url).replace(/</g, "&lt;")}</a>`); setLink({ url: "https://", text: "" }); close(); }}>Add link</button>
              <button type="button" className="btn small ghost" onMouseDown={(e) => { e.preventDefault(); run((c) => c.extendMarkRange("link").unsetLink()); close(); }}>Remove link</button>
            </div>
          )}</Menu>
          <Menu label="🖼" title="Image" wide>{(close) => (
            <div style={{ minWidth: 280 }}><ImageInput value="" onChange={(url) => { if (url) { run((c) => c.setImage({ src: url.replace(/"/g, ""), alt: "" })); close(); } }} /></div>
          )}</Menu>
          <Btn title="Show or edit the HTML code" on={source} onClick={useSource}>{"</>"}</Btn>
          <span className="ee-sep" />
          <Menu label="#" title="Insert a placeholder (filled in for each person)" wide>{(info?.placeholders || []).map(([k, l]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => insert(`#${k}#`)}><code>#{k}#</code> <span className="muted small">{l}</span></button>)}</Menu>
          <Menu label="◧" title="Insert a ready-made block" wide>{Object.entries(BLOCKS).map(([k, h]) => <button key={k} type="button" data-pick className="ee-item" onClick={() => insert(h)}>{k}</button>)}</Menu>
          <Btn title="Undo" onClick={() => run((c) => c.undo())}>↶</Btn>
          <Btn title="Redo" onClick={() => run((c) => c.redo())}>↷</Btn>
          <Btn title="Clear formatting" onClick={() => run((c) => c.unsetAllMarks())}>⌫</Btn>
          <Btn title="Insert a layout table without borders" onClick={() => insert(cellTable(1, 2, false))}>▥</Btn>
          <Menu label="AB✓" title="Spell check" active={spell}>
            <button type="button" data-pick className="ee-item" onClick={() => setSpell(!spell)}>{spell ? "✓ " : ""}Check spelling as I type</button>
          </Menu>
          <span className="ee-sep" />
          <Btn title="Computer width" on={device === "desktop"} onClick={() => setDevice("desktop")}>🖥</Btn>
          <Btn title="Phone width" on={device === "phone"} onClick={() => setDevice("phone")}>📱</Btn>
        </div>
        <div className="ee-canvas" ref={wrap}>
          {bar && !source && (
            <div className="ee-tbar" style={{ top: bar.top, left: bar.left }} onMouseDown={(e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); }}>
              {[["borders", "Table borders on or off", "▦"], ["del", "Delete table", "✕"], null, ["colBefore", "Add column before", "⇤+"], ["colAfter", "Add column after", "+⇥"], ["colDel", "Delete column", "|✕"], null, ["rowBefore", "Add row above", "⤒+"], ["rowAfter", "Add row below", "+⤓"], ["rowDel", "Delete row", "—✕"], null, ["merge", "Merge selected cells (hold Shift and click another cell first)", "⊞"], ["split", "Split merged cell", "⊟"], ["header", "Make the first row a heading row", "H"], ["top", "Align cell content to the top", "⤒"], ["middle", "Align cell content to the middle", "↕"]].map((x, i) => x ? <button key={x[0]} type="button" className="ee-btn" title={x[1]} aria-label={x[1]} onMouseDown={(e) => { e.preventDefault(); tableOps[x[0]](); }}>{x[2]}</button> : <span key={i} className="ee-sep" />)}
              <label className="ee-btn ee-cellcol" title="Cell background colour">▨<input type="color" aria-label="Cell background colour" onChange={(e) => run((c) => c.setCellAttribute("bgcolor", e.target.value))} /></label>
              <button type="button" className="ee-btn" title="Remove cell colour" aria-label="Remove cell colour" onMouseDown={(e) => { e.preventDefault(); run((c) => c.setCellAttribute("bgcolor", null)); }}>◌</button>
            </div>
          )}
          {ibar && !source && (
            <div className="ee-tbar" style={{ top: ibar.top, left: ibar.left }} onMouseDown={(e) => e.preventDefault()}>
              {[["left", "Align left", "⇤"], ["center", "Centre", "↔"], ["right", "Align right", "⇥"]].map(([k, l, g]) => <button key={k} type="button" className="ee-btn" title={l} aria-label={l} onMouseDown={(e) => { e.preventDefault(); alignBlock(k); }}>{g}</button>)}
              <span className="ee-sep" />
              {[[0.25, "25%"], [0.5, "50%"], [0.75, "75%"], [1, "100%"]].map(([f2, l]) => <button key={l} type="button" className="ee-btn" title={`Make the picture ${l} of the email width`} onMouseDown={(e) => { e.preventDefault(); sizeImage(f2); }}>{l}</button>)}
              <span className="ee-sep" />
              <button type="button" className="ee-btn" title="Delete picture" aria-label="Delete picture" onMouseDown={(e) => { e.preventDefault(); run((c) => c.deleteSelection()); }}>🗑</button>
            </div>
          )}
          {sbar && !source && (
            <div className="ee-tbar ee-sbar" style={{ top: sbar.top, left: sbar.left }} onMouseDown={(e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); }}>
              {tlink === null ? <>
                <button type="button" className="ee-btn" title="Bold" onMouseDown={(e) => { e.preventDefault(); run((c) => c.toggleBold()); }}><b>B</b></button>
                <button type="button" className="ee-btn" title="Italic" onMouseDown={(e) => { e.preventDefault(); run((c) => c.toggleItalic()); }}><i>I</i></button>
                <button type="button" className="ee-btn" title="Underline" onMouseDown={(e) => { e.preventDefault(); run((c) => c.toggleUnderline()); }}><u>U</u></button>
                <button type="button" className="ee-btn" title="Strikethrough" onMouseDown={(e) => { e.preventDefault(); run((c) => c.toggleStrike()); }}><s>S</s></button>
                <label className="ee-btn ee-cellcol" title="Text colour"><span style={{ borderBottom: "3px solid #d32f2f" }}>A</span><input type="color" aria-label="Text colour" onChange={(e) => run((c) => c.setColor(e.target.value))} /></label>
                <button type="button" className="ee-btn" title="Make into a link" onMouseDown={(e) => { e.preventDefault(); setTlink(editor.getAttributes("link").href || "https://"); }}>🔗</button>
                {editor.isActive("link") && <button type="button" className="ee-btn" title="Remove link" onMouseDown={(e) => { e.preventDefault(); run((c) => c.extendMarkRange("link").unsetLink()); }}>⛓✕</button>}
                <button type="button" className="ee-btn" title="Clear formatting" onMouseDown={(e) => { e.preventDefault(); run((c) => c.unsetAllMarks()); }}>⌫</button>
              </> : <>
                <input className="ee-linkin" autoFocus value={tlink} onChange={(e) => setTlink(e.target.value)} placeholder="https://" aria-label="Link address" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); run((c) => c.setLink({ href: tlink.replace(/"/g, "") })); setTlink(null); } if (e.key === "Escape") setTlink(null); }} />
                <button type="button" className="ee-btn" onMouseDown={(e) => { e.preventDefault(); run((c) => c.setLink({ href: tlink.replace(/"/g, "") })); setTlink(null); }}>Add</button>
              </>}
            </div>
          )}
          {source && <textarea className="ee-src" value={src} onChange={(e) => { setSrc(e.target.value); touched(); }} spellCheck={false} aria-label="HTML code" />}
          <div className="ee-page" style={{ width: device === "phone" ? 375 : "100%", display: source ? "none" : "block" }}>
            <EditorContent editor={editor} />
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
