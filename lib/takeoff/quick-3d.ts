// The Quick-Bid building in 3D (an isometric view from one of its four corners), color coded by the foam at each
// part, with its doors, windows and skylights, plus side cutouts of a wall and the roof deck with the foam on the
// panel. Pure drawing data (polygons and lines in feet, projected): the envelope screen and the proposal page draw
// it as SVG, the proposal PDF with react-pdf's Svg. Client-safe.

import {
  BARE, archOf, colorOf, facePoint, facesOf, faceSize, heightAt, systemColors,
  type FaceKey, type QuickBid, type QuickOpening, type QuickPart,
} from "@/lib/takeoff/quick";

type V3 = [number, number, number];
export type P2 = [number, number];
export type Prim =
  | { t: "poly"; pts: P2[]; fill: string; stroke?: string; sw?: number; op?: number; opening?: string }
  | { t: "line"; pts: P2[]; stroke: string; sw: number; op?: number };
export type Label = { x: number; y: number; text: string; size: number; anchor: "start" | "middle" | "end"; bold?: boolean };
/** Where a face is on screen: screen = o + u·U + (v - v0)·V (an arch is cut into strips, each with its own v0). */
export type PickFace = { face: FaceKey; poly: P2[]; o: P2; U: P2; V: P2; v0: number };
export type Scene = { prims: Prim[]; labels: Label[]; box: [number, number, number, number]; pick: PickFace[] };

