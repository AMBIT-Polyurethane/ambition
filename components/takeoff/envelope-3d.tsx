import { isoFaces, type EnvelopeModel } from "@/lib/takeoff/envelope";
import { assemblyOf } from "@/lib/takeoff/assemblies";
import { feetInches, num } from "@/lib/takeoff/calc";

// The bid packet's 3D page (0135): the conditioned envelope as taken off, drawn like a CAD model (isometric),
// with its floor areas, heights and the volume it holds.

export function Envelope3D({ model }: { model: EnvelopeModel }) {
  const wall = assemblyOf("exterior_walls")!.color;
  const roof = assemblyOf("roof_line")!.color;
  const floor = "#64748b";
  const { faces, box } = isoFaces(model, { wall, roof, floor });
  const [x, y, w, h] = box;
  const pad = Math.max(w, h) * 0.06;
  return (
    <div className="env3d">
      <svg viewBox={`${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}`} role="img" aria-label="The building envelope in 3D">
        <defs>
          <pattern id="env-grid" width={Math.max(w, h) / 24} height={Math.max(w, h) / 24} patternUnits="userSpaceOnUse">
            <path d={`M ${Math.max(w, h) / 24} 0 L 0 0 0 ${Math.max(w, h) / 24}`} fill="none" stroke="rgba(100,116,139,.18)" strokeWidth={Math.max(w, h) / 1400} />
          </pattern>
        </defs>
        <rect x={x - pad} y={y - pad} width={w + pad * 2} height={h + pad * 2} fill="url(#env-grid)" />
        {faces.map((f, i) => (
          <polygon
            key={i}
            points={f.pts.map((p) => p.join(",")).join(" ")}
            fill={f.fill}
            fillOpacity={f.opacity}
            stroke={f.stroke}
            strokeOpacity={f.kind === "floor" ? 0.5 : 0.95}
            strokeWidth={Math.max(w, h) / (f.kind === "wall" ? 700 : 900)}
            strokeLinejoin="round"
            strokeDasharray={f.kind === "floor" ? `${Math.max(w, h) / 160} ${Math.max(w, h) / 240}` : undefined}
          />
        ))}
      </svg>
      <div className="env3d-legend">
        <span><i style={{ background: wall }} /> Walls of conditioned space</span>
        {model.attic ? <span><i style={{ background: roof }} /> Sealed attic (roof line)</span> : null}
        <span><i style={{ background: floor }} /> Floor of each level</span>
      </div>
      <table className="paper-table env3d-table">
        <thead>
          <tr><th>Level</th><th className="r">Floor area</th><th className="r">Wall height</th><th className="r">Volume</th></tr>
        </thead>
        <tbody>
          {model.levels.map((l) => (
            <tr key={l.name}>
              <td className="strong">{l.name}</td>
              <td className="r">{num(l.sqft)} sq ft</td>
              <td className="r">{feetInches(l.height)}</td>
              <td className="r">{num(l.sqft * l.height)} cu ft</td>
            </tr>
          ))}
          {model.attic ? (
            <tr>
              <td className="strong">Sealed attic</td>
              <td className="r">–</td>
              <td className="r">{feetInches(model.attic.height)} to the ridge ({num(model.attic.pitch, 1)}/12)</td>
              <td className="r">{num(model.attic.cuft)} cu ft</td>
            </tr>
          ) : null}
          <tr className="total">
            <td className="strong">Conditioned envelope</td>
            <td className="r strong">{num(model.sqft)} sq ft</td>
            <td />
            <td className="r strong">{num(model.cuft)} cu ft</td>
          </tr>
        </tbody>
      </table>
      {model.notes.length ? <p className="paper-sub" style={{ marginTop: 6 }}>{model.notes.join(" ")}</p> : null}
    </div>
  );
}
