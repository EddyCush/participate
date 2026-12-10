import { Fragment, useContext, useEffect, useRef, useState } from "react";
import { PageViewContext } from "./pageCtx.js";
import { fmtDate } from "../api.js";
import { eventDates } from "./Events.jsx";
import { getBlock as getBlockById } from "./pageOps.js";
import { StatusBadge } from "./Home.jsx";

const safe = (u) => (/^https:\/\//i.test(u || "") || /^\/uploads\/[\w.-]+$/.test(u || "") || /^\/media\/[\w-]+\.mp4$/.test(u || "") ? u : "");
const isFile = (u) => /\.(mp4|webm)$/.test(u || "");
const withAuto = (u) => u + (u.includes("?") ? "&" : "?") + "autoplay=1&mute=1&muted=1";
const Vid = ({ url, title, autoplay }) => (isFile(url) ? <div className="land-video"><video src={url} controls playsInline preload="metadata" {...(autoplay ? { autoPlay: true, muted: true, loop: true } : {})} /></div> : <div className="land-video"><iframe src={autoplay ? withAuto(url) : url} title={title} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /></div>);

/** Small, safe formatting: blank line = new paragraph, "- " = bullet, **bold**, *italic*, [label](https://link). */
function inline(text) {
  const out = [];
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={i++}>{m[1]}</strong>);
    else if (m[2]) out.push(<em key={i++}>{m[2]}</em>);
    else out.push(<a key={i++} href={m[4]} target="_blank" rel="noopener noreferrer">{m[3]}</a>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
export function Rich({ text, className = "desc" }) {
  const paras = String(text || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return paras.map((p, i) => {
    const lines = p.split("\n");
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) return <ul key={i} className="rich-list">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-•]\s+/, ""))}</li>)}</ul>;
    return <p key={i} className={className}>{lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>;
  });
}

function Countdown({ label, target }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!target) return <p className="muted">Set a date for the countdown.</p>;
  const left = Math.max(0, new Date(target) - now);
  const parts = [["days", Math.floor(left / 864e5)], ["hours", Math.floor(left / 36e5) % 24], ["minutes", Math.floor(left / 6e4) % 60], ["seconds", Math.floor(left / 1e3) % 60]];
  return (
    <div className="countdown">
      {label && <p className="muted">{label}</p>}
      <div className="cd-row">{parts.map(([n, v]) => <div key={n} className="cd-cell"><b>{String(v).padStart(2, "0")}</b><span>{n}</span></div>)}</div>
    </div>
  );
}

/** Click-to-edit text in the live preview. One line: edited right on the page. */
function Ed({ value, onCommit, tag: Tag = "span", className, ph = "Click to edit" }) {
  const cx = useContext(PageViewContext);
  if (!cx.onText) return <Tag className={className}>{value}</Tag>;
  return (
    <Tag className={`${className || ""} ed`} contentEditable suppressContentEditableWarning spellCheck data-ph={ph}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
      onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain").replace(/\s+/g, " ")); }}
      onBlur={(e) => { const v = e.currentTarget.textContent.trim(); if (v !== (value || "")) onCommit(v); }}>{value}</Tag>
  );
}
/** Longer text: click it and a box opens showing the text with its formatting marks (**bold**, - bullets). */
function EdArea({ value, onCommit, render, ph = "Click to add text" }) {
  const cx = useContext(PageViewContext);
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState("");
  if (!cx.onText) return render(value);
  if (!edit) return <div className="ed-area" onClick={() => { setV(value || ""); setEdit(true); }}>{value ? render(value) : <p className="ed-empty">{ph}</p>}</div>;
  return <textarea autoFocus className="ed-ta" value={v} rows={Math.max(3, v.split("\n").length + 1)} onChange={(e) => setV(e.target.value)} onBlur={() => { setEdit(false); if (v !== (value || "")) onCommit(v); }} />;
}
const rich = (t) => <Rich text={t} />;

