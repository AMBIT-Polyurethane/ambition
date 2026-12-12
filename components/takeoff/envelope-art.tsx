// The Quick-Bid drawings as SVG for the web (the envelope screen and the customer's proposal page): the 3D
// building, the side cutouts of a wall and the roof deck, and the legend of foam systems. The proposal PDF draws
// the same data with react-pdf (lib/ops/proposal-pdf.tsx).

import type { CSSProperties, PointerEvent as RPointerEvent, Ref } from "react";
import { cutout, type Scene } from "@/lib/takeoff/quick-3d";
import { colorOf, layersText, panelLabel, quickAreas, systemColors, type QuickBid, type QuickPart } from "@/lib/takeoff/quick";

const pts = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");

export function BuildingArt({ scene, svgRef, onPointerDown, style, className, title = "The building in 3D" }: {
  scene: Scene; svgRef?: Ref<SVGSVGElement>; onPointerDown?: (e: RPointerEvent<SVGSVGElement>) => void; style?: CSSProperties; className?: string; title?: string;
}) {
  const [x, y, w, h] = scene.box;
  return (
    <svg ref={svgRef} viewBox={`${x} ${y} ${w} ${h}`} className={className} style={style} role="img" aria-label={title} onPointerDown={onPointerDown}>
      {scene.prims.map((p, i) =>
        p.t === "poly" ? (
          <polygon key={i} points={pts(p.pts)} fill={p.fill} fillOpacity={p.op ?? 1} stroke={p.stroke ?? "none"} strokeWidth={p.sw ?? 0} strokeLinejoin="round" data-opening={p.opening} style={p.opening ? { cursor: "grab" } : undefined} />
        ) : (
          <polyline key={i} points={pts(p.pts)} fill="none" stroke={p.stroke} strokeWidth={p.sw} strokeOpacity={p.op ?? 1} strokeLinecap="round" pointerEvents="none" />
        ),
      )}
      {scene.labels.map((l, i) => (
        <text key={`l${i}`} x={l.x} y={l.y} fontSize={l.size} textAnchor={l.anchor} fontWeight={l.bold ? 800 : 600} fill="#334155" stroke="#fff" strokeWidth={l.size * 0.18} paintOrder="stroke" pointerEvents="none" style={{ letterSpacing: l.bold ? "0.06em" : undefined }}>{l.text}</text>
      ))}
    </svg>
  );
}

/** A slice through a wall or the roof deck: the metal panel with the foam layers sprayed on it. */
export function CutoutArt({ part, panel, title, sub }: { part: QuickPart; panel: string; title: string; sub?: string }) {
  const c = cutout(part, panel);
  const [x, y, w, h] = c.box;
  const right = 22;
  return (
    <figure className="qb-cut">
      <figcaption><b>{title}</b>{sub ? <span className="tiny faint"> · {sub}</span> : null}</figcaption>
      <svg viewBox={`${x} ${y} ${w + right} ${h}`} role="img" aria-label={`${title}: ${part.on ? layersText(part) : "no foam"} on ${panelLabel(panel)}`}>
        {c.prims.map((p, i) => (p.t === "poly" ? <polygon key={i} points={pts(p.pts)} fill={p.fill} stroke={p.stroke ?? "none"} strokeWidth={p.sw ?? 0} /> : <polyline key={i} points={pts(p.pts)} fill="none" stroke={p.stroke} strokeWidth={p.sw} />))}
        <text x={0} y={-1} fontSize={1.3} fill="#64748b" fontWeight={700}>OUTSIDE · {panelLabel(panel).toUpperCase()}</text>
        <text x={0} y={c.insideY + 0.5} fontSize={1.3} fill="#64748b" fontWeight={700}>INSIDE</text>
        {c.layers.map((l, i) => (
          <g key={i}>
            <line x1={24.3} y1={l.y} x2={25.6} y2={l.y} stroke="#64748b" strokeWidth={0.1} />
            <text x={26} y={l.y + 0.5} fontSize={1.4} fill="#1e293b" fontWeight={700}>{l.text}</text>
          </g>
        ))}
        {!part.on ? <text x={0} y={c.insideY - 1.5} fontSize={1.4} fill="#64748b">No foam here</text> : null}
      </svg>
    </figure>
  );
}

/** What each color on the building is. */
export function SystemLegend({ q }: { q: QuickBid }) {
  const colors = systemColors(q);
  const res = quickAreas(q);
  const ceiling = q.shape === "gable" && q.top === "ceiling";
  const roofWord = q.shape === "gable" ? (ceiling ? "ceiling" : "roof deck") : "arch";
  const rows: { color: string; label: string; foam: string; sqft: number }[] = [];
  const add = (p: QuickPart, label: string, sqft: number) => { if (p.on && sqft > 0) rows.push({ color: colorOf(q, p, colors), label, foam: layersText(p), sqft }); };
  res.zones.forEach((z, i) => {
    const zone = q.zones[i];
    const pre = q.split ? `${zone.name} ` : "";
    add(zone.walls, `${pre}walls`, z.walls.spray);
    add(zone.roof, `${pre}${roofWord}`, z.roof.spray);
    add(zone.floor, `${pre}floor`, z.floor.spray);
  });
  if (res.divider) add(q.divider, "Separation wall", res.divider.spray);
  return (
    <ul className="qb-legend">
      {rows.map((r) => (
        <li key={r.label}>
          <i style={{ background: r.color }} />
          <span className="grow"><b>{r.label.charAt(0).toUpperCase() + r.label.slice(1)}</b> · {r.foam}</span>
          <span className="faint">{Math.round(r.sqft).toLocaleString("en-US")} sq ft</span>
        </li>
      ))}
      <li><i style={{ background: "#cbd5e1" }} /><span className="grow faint">Bare metal (no foam)</span></li>
    </ul>
  );
}

/** The cutouts to show: each part's walls and roof deck (the living space's and the shop's when it's split). */
export function cutoutsOf(q: QuickBid): { key: string; part: QuickPart; panel: string; title: string; sub: string }[] {
  const out: { key: string; part: QuickPart; panel: string; title: string; sub: string }[] = [];
  const n = q.split ? 2 : 1;
  const ceiling = q.shape === "gable" && q.top === "ceiling";
  for (let i = 0; i < n; i++) {
    const z = q.zones[i];
    const pre = q.split ? `${z.name} ` : "";
    out.push({ key: `w${i}`, part: z.walls, panel: q.wallPanel, title: `${pre}wall`.replace(/^./, (c) => c.toUpperCase()), sub: z.walls.on ? layersText(z.walls) : "No foam" });
    out.push({ key: `r${i}`, part: z.roof, panel: ceiling ? "flat" : q.roofPanel, title: `${pre}${ceiling ? "ceiling" : q.shape === "gable" ? "roof deck" : "arch"}`.replace(/^./, (c) => c.toUpperCase()), sub: z.roof.on ? layersText(z.roof) : "No foam" });
  }
  return out;
}
