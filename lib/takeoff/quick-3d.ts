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
export type Label = { x: number; y: number; text: string; size: number; anchor: "start" | "middle" | "end"; bold?: boolean; rot?: number };
/** Where a face is on screen: screen = o + u·U + (v - v0)·V (an arch is cut into strips, each with its own v0). */
export type PickFace = { face: FaceKey; poly: P2[]; o: P2; U: P2; V: P2; v0: number };
export type Scene = { prims: Prim[]; labels: Label[]; box: [number, number, number, number]; pick: PickFace[] };

export const VIEWS = ["Front left", "Back left", "Back right", "Front right"];
/** 40.5 -> 40'-6" (how a drawing writes it). */
export const ftIn = (x: number) => { const t = Math.round(x * 12); const f = Math.floor(t / 12), i = t - f * 12; return `${f}'-${i}"`; };

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Darker (f < 1) or lighter (f > 1) of a #rrggbb color. */
export function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (c: number) => Math.round(f <= 1 ? c * f : c + (255 - c) * (f - 1));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((1 << 24) | (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b)).toString(16).slice(1)}`;
}

const OPEN_FILL: Record<QuickOpening["kind"], string> = { overhead: "#e7ebef", walk: "#6b7785", window: "#cfdfeb", skylight: "#cfdfeb", other: "#a3adb8" };
const INK = "#2f3a46";
const DIM = "#4b5563";

type Face3 = { key: FaceKey | "ceiling"; pts: V3[]; n: V3; fill: string; zone: number; ribs?: V3[][]; op?: number; inner?: boolean };

/**
 * The building as polygons. The camera: az = degrees around the building (45 = from the front left corner, 135 back
 * left, 225 back right, 315 front right), el = degrees above the ground (8 to 70). fit "orbit" keeps the same scale
 * whatever the angle (for turning it by hand); "tight" fits the drawing (a printed page).
 */
export function buildingScene(q: QuickBid, opts: { az?: number; el?: number; view?: number; xray?: boolean; selected?: string | null; labels?: boolean; fit?: "tight" | "orbit" }): Scene {
  const W = Math.max(q.width, 1), L = Math.max(q.length, 1);
  const cx = W / 2, cy = L / 2;
  const azDeg = opts.az ?? 45 + 90 * (opts.view ?? 0);
  const az = (azDeg * Math.PI) / 180;
  const el = (Math.min(70, Math.max(8, opts.el ?? 26)) * Math.PI) / 180;
  const d: V3 = [Math.cos(el) * Math.sin(az), Math.cos(el) * Math.cos(az), -Math.sin(el)];
  const right: V3 = [Math.cos(az), -Math.sin(az), 0];
  const up: V3 = [Math.sin(el) * Math.sin(az), Math.sin(el) * Math.cos(az), Math.cos(el)];
  const P = (p: V3): P2 => { const c: V3 = [p[0] - cx, p[1] - cy, p[2]]; return [dot(c, right), -dot(c, up)]; };
  const depth = (p: V3) => dot([p[0] - cx, p[1] - cy, p[2]], d);
  // Light from over the viewer's left shoulder: the same look from every corner.
  const light = norm([-right[0] * 0.55 - d[0] * 0.5 + up[0] * 0.7, -right[1] * 0.55 - d[1] * 0.5 + up[1] * 0.7, -right[2] * 0.55 - d[2] * 0.5 + up[2] * 0.7]);
  // Soft, even shading: a technical illustration, not a cartoon.
  const lit = (fill: string, n: V3) => shade(fill, 0.8 + 0.26 * Math.max(0, dot(n, light)));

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

  // The ground: a faint grid (10 ft squares, 5 ft on a small building) around the building, like a CAD model.
  const prims: Prim[] = [];
  const g = Math.max(W, L) > 80 ? 10 : 5;
  const m = Math.ceil((Math.max(W, L) * 0.22) / g) * g;
  const gw = Math.max(W, L) / 900;
  for (let x = -m; x <= W + m + 0.01; x += g) prims.push({ t: "line", pts: [P([x, -m, 0]), P([x, L + m, 0])], stroke: "#cfd6de", sw: gw, op: x % (g * 2) === 0 ? 0.9 : 0.55 });
  for (let y = -m; y <= L + m + 0.01; y += g) prims.push({ t: "line", pts: [P([-m, y, 0]), P([W + m, y, 0])], stroke: "#cfd6de", sw: gw, op: y % (g * 2) === 0 ? 0.9 : 0.55 });
  const gridCount = prims.length;

  // Painter's order: farthest first. Without x-ray, only the faces turned toward the viewer (it's a closed shape).
  const shown = faces
    .map((f) => ({ f, front: dot(f.n, d) < 0 || f.inner, dep: f.pts.reduce((t, p) => t + depth(p), 0) / f.pts.length }))
    .filter((x) => opts.xray || x.front)
    .sort((x, y) => y.dep - x.dep);
  const sw = Math.max(W, L) / 620;
  for (const { f, front } of shown) {
    const fill = lit(f.fill, f.n.map((c) => (front ? c : -c)) as V3);
    const op = opts.xray ? (f.key === "divider" ? 0.9 : front ? 0.5 : 0.38) : f.op ?? 1;
    prims.push({ t: "poly", pts: f.pts.map(P), fill, stroke: INK, sw, op });
    if (!opts.xray && f.ribs) for (const r of f.ribs) prims.push({ t: "line", pts: r.map(P), stroke: shade(f.fill, 0.5), sw: sw * 0.55, op: 0.35 });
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

  // Dimensions, drawn the way a drawing does: extension lines, a dimension line with ticks, the size written along it.
  const labels: Label[] = [];
  if (opts.labels !== false) {
    const big = Math.max(W, L);
    const fs = big / 42;
    const off = big * 0.07;
    const tick = big * 0.012;
    const mid2 = P([W / 2, L / 2, ridge / 2]);
    const dimLine = (a: V3, b: V3, out: V3, text: string) => {
      const a2: V3 = [a[0] + out[0] * off, a[1] + out[1] * off, a[2] + out[2] * off];
      const b2: V3 = [b[0] + out[0] * off, b[1] + out[1] * off, b[2] + out[2] * off];
      const ext = (p: V3): P2[] => [P([p[0] + out[0] * off * 0.15, p[1] + out[1] * off * 0.15, p[2] + out[2] * off * 0.15]), P([p[0] + out[0] * off * 1.15, p[1] + out[1] * off * 1.15, p[2] + out[2] * off * 1.15])];
      prims.push({ t: "line", pts: ext(a), stroke: DIM, sw: sw * 0.8 }, { t: "line", pts: ext(b), stroke: DIM, sw: sw * 0.8 });
      const A = P(a2), B = P(b2);
      prims.push({ t: "line", pts: [A, B], stroke: DIM, sw: sw * 0.9 });
      for (const [x, y] of [A, B]) prims.push({ t: "line", pts: [[x - tick, y + tick], [x + tick, y - tick]], stroke: DIM, sw: sw * 1.4 });
      let rot = (Math.atan2(B[1] - A[1], B[0] - A[0]) * 180) / Math.PI;
      if (rot > 90) rot -= 180;
      if (rot < -90) rot += 180;
      const r = (rot * Math.PI) / 180;
      // The size goes on the side away from the building, so it never sits on a wall.
      const nx = Math.sin(r), ny = -Math.cos(r), cx = (A[0] + B[0]) / 2, cy = (A[1] + B[1]) / 2;
      const k = nx * (cx - mid2[0]) + ny * (cy - mid2[1]) >= 0 ? fs * 0.7 : -fs * 1.45;
      labels.push({ x: cx + nx * k, y: cy + ny * k, text, size: fs, anchor: "middle", rot });
    };
    const frontSeen = dot([0, -1, 0], d) < 0, leftSeen = dot([-1, 0, 0], d) < 0;
    const yE = frontSeen ? 0 : L, xS = leftSeen ? 0 : W;
    dimLine([0, yE, 0], [W, yE, 0], [0, frontSeen ? -1 : 1, 0], ftIn(q.width));
    dimLine([xS, 0, 0], [xS, L, 0], [leftSeen ? -1 : 1, 0, 0], ftIn(q.length));
    // Height at the near corner: the eave (or the straight sidewall), and the peak over the end wall.
    // The height goes on the corner at the edge of the drawing (the outline), where it's clear of the walls.
    if (eave > 0) {
      const cs: [number, number][] = [[0, 0], [W, 0], [0, L], [W, L]];
      const [ex, ey] = cs.reduce((b, c) => (P([c[0], c[1], 0])[0] < P([b[0], b[1], 0])[0] ? c : b));
      dimLine([ex, ey, 0], [ex, ey, eave], [ex ? 0.7 : -0.7, ey ? 0.7 : -0.7, 0], `${ftIn(eave)} ${q.shape === "gable" ? "EAVE" : "WALL"}`);
    }
    const [px, py] = P([W / 2, yE, ridge]);
    labels.push({ x: px, y: py - fs * 0.9, text: `${ftIn(ridge)} PEAK`, size: fs * 0.9, anchor: "middle" });
    if (split) {
      for (const [y0, y1, zi] of zoneSpans) {
        const [x, y] = P([W / 2, (y0 + y1) / 2, ridge + big / 22]);
        labels.push({ x, y, text: zone(zi).name.toUpperCase(), size: fs * 1.15, anchor: "middle", bold: true });
      }
    }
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

  // The drawing's box. Turning by hand: the same size from every angle (a sphere around the building), so it turns
  // in place instead of growing and shrinking. Printed: around the building and its dimensions (the grid runs off).
  if (opts.fit === "orbit") {
    const H = Math.max(ridge, 1);
    const R = 0.5 * Math.sqrt(W * W + L * L + H * H) * 1.17;
    const [ox, oy] = P([W / 2, L / 2, H / 2]);
    return { prims, labels, box: [ox - R * 1.15, oy - R, R * 2.3, R * 2], pick };
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  prims.forEach((p, i) => { if (i >= gridCount) for (const [x, y] of p.pts) take(x, y); });
  for (const l of labels) { take(l.x - l.size * l.text.length * 0.32, l.y - l.size); take(l.x + l.size * l.text.length * 0.32, l.y + l.size * 0.4); }
  const pad = Math.max(x1 - x0, y1 - y0) * 0.05;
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
  out.push({ t: "poly", pts: outline, fill: OPEN_FILL[o.kind], stroke: selected ? "#e33527" : INK, sw: selected ? sw * 3.2 : sw, op: o.kind === "skylight" ? 0.92 : 1, opening: o.id });
  if (o.kind === "overhead") for (let v = 2; v < o.h - 0.5; v += 2) out.push({ t: "line", pts: [at(o.u, o.v + v), at(o.u + o.w, o.v + v)], stroke: "#9aa5b1", sw: sw * 0.6 });
  if (o.kind === "window" || o.kind === "skylight") {
    out.push({ t: "line", pts: [at(o.u + o.w / 2, o.v), at(o.u + o.w / 2, o.v + o.h)], stroke: "#5c6b7a", sw: sw * 0.6 });
    if (o.kind === "window") out.push({ t: "line", pts: [at(o.u, o.v + o.h / 2), at(o.u + o.w, o.v + o.h / 2)], stroke: "#5c6b7a", sw: sw * 0.6 });
  }
  return out;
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
/** Section fills, drafted: closed cell a muted ochre with 45° hatch, open cell a pale sand with a stipple. */
export const FOAM_FILL: Record<string, string> = { closed_cell: "#dcc690", open_cell: "#efe7d2" };
const FOAM_HATCH: Record<string, string> = { closed_cell: "#9c8550", open_cell: "#b3a37c" };
export type Cutout = { prims: Prim[]; box: [number, number, number, number]; layers: { y: number; text: string; dim: string; color: string }[]; panelY: number; insideY: number; dimX: number };

/**
 * A wall or roof section through the panel with the foam on it, in inches (24" wide): the outside at the top, the
 * foam sprayed on the inside face of the panel (the first layer fills the ribs), each layer drawn to its depth with
 * its thickness dimensioned at the right.
 */
export function cutout(p: QuickPart, panel: string): Cutout {
  const Wd = 24;
  const prims: Prim[] = [];
  // The panel's profile: x along the slice, y down from the outside face of the high ribs.
  const prof: P2[] = [];
  const rib = panel === "flat" ? 0 : panel === "deep72" ? 2.5 : panel === "quonset" ? 2.6 : panel === "corr78" ? 0.875 : panel === "corr12" ? 0.5 : panel === "seam" ? 1.6 : panel === "u" || panel === "ag" ? 0.9 : 1.25;
  const wave = panel === "corr78" || panel === "corr12" || panel === "quonset";
  if (panel === "flat") prof.push([0, 0], [Wd, 0]);
  else if (wave) for (let x = 0; x <= Wd; x += 0.25) prof.push([x, (rib / 2) * (1 - Math.cos((x / (panel === "quonset" ? 6 : 2.67)) * Math.PI * 2))]);
  else {
    const per = panel === "seam" ? 16 : panel === "deep72" ? 7.2 : 12, top = panel === "seam" ? 0.6 : per * 0.18, sl = panel === "seam" ? 0.4 : per * 0.12;
    for (let x0 = -per; x0 < Wd + per; x0 += per) prof.push([x0, rib], [x0 + (per - top) / 2 - sl, rib], [x0 + (per - top) / 2, 0], [x0 + (per + top) / 2, 0], [x0 + (per + top) / 2 + sl, rib]);
  }
  const profile = prof.map(([x, y]) => [Math.min(Wd, Math.max(0, x)), y] as P2);
  const t = panel === "flat" ? 0.6 : 0.1;
  let y = rib + t;
  const layers: Cutout["layers"] = [];
  const top0 = -2.2;
  const hair = 0.07;
  if (p.on) {
    p.layers.forEach((l, i) => {
      const y1 = y + l.inches;
      const upper: P2[] = i === 0 ? profile.map(([x, yy]) => [x, yy + t] as P2) : [[0, y], [Wd, y]];
      prims.push({ t: "poly", pts: [...upper, [Wd, y1], [0, y1]], fill: FOAM_FILL[l.foam], stroke: "#5b5340", sw: hair });
      // Drafting hatch, inside the flat part of the layer.
      const ya = i === 0 ? rib + t : y, yb = y1;
      if (l.foam === "closed_cell") {
        for (let c = -(yb - ya); c < Wd; c += 0.55) {
          const x0 = Math.max(0, c), x1 = Math.min(Wd, c + (yb - ya));
          if (x1 > x0) prims.push({ t: "line", pts: [[x0, yb - (x0 - c)], [x1, yb - (x1 - c)]], stroke: FOAM_HATCH[l.foam], sw: 0.045, op: 0.8 });
        }
      } else {
        for (let k = 0; k < Math.min(260, l.inches * 40); k++) {
          const sx = ((k * 7.31) % Wd), sy = ya + 0.15 + (((k * 0.618) % 1) * Math.max(0.1, yb - ya - 0.3));
          prims.push({ t: "line", pts: [[sx, sy], [sx + 0.08, sy]], stroke: FOAM_HATCH[l.foam], sw: 0.09 });
        }
      }
      const pass = p.layers.length > 1 ? (i === 0 ? " (1ST LAYER)" : " (2ND LAYER)") : "";
      layers.push({ y: (y + y1) / 2, text: `${l.foam === "open_cell" ? "OPEN-CELL" : "CLOSED-CELL"} SPF${pass}`, dim: `${l.inches}"`, color: FOAM_FILL[l.foam] });
      // Its thickness, dimensioned at the right.
      const dx = Wd + 1;
      prims.push({ t: "line", pts: [[Wd + 0.2, y], [dx + 0.6, y]], stroke: "#4b5563", sw: 0.05 }, { t: "line", pts: [[Wd + 0.2, y1], [dx + 0.6, y1]], stroke: "#4b5563", sw: 0.05 });
      prims.push({ t: "line", pts: [[dx, y], [dx, y1]], stroke: "#4b5563", sw: 0.06 });
      for (const yy of [y, y1]) prims.push({ t: "line", pts: [[dx - 0.25, yy + 0.25], [dx + 0.25, yy - 0.25]], stroke: "#4b5563", sw: 0.09 });
      y = y1;
    });
  }
  // The metal panel, outside the foam.
  prims.push({ t: "poly", pts: [...profile, ...[...profile].reverse().map(([x, yy]) => [x, yy + t] as P2)], fill: "#c3cbd3", stroke: INK, sw: hair * 1.2 });
  const bottom = y + 2.2;
  return { prims, box: [-0.4, top0, Wd + 0.8, bottom - top0], layers, panelY: rib / 2, insideY: bottom - 0.8, dimX: Wd + 1.6 };
}
