import { useEffect, useRef, useState } from "react";
import { api, attendeeToken } from "../api.js";
import { StatusBadge } from "./Home.jsx";
import LiveVideo from "./LiveVideo.jsx";

export default function Room({ id }) {
  const token = attendeeToken(id); // guests only; signed-in users are recognised by their session
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("chat");
  const [live, setLive] = useState(false);

  useEffect(() => {
    let es;
    let cancelled = false;
    api(`/api/webinars/${id}/room`, { token })
      .then((data) => {
        if (cancelled) return;
        setState(data);
        // EventSource can't set headers: guests pass their token in the query; signed-in users send their cookie.
        es = new EventSource(`/api/webinars/${id}/events${token ? `?token=${encodeURIComponent(token)}` : ""}`);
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
      .catch((e) => !cancelled && setError(e));
    return () => {
      cancelled = true;
      es?.close();
    };
  }, [id]);

  if (error)
    return error.status === 401 ? (
      <p className="notice">
        You need to <a href={`#/w/${id}`}>register</a> for this webinar first. Already have an account? <a href="#/login">Sign in</a>.
      </p>
    ) : (
      <p className="error">{error.message} <a href={`#/w/${id}`}>Back</a></p>
    );
  if (!state) return <p className="muted">Entering room…</p>;

  const { webinar: w, me } = state;
  const can = (p) => me.permissions.includes(p);
  const chatOn = w.chatEnabled, qaOn = w.qaEnabled;
  const shownTab = !chatOn ? "qa" : !qaOn ? "chat" : tab;

  return (
    <div className="room" style={w.accent ? { "--accent": w.accent, "--accent-2": w.accent } : undefined}>
      <div className="stage">
        <div className="stage-head">
          <h1>{w.title}</h1>
          <StatusBadge status={w.status} />
          <span className={`conn ${live ? "on" : ""}`}>{live ? "connected" : "reconnecting…"}</span>
        </div>
        {w.welcomeMessage && w.status !== "ended" && <p className="welcome">{w.welcomeMessage}</p>}
        <div className="screen">
          {w.status === "live" && w.streamMode === "livekit" ? (
            <LiveVideo key={`${id}-live`} id={id} token={token} canBroadcast={me.canBroadcast} />
          ) : w.status === "live" && w.streamUrl ? (
            <iframe
              title="Webinar stream"
              src={w.streamUrl}
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            />
          ) : (
            <div className="placeholder">
              {w.status === "scheduled" && <p>Waiting for the host to start.<br />This page updates automatically.</p>}
              {w.status === "live" && <p>The webinar is live, but the host hasn't added a stream link.</p>}
              {w.status === "ended" && <p>{w.thankYouMessage || "This webinar has ended. Thanks for joining!"}{w.replayUrl && <><br /><a className="btn small" href={w.replayUrl} target="_blank" rel="noopener noreferrer">Watch the replay</a></>}</p>}
            </div>
          )}
        </div>
      </div>

      <aside className="side">
        {(chatOn || qaOn) && (
          <div className="tabs">
            {chatOn && <button className={shownTab === "chat" ? "active" : ""} onClick={() => setTab("chat")}>Chat</button>}
            {qaOn && <button className={shownTab === "qa" ? "active" : ""} onClick={() => setTab("qa")}>Q&amp;A ({state.questions.filter((q) => !q.answered).length})</button>}
          </div>
        )}
        {!chatOn && !qaOn ? (
          <p className="muted pad">Chat and Q&amp;A are turned off for this webinar.</p>
        ) : shownTab === "chat" ? (
          <Chat id={id} state={state} token={token} canPost={w.status === "live" && can("chat.post")} reason={can("chat.post") ? "Chat opens when the webinar is live" : "Chat is turned off for your account"} moderate={me.canModerate} />
        ) : (
          <QA id={id} state={state} setState={setState} token={token} moderate={me.canModerate} canAsk={w.status !== "ended" && can("questions.ask")} canVote={can("questions.vote")} />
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

function Chat({ id, state, token, canPost, reason, moderate }) {
  const end = useRef(null);
  const { messages } = state;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length]);
  const del = (mid) => api(`/api/admin/webinars/${id}/messages/${mid}`, { method: "DELETE" }).catch(() => {});
  return (
    <>
      <ul className="feed">
        {messages.length === 0 && <li className="muted">No messages yet.</li>}
        {messages.map((m) => (
          <li key={m.id}>
            <b className={m.isHost || m.isMod ? "host" : ""}>{m.name}{m.isHost && " (host)"}{m.isMod && " (moderator)"}</b> {m.text}
            {moderate && <button className="link" onClick={() => del(m.id)} title="Remove message">remove</button>}
          </li>
        ))}
        <li ref={end} />
      </ul>
      <Composer
        placeholder={canPost ? "Say something…" : reason}
        max={500}
        disabled={!canPost}
        onSend={(text) => api(`/api/webinars/${id}/messages`, { method: "POST", body: { text }, token })}
      />
    </>
  );
}

function QA({ id, state, setState, token, moderate, canAsk, canVote }) {
  const sorted = [...state.questions].sort((a, b) => a.answered - b.answered || b.votes.length - a.votes.length || a.at.localeCompare(b.at));
  const patch = (q, answered) => api(`/api/admin/webinars/${id}/questions/${q.id}`, { method: "PATCH", body: { answered } }).then((nq) => setState((s) => ({ ...s, questions: s.questions.map((x) => (x.id === nq.id ? nq : x)) })));
  const del = (q) => api(`/api/admin/webinars/${id}/questions/${q.id}`, { method: "DELETE" }).then(() => setState((s) => ({ ...s, questions: s.questions.filter((x) => x.id !== q.id) })));
  const vote = (q) => api(`/api/webinars/${id}/questions/${q.id}/upvote`, { method: "POST", token }).catch(() => {});
  return (
    <>
      <ul className="feed">
        {sorted.length === 0 && <li className="muted">No questions yet. Ask the first one!</li>}
        {sorted.map((q) => (
          <li key={q.id} className={q.answered ? "answered" : ""}>
            <button className="vote" onClick={() => vote(q)} disabled={!canVote} title="Upvote">▲ {q.votes.length}</button>
            <span><b>{q.name}</b> {q.text}</span>
            {moderate && (
              <span className="actions">
                <button className="link" onClick={() => patch(q, !q.answered)}>{q.answered ? "reopen" : "mark answered"}</button>
                <button className="link" onClick={() => del(q)}>delete</button>
              </span>
            )}
            {q.answered && !moderate && <em className="muted"> answered</em>}
          </li>
        ))}
      </ul>
      <Composer
        placeholder={canAsk ? "Ask a question…" : "Asking questions isn't available"}
        max={300}
        disabled={!canAsk}
        onSend={(text) => api(`/api/webinars/${id}/questions`, { method: "POST", body: { text }, token })}
      />
    </>
  );
}
