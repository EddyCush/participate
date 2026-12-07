import { useEffect, useRef, useState } from "react";
import { api, attendeeToken, adminToken } from "../api.js";
import { StatusBadge } from "./Home.jsx";
import LiveVideo from "./LiveVideo.jsx";

export default function Room({ id }) {
  const admin = adminToken();
  const token = attendeeToken(id);
  const auth = admin ? { admin } : { token };

  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("chat");
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!admin && !token) return;
    let es;
    let cancelled = false;
    api(`/api/webinars/${id}/room`, auth)
      .then((data) => {
        if (cancelled) return;
        setState(data);
        // EventSource can't set headers, so pass the token as a query param (admin uses the registered flow too).
        const q = admin ? "" : `?token=${encodeURIComponent(token)}`;
        if (admin) return; // admin gets updates via polling below
        es = new EventSource(`/api/webinars/${id}/events${q}`);
        es.onopen = () => setLive(true);
        es.onerror = () => setLive(false);
        const on = (type, fn) => es.addEventListener(type, (e) => fn(JSON.parse(e.data)));
        on("message", (m) => setState((s) => ({ ...s, messages: [...s.messages.filter((x) => x.id !== m.id), m].slice(-200) })));
        on("message_removed", ({ id: mid }) => setState((s) => ({ ...s, messages: s.messages.filter((x) => x.id !== mid) })));
        on("question", (qn) =>
          setState((s) => ({ ...s, questions: s.questions.some((x) => x.id === qn.id) ? s.questions.map((x) => (x.id === qn.id ? qn : x)) : [...s.questions, qn] })),
        );
        on("question_removed", ({ id: qid }) => setState((s) => ({ ...s, questions: s.questions.filter((x) => x.id !== qid) })));
        on("status", ({ status, streamUrl }) => setState((s) => ({ ...s, webinar: { ...s.webinar, status, streamUrl } })));
      })
      .catch((e) => setError(e.message));
    // Hosts viewing the room refresh periodically (they use the Bearer header, which SSE can't send).
    const poll = admin ? setInterval(() => api(`/api/webinars/${id}/room`, auth).then((d) => !cancelled && setState(d)).catch(() => {}), 3000) : null;
    return () => {
      cancelled = true;
      es?.close();
      if (poll) clearInterval(poll);
    };
  }, [id]);

  if (!admin && !token)
    return (
      <p className="notice">
        Please <a href={`#/w/${id}`}>register</a> to join this webinar.
      </p>
    );
  if (error) return <p className="error">{error} <a href={`#/w/${id}`}>Back</a></p>;
  if (!state) return <p className="muted">Entering room…</p>;

  const { webinar: w, me } = state;

  return (
    <div className="room">
      <div className="stage">
        <div className="stage-head">
          <h1>{w.title}</h1>
          <StatusBadge status={w.status} />
          {!admin && <span className={`conn ${live ? "on" : ""}`}>{live ? "connected" : "reconnecting…"}</span>}
        </div>
        <div className="screen">
          {w.status === "live" && w.streamMode === "livekit" ? (
            <LiveVideo key={`${id}-live`} id={id} auth={auth} isHost={me.isHost} />
          ) : w.status === "live" && w.streamUrl ? (
            <iframe
              title="Webinar stream"
              src={w.streamUrl}
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            />
          ) : (
            <div className="placeholder">
              {w.status === "scheduled" && <p>Waiting for the host to start.<br />This page updates automatically.</p>}
              {w.status === "live" && <p>The webinar is live, but the host hasn't added a stream link.</p>}
              {w.status === "ended" && <p>This webinar has ended. Thanks for joining!</p>}
            </div>
          )}
        </div>
      </div>

      <aside className="side">
        <div className="tabs">
          <button className={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")}>Chat</button>
          <button className={tab === "qa" ? "active" : ""} onClick={() => setTab("qa")}>Q&amp;A ({state.questions.filter((q) => !q.answered).length})</button>
        </div>
        {tab === "chat" ? (
          <Chat id={id} state={state} auth={auth} canPost={w.status === "live"} isHost={me.isHost} />
        ) : (
          <QA id={id} state={state} setState={setState} auth={auth} isHost={me.isHost} canPost={w.status !== "ended"} token={token} />
        )}
      </aside>
    </div>
  );
}

function Composer({ placeholder, max, onSend, disabled }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      setErr("");
      await onSend(text);
      setText("");
    } catch (e2) {
      setErr(e2.message);
    }
  }
  return (
    <form className="composer" onSubmit={submit}>
      <div className="row">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} maxLength={max} disabled={disabled} />
        <button className="btn small" disabled={disabled}>Send</button>
      </div>
      {err && <p className="error small">{err}</p>}
    </form>
  );
}

