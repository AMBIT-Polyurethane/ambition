// The building envelope as taken off (0135), client-safe and shared by the takeoff screen and the bid packet:
// - each level's footprint (from a traced outline, the slab, or the exterior and garage walls joined into a loop),
// - the 2nd floor laid over the 1st floor (Overlay: its perimeter copied and dragged into place), and the parts of the 2nd floor
//   that sit over unconditioned space (a garage, a porch, outdoors),
// - the conditioned volume, and a 3D (isometric) drawing of it for the bid packet.

import polygonClipping from "polygon-clipping";
import { assemblyFor } from "@/lib/takeoff/assemblies";
import { polygonArea, type Pt, type TItem, type TMark, type TSheet } from "@/lib/takeoff/calc";
import type { TakeoffSetup } from "@/lib/takeoff/setup";
import { TEAM_PITCH } from "@/lib/takeoff/guide";

/** The 2nd floor over the 1st floor (takeoffs.overlay). Points are PDF points of each sheet. */
export type FloorOverlay = {
  v: 1;
  upper: string;
  lower: string;
  /** The 2nd floor's outside perimeter, on the upper sheet. */
  outline: Pt[];
  /** The stairwell on the upper sheet (the first version asked for it; new overlays leave it null). */
  stair: Pt[] | null;
  /** Upper-sheet points to lower-sheet points: turned by `rot`, times k, plus d. k evens out two different sheet
   * scales; rot (degrees, clockwise on screen) turns it to match a plan drawn turned (Dec 16 2026). */
  dx: number;
  dy: number;
  k: number;
  rot?: number;
  placed: boolean;
  /** The 1st floor's conditioned outline when it was traced here (else it comes from the slab or the walls). */
  lowerOutline?: Pt[] | null;
  at?: string;
};

export function readOverlay(v: unknown): FloorOverlay | null {
  if (!v || typeof v !== "object") return null;
  const x = v as Record<string, unknown>;
  const pts = (a: unknown): Pt[] | null =>
    Array.isArray(a) && a.length >= 3 && a.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(Number(n))))
      ? (a as unknown[][]).map((p) => [Number(p[0]), Number(p[1])] as Pt)
      : null;
  const outline = pts(x.outline);
  if (typeof x.upper !== "string" || typeof x.lower !== "string" || !outline) return null;
  // Laid over its own sheet (the first version's 1st floor picker could do that): not an overlay, so it's dropped.
  if (x.upper === x.lower) return null;
  const n = (u: unknown, d: number) => (Number.isFinite(Number(u)) ? Number(u) : d);
  return {
    v: 1,
    upper: x.upper,
    lower: x.lower,
    outline,
    stair: pts(x.stair),
    dx: n(x.dx, 0),
    dy: n(x.dy, 0),
    k: n(x.k, 1) || 1,
    rot: normDeg(n(x.rot, 0)),
    placed: x.placed === true,
    lowerOutline: pts(x.lowerOutline),
    at: typeof x.at === "string" ? x.at : undefined,
  };
}

/** An angle in degrees, kept between 0 and 360. */
export const normDeg = (d: number) => {
  const r = Math.round((((d % 360) + 360) % 360) * 100) / 100;
  return r >= 360 ? 0 : r;
};
type Placing = Pick<FloorOverlay, "dx" | "dy" | "k" | "rot">;
const turn = (p: Pt, deg: number): Pt => {
  if (!deg) return p;
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};
export const place = (o: Placing, p: Pt): Pt => {
  const q = turn(p, o.rot ?? 0);
  return [q[0] * o.k + o.dx, q[1] * o.k + o.dy];
};
export const unplace = (o: Placing, p: Pt): Pt => turn([(p[0] - o.dx) / o.k, (p[1] - o.dy) / o.k], -(o.rot ?? 0));
/** Turn the overlay to `deg` about the middle of its outline, so it turns in place instead of swinging away. */
export function turnOverlay(o: FloorOverlay, deg: number): FloorOverlay {
  const n = o.outline.length || 1;
  const mid: Pt = [o.outline.reduce((a, p) => a + p[0], 0) / n, o.outline.reduce((a, p) => a + p[1], 0) / n];
  const at = place(o, mid);
  const rot = normDeg(deg);
  const q = turn(mid, rot);
  return { ...o, rot, dx: Math.round((at[0] - q[0] * o.k) * 100) / 100, dy: Math.round((at[1] - q[1] * o.k) * 100) / 100 };
}

const near = (a: Pt, b: Pt, tol: number) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

/**
 * Joins wall lines into one closed outline (the walls around a floor), when their ends meet within `tol`.
 * The biggest loop wins. Null when the walls don't close.
 */
