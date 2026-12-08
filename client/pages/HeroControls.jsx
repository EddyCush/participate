import ImageInput from "./ImageInput.jsx";

const Row = ({ label, children }) => <label>{label}{children}</label>;
const Slider = ({ value, min, max, onChange, unit = "" }) => (
  <span className="slider"><input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} /><output>{value}{unit}</output></span>
);
export const HERO_DEFAULTS = { heroFit: "cover", heroZoom: 100, heroX: 50, heroY: 50, heroBrightness: 100, heroBg: "" };

/** Edit the banner image: replace it, crop it (zoom and position), fit it, and adjust it. Works on the page settings object. */
export default function HeroControls({ pg, edit }) {
  const zoom = pg.heroZoom || 100;
  return (
    <div className="hero-controls">
      <Row label="Banner image"><ImageInput value={pg.heroUrl} onChange={(v) => edit({ heroUrl: v })} /></Row>
      {pg.heroUrl && (
        <>
          <Row label="Fit"><select value={pg.heroFit || "cover"} onChange={(e) => edit({ heroFit: e.target.value })}><option value="cover">Fill the banner (crops the edges)</option><option value="contain">Show the whole image</option></select></Row>
          <Row label="Zoom (crop in)"><Slider value={zoom} min={100} max={300} unit="%" onChange={(v) => edit({ heroZoom: v })} /></Row>
          <Row label="Move left / right"><Slider value={pg.heroX ?? 50} min={0} max={100} unit="%" onChange={(v) => edit({ heroX: v })} /></Row>
          <Row label="Move up / down"><Slider value={pg.heroY ?? 50} min={0} max={100} unit="%" onChange={(v) => edit({ heroY: v })} /></Row>
          <Row label="Brightness"><Slider value={pg.heroBrightness || 100} min={40} max={160} unit="%" onChange={(v) => edit({ heroBrightness: v })} /></Row>
          <Row label="Background colour (behind the image)">
            <span className="slider"><input type="color" value={pg.heroBg || "#0a0a12"} onChange={(e) => edit({ heroBg: e.target.value })} />{pg.heroBg && <button type="button" className="btn small ghost" onClick={() => edit({ heroBg: "" })}>Clear</button>}</span>
          </Row>
          <Row label="Banner height"><select value={pg.heroHeight} onChange={(e) => edit({ heroHeight: e.target.value })}><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></Row>
          <label className="check"><input type="checkbox" checked={!!pg.heroOverlay} onChange={(e) => edit({ heroOverlay: e.target.checked })} /> Show the headline on top of the banner image</label>
          <div className="btns"><button type="button" className="btn small ghost" onClick={() => edit(HERO_DEFAULTS)}>Reset crop and adjustments</button></div>
        </>
      )}
    </div>
  );
}
