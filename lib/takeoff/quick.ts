// Quick-Bid (0164): a metal building's takeoff from a handful of dimensions, no plans. Square or rectangle
// buildings (gable roof) and Quonsets (a full arch, or an arch on straight sidewalls). The math is Jeremiah's
// "Metal building spray foam footage calculator" spreadsheet (Dec 2026), plus: separate wall and roof panels,
// the front and back end walls each on or off, a flat ceiling (instead of the roof) on a square or rectangle
// building, doors and windows placed on the walls (taken out of the footage or only shown), and a building split
// in two (a shop and a living space) by a separation wall, each part with its own foam.
// Each assembly (walls, roof or ceiling, floor) gets one or two foam layers (2" closed cell under 3" open cell).
// Saved on the takeoff (takeoffs.quick) and turned into ordinary takeoff items with fixed square feet
// (takeoff_items.fixed_sqft), so reports, estimates and quotes work as they do for a plan takeoff. Client-safe.
//
// Coordinates (feet): x across the width (0 at the left side), y along the length (0 at the front end), z up.

export type QuickShape = "gable" | "arch" | "arch_walls";
export type QuickFoam = "closed_cell" | "open_cell";
export type QuickLayer = { foam: QuickFoam; inches: number };
export type QuickPart = { on: boolean; layers: QuickLayer[] };
/** A wall (or roof) as seen from outside. u runs left to right on it, v up from the floor (or up the roof). */
export type FaceKey = "front" | "back" | "left" | "right" | "roofL" | "roofR" | "arch" | "divider";
export type OpeningKind = "overhead" | "walk" | "window" | "skylight" | "other";
export type QuickOpening = { id: string; name: string; kind: OpeningKind; w: number; h: number; face: FaceKey; u: number; v: number };
export type QuickZone = { name: string; walls: QuickPart; roof: QuickPart; floor: QuickPart };

export type QuickBid = {
  v: 2;
  shape: QuickShape;
  /** Width = the end walls; length = the sidewalls (the ridge runs this way). */
  width: number;
  length: number;
  /** Square or rectangle: wall height at the eave, and the roof pitch (rise per 12). */
  eave: number;
  pitch: number;
  /** Quonset: floor to the top of the arch; and (arch on sidewalls) the straight sidewall height. */
  peak: number;
  side: number;
  /** The front end wall (y = 0) and the back end wall sprayed. */
  endA: boolean;
  endB: boolean;
  /** Square or rectangle: spray the roof (follows the pitch) or a flat ceiling at the eave (the gables are left out). */
  top: "roof" | "ceiling";
  wallPanel: string;
  roofPanel: string;
  wallFactor: number;
  roofFactor: number;
  /** Take the doors, windows and skylights out of the footage (false: they're only shown on the drawing). */
  deduct: boolean;
  openings: QuickOpening[];
  /** Split in two: feet from the front end to the separation wall (null = one space). */
  split: number | null;
  /** The front part (the whole building when it isn't split) and the back part. */
  zones: [QuickZone, QuickZone];
  /** The separation wall's foam. */
  divider: QuickPart;
  /** The 3D envelope goes on the front of the quote. */
  cover: boolean;
  /** The angle it was last turned to on the Building Envelope Report (degrees around, and above the ground); the cover uses it. */
  cam: { az: number; el: number };
};

/** Ribbed panels spray like more square feet than they cover (the spreadsheet's Panel types tab). */
export const PANELS: { key: string; label: string; factor: number }[] = [
  { key: "pbr", label: "R-Panel / PBR, 26 ga (typical)", factor: 1.1 },
  { key: "flat", label: "OSB / flat sheathing", factor: 1 },
  { key: "u", label: "U-Panel", factor: 1.12 },
  { key: "ag", label: "AG Panel / Tuff-Rib", factor: 1.08 },
  { key: "corr78", label: '7/8" corrugated', factor: 1.18 },
  { key: "corr12", label: '1/2" corrugated', factor: 1.08 },
  { key: "deep72", label: "7.2 panel (deep rib)", factor: 1.25 },
  { key: "seam", label: "Standing seam", factor: 1.03 },
  { key: "quonset", label: "Quonset arch panel (deep corrugated)", factor: 1.25 },
  { key: "custom", label: "Custom factor", factor: 1 },
];

