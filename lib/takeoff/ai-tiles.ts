// Reading a big sheet in zoomed-in parts (as in the separate takeoff app): the sheet is cut into 4 overlapping
// quarters, each read at higher resolution, then put back together here. Each part keeps only what lies in its
// own quarter (its "core"), so nothing in the overlap is counted twice; walls cut at a seam are joined again and
// areas cut at a seam are merged back into one shape. Client-safe.

import polygonClipping from "polygon-clipping";
import { assemblyOf } from "@/lib/takeoff/assemblies";
import type { ReadComponent, ReadFact, ReadShape, SheetRead, XY } from "@/lib/takeoff/ai-read";

/** Sheets with a long side over this (PDF points, 72 per inch: 15 in) are read in parts. */
export const TILE_OVER_PT = 1080;

type Box = [number, number, number, number]; // x0, y0, x1, y1
export type TileRect = { i: number; label: string; core: Box; box: Box };

/** The 4 quarters of a W x H sheet (PDF points): each core, and the picture around it with some overlap. */
export function tileLayout(W: number, H: number, overlap = 0.06): TileRect[] {
  const mx = W * overlap;
  const my = H * overlap;
  const cx = W / 2;
  const cy = H / 2;
  const cores: [string, Box][] = [
    ["top left", [0, 0, cx, cy]],
    ["top right", [cx, 0, W, cy]],
    ["bottom left", [0, cy, cx, H]],
    ["bottom right", [cx, cy, W, H]],
  ];
  return cores.map(([label, c], i) => ({
    i,
    label,
    core: c,
    box: [Math.max(0, c[0] - mx), Math.max(0, c[1] - my), Math.min(W, c[2] + mx), Math.min(H, c[3] + my)] as Box,
  }));
}

// ------------------------------------------------------------------ clipping to a rectangle
const inside = (p: XY, b: Box) => p[0] >= b[0] - 1e-6 && p[0] <= b[2] + 1e-6 && p[1] >= b[1] - 1e-6 && p[1] <= b[3] + 1e-6;

/** Sutherland-Hodgman: a polygon cut to a rectangle (works for any polygon against a rectangle). */
function clipPolygon(pts: XY[], b: Box): XY[] {
  let out = pts;
  const edges: [(p: XY) => boolean, (a: XY, c: XY) => XY][] = [
    [(p) => p[0] >= b[0], (a, c) => [b[0], a[1] + ((c[1] - a[1]) * (b[0] - a[0])) / (c[0] - a[0])]],
    [(p) => p[0] <= b[2], (a, c) => [b[2], a[1] + ((c[1] - a[1]) * (b[2] - a[0])) / (c[0] - a[0])]],
    [(p) => p[1] >= b[1], (a, c) => [a[0] + ((c[0] - a[0]) * (b[1] - a[1])) / (c[1] - a[1]), b[1]]],
    [(p) => p[1] <= b[3], (a, c) => [a[0] + ((c[0] - a[0]) * (b[3] - a[1])) / (c[1] - a[1]), b[3]]],
  ];
  for (const [isIn, cut] of edges) {
    const src = out;
    out = [];
    if (!src.length) break;
    for (let k = 0; k < src.length; k++) {
      const cur = src[k];
      const prev = src[(k + src.length - 1) % src.length];
      const ci = isIn(cur);
      const pi = isIn(prev);
      if (ci) {
        if (!pi) out.push(cut(prev, cur));
        out.push(cur);
      } else if (pi) out.push(cut(prev, cur));
    }
  }
  return out;
}

