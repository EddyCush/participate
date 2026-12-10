const Sel = ({ value, onChange, options }) => <select value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
const Field = ({ label, children }) => <label>{label}{children}</label>;

const SPACE = [["", "Default"], ["none", "None"], ["small", "Small"], ["medium", "Medium"], ["large", "Large"]];

/** Size, position and spacing for any block (and layout for a row). `set` receives a patch for the block. */
export default function BlockStyle({ b, set }) {
  const st = b.style && typeof b.style === "object" ? b.style : {};
  const style = (patch) => set({ style: { ...st, ...patch } });
  return (
    <div className="style-fields">
      <Field label={`Width: ${st.width ? `${st.width}%` : "fit to content"}`}>
        <span className="scale-row"><input type="range" min={10} max={100} step={1} value={st.width || 100} onChange={(e) => style({ width: Number(e.target.value) })} /><button type="button" className="btn small ghost" onClick={() => style({ width: undefined })}>Auto</button></span>
      </Field>
      <label className="check"><input type="checkbox" checked={!!st.full} onChange={(e) => style({ full: e.target.checked ? true : undefined })} /> Stretch to the full width of the screen (top-level blocks)</label>
      <Field label={`Height: ${st.height ? `${st.height}px` : "automatic"}`}>
        <span className="scale-row"><input type="range" min={40} max={900} step={10} value={st.height || 300} onChange={(e) => style({ height: Number(e.target.value) })} /><button type="button" className="btn small ghost" onClick={() => style({ height: undefined })}>Auto</button></span>
      </Field>
      <Field label="Position"><Sel value={st.align || ""} onChange={(v) => style({ align: v || undefined })} options={[["", "Default"], ["left", "Left"], ["center", "Centre"], ["right", "Right"]]} /></Field>
      <Field label="Space above"><Sel value={st.spaceTop || ""} onChange={(v) => style({ spaceTop: v || undefined })} options={SPACE} /></Field>
      <Field label="Space below"><Sel value={st.spaceBottom || ""} onChange={(v) => style({ spaceBottom: v || undefined })} options={SPACE} /></Field>
      {b.type === "button" && (
        <>
          <Field label="Button size"><Sel value={b.size || "medium"} onChange={(v) => set({ size: v })} options={[["small", "Small"], ["medium", "Medium"], ["large", "Large"]]} /></Field>
          <Field label="Button style"><Sel value={b.look || "solid"} onChange={(v) => set({ look: v })} options={[["solid", "Solid"], ["outline", "Outline"]]} /></Field>
        </>
      )}
      {b.type === "row" && (
        <>
          <Field label="Layout"><Sel value={b.layout || "grid"} onChange={(v) => set({ layout: v })} options={[["grid", "Equal columns (grid)"], ["inline", "Fit to content, one line (wraps)"]]} /></Field>
          {(b.layout || "grid") === "grid" && <Field label="Blocks per line"><Sel value={String(b.perRow || 2)} onChange={(v) => set({ perRow: Number(v) })} options={[["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]]} /></Field>}
          {(b.layout || "grid") === "grid" && Number(b.perRow) === 2 && <Field label="Column widths"><Sel value={b.widths || "equal"} onChange={(v) => set({ widths: v })} options={[["equal", "Equal"], ["wide-left", "Wider on the left"], ["wide-right", "Wider on the right"]]} /></Field>}
          {b.layout === "inline" && <Field label="Spread"><Sel value={b.justify || "start"} onChange={(v) => set({ justify: v })} options={[["start", "Left"], ["center", "Centre"], ["end", "Right"], ["between", "Spread out"]]} /></Field>}
          <Field label="Space between"><Sel value={b.gap || "medium"} onChange={(v) => set({ gap: v })} options={[["small", "Small"], ["medium", "Medium"], ["large", "Large"]]} /></Field>
          <Field label="Line up"><Sel value={b.valign || "top"} onChange={(v) => set({ valign: v })} options={[["top", "Top"], ["center", "Middle"]]} /></Field>
        </>
      )}
    </div>
  );
}