export const VIEWS = ["Front left", "Back left", "Back right", "Front right"];

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Darker (f < 1) or lighter (f > 1) of a #rrggbb color. */
export function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (c: number) => Math.round(f <= 1 ? c * f : c + (255 - c) * (f - 1));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((1 << 24) | (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b)).toString(16).slice(1)}`;
}

const OPEN_FILL: Record<QuickOpening["kind"], string> = { overhead: "#e2e8f0", walk: "#475569", window: "#bae6fd", skylight: "#bae6fd", other: "#94a3b8" };

type Face3 = { key: FaceKey | "ceiling"; pts: V3[]; n: V3; fill: string; zone: number; ribs?: V3[][]; op?: number; inner?: boolean };

/** The building as polygons, seen from corner `view` (0 front left, 1 back left, 2 back right, 3 front right). */
export function buildingScene(q: QuickBid, opts: { view: number; xray?: boolean; selected?: string | null; labels?: boolean }): Scene {
  const W = Math.max(q.width, 1), L = Math.max(q.length, 1);
  const cx = W / 2, cy = L / 2;
  const az = Math.PI / 4 + ((((opts.view % 4) + 4) % 4) * Math.PI) / 2;
  const el = (28 * Math.PI) / 180;
  const d: V3 = [Math.cos(el) * Math.sin(az), Math.cos(el) * Math.cos(az), -Math.sin(el)];
  const right: V3 = [Math.cos(az), -Math.sin(az), 0];
  const up: V3 = [Math.sin(el) * Math.sin(az), Math.sin(el) * Math.cos(az), Math.cos(el)];
  const P = (p: V3): P2 => { const c: V3 = [p[0] - cx, p[1] - cy, p[2]]; return [dot(c, right), -dot(c, up)]; };
  const depth = (p: V3) => dot([p[0] - cx, p[1] - cy, p[2]], d);
  // Light from over the viewer's left shoulder: the same look from every corner.
  const light = norm([-right[0] * 0.55 - d[0] * 0.5 + up[0] * 0.7, -right[1] * 0.55 - d[1] * 0.5 + up[1] * 0.7, -right[2] * 0.55 - d[2] * 0.5 + up[2] * 0.7]);
  const lit = (fill: string, n: V3) => shade(fill, 0.62 + 0.5 * Math.max(0, dot(n, light)));

  const colors = systemColors(q);
  const split = q.split && q.split > 0 && q.split < L ? q.split : null;
  const zoneSpans: [number, number, number][] = split ? [[0, split, 0], [split, L, 1]] : [[0, L, 0]];
  const zone = (i: number) => q.zones[Math.min(i, split ? 1 : 0)];
  const ceiling = q.shape === "gable" && q.top === "ceiling";
  const a = archOf(q);
  const eave = q.shape === "gable" ? q.eave : a?.side ?? 0;
  const ridge = q.shape === "gable" ? q.eave + (W / 2) * (q.pitch / 12) : q.peak;
  const faces: Face3[] = [];
  const RIB = 3;
  const steps = (from: number, to: number) => { const out: number[] = []; for (let t = Math.ceil((from + 0.01) / RIB) * RIB; t < to - 0.01; t += RIB) out.push(t); return out; };

  // The cross-section of the building (an end wall or the separation wall) at y, left to right along the floor.
  const section = (y: number): V3[] => {
    if (q.shape === "gable") return [[0, y, 0], [W, y, 0], [W, y, q.eave], [W / 2, y, ridge], [0, y, q.eave]];
    const pts: V3[] = [[0, y, 0], [W, y, 0]];
    if (eave > 0) pts.push([W, y, eave]);
    for (let k = 0; k <= 24; k++) { const x = W - (W * k) / 24; pts.push([x, y, heightAt(q, x)]); }
    if (eave > 0) pts.push([0, y, eave]);
    return pts;
  };
  const endFill = (end: "front" | "back") => {
    const on = end === "front" ? q.endA : q.endB;
    const z = end === "front" ? zone(0) : zone(split ? 1 : 0);
    return on ? colorOf(q, z.walls, colors) : BARE;
  };
  for (const end of ["front", "back"] as const) {
    const y = end === "front" ? 0 : L;
    const n: V3 = [0, end === "front" ? -1 : 1, 0];
    const fill = endFill(end);
    const ribs = steps(0, W).map((x) => [[x, y, 0], [x, y, heightAt(q, x)]] as V3[]);
    if (ceiling) {
      // The gable is above the ceiling: bare metal.
      faces.push({ key: end, pts: [[0, y, 0], [W, y, 0], [W, y, q.eave], [0, y, q.eave]], n, fill, zone: end === "front" ? 0 : 1, ribs: ribs.map(([p]) => [p, [p[0], y, q.eave]]) });
      faces.push({ key: end, pts: [[0, y, q.eave], [W, y, q.eave], [W / 2, y, ridge]], n, fill: BARE, zone: end === "front" ? 0 : 1, ribs: ribs.map(([p, t]) => [[p[0], y, q.eave], t]) });
    } else faces.push({ key: end, pts: section(y), n, fill, zone: end === "front" ? 0 : 1, ribs });
  }
  for (const [y0, y1, zi] of zoneSpans) {
    const z = zone(zi);
    const wallFill = colorOf(q, z.walls, colors);
    const roofFill = ceiling ? BARE : colorOf(q, z.roof, colors);
    if (eave > 0) {
      for (const x of [0, W]) {
        faces.push({
          key: x === 0 ? "left" : "right", pts: [[x, y0, 0], [x, y1, 0], [x, y1, eave], [x, y0, eave]], n: [x === 0 ? -1 : 1, 0, 0], fill: wallFill, zone: zi,
          ribs: steps(y0, y1).map((y) => [[x, y, 0], [x, y, eave]]),
        });
      }
    }
    if (q.shape === "gable") {
      const rise = ridge - q.eave;
      faces.push({ key: "roofL", pts: [[0, y0, q.eave], [0, y1, q.eave], [W / 2, y1, ridge], [W / 2, y0, ridge]], n: norm([-rise, 0, W / 2]), fill: roofFill, zone: zi, op: ceiling ? 0.42 : 1, ribs: steps(y0, y1).map((y) => [[0, y, q.eave], [W / 2, y, ridge]]) });
      faces.push({ key: "roofR", pts: [[W, y0, q.eave], [W / 2, y0, ridge], [W / 2, y1, ridge], [W, y1, q.eave]], n: norm([rise, 0, W / 2]), fill: roofFill, zone: zi, op: ceiling ? 0.42 : 1, ribs: steps(y0, y1).map((y) => [[W, y, q.eave], [W / 2, y, ridge]]) });
      if (ceiling) faces.push({ key: "ceiling", pts: [[0, y0, q.eave], [W, y0, q.eave], [W, y1, q.eave], [0, y1, q.eave]], n: [0, 0, 1], fill: colorOf(q, z.roof, colors), zone: zi, inner: true });
    } else if (a) {
      // The arch in 24 strips; its corrugations run over the top, so the ribs follow the curve.
      const N = 24;
      const pt = (k: number, y: number): V3 => facePoint(q, "arch", 0, (a.curve * k) / N).map((c, i) => (i === 1 ? y : c)) as V3;
      for (let k = 0; k < N; k++) {
        const p0 = pt(k, y0), p1 = pt(k + 1, y0);
        const mx = (p0[0] + p1[0]) / 2 - W / 2, mz = (p0[2] + p1[2]) / 2 - a.cz;
        faces.push({ key: "arch", pts: [p0, pt(k, y1), pt(k + 1, y1), p1], n: norm([mx, 0, mz]), fill: roofFill, zone: zi, ribs: steps(y0, y1).map((y) => [pt(k, y), pt(k + 1, y)]) });
      }
    }
  }
  if (split && opts.xray) faces.push({ key: "divider", pts: section(split), n: [0, -1, 0], fill: colorOf(q, q.divider, colors), zone: 0, inner: true });

  // Shadow on the ground: every corner pushed down along the sun's rays, then the outline around them.
  const ray = norm([0.55, 0.35, -1]);
  const ground: P2[] = [];
  for (const f of faces) for (const p of f.pts) { const t = p[2] / -ray[2]; const g: V3 = [p[0] + ray[0] * t, p[1] + ray[1] * t, 0]; ground.push(P(g)); }
  for (const p of [[0, 0, 0], [W, 0, 0], [W, L, 0], [0, L, 0]] as V3[]) ground.push(P(p));
  const prims: Prim[] = [{ t: "poly", pts: hull(ground), fill: "#0f172a", op: 0.16 }];

  // Painter's order: farthest first. Without x-ray, only the faces turned toward the viewer (it's a closed shape).
  const shown = faces
    .map((f) => ({ f, front: dot(f.n, d) < 0 || f.inner, dep: f.pts.reduce((t, p) => t + depth(p), 0) / f.pts.length }))
    .filter((x) => opts.xray || x.front)
    .sort((x, y) => y.dep - x.dep);
  const sw = Math.max(W, L) / 420;
  for (const { f, front } of shown) {
    const fill = lit(f.fill, f.n.map((c) => (front ? c : -c)) as V3);
    const op = opts.xray ? (f.key === "divider" ? 0.9 : front ? 0.5 : 0.38) : f.op ?? 1;
    prims.push({ t: "poly", pts: f.pts.map(P), fill, stroke: shade(f.fill, 0.55), sw, op });
    if (!opts.xray && f.ribs) for (const r of f.ribs) prims.push({ t: "line", pts: r.map(P), stroke: shade(f.fill, 0.45), sw: sw * 0.6, op: 0.45 });
  }
  // Doors, windows and skylights on top, where their wall faces the viewer (all of them in x-ray). The building is
  // a closed, convex shape, so nothing in front can cover a face that's turned toward the viewer.
  for (const o of q.openings) {
    let n: V3 | undefined = faces.find((f) => f.key === o.face)?.n;
    if (o.face === "arch" && a) { const m = facePoint(q, "arch", o.u + o.w / 2, o.v + o.h / 2); n = norm([m[0] - W / 2, 0, m[2] - a.cz]); }
    if (o.face === "divider") n = opts.xray ? [0, -1, 0] : undefined;
    if (!n || (!opts.xray && dot(n, d) >= 0)) continue;
    prims.push(...openingPrims(q, o, P, sw, o.id === opts.selected));
  }

  const labels: Label[] = [];
  if (opts.labels !== false) {
    const fs = Math.max(W, L) / 26;
    if (split) {
      for (const [y0, y1, zi] of zoneSpans) {
        const [x, y] = P([W / 2, (y0 + y1) / 2, ridge + Math.max(W, L) / 30]);
        labels.push({ x, y, text: zone(zi).name.toUpperCase(), size: fs, anchor: "middle", bold: true });
      }
    }
    const v = (((opts.view % 4) + 4) % 4);
    const frontY = v === 0 || v === 3 ? 0 : L, sideX = v === 0 || v === 1 ? 0 : W;
    const [wx, wy] = P([W / 2, frontY, 0]);
    labels.push({ x: wx, y: wy + fs * 1.5, text: `${q.width}' wide`, size: fs * 0.85, anchor: "middle" });
    const [lx, ly] = P([sideX, L / 2, 0]);
    labels.push({ x: lx, y: ly + fs * 1.5, text: `${q.length}' long`, size: fs * 0.85, anchor: "middle" });
  }

  // Faces a door can be dropped on: the ones facing the viewer (and the separation wall in x-ray).
  const pick: PickFace[] = [];
  const front = (n: V3) => dot(n, d) < 0;
  const planar = (face: FaceKey, n: V3, poly: V3[]) => {
    // The separation wall is inside: it's only reachable in x-ray.
    if (face === "divider" ? !opts.xray : !front(n)) return;
    const o = P(facePoint(q, face, 0, 0)), pu = P(facePoint(q, face, 1, 0)), pv = P(facePoint(q, face, 0, 1));
    pick.push({ face, poly: poly.map(P), o, U: [pu[0] - o[0], pu[1] - o[1]], V: [pv[0] - o[0], pv[1] - o[1]], v0: 0 });
  };
  for (const key of facesOf(q)) {
    const s = faceSize(q, key);
    if (key === "front") planar(key, [0, -1, 0], section(0));
    else if (key === "back") planar(key, [0, 1, 0], section(L));
    else if (key === "divider" && split) planar(key, [0, -1, 0], section(split));
    else if (key === "left") planar(key, [-1, 0, 0], [[0, 0, 0], [0, L, 0], [0, L, eave], [0, 0, eave]]);
    else if (key === "right") planar(key, [1, 0, 0], [[W, 0, 0], [W, L, 0], [W, L, eave], [W, 0, eave]]);
    else if (key === "roofL" || key === "roofR") {
      const n = faces.find((f) => f.key === key)?.n ?? [0, 0, 1];
      planar(key, n, [facePoint(q, key, 0, 0), facePoint(q, key, s.u, 0), facePoint(q, key, s.u, s.v), facePoint(q, key, 0, s.v)]);
    } else if (key === "arch" && a) {
      const N = 24;
      for (let k = 0; k < N; k++) {
        const v0 = (s.v * k) / N, v1 = (s.v * (k + 1)) / N;
        const p0 = facePoint(q, "arch", 0, v0), p1 = facePoint(q, "arch", 0, v1);
        const n = norm([(p0[0] + p1[0]) / 2 - W / 2, 0, (p0[2] + p1[2]) / 2 - a.cz]);
        if (!front(n)) continue;
        const o = P(p0), pu = P(facePoint(q, "arch", 1, v0)), q1 = P(p1);
        pick.push({ face: "arch", poly: [p0, facePoint(q, "arch", s.u, v0), facePoint(q, "arch", s.u, v1), p1].map(P), o, U: [pu[0] - o[0], pu[1] - o[1]], V: [(q1[0] - o[0]) / (v1 - v0), (q1[1] - o[1]) / (v1 - v0)], v0 });
      }
    }
  }

  // The drawing's box, around everything.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of prims) for (const [x, y] of p.pts) take(x, y);
  for (const l of labels) { take(l.x - l.size * l.text.length * 0.32, l.y - l.size); take(l.x + l.size * l.text.length * 0.32, l.y + l.size * 0.4); }
  const pad = Math.max(x1 - x0, y1 - y0) * 0.04;
  return { prims, labels, box: [x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2], pick };
}

