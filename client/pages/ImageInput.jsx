import { useRef, useState } from "react";
import { uploadImage } from "../api.js";

/** An image address box with an Upload button, so people can paste a link or choose a picture from their device. */
export default function ImageInput({ value, onChange, placeholder = "Paste an image link, or upload one", label }) {
  const file = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setBusy(true); setErr("");
    try { onChange((await uploadImage(f)).url); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  return (
    <div className="img-input">
      <div className="img-row">
        {value && <img className="img-thumb" src={value} alt="" referrerPolicy="no-referrer" />}
        <input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label || "Image address"} maxLength={500} />
        <button type="button" className="btn small" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Uploading…" : "Upload"}</button>
        {value && <button type="button" className="btn small ghost" onClick={() => onChange("")}>Clear</button>}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={pick} />
      </div>
      {err && <p className="error">{err}</p>}
    </div>
  );
}