export function chainLoop(lines: Pt[][], tol: number): Pt[] | null {
  const pool = lines.filter((l) => l.length >= 2).map((l) => l.slice());
  let best: Pt[] | null = null;
  for (let s = 0; s < pool.length; s++) {
    const used = new Set([s]);
    let path = pool[s].slice();
    for (let guard = 0; guard < pool.length + 2; guard++) {
      if (path.length >= 4 && near(path[0], path[path.length - 1], tol)) {
        const loop = path.slice(0, -1);
        if (!best || polygonArea(loop) > polygonArea(best)) best = loop;
        break;
      }
      const end = path[path.length - 1];
      let pick = -1;
      let flip = false;
      let d = Infinity;
      for (let i = 0; i < pool.length; i++) {
        if (used.has(i)) continue;
        const a = Math.hypot(pool[i][0][0] - end[0], pool[i][0][1] - end[1]);
        const b = Math.hypot(pool[i][pool[i].length - 1][0] - end[0], pool[i][pool[i].length - 1][1] - end[1]);
        if (a < d) [d, pick, flip] = [a, i, false];
        if (b < d) [d, pick, flip] = [b, i, true];
      }
      if (pick < 0 || d > tol) {
        // Last gap back to the start: close it if it's small.
        if (path.length >= 3 && near(path[0], end, tol)) continue;
        break;
      }
      used.add(pick);
      const next = flip ? pool[pick].slice().reverse() : pool[pick];
      path = [...path, ...next.slice(1)];
    }
  }
  return best && polygonArea(best) > 0 ? best : null;
}

type Sheets = Map<string, TSheet>;
type Ring = [number, number][];
const ring = (p: Pt[]): Ring => {
  const r = p.map((q) => [q[0], q[1]] as [number, number]);
  if (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) r.push([r[0][0], r[0][1]]);
  return r;
};
const isA = (it: TItem, keys: string[]) => keys.includes(assemblyFor(it) ?? "");

/**
 * A floor's conditioned outline on a sheet (PDF points) and where it came from. `outline` is the biggest piece;
 * `all` is every piece (a slab traced in parts is joined first).
 */
export function footprint(sheetId: string, items: TItem[], marks: TMark[], sheets: Sheets, traced?: Pt[] | null): { outline: Pt[]; all: Pt[][]; from: "traced" | "slab" | "walls" } | null {
  if (traced && traced.length >= 3) return { outline: traced, all: [traced], from: "traced" };
  const on = marks.filter((m) => m.sheet_id === sheetId && !m.cutout);
  const byItem = new Map(items.map((i) => [i.id, i]));
  const slab = on.filter((m) => {
    const it = byItem.get(m.item_id);
    return it && isA(it, ["slab"]) && m.points.length >= 3;
  });
  if (slab.length) {
    let pieces: Pt[][] = slab.map((m) => m.points);
    try {
      const u = polygonClipping.union(...(slab.map((m) => [ring(m.points)]) as [never, ...never[]])) as unknown as Ring[][];
      if (u.length) pieces = u.map((poly) => poly[0].slice(0, -1) as Pt[]);
    } catch {
      // keep them as they are
    }
    const big = pieces.reduce((a, b) => (polygonArea(b) > polygonArea(a) ? b : a));
    return { outline: big, all: pieces, from: "slab" };
  }
  const walls = on.filter((m) => {
    const it = byItem.get(m.item_id);
    return it && it.kind === "linear" && isA(it, ["exterior_walls", "garage_partition_walls"]);
  });
  const ftPt = Number(sheets.get(sheetId)?.ft_per_pt ?? 0);
  const tol = ftPt ? 2.5 / ftPt : 30; // 2.5 ft
  const loop = chainLoop(walls.map((m) => m.points), tol);
  return loop ? { outline: loop, all: [loop], from: "walls" } : null;
}
const ringArea = (r: Ring) => polygonArea(r.slice(0, -1) as Pt[]);

/**
 * The parts of the 2nd floor (placed on the 1st floor) that aren't over the 1st floor's conditioned outline:
 * floors over a garage, a porch or outdoors. Lower-sheet points, biggest first; slivers under 4 sq ft dropped.
 */
