import { useEffect, useState } from "react";
import { api } from "../api.js";

/** A form on its own web address (/form/<id>): shown page by page, answers saved on submit. */
export default function PublicForm({ id }) {
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState({});
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const setA = (k, v) => setAnswers({ ...answers, [k]: v });

  useEffect(() => { api(`/api/forms/${id}`).then(setForm).catch((e) => setError(e.message)); }, [id]);

  if (!form) return <main className="public-form">{error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>}</main>;

  const byId = new Map(form.regFields.map((f) => [f.id, f]));
  const steps = form.regPages.length ? form.regPages : [{ id: "all", name: "", description: "", fieldIds: form.regFields.map((f) => f.id) }];
  const last = step >= steps.length - 1;
  const fieldEl = (f) => (
    <label key={f.id}>{f.label}{f.required ? "" : " (optional)"}
      {f.id === "sys-email" ? <input type="email" value={answers[f.id] || ""} onChange={(e) => setA(f.id, e.target.value)} required={f.required} maxLength={120} autoComplete="email" />
        : f.type === "choice" ? <select value={answers[f.id] || ""} onChange={(e) => setA(f.id, e.target.value)} required={f.required}><option value="">Choose…</option>{(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}</select>
        : f.type === "longtext" ? <textarea rows={3} value={answers[f.id] || ""} onChange={(e) => setA(f.id, e.target.value)} required={f.required} maxLength={300} />
        : <input value={answers[f.id] || ""} onChange={(e) => setA(f.id, e.target.value)} required={f.required} maxLength={300} />}
    </label>
  );

  async function submit(e) {
    e.preventDefault();
    if (!last) { setStep(step + 1); return; }
    setBusy(true); setError("");
    try { await api(`/api/forms/${id}/submit`, { method: "POST", body: { answers } }); setDone(true); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <main className="public-form">
      <p className="org-line">{form.orgName}{form.eventName && <> › {form.eventName}</>}</p>
      <h1>{form.name}</h1>
      {form.description && <p className="muted">{form.description}</p>}
      {done ? <p className="notice ok">Thank you. Your answers have been sent.</p> : (
        <form className="form" onSubmit={submit}>
          {steps.length > 1 && <h3>{steps[step].name}</h3>}
          {steps[step].description && <p className="muted">{steps[step].description}</p>}
          {steps[step].fieldIds.map((k) => byId.get(k)).filter(Boolean).map(fieldEl)}
          {steps.length > 1 && <p className="hint">Page {step + 1} of {steps.length}</p>}
          {form.regFields.length === 0 && <p className="muted">This form has no questions yet.</p>}
          {error && <p className="error">{error}</p>}
          <div className="btns">
            {step > 0 && <button type="button" className="btn ghost" onClick={() => setStep(step - 1)}>← Back</button>}
            <button className="btn" disabled={busy || form.regFields.length === 0}>{last ? (busy ? "Sending…" : "Submit") : "Next →"}</button>
          </div>
        </form>
      )}
    </main>
  );
}