export const SHAPES: { key: QuickShape; label: string; sub: string }[] = [
  { key: "gable", label: "Square or rectangle", sub: "Straight walls, gable roof" },
  { key: "arch", label: "Quonset", sub: "The arch starts at the floor" },
  { key: "arch_walls", label: "Quonset on sidewalls", sub: "Straight sidewalls, then the arch" },
];

export const OPENING_PRESETS: { kind: OpeningKind; name: string; w: number; h: number; roof?: boolean }[] = [
  { kind: "overhead", name: "Overhead door", w: 12, h: 12 },
  { kind: "overhead", name: "Overhead door", w: 10, h: 10 },
  { kind: "walk", name: "Walk door", w: 3, h: 7 },
  { kind: "window", name: "Window", w: 4, h: 3 },
  { kind: "window", name: "Window", w: 3, h: 3 },
  { kind: "skylight", name: "Skylight", w: 3, h: 10, roof: true },
];

export const FOAM_LABEL: Record<QuickFoam, string> = { closed_cell: "closed cell", open_cell: "open cell" };
export const FACE_LABEL: Record<FaceKey, string> = {
  front: "Front end", back: "Back end", left: "Left side", right: "Right side", roofL: "Roof, left slope", roofR: "Roof, right slope", arch: "Arch", divider: "Separation wall",
};

const part = (foam: QuickFoam, inches: number, on = true): QuickPart => ({ on, layers: [{ foam, inches }] });

export function newQuick(): QuickBid {
  return {
    v: 2, shape: "gable", width: 40, length: 60, eave: 14, pitch: 1, peak: 20, side: 0, endA: true, endB: true, top: "roof",
    wallPanel: "pbr", roofPanel: "pbr", wallFactor: 1, roofFactor: 1, deduct: true, openings: [], split: null,
    zones: [
      { name: "Shop", walls: part("closed_cell", 2), roof: part("closed_cell", 2), floor: part("closed_cell", 2, false) },
      { name: "Living", walls: part("open_cell", 5.5), roof: part("open_cell", 8), floor: part("closed_cell", 2, false) },
    ],
    divider: part("open_cell", 3.5),
    cover: true,
    cam: { az: 40, el: 24 },
  };
}