/** The "+" between blocks in the live preview, with the list of things you can add. */
function Inserter({ beforeId, onAdd, types }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`inserter ${open ? "open" : ""}`}>
      <button type="button" className="ins-btn" aria-label="Add a block here" title="Add a block here" onClick={() => setOpen(!open)}>+</button>
      {open && <>
        <div className="ins-back" onClick={() => setOpen(false)} />
        <div className="ins-menu">{types.map(([k, label]) => <button type="button" key={k} onClick={() => { setOpen(false); onAdd(beforeId, k); }}>{label}</button>)}</div>
      </>}
    </div>
  );
}

const SPACE = { none: 0, small: 8, medium: 18, large: 44 };
/** Inline style for a block's box: its width, position and spacing. */
const boxStyle = (b, inRow) => {
  const st = b.style && typeof b.style === "object" ? b.style : {};
  const s = {};
  if (st.height) { if (["video", "image", "gallery"].includes(b.type)) s.height = st.height; else s.minHeight = st.height; }
  if (st.width) { s.width = `${st.width}%`; if (inRow) s.flex = "0 0 auto"; }
  if (!inRow && st.full) { s.width = "100cqw"; s.maxWidth = "none"; s.marginLeft = "calc(50% - 50cqw)"; s.marginRight = 0; return { ...s, ...(st.spaceTop ? { marginTop: SPACE[st.spaceTop] } : {}), ...(st.spaceBottom ? { marginBottom: SPACE[st.spaceBottom] } : {}) }; }
  if (st.align) s.textAlign = st.align;
  if (inRow && st.align) s.justifySelf = st.align === "left" ? "start" : st.align === "right" ? "end" : "center";
  if (!inRow && st.width && st.width < 100) { s.marginLeft = st.align === "center" || st.align === "right" ? "auto" : 0; s.marginRight = st.align === "right" ? 0 : st.align === "center" || !st.align || st.align === "left" ? "auto" : 0; }
  if (st.spaceTop) s.marginTop = SPACE[st.spaceTop];
  if (st.spaceBottom) s.marginBottom = SPACE[st.spaceBottom];
  return s;
};
const BTN = { small: { padding: "7px 14px", fontSize: ".82rem" }, medium: {}, large: { padding: "16px 34px", fontSize: "1.1rem" } };