function openingPrims(q: QuickBid, o: QuickOpening, P: (p: V3) => P2, sw: number, selected: boolean): Prim[] {
  const out: Prim[] = [];
  const at = (u: number, v: number) => P(facePoint(q, o.face, u, v));
  const outline: P2[] = [];
  if (o.face === "arch") {
    const n = 6;
    for (let k = 0; k <= n; k++) outline.push(at(o.u, o.v + (o.h * k) / n));
    for (let k = n; k >= 0; k--) outline.push(at(o.u + o.w, o.v + (o.h * k) / n));
  } else outline.push(at(o.u, o.v), at(o.u + o.w, o.v), at(o.u + o.w, o.v + o.h), at(o.u, o.v + o.h));
  out.push({ t: "poly", pts: outline, fill: OPEN_FILL[o.kind], stroke: selected ? "#e33527" : "#1e293b", sw: selected ? sw * 3 : sw * 1.2, op: o.kind === "skylight" ? 0.9 : 1, opening: o.id });
  if (o.kind === "overhead") for (let v = 2; v < o.h - 0.5; v += 2) out.push({ t: "line", pts: [at(o.u, o.v + v), at(o.u + o.w, o.v + v)], stroke: "#64748b", sw: sw * 0.7 });
  if (o.kind === "window") {
    out.push({ t: "line", pts: [at(o.u + o.w / 2, o.v), at(o.u + o.w / 2, o.v + o.h)], stroke: "#334155", sw: sw * 0.8 });
    out.push({ t: "line", pts: [at(o.u, o.v + o.h / 2), at(o.u + o.w, o.v + o.h / 2)], stroke: "#334155", sw: sw * 0.8 });
  }
  return out;
}