const num = (v: unknown, lo: number, hi: number, d: number) => {
  if (v === undefined || v === null || v === "") return d;
  const x = typeof v === "number" ? v : Number(String(v).replace(/[^\d.]/g, ""));
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const obj = <T,>(v: unknown) => ((v && typeof v === "object" ? v : {}) as Partial<T>);

function cleanPart(v: unknown, d: QuickPart): QuickPart {
  const o = obj<QuickPart>(v);
  const layers = (Array.isArray(o.layers) ? o.layers : d.layers).slice(0, 2).map((l) => {
    const x = obj<QuickLayer>(l);
    return { foam: x.foam === "open_cell" ? "open_cell" : "closed_cell", inches: r2(num(x.inches, 0.5, 24, 2)) } as QuickLayer;
  });
  return { on: o.on === undefined ? d.on : Boolean(o.on), layers: layers.length ? layers : d.layers };
}

export const KINDS: OpeningKind[] = ["overhead", "walk", "window", "skylight", "other"];
export const KIND_LABEL: Record<OpeningKind, string> = { overhead: "Overhead door", walk: "Walk door", window: "Window", skylight: "Skylight", other: "Other opening" };
const FACES: FaceKey[] = ["front", "back", "left", "right", "roofL", "roofR", "arch", "divider"];
const kindOf = (name: string): OpeningKind => (/overhead|garage|roll/i.test(name) ? "overhead" : /walk|man|entry/i.test(name) ? "walk" : /sky/i.test(name) ? "skylight" : /window/i.test(name) ? "window" : "other");

/** Whatever came in (a form, the database, a version 1 Quick-Bid), as a valid Quick-Bid. */
export function cleanQuick(v: unknown): QuickBid {
  const d = newQuick();
  const o = obj<QuickBid & { ends?: number; walls?: unknown; roof?: unknown; floor?: unknown }>(v);
  const shape: QuickShape = o.shape === "arch" || o.shape === "arch_walls" ? o.shape : "gable";
  const panel = (k: unknown) => (PANELS.some((p) => p.key === k) ? String(k) : "pbr");
  // Version 1 had "ends" (0, 1, 2), one set of walls, roof and floor, and openings with a count and no place.
  const v1 = o.v !== 2;
  const endA = v1 ? (o.ends === undefined ? true : o.ends >= 1) : o.endA !== false;
  const endB = v1 ? (o.ends === undefined ? true : o.ends >= 2) : o.endB !== false;
  const q: QuickBid = {
    v: 2,
    shape,
    width: r2(num(o.width, 0, 1200, d.width)),
    length: r2(num(o.length, 0, 2000, d.length)),
    eave: r2(num(o.eave, 0, 200, d.eave)),
    pitch: r2(num(o.pitch, 0, 24, d.pitch)),
    peak: r2(num(o.peak, 0, 300, d.peak)),
    side: r2(num(o.side, 0, 200, 0)),
    endA,
    endB,
    top: o.top === "ceiling" ? "ceiling" : "roof",
    wallPanel: panel(o.wallPanel),
    roofPanel: panel(o.roofPanel),
    wallFactor: r2(num(o.wallFactor, 0.5, 3, 1)),
    roofFactor: r2(num(o.roofFactor, 0.5, 3, 1)),
    deduct: o.deduct !== false,
    openings: [],
    split: null,
    zones: [d.zones[0], d.zones[1]],
    divider: cleanPart(o.divider, d.divider),
    cover: o.cover !== false,
    cam: { az: r2(((num(obj<{ az: number }>(o.cam).az, -100000, 100000, d.cam.az) % 360) + 360) % 360), el: r2(num(obj<{ el: number }>(o.cam).el, 8, 70, d.cam.el)) },
  };
  const zs = Array.isArray(o.zones) ? o.zones : [];
  q.zones = [0, 1].map((i) => {
    const z = obj<QuickZone>(v1 && i === 0 ? { name: d.zones[0].name, walls: o.walls, roof: o.roof, floor: o.floor } : zs[i]);
    const dz = d.zones[i];
    return { name: String(z.name ?? dz.name).trim().slice(0, 24) || dz.name, walls: cleanPart(z.walls, dz.walls), roof: cleanPart(z.roof, dz.roof), floor: cleanPart(z.floor, dz.floor) };
  }) as [QuickZone, QuickZone];
  const sp = o.split === null || o.split === undefined ? null : num(o.split, 0, 2000, 0);
  q.split = sp !== null && sp > 0 && sp < q.length ? r2(sp) : null;

  const list = (Array.isArray(o.openings) ? o.openings : []).slice(0, 80);
  for (const raw of list) {
    const p = obj<QuickOpening & { qty?: number; where?: string }>(raw);
    const name = String(p.name ?? "Opening").trim().slice(0, 60) || "Opening";
    const kind = KINDS.includes(p.kind as OpeningKind) ? (p.kind as OpeningKind) : kindOf(name);
    const w = r2(num(p.w, 0, 500, 0)), h = r2(num(p.h, 0, 500, 0));
    if (v1) {
      // Old rows: a count on "wall" or "roof": laid out along the front (or across the roof) to be dragged into place.
      const n = Math.round(num(p.qty, 0, 99, 1));
      for (let k = 0; k < n && q.openings.length < 80; k++) {
        q.openings.push(place(q, { id: `${String(p.id ?? "o")}-${k}`, name, kind, w, h, face: p.where === "roof" ? roofFace(q) : "front", u: 0, v: 0 }, true));
      }
      continue;
    }
    const face = FACES.includes(p.face as FaceKey) ? (p.face as FaceKey) : "front";
    q.openings.push(place(q, { id: typeof p.id === "string" && p.id ? p.id.slice(0, 40) : `o${q.openings.length}`, name, kind, w, h, face, u: r2(num(p.u, 0, 2000, 0)), v: r2(num(p.v, 0, 300, 0)) }));
  }
  return q;
}

export const panelFactor = (key: string, custom: number) => (key === "custom" ? custom : PANELS.find((p) => p.key === key)?.factor ?? 1);
export const panelLabel = (key: string) => PANELS.find((p) => p.key === key)?.label ?? "Panel";
export const layersText = (p: QuickPart) => p.layers.map((l) => `${l.inches}" ${FOAM_LABEL[l.foam]}`).join(" + ");

// ------------------------------------------------------------------ the building's shape
/** The arch: how tall it is, its radius, the curve length side to side, and the circle's center height. */
export function archOf(q: QuickBid) {
  const side = q.shape === "arch_walls" ? q.side : 0;
  const rise = q.peak - side;
  if (q.shape === "gable" || rise <= 0 || q.width <= 0) return null;
  const R = (q.width * q.width / 4 + rise * rise) / (2 * rise);
  const half = Math.acos((R - rise) / R);
  const curve = 2 * R * half;
  // The arch-shaped part of an end wall: a circular segment.
  const segment = R * R * half - (R - rise) * Math.sqrt(Math.max(0, 2 * R * rise - rise * rise));
  return { side, rise, radius: R, half, curve, segment, cz: side + rise - R };
}

const gableRise = (q: QuickBid) => (q.width / 2) * (q.pitch / 12);
/** Height of the building (floor to roof) at x across the width. */
export function heightAt(q: QuickBid, x: number): number {
  const W = q.width;
  if (q.shape === "gable") return q.eave + gableRise(q) * Math.max(0, 1 - Math.abs(x - W / 2) / (W / 2 || 1));
  const a = archOf(q);
  if (!a) return 0;
  const dx = x - W / 2;
  return a.cz + Math.sqrt(Math.max(0, a.radius * a.radius - dx * dx));
}
export const roofFace = (q: QuickBid): FaceKey => (q.shape === "gable" ? "roofL" : "arch");
/** The faces a door, window or skylight can go on. */
export function facesOf(q: QuickBid): FaceKey[] {
  const f: FaceKey[] = ["front", "back"];
  if (q.shape !== "arch") f.push("left", "right");
  f.push(...(q.shape === "gable" ? (["roofL", "roofR"] as FaceKey[]) : (["arch"] as FaceKey[])));
  if (q.split) f.push("divider");
  return f;
}
const slopeLen = (q: QuickBid) => Math.sqrt((q.width / 2) ** 2 + gableRise(q) ** 2);
/** How far u and v go on a face. */
export function faceSize(q: QuickBid, face: FaceKey): { u: number; v: number } {
  if (face === "front" || face === "back" || face === "divider") return { u: q.width, v: heightAt(q, q.width / 2) };
  if (face === "left" || face === "right") return { u: q.length, v: q.shape === "gable" ? q.eave : q.side };
  if (face === "roofL" || face === "roofR") return { u: q.length, v: slopeLen(q) };
  return { u: q.length, v: archOf(q)?.curve ?? 0 };
}
/** The point at (u, v) on a face, in the building's coordinates. */
export function facePoint(q: QuickBid, face: FaceKey, u: number, v: number): [number, number, number] {
  const W = q.width, L = q.length;
  switch (face) {
    case "front": return [u, 0, v];
    case "back": return [W - u, L, v];
    case "divider": return [u, q.split ?? 0, v];
    case "left": return [0, L - u, v];
    case "right": return [W, u, v];
    case "roofL": { const t = v / (slopeLen(q) || 1); return [t * W / 2, L - u, q.eave + t * gableRise(q)]; }
    case "roofR": { const t = v / (slopeLen(q) || 1); return [W - t * W / 2, u, q.eave + t * gableRise(q)]; }
    case "arch": {
      const a = archOf(q);
      if (!a) return [0, u, 0];
      const th = Math.PI / 2 + a.half - v / a.radius;
      return [W / 2 + a.radius * Math.cos(th), u, a.cz + a.radius * Math.sin(th)];
    }
  }
}

/** Keep an opening on its face: inside the edges, and under the roof on an end wall. auto = find a free spot. */
export function place(q: QuickBid, o: QuickOpening, auto = false): QuickOpening {
  const s = faceSize(q, o.face);
  const w = Math.min(o.w, s.u), h = Math.min(o.h, s.v);
  let u = o.u, v = o.v;
  const wall = o.face === "front" || o.face === "back" || o.face === "divider" || o.face === "left" || o.face === "right";
  if (auto) {
    // Next to the others already on this face, doors on the floor, windows at 4 ft.
    const taken = q.openings.filter((x) => x.face === o.face).reduce((m, x) => Math.max(m, x.u + x.w), 0);
    u = taken ? taken + 2 : Math.max(0, (s.u - w) / 2 > 2 ? 2 : 0);
    v = !wall ? Math.max(0, (s.v - h) / 2) : o.kind === "window" ? Math.min(4, Math.max(0, s.v - h - 1)) : 0;
  }
  u = Math.min(Math.max(0, u), Math.max(0, s.u - w));
  let top = s.v;
  if (o.face === "front" || o.face === "back" || o.face === "divider") {
    // Under the roof line: slide toward the middle until it fits (a Quonset's end wall is low at the sides).
    const topAt = (uu: number) => { const x0 = o.face === "back" ? q.width - uu - w : uu; return Math.min(heightAt(q, x0), heightAt(q, x0 + w)); };
    const mid = (s.u - w) / 2;
    for (let k = 0; k < 4000 && topAt(u) < h + Math.max(0, v) && Math.abs(u - mid) > 0.01; k++) u += Math.sign(mid - u) * Math.min(0.25, Math.abs(mid - u));
    top = topAt(u);
  }
  v = Math.min(Math.max(0, v), Math.max(0, top - h));
  return { ...o, w, h, u: r2(u), v: r2(v) };
}

/** Which part an opening is in: the front part (0), the back part (1), or the separation wall. */
export function zoneOfOpening(q: QuickBid, o: QuickOpening): 0 | 1 | "divider" {
  if (o.face === "divider") return "divider";
  if (!q.split) return 0;
  if (o.face === "front") return 0;
  if (o.face === "back") return 1;
  const mid = o.u + o.w / 2;
  const y = o.face === "left" || o.face === "roofL" ? q.length - mid : mid;
  return y > q.split ? 1 : 0;
}
const isRoofFace = (f: FaceKey) => f === "roofL" || f === "roofR" || f === "arch";

// ------------------------------------------------------------------ square feet
export type QuickRow = { label: string; sqft: number };
export type QuickArea = { rows: QuickRow[]; gross: number; openings: number; net: number; factor: number; spray: number };
export type ZoneResult = { name: string; length: number; walls: QuickArea; roof: QuickArea & { label: string }; floor: QuickArea };
export type QuickResult = {
  ok: boolean;
  problems: string[];
  /** One part, or two when the building is split (front first). */
  zones: ZoneResult[];
  divider: QuickArea | null;
  arch: { rise: number; radius: number; curve: number } | null;
  /** Doors and windows: square feet on the drawing, and how much of it came out of the footage. */
  openings: { shown: number; taken: number };
};

const area = (rows: QuickRow[], openings: number, factor: number): QuickArea => {
  const gross = rows.reduce((t, r) => t + r.sqft, 0);
  const net = Math.max(0, gross - openings);
  return { rows, gross, openings, net, factor, spray: net * factor };
};

/** The square feet of each part: walls, roof (or ceiling, or the arch) and floor, and the separation wall. */
export function quickAreas(q: QuickBid): QuickResult {
  const problems: string[] = [];
  const W = q.width, L = q.length;
  if (W <= 0) problems.push("Type the building's width.");
  if (L <= 0) problems.push("Type the building's length.");
  const a = archOf(q);
  if (q.shape === "gable") {
    if (q.eave <= 0) problems.push("Type the eave height (the wall height where the roof starts).");
  } else if (q.peak <= 0) problems.push("Type the peak height (floor to the top of the arch).");
  else if (q.peak - (q.shape === "arch_walls" ? q.side : 0) <= 0) problems.push("The peak height has to be more than the sidewall height.");

  const wf = panelFactor(q.wallPanel, q.wallFactor);
  const rf = panelFactor(q.roofPanel, q.roofFactor);
  const ceiling = q.shape === "gable" && q.top === "ceiling";
  const rise = gableRise(q);
  const gable1 = (W * W * q.pitch) / 48;
  const side = a?.side ?? 0;
  const segment = a?.segment ?? 0;

  // Openings that come out: on a sprayed surface, when the contractor takes them out.
  const out = { walls: [0, 0], roof: [0, 0], divider: 0 };
  let shown = 0, taken = 0;
  for (const o of q.openings) {
    const sf = o.w * o.h;
    shown += sf;
    if (!q.deduct) continue;
    const z = zoneOfOpening(q, o);
    if (z === "divider") { if (q.divider.on) { out.divider += sf; taken += sf; } continue; }
    const zone = q.zones[z];
    if (isRoofFace(o.face)) { if (zone.roof.on) { out.roof[z] += sf; taken += sf; } continue; }
    const endOff = (o.face === "front" && !q.endA) || (o.face === "back" && !q.endB);
    if (zone.walls.on && !endOff) { out.walls[z] += sf; taken += sf; }
  }

  const n = q.split ? 2 : 1;
  const zones: ZoneResult[] = [];
  for (let i = 0; i < n; i++) {
    const Lz = !q.split ? L : i === 0 ? q.split : L - q.split;
    const ends = (i === 0 && q.endA ? 1 : 0) + ((n === 1 || i === 1) && q.endB ? 1 : 0);
    const endName = ends === 1 ? "End wall" : "End walls";
    const walls = q.shape === "gable"
      ? area([
          { label: "Sidewalls (2)", sqft: 2 * Lz * q.eave },
          { label: `${endName} below the eave (${ends})`, sqft: ends * W * q.eave },
          ...(ceiling ? [] : [{ label: `Gables (${ends})`, sqft: ends * gable1 }]),
        ], out.walls[i], wf)
      : area([
          ...(side > 0 ? [{ label: "Straight sidewalls (2)", sqft: 2 * Lz * side }, { label: `${endName}, straight part (${ends})`, sqft: ends * W * side }] : []),
          { label: `${endName} under the arch (${ends})`, sqft: ends * segment },
        ], out.walls[i], wf);
    const roofSqft = q.shape === "gable" ? (ceiling ? W * Lz : W * Lz * Math.sqrt(1 + (q.pitch / 12) ** 2)) : (a?.curve ?? 0) * Lz;
    const label = q.shape === "gable" ? (ceiling ? "Ceiling" : "Roof") : "Arch";
    const roof = area([{ label: q.shape === "gable" ? (ceiling ? "Flat ceiling" : `Roof (${q.pitch}/12 pitch)`) : "Arch", sqft: roofSqft }], out.roof[i], rf);
    zones.push({ name: q.zones[i].name, length: Lz, walls, roof: { ...roof, label }, floor: area([{ label: "Floor", sqft: W * Lz }], 0, 1) });
  }
  let divider: QuickArea | null = null;
  if (q.split) {
    if (q.split <= 0 || q.split >= L) problems.push("The separation wall has to be inside the building.");
    // One cross-section of the building: up to the roof (or the ceiling); a framed wall, so no panel factor.
    const sqft = q.shape === "gable" ? W * q.eave + (ceiling ? 0 : W * rise / 2) : W * side + segment;
    divider = area([{ label: "Separation wall", sqft }], out.divider, 1);
  }
  return { ok: problems.length === 0, problems, zones, divider, arch: a ? { rise: a.rise, radius: a.radius, curve: a.curve } : null, openings: { shown, taken } };
}

// ------------------------------------------------------------------ colors and takeoff items
/** One color per foam system (the same layers), in the order they first appear: the drawing, legend and items share it. */
// Muted, drafting-style tones (steel blue, ochre, sage, slate violet, terracotta, teal gray, olive, dusty rose):
// readable side by side, in print and in grayscale, without looking like a toy.
export const SYSTEM_COLORS = ["#5b7fa6", "#c9a04e", "#6e9c7e", "#8a7aa8", "#b9735a", "#5e9a9e", "#9a9a55", "#b07c8f"];
export const BARE = "#d5dbe1";
const sysKey = (p: QuickPart) => p.layers.map((l) => `${l.foam}:${l.inches}`).join("+");
export function systemColors(q: QuickBid): Map<string, string> {
  const m = new Map<string, string>();
  const n = q.split ? 2 : 1;
  const parts: QuickPart[] = [];
  for (let i = 0; i < n; i++) parts.push(q.zones[i].walls, q.zones[i].roof);
  if (q.split) parts.push(q.divider);
  for (let i = 0; i < n; i++) parts.push(q.zones[i].floor);
  for (const p of parts) if (p.on && !m.has(sysKey(p))) m.set(sysKey(p), SYSTEM_COLORS[m.size % SYSTEM_COLORS.length]);
  return m;
}
export const colorOf = (q: QuickBid, p: QuickPart, m = systemColors(q)) => (p.on ? m.get(sysKey(p)) ?? BARE : BARE);

/** One takeoff item per foam layer (what the takeoff, its report and the quote use). */
export type QuickItem = {
  name: string;
  kind: "area";
  material: QuickFoam;
  thickness_in: number;
  fixed_sqft: number;
  assembly: string | null;
  area_code: string;
  color: string;
  sort: number;
};

export function quickItems(q: QuickBid): QuickItem[] {
  const a = quickAreas(q);
  if (!a.ok) return [];
  const colors = systemColors(q);
  const out: QuickItem[] = [];
  const ceiling = q.shape === "gable" && q.top === "ceiling";
  const split = Boolean(q.split);
  const parts: { part: QuickPart; spray: number; label: string; assembly: string | null; code: string }[] = [];
  a.zones.forEach((z, i) => {
    const zone = q.zones[i];
    // Split: "Shop walls" and "Living walls" stay separate lines on the quote.
    const pre = split ? `${zone.name} ` : "";
    parts.push(
      { part: zone.walls, spray: z.walls.spray, label: split ? `${pre}walls` : "Exterior walls", assembly: split ? null : "exterior_walls", code: "EW" },
      { part: zone.roof, spray: z.roof.spray, label: split ? `${pre}${ceiling ? "ceiling" : q.shape === "gable" ? "roof" : "arch"}` : ceiling ? "Ceiling" : "Roof line", assembly: split || ceiling ? null : "roof_line", code: ceiling ? "CL" : "RL" },
      { part: zone.floor, spray: z.floor.spray, label: `${pre}${split ? "floor" : "Floor"}`, assembly: null, code: "FL" },
    );
  });
  if (a.divider) parts.splice(split ? 3 : 0, 0, { part: q.divider, spray: a.divider.spray, label: "Separation wall", assembly: null, code: "DW" });
  for (const p of parts) {
    if (!p.part.on || p.spray <= 0) continue;
    p.part.layers.forEach((l, i) => {
      out.push({
        name: `${p.label} · ${l.inches}" ${FOAM_LABEL[l.foam]}${p.part.layers.length > 1 ? (i === 0 ? " (first layer)" : " (over it)") : ""}`,
        kind: "area",
        material: l.foam,
        thickness_in: l.inches,
        fixed_sqft: Math.round(p.spray),
        assembly: p.assembly,
        area_code: p.code,
        color: colorOf(q, p.part, colors),
        sort: out.length,
      });
    });
  }
  return out;
}

/** Board feet by foam, from the items (sq ft x inches). */
export function quickBoardFeet(items: QuickItem[]) {
  const t = { closed_cell: 0, open_cell: 0 };
  for (const it of items) t[it.material] += it.fixed_sqft * it.thickness_in;
  return t;
}

/** "40' x 60' metal building, 14' eave, 4/12 roof" for lists and the takeoff's notes. */
export function quickSummary(q: QuickBid): string {
  const dims = `${q.width}' × ${q.length}'`;
  const split = q.split ? `, ${q.zones[0].name.toLowerCase()} and ${q.zones[1].name.toLowerCase()}` : "";
  if (q.shape === "gable") return `${dims} metal building, ${q.eave}' eave, ${q.pitch}/12 ${q.top === "ceiling" ? "(flat ceiling)" : "roof"}${split}`;
  return `${dims} Quonset, ${q.peak}' peak${q.shape === "arch_walls" ? ` on ${q.side}' sidewalls` : ""}${split}`;
}