/** The banner picture, with the crop and adjustments applied. In the preview, drag it (when selected) to move the picture inside it. */
const HERO_H = { small: 200, medium: 320, large: 480 };
function Banner({ id, cx }) {
  const { pg, title, sub, heroSel, onHeroEdit } = cx;
  if (!safe(pg.heroUrl)) return onHeroEdit ? <div id={id} className="hero-empty">Banner image: add one in the panel that opens when you select this</div> : null;
  const x = pg.heroX ?? 50, y = pg.heroY ?? 50;
  const drag = (e) => {
    if (!onHeroEdit || !heroSel || e.button > 0) return;
    const r = e.currentTarget.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    const move = (m) => onHeroEdit({ heroX: Math.min(100, Math.max(0, Math.round(x - ((m.clientX - sx) / r.width) * 100))), heroY: Math.min(100, Math.max(0, Math.round(y - ((m.clientY - sy) / r.height) * 100))) });
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  return (
    <div id={id} className={`hero-box ${pg.heroOverlay ? "with-text" : ""} ${heroSel ? "hero-selected" : ""}`} style={{ height: HERO_H[pg.heroHeight] || 320, background: pg.heroBg || undefined, touchAction: heroSel ? "none" : undefined }} onPointerDown={drag}>
      <img src={pg.heroUrl} alt="" draggable={false} referrerPolicy="no-referrer" style={{ objectFit: pg.heroFit || "cover", objectPosition: `${x}% ${y}%`, transform: `scale(${(pg.heroZoom || 100) / 100})`, transformOrigin: `${x}% ${y}%`, filter: `brightness(${(pg.heroBrightness || 100) / 100})` }} />
      {pg.heroOverlay && <div className="hero-text"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>}
      {heroSel && onHeroEdit && <span className="hero-hint">Drag to reposition</span>}
    </div>
  );
}

function Block({ b, ev, id, cellTools }) {
  const cx = useContext(PageViewContext);
  const T = ({ children }) => (children ? <h2 className="section">{children}</h2> : null);
  switch (b.type) {
    case "heading": { const H = b.size || "h2"; return <H className={`land-h ${b.size} ${b.align === "center" ? "center" : ""}`} id={id}><Ed value={b.text} ph="Heading" onCommit={(v) => cx.onText?.(b.id, { text: v })} /></H>; }
    case "text": return <section id={id}><T>{b.title}</T>{safe(b.imageUrl) && <img className="cover" src={b.imageUrl} alt="" referrerPolicy="no-referrer" />}<EdArea value={b.body} render={rich} onCommit={(v) => cx.onText?.(b.id, { body: v })} /></section>;
    case "image": {
      const img = <img className="cover" src={safe(b.url)} alt={b.caption || ""} referrerPolicy="no-referrer" />;
      return <figure id={id} className={`land-fig ${b.width}`}>{safe(b.link) ? <a href={b.link} target="_blank" rel="noopener noreferrer">{img}</a> : img}{b.caption && <figcaption className="muted small">{b.caption}</figcaption>}</figure>;
    }
    case "video": return <figure id={id} className="land-fig full">{safe(b.url) ? <Vid url={b.url} title={b.caption || "Video"} autoplay={b.autoplay} /> : <p className="muted">Add a video link.</p>}{b.caption && <figcaption className="muted small">{b.caption}</figcaption>}</figure>;
    case "button": return <p id={id} className={`land-btn ${b.align === "center" ? "center" : ""}`}><a className={`btn ${b.look === "outline" ? "ghost" : ""}`} style={BTN[b.size || "medium"]} href={safe(b.url) || undefined} target="_blank" rel="noopener noreferrer"><Ed value={b.label || "Button"} ph="Button" onCommit={(v) => cx.onText?.(b.id, { label: v })} /></a></p>;
    case "columns": return <div id={id} className="land-cols" style={{ gridTemplateColumns: `repeat(${Math.max(1, b.cols.length)}, minmax(0, 1fr))` }}>{b.cols.map((c, i) => <div key={i}>{safe(c.imageUrl) && <img className="cover" src={c.imageUrl} alt="" referrerPolicy="no-referrer" />}{c.title && <h3><Ed value={c.title} onCommit={(v) => cx.onText?.(b.id, { cols: b.cols.map((x, j) => (j === i ? { ...x, title: v } : x)) })} /></h3>}<EdArea value={c.body} render={rich} onCommit={(v) => cx.onText?.(b.id, { cols: b.cols.map((x, j) => (j === i ? { ...x, body: v } : x)) })} /></div>)}</div>;
    case "gallery": return <section id={id}><T>{b.title}</T><div className="land-gallery">{b.images.map((g, i) => { const img = <img src={safe(g.url)} alt={g.caption || ""} referrerPolicy="no-referrer" />; return <figure key={i}>{safe(g.link) ? <a href={g.link} target="_blank" rel="noopener noreferrer">{img}</a> : img}{g.caption && <figcaption className="muted small">{g.caption}</figcaption>}</figure>; })}</div></section>;
    case "speakers": return <section id={id}><T>{b.title}</T><div className="land-people">{b.people.map((p, i) => <div key={i} className="card person">{safe(p.photoUrl) ? <img src={p.photoUrl} alt="" referrerPolicy="no-referrer" /> : <span className="avatar big">{p.name.slice(0, 1)}</span>}<b>{p.name}</b>{p.role && <span className="muted small">{p.role}</span>}{p.bio && <p className="small">{p.bio}</p>}</div>)}</div></section>;
    case "agenda": return <section id={id}><T>{b.title}</T><ul className="land-agenda">{b.items.map((a, i) => <li key={i}><span className="time">{a.time}</span><div><b>{a.title}</b>{a.detail && <p className="muted small">{a.detail}</p>}</div></li>)}</ul></section>;
    case "countdown": return <section id={id}><Countdown label={b.label} target={b.target} /></section>;
    case "faq": return <section id={id}><T>{b.title}</T>{b.items.map((f, i) => <details key={i} className="faq"><summary>{f.q}</summary><Rich text={f.a} /></details>)}</section>;
    case "contact": return <section id={id}><T>{b.title}</T><Rich text={b.text} />{b.email && <p><a href={`mailto:${b.email}`}>{b.email}</a></p>}</section>;
    case "banner": return <Banner id={id} cx={cx} />;
    case "title": return cx.titleHidden ? null : <header id={id}><h1><Ed value={cx.title} onCommit={(v) => cx.onHeroEdit?.({ headline: v })} /></h1>{cx.sub && <p className="muted">{cx.sub}</p>}</header>;
    case "intro": return <div id={id}><EdArea value={cx.pg.intro || cx.ev.description} render={rich} onCommit={(v) => cx.onHeroEdit?.({ intro: v })} /></div>;
    case "divider": return <hr id={id} className="land-hr" />;
    case "spacer": return <div id={id} style={{ height: { small: 12, medium: 32, large: 64 }[b.size || "medium"] }} />;
    case "webinars": return (
      <section id={id}>
        <T>{b.title || "Webinars"}</T>
        {ev.webinars.length === 0 ? <p className="muted">No webinars yet.</p> : (
          <ul className="admin-list">{ev.webinars.map((w) => (
            <li key={w.id}><a className="card" href={`#/w/${w.id}`}><StatusBadge status={w.status} /> <b>{w.title}</b><br /><span className="muted">{fmtDate(w.startsAt)}{w.host && ` · ${w.host}`}</span></a></li>
          ))}</ul>
        )}
      </section>
    );
    case "hero": {
      const ws = (ev.webinars || []).filter((w) => w.status !== "ended");
      const w = ws.find((x) => x.status === "live") || ws[0];
      const go = (u) => (/^#(webinars|\/[\w/-]*)?$/.test(u || "") ? u : safe(u));
      const click = (e, u) => { if (u === "#webinars") { e.preventDefault(); document.querySelector('.landing [data-type="webinars"]')?.scrollIntoView({ behavior: "smooth", block: "start" }); } };
      const btn = (label, u, ghost, k) => label && <a className={`btn ${ghost ? "ghost" : ""}`} href={go(u) || undefined} onClick={(e) => click(e, u)}><Ed value={label} onCommit={(v) => cx.onText?.(b.id, { [k]: v })} /></a>;
      return (
        <section id={id} className={`land-hero ${b.hideCard && !safe(b.videoUrl) && !safe(b.imageUrl) ? "no-card" : ""}`}>
          <div className="lh-text">
            <h1><Ed value={b.headline} onCommit={(v) => cx.onText?.(b.id, { headline: v })} /></h1>
            <EdArea value={b.text} render={(t) => <p className="muted">{t}</p>} onCommit={(v) => cx.onText?.(b.id, { text: v })} />
            <div className="btns">{btn(b.btn1Label, b.btn1Url, false, "btn1Label")}{btn(b.btn2Label, b.btn2Url, true, "btn2Label")}</div>
          </div>
          {!(b.hideCard && !safe(b.videoUrl) && !safe(b.imageUrl)) && <div className="lh-card">
            {safe(b.videoUrl) ? <Vid url={b.videoUrl} title="Video" autoplay={b.autoplay} /> : safe(b.imageUrl) ? <img className="cover" src={b.imageUrl} alt="" referrerPolicy="no-referrer" /> : (
              <a className="card" href={w ? `#/w/${w.id}` : undefined}>
                <div className="lh-art">{w && <StatusBadge status={w.status} />}</div>
                <b className="lh-title">{w ? w.title : "Your next webinar will appear here"}</b>
                <span className="muted">{w ? `${fmtDate(w.startsAt)}${w.host ? ` · ${w.host}` : ""}` : "Webinars show up as soon as one is scheduled."}</span>
                {w && <span className="btn lh-join">{w.status === "live" ? "Join now" : "Register"}</span>}
              </a>
            )}
          </div>}
        </section>
      );
    }
    case "row": {
      const n = Math.min(4, Math.max(1, b.perRow || 2));
      const inline = b.layout === "inline";
      const cols = n === 2 && b.widths === "wide-left" ? "2fr 1fr" : n === 2 && b.widths === "wide-right" ? "1fr 2fr" : `repeat(${n}, minmax(0, 1fr))`;
      const gap = { small: 10, medium: 20, large: 36 }[b.gap || "medium"];
      const alignItems = b.valign === "center" ? "center" : "flex-start";
      const style = inline
        ? { display: "flex", flexWrap: "wrap", gap, alignItems, justifyContent: { start: "flex-start", center: "center", end: "flex-end", between: "space-between" }[b.justify || "start"] }
        : { gridTemplateColumns: cols, gap, alignItems: b.valign === "center" ? "center" : "start" };
      return (
        <div id={id} className={`land-row ${inline ? "inline" : ""}`} style={style}>
          {b.children.map((c) => (c.hidden ? null : (
            <div key={c.id} data-bid={c.id} data-cell="1" className={`row-cell ${cellTools?.cls(c.id) || ""}`} style={boxStyle(c, true)}>
              {cellTools?.controls(c.id)}
              <Block b={c} ev={ev} id={`${id}-${c.id}`} />
            </div>
          )))}
        </div>
      );
    }
    default: return null;
  }
}

/** The landing page itself. Used for the real page and for the live preview in the editor. */
export default function PageView({ ev, page: pg, right, preview = false, onMove, onRemove, selectedId, onSelect, onHeroEdit, onText, onAdd, onDuplicate, addTypes }) {
  const root = useRef(null);
  const [open, setOpen] = useState(false);
  const pre = preview ? "pv-" : "";
  const entries = pg.blocks.map((b, i) => ({ b, i })).filter((x) => !x.b.hidden);
  const blocks = entries.map((x) => x.b);
  const [drag, setDrag] = useState(null); // { src, over } where over is { id, kind } or { end: true }

  // Work out where a dragged block would land: beside a block (same line), or above / below it.
  const hit = (x, y) => {
    const r0 = root.current;
    const cells = [...r0.querySelectorAll("[data-cell]")].filter((el) => { const r = el.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
    const tops = [...r0.querySelectorAll("[data-bi]")];
    for (const el of tops) {
      const r = el.getBoundingClientRect();
      if (y < r.top || y > r.bottom) continue;
      if (el.dataset.type === "row") {
        const band = Math.min(16, r.height * 0.25);
        if (y < r.top + band) return { id: el.dataset.bid, kind: "before" };
        if (y > r.bottom - band) return { id: el.dataset.bid, kind: "after" };
        if (cells.length === 0) {
          const cs = [...el.querySelectorAll("[data-cell]")].map((c) => c.getBoundingClientRect());
          if (cs.length && x > Math.max(...cs.map((c) => c.right))) return { id: el.dataset.bid, kind: "right" };
          if (cs.length && x < Math.min(...cs.map((c) => c.left))) return { id: el.dataset.bid, kind: "left" };
          return { id: el.dataset.bid, kind: y < r.top + r.height / 2 ? "before" : "after" };
        }
        break;
      }
      if (cells.length === 0) {
        if (x < r.left + r.width * 0.25) return { id: el.dataset.bid, kind: "left" };
        if (x > r.right - r.width * 0.25) return { id: el.dataset.bid, kind: "right" };
        return { id: el.dataset.bid, kind: y < r.top + r.height / 2 ? "before" : "after" };
      }
    }
    if (cells.length) {
      cells.sort((p, q) => p.getBoundingClientRect().width * p.getBoundingClientRect().height - q.getBoundingClientRect().width * q.getBoundingClientRect().height);
      const r = cells[0].getBoundingClientRect();
      return { id: cells[0].dataset.bid, kind: x < r.left + r.width / 2 ? "left" : "right" };
    }
    for (const el of tops) { const r = el.getBoundingClientRect(); if (y < r.top + r.height / 2) return { id: el.dataset.bid, kind: "before" }; }
    return { end: true };
  };

  // Drag a block by its handle (mouse or touch) and drop it where the marker shows.
  const startDrag = (e, src) => {
    if (!onMove) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture?.(e.pointerId);
    const scroller = root.current?.closest(".preview-scroll");
    let over = null;
    setDrag({ src, over: null });
    const move = (pe) => {
      if (scroller) { const r = scroller.getBoundingClientRect(); if (pe.clientY < r.top + 40) scroller.scrollBy(0, -14); else if (pe.clientY > r.bottom - 40) scroller.scrollBy(0, 14); }
      else { if (pe.clientY < 60) window.scrollBy(0, -14); else if (pe.clientY > window.innerHeight - 60) window.scrollBy(0, 14); }
      over = hit(pe.clientX, pe.clientY);
      if (over.id === src) over = null;
      setDrag({ src, over });
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      setDrag(null);
      if (over) onMove(src, over);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  const mark = (id) => `${drag?.src === id ? "dragging" : ""} ${drag?.over?.id === id ? `drop-${drag.over.kind}` : ""} ${selectedId === id ? "selected" : ""}`;
  const controls = (id) => onMove && (
    <>
      {grips(id)}
      <button type="button" className="drag-handle" aria-label="Drag to move" title="Drag to move" onPointerDown={(e) => startDrag(e, id)}>⠿</button>
      {onDuplicate && <button type="button" className="dup-btn" aria-label="Copy this block" title="Copy this block" onClick={(e) => { e.stopPropagation(); onDuplicate(id); }}>⧉</button>}
      {onRemove && <button type="button" className="remove-btn" aria-label="Remove" title="Remove" onClick={(e) => { e.stopPropagation(); onRemove(id); }}>✕</button>}
    </>
  );
  // Drag the handles on a selected block to make it wider or taller.
  const startResize = (e, id, axis) => {
    if (!onText) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget.closest("[data-bid]");
    const r = el.getBoundingClientRect();
    const b = getBlockById(pg.blocks, id);
    const st = (b?.style && typeof b.style === "object" ? b.style : {});
    const main = el.parentElement, cs = getComputedStyle(main);
    const inner = main.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); // the normal page width
    const screenW = el.closest(".landing").clientWidth;
    const sx = e.clientX, sy = e.clientY, w0 = r.width, h0 = r.height;
    const handle = e.currentTarget; handle.setPointerCapture?.(e.pointerId);
    const move = (m) => {
      const patch = {};
      if (axis === "l") {
        const w = w0 - (m.clientX - sx);
        patch.full = undefined; patch.width = Math.min(100, Math.max(10, Math.round((w / inner) * 100))); patch.align = "right";
      } else if (axis !== "y") {
        const w = w0 + m.clientX - sx;
        if (w > inner * 1.03 || (st.full && w > screenW * 0.97)) { patch.full = true; patch.width = 100; }
        else { patch.full = undefined; patch.width = Math.min(100, Math.max(10, Math.round((w / inner) * 100))); }
      }
      if (axis !== "x" && axis !== "l") patch.height = Math.min(1600, Math.max(40, Math.round((h0 + m.clientY - sy) / 10) * 10));
      onText(id, { style: { ...st, ...patch } });
    };
    const up = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", up); };
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", up); handle.addEventListener("pointercancel", up);
  };
  const grips = (id) => onText && selectedId === id && (
    <>
      <span className="rz rz-l" title="Drag to change the width from the left" onPointerDown={(e) => startResize(e, id, "l")} />
      <span className="rz rz-r" title="Drag to change the width" onPointerDown={(e) => startResize(e, id, "x")} />
      <span className="rz rz-b" title="Drag to change the height" onPointerDown={(e) => startResize(e, id, "y")} />
      <span className="rz rz-br" title="Drag to change width and height" onPointerDown={(e) => startResize(e, id, "xy")} />
    </>
  );
  // Clicking something in the preview selects it, so its size and spacing can be changed.
  const pick = (e, id) => {
    if (!onSelect || e.target.closest(".drag-handle, .remove-btn")) return;
    e.preventDefault();
    const cell = e.target.closest("[data-cell]");
    onSelect(cell ? cell.dataset.bid : id);
  };
  const jump = (e, anchor) => { e.preventDefault(); setOpen(false); root.current?.querySelector(`#${pre}${anchor}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const style = { ...(pg.accent ? { "--accent": pg.accent, "--accent-2": pg.accent } : {}), ...(safe(pg.bgUrl) ? { backgroundImage: `url("${pg.bgUrl}")` } : {}) };
  const title = pg.headline || ev.name;
  const sub = [pg.headline && ev.name, eventDates(ev)].filter(Boolean).join(" · ");
  const flat = pg.blocks.flatMap((b) => (b.type === "row" ? [b, ...(b.children || [])] : [b]));
  const heroSel = !!selectedId && flat.find((b) => b.id === selectedId)?.type === "banner";
  const titleHidden = !!(safe(pg.heroUrl) && pg.heroOverlay && flat.some((b) => b.type === "banner" && !b.hidden));
  const cx = { pg, ev, title, sub, heroSel, onHeroEdit, titleHidden, onText };

  return (
    <PageViewContext.Provider value={cx}>
    <div ref={root} className={`landing theme-${pg.theme} font-${pg.font} ${preview ? "is-preview" : ""}`} style={style}>
      <header className="topnav">
        <a className="topnav-brand" href={preview ? undefined : `#/e/${ev.id}`} onClick={preview ? (e) => e.preventDefault() : undefined}>
          {safe(pg.logoUrl) ? <img src={pg.logoUrl} alt={ev.orgName} referrerPolicy="no-referrer" /> : <span>{ev.orgName}</span>}
        </a>
        <button className="icon-btn topnav-toggle" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>☰</button>
        <nav className={open ? "open" : ""}>
          <a href="#top" onClick={(e) => jump(e, "top")}>Home</a>
          {blocks.filter((b) => b.menuLabel).map((b) => <a key={b.id} href={`#${b.id}`} onClick={(e) => jump(e, `b-${b.id}`)}>{b.menuLabel}</a>)}
          {pg.menu.map((m) => <a key={m.id} href={safe(m.url) || undefined} target="_blank" rel="noopener noreferrer">{m.label}</a>)}
        </nav>
        <div className="topnav-user">{right}</div>
      </header>

      <div className="landing-main" id={`${pre}top`}>
        {entries.map(({ b }) => (
          <Fragment key={b.id}>
          {onAdd && <Inserter beforeId={b.id} onAdd={onAdd} types={addTypes} />}
          <div data-bi="1" data-bid={b.id} data-type={b.type} className={`land-block ${onMove ? "draggable" : ""} ${mark(b.id)}`} style={boxStyle(b, false)} onClickCapture={onSelect ? (e) => pick(e, b.id) : undefined}>
            {controls(b.id)}
            <Block b={b} ev={ev} id={`${pre}b-${b.id}`} cellTools={onMove ? { cls: mark, controls } : undefined} />
          </div>
          </Fragment>
        ))}
        {onAdd && <Inserter beforeId={null} onAdd={onAdd} types={addTypes} />}
        {drag?.over?.end && <div className="drop-end" />}
      </div>

      {(pg.footer.text || pg.footer.links.length > 0) && (
        <footer className="land-footer">
          {pg.footer.text && <p className="muted small">{pg.footer.text}</p>}
          {pg.footer.links.length > 0 && <p className="small">{pg.footer.links.map((l) => <a key={l.label + l.url} href={safe(l.url) || undefined} target="_blank" rel="noopener noreferrer">{l.label}</a>)}</p>}
        </footer>
      )}
    </div>
    </PageViewContext.Provider>
  );
}