/** Liang-Barsky per segment: a polyline cut to a rectangle, as the runs that stay inside. */
function clipPolyline(pts: XY[], b: Box): XY[][] {
  const runs: XY[][] = [];
  let run: XY[] = [];
  const close = () => {
    if (run.length >= 2) runs.push(run);
    run = [];
  };
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1];
    const [x1, y1] = pts[k];
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0;
    let t1 = 1;
    let ok = true;
    for (const [p, q] of [[-dx, x0 - b[0]], [dx, b[2] - x0], [-dy, y0 - b[1]], [dy, b[3] - y0]] as [number, number][]) {
      if (p === 0) {
        if (q < 0) ok = false;
        continue;
      }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (!ok || t0 > t1) {
      close();
      continue;
    }
    const a: XY = [x0 + t0 * dx, y0 + t0 * dy];
    const c: XY = [x0 + t1 * dx, y0 + t1 * dy];
    const last = run[run.length - 1];
    if (!last || Math.hypot(last[0] - a[0], last[1] - a[1]) > 0.01) {
      close();
      run.push(a);
    }
    run.push(c);
    if (t1 < 1) close();
  }
  close();
  return runs;
}

const len = (p: XY[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
const area = (p: XY[]) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
};
const r1 = (n: number) => Math.round(n * 10) / 10;
const same = (a: number | null, b: number | null) => Math.abs((a ?? 0) - (b ?? 0)) < 0.01;

/** Drop repeated corners and corners on a straight run (clipping leaves some). */
function tidy(p: XY[], closed: boolean): XY[] {
  const q: XY[] = [];
  for (const x of p.map((v) => [r1(v[0]), r1(v[1])] as XY)) {
    const l = q[q.length - 1];
    if (!l || Math.hypot(l[0] - x[0], l[1] - x[1]) > 0.05) q.push(x);
  }
  if (closed && q.length > 2 && Math.hypot(q[0][0] - q[q.length - 1][0], q[0][1] - q[q.length - 1][1]) < 0.05) q.pop();
  const out: XY[] = [];
  for (let i = 0; i < q.length; i++) {
    if (closed || (i > 0 && i < q.length - 1)) {
      const a = q[(i + q.length - 1) % q.length];
      const b = q[(i + 1) % q.length];
      const cross = (q[i][0] - a[0]) * (b[1] - a[1]) - (q[i][1] - a[1]) * (b[0] - a[0]);
      if (Math.abs(cross) < 0.5 && (closed ? q.length > 3 : true)) continue;
    }
    out.push(q[i]);
  }
  return out;
}

export type TilePart = { rect: TileRect; read: SheetRead };

/**
 * Puts the parts back together. `scale`: pixels per PDF point of every part's picture (all parts use the same);
 * W, H: the whole sheet in those pixels. Returns one reading in pixels of that whole sheet.
 */
export function mergeTiles(parts: TilePart[], scale: number, W: number, H: number): SheetRead {
  const seamX = W / 2;
  const seamY = H / 2;
  const tol = Math.max(W, H) * 0.005;
  const onSeam = (p: XY) => Math.abs(p[0] - seamX) < 0.75 || Math.abs(p[1] - seamY) < 0.75;
  const lines: (ReadShape & { seam: boolean })[] = [];
  const polys: (ReadShape & { seam: boolean })[] = [];
  const comps: ReadComponent[] = [];
  const loose: ReadComponent[] = [];
  let dim: SheetRead["dimension_check"] = null;
  const facts: ReadFact[] = [];
  const notes: string[] = [];
  const votes = { kind: new Map<string, number>(), level: new Map<string, number>(), side: new Map<string, number>(), num: new Map<string, number>(), scale: new Map<string, number>() };
  const vote = (m: Map<string, number>, k: string, w = 1) => k && m.set(k, (m.get(k) ?? 0) + w);
  const top = <T extends string>(m: Map<string, number>, d: T): T => ([...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] as T) ?? d;
  let fpi: number | null = null;
  const summaries: string[] = [];

  for (const { rect, read } of parts) {
    const ox = rect.box[0] * scale;
    const oy = rect.box[1] * scale;
    const core: Box = [rect.core[0] * scale, rect.core[1] * scale, rect.core[2] * scale, rect.core[3] * scale];
    const toW = (p: XY): XY => [p[0] + ox, p[1] + oy];
    const weight = 1 + read.assemblies.length;
    if (read.sheet_kind !== "other") vote(votes.kind, read.sheet_kind, weight);
    vote(votes.level, read.level.trim().toLowerCase(), weight);
    if (read.elevation_side !== "none") vote(votes.side, read.elevation_side, weight);
    vote(votes.num, read.sheet_number.trim());
    if (read.scale.text) {
      vote(votes.scale, read.scale.text);
      fpi ??= read.scale.feet_per_inch;
    }
    if (read.analysis) summaries.push(read.analysis);
    for (const s of read.assemblies) {
      const def = assemblyOf(s.assembly);
      if (!def) continue;
      const pts = s.points.map(toW);
      if (def.measure === "line") {
        for (const run of clipPolyline(pts, core)) {
          const p = tidy(run, false);
          if (p.length >= 2 && len(p) >= tol * 0.6) lines.push({ ...s, points: p, seam: onSeam(p[0]) || onSeam(p[p.length - 1]) });
        }
      } else {
        const p = tidy(clipPolygon(pts, core), true);
        if (p.length >= 3 && area(p) >= tol * tol * 0.5) polys.push({ ...s, points: p, seam: p.some(onSeam) });
      }
    }
    for (const c of read.components) {
      if (c.x <= 0 && c.y <= 0) loose.push(c);
      else {
        const p = toW([c.x, c.y]);
        if (inside(p, core)) comps.push({ ...c, x: r1(p[0]), y: r1(p[1]) });
      }
    }
    if (read.dimension_check) {
      const a = toW([read.dimension_check.x1, read.dimension_check.y1]);
      const b = toW([read.dimension_check.x2, read.dimension_check.y2]);
      const d = { ...read.dimension_check, x1: r1(a[0]), y1: r1(a[1]), x2: r1(b[0]), y2: r1(b[1]) };
      if (!dim || Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > Math.hypot(dim.x2 - dim.x1, dim.y2 - dim.y1)) dim = d;
    }
    for (const f of read.facts) if (!facts.some((g) => g.topic === f.topic && g.value.toLowerCase() === f.value.toLowerCase())) facts.push(f);
    for (const n of read.notes) if (!notes.some((m) => m.toLowerCase() === n.toLowerCase())) notes.push(n);
  }

  // Walls cut at a seam: join the runs whose ends meet there (same assembly and height).
  let joined = true;
  while (joined) {
    joined = false;
    for (let i = 0; i < lines.length && !joined; i++) {
      for (let j = i + 1; j < lines.length && !joined; j++) {
        const a = lines[i];
        const b = lines[j];
        if (!a.seam || !b.seam || a.assembly !== b.assembly || !same(a.height_ft, b.height_ft)) continue;
        const ends: [XY, XY, () => XY[]][] = [
          [a.points[a.points.length - 1], b.points[0], () => [...a.points, ...b.points.slice(1)]],
          [b.points[b.points.length - 1], a.points[0], () => [...b.points, ...a.points.slice(1)]],
          [a.points[a.points.length - 1], b.points[b.points.length - 1], () => [...a.points, ...[...b.points].reverse().slice(1)]],
          [a.points[0], b.points[0], () => [...[...a.points].reverse(), ...b.points.slice(1)]],
        ];
        for (const [p, q, make] of ends) {
          if (onSeam(p) && onSeam(q) && Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol) {
            const pts = tidy(make(), false);
            lines[i] = { ...a, points: pts, instance: a.instance || b.instance, note: [a.note, b.note].filter(Boolean).join(" ").slice(0, 240), seam: onSeam(pts[0]) || onSeam(pts[pts.length - 1]) };
            lines.splice(j, 1);
            joined = true;
            break;
          }
        }
      }
    }
  }

  // Areas cut at a seam: merge the pieces of the same assembly (and pitch) back into one shape.
  const outPolys: ReadShape[] = [];
  const groups = new Map<string, (ReadShape & { seam: boolean })[]>();
  for (const p of polys) {
    if (!p.seam) {
      outPolys.push(p);
      continue;
    }
    const k = `${p.assembly}|${p.pitch ?? ""}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  for (const list of groups.values()) {
    if (list.length === 1) {
      outPolys.push(list[0]);
      continue;
    }
    try {
      const geoms = list.map((p) => [[...p.points, p.points[0]].map((q) => [q[0], q[1]] as [number, number])]);
      const u = polygonClipping.union(geoms[0] as never, ...(geoms.slice(1) as never[]));
      const biggest = [...list].sort((a, b) => area(b.points) - area(a.points))[0];
      for (const poly of u) {
        if (poly.length > 1) throw new Error("hole"); // pieces around a hole: keep them as they were
        const ring = tidy(poly[0].map((q) => [q[0], q[1]] as XY), true);
        if (ring.length < 3) continue;
        const from = list.filter((p) => p.points.some((q) => ring.some((r) => Math.hypot(r[0] - q[0], r[1] - q[1]) < 1)));
        const main = from.sort((a, b) => area(b.points) - area(a.points))[0] ?? biggest;
        outPolys.push({ ...main, points: ring, note: [...new Set(from.map((p) => p.note).filter(Boolean))].join(" ").slice(0, 240) });
      }
    } catch {
      outPolys.push(...list);
    }
  }

  // Windows and doors from a schedule (not placed on the drawing): once each.
  const seen = new Set<string>();
  for (const c of loose) {
    const k = `${c.kind}|${c.code}|${c.side}|${c.wall}|${c.width_ft}|${c.height_ft}`;
    if (!seen.has(k)) {
      seen.add(k);
      comps.push(c);
    }
  }

  const scaleText = top(votes.scale, "");
  return {
    analysis: [...new Set(summaries)].join(" ").slice(0, 1500),
    sheet_kind: top(votes.kind, "other") as SheetRead["sheet_kind"],
    sheet_number: top(votes.num, ""),
    level: top(votes.level, ""),
    elevation_side: top(votes.side, "none") as SheetRead["elevation_side"],
    scale: { text: scaleText, feet_per_inch: fpi },
    dimension_check: dim,
    assemblies: [...lines.map(({ seam: _s, ...x }) => x), ...outPolys.map((x) => ({ ...x, seam: undefined })).map(({ seam: _s, ...x }) => x)] as ReadShape[], // eslint-disable-line @typescript-eslint/no-unused-vars
    components: comps,
    facts: facts.slice(0, 60),
    notes: notes.slice(0, 20),
  };
}

/** A previous reading's shapes that fall in one part, in that part's pixels (sent back with a correction). */
export function partOf(read: SheetRead, rect: TileRect, scale: number) {
  const ox = rect.box[0] * scale;
  const oy = rect.box[1] * scale;
  const box: Box = [rect.box[0] * scale, rect.box[1] * scale, rect.box[2] * scale, rect.box[3] * scale];
  const local = (p: XY): XY => [r1(p[0] - ox), r1(p[1] - oy)];
  const assemblies = read.assemblies.flatMap((s) => {
    const def = assemblyOf(s.assembly);
    if (!def) return [];
    if (def.measure === "line") return clipPolyline(s.points, box).map((run) => ({ ...s, points: run.map(local) }));
    const p = clipPolygon(s.points, box);
    return p.length >= 3 ? [{ ...s, points: p.map(local) }] : [];
  });
  const components = read.components.filter((c) => (c.x <= 0 && c.y <= 0) || inside([c.x, c.y], box)).map((c) => (c.x <= 0 && c.y <= 0 ? c : { ...c, x: r1(c.x - ox), y: r1(c.y - oy) }));
  const { analysis: _a, dimension_check: _d, ...rest } = read; // eslint-disable-line @typescript-eslint/no-unused-vars
  return { ...rest, assemblies, components };
}