/** The smallest convex outline around the points (monotone chain). */
function hull(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [], hi: P2[] = [];
  for (const x of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], x) <= 0) lo.pop(); lo.push(x); }
  for (const x of [...p].reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], x) <= 0) hi.pop(); hi.push(x); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

/** Where a point on screen lands on the building: the face and (u, v) on it, or null. */
export function pickAt(s: Scene, x: number, y: number): { face: FaceKey; u: number; v: number } | null {
  // The separation wall wins in x-ray (it's what you'd be aiming for); otherwise the faces don't overlap.
  const order = [...s.pick].sort((a, b) => (a.face === "divider" ? -1 : 0) - (b.face === "divider" ? -1 : 0));
  for (const f of order) {
    if (!inside(f.poly, x, y)) continue;
    const det = f.U[0] * f.V[1] - f.U[1] * f.V[0];
    if (Math.abs(det) < 1e-9) continue;
    const dx = x - f.o[0], dy = y - f.o[1];
    return { face: f.face, u: (dx * f.V[1] - dy * f.V[0]) / det, v: f.v0 + (f.U[0] * dy - f.U[1] * dx) / det };
  }
  return null;
}
function inside(poly: P2[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi) c = !c;
  }
  return c;
}

// ------------------------------------------------------------------ side cutouts
export const FOAM_FILL: Record<string, string> = { closed_cell: "#f2b632", open_cell: "#fbe7a8" };
export type Cutout = { prims: Prim[]; box: [number, number, number, number]; layers: { y: number; text: string; color: string }[]; panelY: number; insideY: number };

