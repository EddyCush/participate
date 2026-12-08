import { useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const toLocalInput = (iso) => {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
export const SWATCHES = ["#8b7cff", "#4de3ff", "#ff6b9d", "#ffb84d", "#4ade80", "#f43f5e"];

/** Create a webinar, or (with `initial`) customise one that already exists. */
export default function WebinarForm({ initial, eventId = null, events = [], onSaved, onCancel }) {
  const { config, can, user } = useAuth();
  const editing = !!initial;
  const base = {
    title: "", description: "", agenda: "", host: user?.name || "",
    startsAt: toLocalInput(new Date(Date.now() + 86400000)), streamUrl: "", streamMode: "embed",
    accent: "", coverUrl: "", welcomeMessage: "", thankYouMessage: "", replayUrl: "",
    eventId,
    chatEnabled: true, qaEnabled: true, showRegistered: true, registrationOpen: true, maxAttendees: 0, regFields: [], formId: "",
  };
  const [f, setF] = useState(editing ? { ...base, ...initial, startsAt: toLocalInput(initial.startsAt), streamUrl: initial.streamUrl || "", maxAttendees: initial.maxAttendees || 0, regFields: initial.regFields || [] } : base);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const flip = (k) => (e) => setF({ ...f, [k]: e.target.checked });
  const canBroadcast = config.livekit && can("stream.broadcast");
  const accent = /^#[0-9a-f]{6}$/i.test(f.accent) ? f.accent : "";

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const body = {
      eventId: f.eventId || null, title: f.title, description: f.description, agenda: f.agenda, host: f.host, startsAt: new Date(f.startsAt).toISOString(),
      streamUrl: f.streamUrl, streamMode: f.streamMode, accent: f.accent, coverUrl: f.coverUrl, welcomeMessage: f.welcomeMessage,
      thankYouMessage: f.thankYouMessage, replayUrl: f.replayUrl, chatEnabled: f.chatEnabled, qaEnabled: f.qaEnabled,
      showRegistered: f.showRegistered, registrationOpen: f.registrationOpen, maxAttendees: Number(f.maxAttendees) || 0,
      regFields: f.regFields.filter((q) => q.label.trim()), formId: f.formId || "",
    };
    try {
      await api(editing ? `/api/admin/webinars/${initial.id}` : "/api/admin/webinars", { method: editing ? "PATCH" : "POST", body });
      if (!editing) setF(base);
      onSaved();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={editing ? "wform" : "form wide wform"} onSubmit={submit} style={accent ? { "--accent": accent } : undefined}>
      <h2>{editing ? `Customise: ${initial.title}` : "Schedule a webinar"}</h2>

      <fieldset>
        <legend>Basics</legend>
        {editing && events.length > 0 && (
          <label>Event<select value={f.eventId || ""} onChange={set("eventId")}><option value="">No event</option>{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        )}
        <label>Title<input value={f.title} onChange={set("title")} required maxLength={120} /></label>
        <div className="two">
          <label>Host name<input value={f.host} onChange={set("host")} maxLength={80} /></label>
          <label>Starts<input type="datetime-local" value={f.startsAt} onChange={set("startsAt")} required /></label>
        </div>
        <label>Description<textarea value={f.description} onChange={set("description")} rows={3} maxLength={2000} /></label>
        <label>Agenda<textarea value={f.agenda} onChange={set("agenda")} rows={4} maxLength={3000} placeholder={"10:00 Welcome\\n10:10 Demo\\n10:40 Q&A"} /><span className="hint">One item per line. Shown on the webinar page.</span></label>
      </fieldset>

      <fieldset>
        <legend>Look and feel</legend>
        <div>
          <span className="lbl">Accent colour</span>
          <div className="swatches">
            {SWATCHES.map((c) => <button type="button" key={c} className={`swatch ${f.accent === c ? "on" : ""}`} style={{ background: c }} onClick={() => setF({ ...f, accent: c })} aria-label={`Use ${c}`} />)}
            <input type="color" value={accent || "#8b7cff"} onChange={set("accent")} aria-label="Custom colour" className="picker" />
            <button type="button" className="link" onClick={() => setF({ ...f, accent: "" })}>Use default</button>
          </div>
        </div>
        <label>Cover image link (https)<input value={f.coverUrl} onChange={set("coverUrl")} placeholder="https://…/banner.jpg" maxLength={500} /></label>
        {f.coverUrl.startsWith("https://") && <img className="cover-preview" src={f.coverUrl} alt="Cover preview" referrerPolicy="no-referrer" />}
        <label>Welcome message in the room<input value={f.welcomeMessage} onChange={set("welcomeMessage")} maxLength={300} placeholder="Welcome! Questions go in the Q&A tab." /></label>
      </fieldset>

      <fieldset>
        <legend>Attendee experience</legend>
        <label className="check"><input type="checkbox" checked={f.chatEnabled} onChange={flip("chatEnabled")} /> Live chat</label>
        <label className="check"><input type="checkbox" checked={f.qaEnabled} onChange={flip("qaEnabled")} /> Q&amp;A</label>
        <label className="check"><input type="checkbox" checked={f.showRegistered} onChange={flip("showRegistered")} /> Show the number of registered attendees publicly</label>
        <label>After it ends: thank-you message<input value={f.thankYouMessage} onChange={set("thankYouMessage")} maxLength={500} placeholder="Thanks for joining! The replay is below." /></label>
        <label>Replay link (https)<input value={f.replayUrl} onChange={set("replayUrl")} maxLength={500} placeholder="https://…" /><span className="hint">Shown to attendees once the webinar has ended.</span></label>
      </fieldset>

      <fieldset>
        <legend>Registration</legend>
        <label className="check"><input type="checkbox" checked={f.registrationOpen} onChange={flip("registrationOpen")} /> Registration is open</label>
        <label>Attendee limit<input type="number" min="0" max="100000" value={f.maxAttendees} onChange={set("maxAttendees")} /><span className="hint">0 means no limit. People already registered keep their seat.</span></label>
        {(() => { const forms = events.find((x) => x.id === f.eventId)?.forms || []; return forms.length > 0 && (
          <label>Registration form<select value={f.formId || ""} onChange={set("formId")}><option value="">Custom questions (below)</option>{forms.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        ); })()}
        {!f.formId && <div className="regq">
          <p className="hint">Registration questions: name and email are always collected. Add up to 8 more. Answers are stored per show in the Data Hub.</p>
          {f.regFields.map((q, i) => (
            <div className="regq-row" key={q.id || i}>
              <input value={q.label} maxLength={80} placeholder="e.g. Company, Job title, How did you hear about us?" onChange={(e) => setF({ ...f, regFields: f.regFields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <label className="check"><input type="checkbox" checked={!!q.required} onChange={(e) => setF({ ...f, regFields: f.regFields.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)) })} /> Required</label>
              <button type="button" className="btn small ghost" onClick={() => setF({ ...f, regFields: f.regFields.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          ))}
          {f.regFields.length < 8 && <button type="button" className="btn small ghost" onClick={() => setF({ ...f, regFields: [...f.regFields, { label: "", required: false }] })}>+ Add question</button>}
        </div>}
      </fieldset>

      <fieldset>
        <legend>Streaming</legend>
        <label>
          How will you present?
          <select value={f.streamMode} onChange={set("streamMode")}>
            <option value="embed">Embed a YouTube / Vimeo stream</option>
            <option value="livekit" disabled={!canBroadcast}>Broadcast from this browser{canBroadcast ? "" : config.livekit ? " (your role can't broadcast)" : " (not configured on this server)"}</option>
          </select>
        </label>
        {f.streamMode === "embed" ? (
          <label>
            Stream embed URL (https)
            <input value={f.streamUrl} onChange={set("streamUrl")} placeholder="https://www.youtube.com/embed/VIDEO_ID" />
            <span className="hint">Use the embed link from YouTube Live, Vimeo, etc. Shown to attendees only while live.</span>
          </label>
        ) : (
          <p className="hint">After you click Go live, open the room and use Start camera / Share screen. Attendees watch in their browser.</p>
        )}
        <p className="hint">Email reminders: {config.email ? "on" : "off (not configured on this server)"}</p>
      </fieldset>

      {err && <p className="error">{err}</p>}
      <div className="btns">
        <button className="btn" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Create webinar"}</button>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
