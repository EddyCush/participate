import { useRef, useState } from "react";
import { uploadVideo } from "../api.js";

/** A video address box: paste a YouTube or Vimeo link, upload an MP4 file, or use the Participate explainer. */
export default function VideoInput({ value, onChange }) {
  const file = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setBusy(true); setErr("");
    try { onChange((await uploadVideo(f)).url); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  return (
    <div className="img-input">
      <div className="img-row">
        <input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder="Paste a YouTube or Vimeo link, or upload a video" aria-label="Video address" maxLength={500} />
        <button type="button" className="btn small" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Uploading…" : "Upload"}</button>
        {value && <button type="button" className="btn small ghost" onClick={() => onChange("")}>Clear</button>}
        <input ref={file} type="file" accept="video/mp4,video/webm" hidden onChange={pick} />
      </div>
      <button type="button" className="btn small ghost" onClick={() => onChange("/media/participate-explainer.mp4")}>Use the Participate explainer video</button>
      {err && <p className="error">{err}</p>}
    </div>
  );
}
