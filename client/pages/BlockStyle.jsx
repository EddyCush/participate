const Sel = ({ value, onChange, options }) => <select value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
const Field = ({ label, children }) => <label>{label}{children}</label>;

const SPACE = [["", "Default"], ["none", "None"], ["small", "Small"], ["medium", "Medium"], ["large", "Large"]];

/** Size, position and spacing for any block (and layout for a row). `set` receives a patch for the block. */
export default function BlockStyle({ b, set }) {
  const st = b.style && typeof b.style === "object" ? b.style : {};
  const style = (patch) => set({ style: { ...st, ...patch } });
  return (
    <div className="style-fields">
      <Field label="Width"><Sel value={String(st.width || "")} onChange={(v) => style({ width: v ? Number(v) : undefined })} options={[["", "Fit to content"], ["25", "25%"], ["33", "33%"], ["50", "50%"], ["66", "66%"], ["75", "75%"], ["100", "100% (full)"]]} /></Field>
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