function Chat({ id, state, auth, canPost, isHost }) {
  const end = useRef(null);
  const { messages } = state;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length]);
  const del = (mid) => api(`/api/admin/webinars/${id}/messages/${mid}`, { method: "DELETE", admin: auth.admin }).catch(() => {});
  return (
    <>
      <ul className="feed">
        {messages.length === 0 && <li className="muted">No messages yet.</li>}
        {messages.map((m) => (
          <li key={m.id}>
            <b className={m.isHost ? "host" : ""}>{m.name}{m.isHost && " (host)"}</b> {m.text}
            {auth.admin && <button className="link" onClick={() => del(m.id)} title="Remove message">remove</button>}
          </li>
        ))}
        <li ref={end} />
      </ul>
      <Composer
        placeholder={canPost ? "Say something…" : "Chat opens when the webinar is live"}
        max={500}
        disabled={!canPost}
        onSend={(text) => api(`/api/webinars/${id}/messages`, { method: "POST", body: { text }, ...auth })}
      />
    </>
  );
}

function QA({ id, state, setState, auth, isHost, canPost, token }) {
  const sorted = [...state.questions].sort((a, b) => a.answered - b.answered || b.votes.length - a.votes.length || a.at.localeCompare(b.at));
  const patch = (q, answered) => api(`/api/admin/webinars/${id}/questions/${q.id}`, { method: "PATCH", body: { answered }, admin: auth.admin }).then((nq) => setState((s) => ({ ...s, questions: s.questions.map((x) => (x.id === nq.id ? nq : x)) })));
  const del = (q) => api(`/api/admin/webinars/${id}/questions/${q.id}`, { method: "DELETE", admin: auth.admin }).then(() => setState((s) => ({ ...s, questions: s.questions.filter((x) => x.id !== q.id) })));
  const vote = (q) => api(`/api/webinars/${id}/questions/${q.id}/upvote`, { method: "POST", ...auth }).catch(() => {});
  return (
    <>
      <ul className="feed">
        {sorted.length === 0 && <li className="muted">No questions yet. Ask the first one!</li>}
        {sorted.map((q) => (
          <li key={q.id} className={q.answered ? "answered" : ""}>
            <button className="vote" onClick={() => vote(q)} disabled={!!auth.admin} title="Upvote">▲ {q.votes.length}</button>
            <span><b>{q.name}</b> {q.text}</span>
            {auth.admin && (
              <span className="actions">
                <button className="link" onClick={() => patch(q, !q.answered)}>{q.answered ? "reopen" : "mark answered"}</button>
                <button className="link" onClick={() => del(q)}>delete</button>
              </span>
            )}
            {q.answered && !auth.admin && <em className="muted"> answered</em>}
          </li>
        ))}
      </ul>
      {!auth.admin && (
        <Composer
          placeholder={canPost ? "Ask a question…" : "Q&A is closed"}
          max={300}
          disabled={!canPost}
          onSend={(text) => api(`/api/webinars/${id}/questions`, { method: "POST", body: { text }, ...auth })}
        />
      )}
    </>
  );
}