export function overhangs(upperPlaced: Pt[], lower: Pt[][], ftPt: number): { points: Pt[]; sqft: number }[] {
  try {
    const diff = polygonClipping.difference([ring(upperPlaced)] as never, ...(lower.map((l) => [ring(l)]) as never[])) as unknown as Ring[][];
    return diff
      .map((poly) => {
        const outer = poly[0];
        const holes = poly.slice(1).reduce((a, h) => a + ringArea(h), 0);
        return { points: outer.slice(0, -1) as Pt[], sqft: (ringArea(outer) - holes) * ftPt * ftPt };
      })
      .filter((r) => r.sqft >= 4)
      .sort((a, b) => b.sqft - a.sqft);
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ volume and the 3D drawing
export type Level = { name: string; outline: Pt[]; z0: number; height: number; sqft: number };
export type EnvelopeModel = {
  levels: Level[];
  /** Encapsulated attic: the roof over the top level (estimated from its outline and the pitch). */
  attic: { pitch: number; height: number; cuft: number } | null;
  cuft: number;
  sqft: number;
  notes: string[];
};

/** The most-used wall height (ft) of the exterior walls traced on a sheet. */
function wallHeight(sheetId: string, items: TItem[], marks: TMark[]): number | null {
  const hs = new Map<number, number>();
  for (const m of marks) {
    if (m.sheet_id !== sheetId || m.ref) continue;
    const it = items.find((i) => i.id === m.item_id);
    if (!it || it.kind !== "linear" || !isA(it, ["exterior_walls"]) || !it.height_ft) continue;
    hs.set(Number(it.height_ft), (hs.get(Number(it.height_ft)) ?? 0) + 1);
  }
  return [...hs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** The floor plan sheet with the most exterior wall traced (the 1st floor when there's no overlay). */
export function mainFloorSheet(items: TItem[], marks: TMark[]): string | null {
  const len = new Map<string, number>();
  for (const m of marks) {
    if (m.ref || m.points.length < 2) continue;
    const it = items.find((i) => i.id === m.item_id);
    if (!it || !isA(it, ["exterior_walls", "slab"])) continue;
    len.set(m.sheet_id, (len.get(m.sheet_id) ?? 0) + m.points.length);
  }
  return [...len.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Everything in feet, the 1st floor's outline as the base. */
export function envelopeModel(o: { items: TItem[]; marks: TMark[]; sheets: TSheet[]; overlay: FloorOverlay | null; setup: TakeoffSetup | null; pitch?: number | null }): EnvelopeModel | null {
  const sheets = new Map(o.sheets.map((s) => [s.id, s]));
  const notes: string[] = [];
  const lowerId = o.overlay?.lower ?? mainFloorSheet(o.items, o.marks);
  if (!lowerId) return null;
  const lowerFt = Number(sheets.get(lowerId)?.ft_per_pt ?? 0);
  if (!lowerFt) return null;
  const fp = footprint(lowerId, o.items, o.marks, sheets, o.overlay?.lowerOutline);
  if (!fp) return null;
  const toFt = (p: Pt): Pt => [p[0] * lowerFt, p[1] * lowerFt];
  // With the 2nd floor laid over it, the 1st floor piece under it (the slab can be traced in parts).
  let base = fp.outline;
  if (o.overlay?.placed && fp.all.length > 1) {
    const up = o.overlay.outline.map((p) => place(o.overlay!, p));
    const over = (q: Pt[]) => {
      try {
        return (polygonClipping.intersection([ring(q)] as never, [ring(up)] as never) as unknown as Ring[][]).reduce((a, poly) => a + ringArea(poly[0]), 0);
      } catch {
        return 0;
      }
    };
    base = fp.all.reduce((a, b) => (over(b) > over(a) ? b : a));
  }
  const levels: Level[] = [];
  const h1 = wallHeight(lowerId, o.items, o.marks) ?? 9;
  const a1 = polygonArea(base) * lowerFt * lowerFt;
  levels.push({ name: "1st floor", outline: base.map(toFt), z0: 0, height: h1, sqft: a1 });
  if (fp.from === "walls") notes.push("1st floor outline joined from the exterior and garage walls.");
  if (o.overlay?.placed) {
    const up = o.overlay.outline.map((p) => toFt(place(o.overlay!, p)));
    const h2 = wallHeight(o.overlay.upper, o.items, o.marks) ?? h1;
    const upFt = Number(sheets.get(o.overlay.upper)?.ft_per_pt ?? lowerFt);
    // The floor system between the levels (about a foot) is in the 2nd floor's start height.
    levels.push({ name: "2nd floor", outline: up, z0: h1 + 1, height: h2, sqft: polygonArea(o.overlay.outline) * upFt * upFt });
  } else notes.push("Single level shown: use Overlay to add the 2nd floor.");
  const top = levels[levels.length - 1];
  let attic: EnvelopeModel["attic"] = null;
  if (o.setup?.attic === "roof_deck") {
    const pitch = o.pitch || TEAM_PITCH;
    const xs = top.outline.map((p) => p[0]);
    const ys = top.outline.map((p) => p[1]);
    const L = Math.max(...xs) - Math.min(...xs);
    const W = Math.max(...ys) - Math.min(...ys);
    const [long, short] = L >= W ? [L, W] : [W, L];
    const h = (short / 2) * (pitch / 12);
    // A hip roof over the outline's box, scaled to the outline's real area.
    const box = long * short || 1;
    const cuft = ((h * short * (3 * long - short)) / 6) * (top.sqft / box);
    attic = { pitch, height: h, cuft };
    notes.push(`Sealed attic estimated as a hip roof at ${pitch}/12 over the top floor.`);
  }
  const cuft = levels.reduce((a, l) => a + l.sqft * l.height, 0) + (attic?.cuft ?? 0);
  return { levels, attic, cuft, sqft: levels.reduce((a, l) => a + l.sqft, 0), notes };
}

// ------------------------------------------------------------------ isometric drawing
export type IsoFace = { pts: [number, number][]; fill: string; opacity: number; stroke: string; depth: number; kind: "wall" | "floor" | "roof" | "top" };

/** The model as faces in an isometric view (painter's order), and the drawing's size. */
export function isoFaces(m: EnvelopeModel, colors: { wall: string; roof: string; floor: string }): { faces: IsoFace[]; box: [number, number, number, number] } {
  const c = Math.cos(Math.PI / 6);
  const s = Math.sin(Math.PI / 6);
  // Plan y points down the sheet: flip it so the drawing reads like a model on the table.
  const P = (x: number, y: number, z: number): [number, number] => [(x - y) * c, (x + y) * s - z];
  const faces: IsoFace[] = [];
  for (const l of m.levels) {
    const pts = l.outline;
    const n = pts.length;
    // floor slab of the level
    faces.push({ pts: pts.map((p) => P(p[0], p[1], l.z0)), fill: colors.floor, opacity: 0.18, stroke: colors.floor, depth: -1e6 + l.z0, kind: "floor" });
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const z0 = l.z0;
      const z1 = l.z0 + l.height;
      faces.push({
        pts: [P(a[0], a[1], z0), P(b[0], b[1], z0), P(b[0], b[1], z1), P(a[0], a[1], z1)],
        fill: colors.wall,
        opacity: 0.32,
        stroke: colors.wall,
        depth: (a[0] + b[0]) / 2 + (a[1] + b[1]) / 2 + z0 * 0.001,
        kind: "wall",
      });
    }
    // ceiling of the level (top outline), drawn last for this level
    faces.push({ pts: pts.map((p) => P(p[0], p[1], l.z0 + l.height)), fill: colors.wall, opacity: 0.1, stroke: colors.wall, depth: 1e6 + l.z0, kind: "top" });
  }
  if (m.attic) {
    const top = m.levels[m.levels.length - 1];
    const z = top.z0 + top.height;
    const xs = top.outline.map((p) => p[0]);
    const ys = top.outline.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const alongX = x1 - x0 >= y1 - y0;
    const half = (alongX ? y1 - y0 : x1 - x0) / 2;
    const r0: [number, number] = alongX ? [Math.min(x0 + half, (x0 + x1) / 2), (y0 + y1) / 2] : [(x0 + x1) / 2, Math.min(y0 + half, (y0 + y1) / 2)];
    const r1: [number, number] = alongX ? [Math.max(x1 - half, (x0 + x1) / 2), (y0 + y1) / 2] : [(x0 + x1) / 2, Math.max(y1 - half, (y0 + y1) / 2)];
    const zr = z + m.attic.height;
    // Each edge of the top outline rises to the nearest point on the ridge (a hip roof over the outline).
    const toRidge = (p: Pt): [number, number] => {
      const dx = r1[0] - r0[0];
      const dy = r1[1] - r0[1];
      const L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - r0[0]) * dx + (p[1] - r0[1]) * dy) / L2));
      return [r0[0] + t * dx, r0[1] + t * dy];
    };
    const n = top.outline.length;
    for (let i = 0; i < n; i++) {
      const a = top.outline[i];
      const b = top.outline[(i + 1) % n];
      const ra = toRidge(a);
      const rb = toRidge(b);
      const quad: [number, number][] = [P(a[0], a[1], z), P(b[0], b[1], z), P(rb[0], rb[1], zr), P(ra[0], ra[1], zr)];
      faces.push({ pts: quad, fill: colors.roof, opacity: 0.4, stroke: colors.roof, depth: 2e6 + (a[0] + b[0] + a[1] + b[1]) / 2, kind: "roof" });
    }
  }
  faces.sort((a, b) => a.depth - b.depth);
  const all = faces.flatMap((f) => f.pts);
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  return { faces, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] };
}