/**
 * A slice through the panel with the foam on it, in inches (4 ft wide): the outside at the top, the foam sprayed
 * on the inside face of the panel (the first layer fills the ribs), the layers drawn to their depths.
 */
export function cutout(p: QuickPart, panel: string): Cutout {
  const Wd = 24;
  const prims: Prim[] = [];
  // The panel's profile: x along the slice, y down from the outside face of the high ribs.
  const prof: P2[] = [];
  const rib = panel === "flat" ? 0 : panel === "deep72" ? 2.5 : panel === "quonset" ? 2.6 : panel === "corr78" ? 0.875 : panel === "corr12" ? 0.5 : panel === "seam" ? 1.6 : panel === "u" || panel === "ag" ? 0.9 : 1.25;
  const wave = panel === "corr78" || panel === "corr12" || panel === "quonset";
  if (panel === "flat") prof.push([0, 0], [Wd, 0]);
  else if (wave) for (let x = 0; x <= Wd; x += 0.5) prof.push([x, (rib / 2) * (1 - Math.cos((x / (panel === "quonset" ? 6 : 2.67)) * Math.PI * 2))]);
  else {
    const per = panel === "seam" ? 16 : panel === "deep72" ? 7.2 : 12, top = panel === "seam" ? 0.6 : per * 0.18, sl = panel === "seam" ? 0.4 : per * 0.12;
    for (let x0 = -per; x0 < Wd + per; x0 += per) prof.push([x0, rib], [x0 + (per - top) / 2 - sl, rib], [x0 + (per - top) / 2, 0], [x0 + (per + top) / 2, 0], [x0 + (per + top) / 2 + sl, rib]);
  }
  const profile = prof.map(([x, y]) => [Math.min(Wd, Math.max(0, x)), y] as P2);
  const t = panel === "flat" ? 0.6 : 0.12;
  let y = rib + t;
  const layers: Cutout["layers"] = [];
  // Space above for "outside", below for "inside".
  const top0 = -3;
  if (p.on) {
    p.layers.forEach((l, i) => {
      const y1 = y + l.inches;
      const upper: P2[] = i === 0 ? profile.map(([x, yy]) => [x, yy + t] as P2) : [[0, y], [Wd, y]];
      prims.push({ t: "poly", pts: [...upper, [Wd, y1], [0, y1]], fill: FOAM_FILL[l.foam], stroke: shade(FOAM_FILL[l.foam], 0.7), sw: 0.12 });
      // A little texture: closed cell gets fine speckles, open cell soft cells.
      for (let k = 0; k < Math.min(120, l.inches * 14); k++) {
        const sx = ((k * 37.13) % Wd), sy = y + 0.25 + (((k * 11.7) % 10) / 10) * Math.max(0.2, l.inches - 0.5);
        prims.push({ t: "line", pts: [[sx, sy], [sx + (l.foam === "open_cell" ? 0.5 : 0.18), sy]], stroke: shade(FOAM_FILL[l.foam], 0.78), sw: l.foam === "open_cell" ? 0.22 : 0.16 });
      }
      layers.push({ y: (y + y1) / 2, text: `${l.inches}" ${l.foam === "open_cell" ? "open cell" : "closed cell"}${p.layers.length > 1 ? (i === 0 ? " (first layer)" : " (over it)") : ""}`, color: FOAM_FILL[l.foam] });
      y = y1;
    });
  }
  // The panel on top of the foam.
  prims.push({ t: "poly", pts: [...profile, ...[...profile].reverse().map(([x, yy]) => [x, yy + t] as P2)], fill: "#94a3b8", stroke: "#475569", sw: 0.14 });
  const bottom = y + 3;
  return { prims, box: [-0.5, top0, Wd + 1, bottom - top0], layers, panelY: rib / 2, insideY: bottom - 1 };
}
