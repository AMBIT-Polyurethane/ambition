// Quick-Bid (0164): a metal building's takeoff from a handful of dimensions, no plans. Square or rectangle
// buildings (gable roof) and Quonsets (a full arch, or an arch on straight sidewalls). The math is Jeremiah's
// "Metal building spray foam footage calculator" spreadsheet (Dec 2026), plus: separate wall and roof panels,
// end walls 0/1/2 on every shape, and a flat ceiling (instead of the roof) on a square or rectangle building.
// Each assembly (walls, roof or ceiling, floor) gets one or two foam layers (2" closed cell under 3" open cell).
// Saved on the takeoff (takeoffs.quick) and turned into ordinary takeoff items with fixed square feet
// (takeoff_items.fixed_sqft), so reports, estimates and quotes work as they do for a plan takeoff. Client-safe.

export type QuickShape = "gable" | "arch" | "arch_walls";
export type QuickFoam = "closed_cell" | "open_cell";
export type QuickLayer = { foam: QuickFoam; inches: number };
export type QuickPart = { on: boolean; layers: QuickLayer[] };
export type QuickOpening = { id: string; name: string; where: "wall" | "roof"; qty: number; w: number; h: number };

export type QuickBid = {
  v: 1;
  shape: QuickShape;
  /** Feet. Width = the gable (end) walls; length = the sidewalls (the ridge runs this way). */
  width: number;
  length: number;
  /** Square or rectangle: wall height at the eave, and the roof pitch (rise per 12). */
  eave: number;
  pitch: number;
  /** Quonset: floor to the top of the arch; and (arch on sidewalls) the straight sidewall height. */
  peak: number;
  side: number;
  /** End walls being sprayed: 0, 1 or 2. */
  ends: 0 | 1 | 2;
  /** Square or rectangle: spray the roof (follows the pitch) or a flat ceiling at the eave (the gables are left out). */
  top: "roof" | "ceiling";
  /** Metal panel types (PANELS keys); "custom" uses the factor typed in. */
  wallPanel: string;
  roofPanel: string;
  wallFactor: number;
  roofFactor: number;
  openings: QuickOpening[];
  walls: QuickPart;
  roof: QuickPart;
  floor: QuickPart;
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

export const OPENING_PRESETS: Omit<QuickOpening, "id">[] = [
  { name: "Overhead door", where: "wall", qty: 1, w: 12, h: 12 },
  { name: "Walk door", where: "wall", qty: 1, w: 3, h: 7 },
  { name: "Window", where: "wall", qty: 1, w: 4, h: 3 },
  { name: "Skylight", where: "roof", qty: 1, w: 3, h: 10 },
];

export const FOAM_LABEL: Record<QuickFoam, string> = { closed_cell: "closed cell", open_cell: "open cell" };

export function newQuick(): QuickBid {
  return {
    v: 1, shape: "gable", width: 40, length: 60, eave: 14, pitch: 1, peak: 20, side: 0, ends: 2, top: "roof",
    wallPanel: "pbr", roofPanel: "pbr", wallFactor: 1, roofFactor: 1, openings: [],
    walls: { on: true, layers: [{ foam: "closed_cell", inches: 2 }] },
    roof: { on: true, layers: [{ foam: "closed_cell", inches: 2 }] },
    floor: { on: false, layers: [{ foam: "closed_cell", inches: 2 }] },
  };
}

const num = (v: unknown, lo: number, hi: number, d: number) => {
  if (v === undefined || v === null || v === "") return d;
  const x = typeof v === "number" ? v : Number(String(v).replace(/[^\d.]/g, ""));
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

function cleanPart(v: unknown, d: QuickPart): QuickPart {
  const o = (v && typeof v === "object" ? v : {}) as Partial<QuickPart>;
  const layers = (Array.isArray(o.layers) ? o.layers : d.layers).slice(0, 2).map((l) => {
    const x = (l && typeof l === "object" ? l : {}) as Partial<QuickLayer>;
    return { foam: x.foam === "open_cell" ? "open_cell" : "closed_cell", inches: r2(num(x.inches, 0.5, 24, 2)) } as QuickLayer;
  });
  return { on: o.on === undefined ? d.on : Boolean(o.on), layers: layers.length ? layers : d.layers };
}

/** Whatever came in (a form, the database), as a valid Quick-Bid. */
export function cleanQuick(v: unknown): QuickBid {
  const d = newQuick();
  const o = (v && typeof v === "object" ? v : {}) as Partial<QuickBid>;
  const shape: QuickShape = o.shape === "arch" || o.shape === "arch_walls" ? o.shape : "gable";
  const panel = (k: unknown) => (PANELS.some((p) => p.key === k) ? String(k) : "pbr");
  const openings = (Array.isArray(o.openings) ? o.openings : []).slice(0, 40).map((x, i) => {
    const p = (x && typeof x === "object" ? x : {}) as Partial<QuickOpening>;
    return {
      id: typeof p.id === "string" && p.id ? p.id.slice(0, 40) : `o${i}`,
      name: String(p.name ?? "Opening").trim().slice(0, 60) || "Opening",
      where: p.where === "roof" ? "roof" : "wall",
      qty: Math.round(num(p.qty, 0, 999, 1)),
      w: r2(num(p.w, 0, 500, 0)),
      h: r2(num(p.h, 0, 500, 0)),
    } as QuickOpening;
  });
  return {
    v: 1,
    shape,
    width: r2(num(o.width, 0, 1200, d.width)),
    length: r2(num(o.length, 0, 2000, d.length)),
    eave: r2(num(o.eave, 0, 200, d.eave)),
    pitch: r2(num(o.pitch, 0, 16, d.pitch)),
    peak: r2(num(o.peak, 0, 300, d.peak)),
    side: r2(num(o.side, 0, 200, 0)),
    ends: o.ends === 0 || o.ends === 1 ? o.ends : 2,
    top: o.top === "ceiling" ? "ceiling" : "roof",
    wallPanel: panel(o.wallPanel),
    roofPanel: panel(o.roofPanel),
    wallFactor: r2(num(o.wallFactor, 0.5, 3, 1)),
    roofFactor: r2(num(o.roofFactor, 0.5, 3, 1)),
    openings,
    walls: cleanPart(o.walls, d.walls),
    roof: cleanPart(o.roof, d.roof),
    floor: cleanPart(o.floor, d.floor),
  };
}

export const panelFactor = (key: string, custom: number) => (key === "custom" ? custom : PANELS.find((p) => p.key === key)?.factor ?? 1);
export const panelLabel = (key: string) => PANELS.find((p) => p.key === key)?.label ?? "Panel";

export type QuickRow = { label: string; sqft: number };
export type QuickArea = {
  /** The pieces, flat square feet, before openings and the panel factor. */
  rows: QuickRow[];
  gross: number;
  openings: number;
  net: number;
  factor: number;
  /** What gets sprayed: net x the panel factor. */
  spray: number;
};
export type QuickResult = {
  ok: boolean;
  /** What's wrong with the measurements (empty when ok). */
  problems: string[];
  walls: QuickArea;
  roof: QuickArea & { label: string };
  floor: QuickArea;
  /** Quonset: the arch's radius and the curve length over it (feet). */
  arch: { rise: number; radius: number; curve: number } | null;
};

const area = (rows: QuickRow[], openings: number, factor: number): QuickArea => {
  const gross = rows.reduce((t, r) => t + r.sqft, 0);
  const net = Math.max(0, gross - openings);
  return { rows, gross, openings, net, factor, spray: net * factor };
};

/** The square feet: walls, roof (or ceiling, or the arch) and floor. */
export function quickAreas(q: QuickBid): QuickResult {
  const problems: string[] = [];
  const W = q.width, L = q.length, E = q.ends;
  if (W <= 0) problems.push("Type the building's width.");
  if (L <= 0) problems.push("Type the building's length.");
  const wallOpen = q.openings.filter((o) => o.where === "wall").reduce((t, o) => t + o.qty * o.w * o.h, 0);
  const roofOpen = q.openings.filter((o) => o.where === "roof").reduce((t, o) => t + o.qty * o.w * o.h, 0);
  const wf = panelFactor(q.wallPanel, q.wallFactor);
  const rf = panelFactor(q.roofPanel, q.roofFactor);
  const endName = E === 1 ? "End wall" : "End walls";

  if (q.shape === "gable") {
    if (q.eave <= 0) problems.push("Type the eave height (the wall height where the roof starts).");
    const p = q.pitch / 12;
    const ceiling = q.top === "ceiling";
    const walls = area(
      [
        { label: "Sidewalls (2)", sqft: 2 * L * q.eave },
        { label: `${endName} below the eave (${E})`, sqft: E * W * q.eave },
        ...(ceiling ? [] : [{ label: `Gables (${E})`, sqft: (E * W * W * q.pitch) / 48 }]),
      ],
      wallOpen,
      wf,
    );
    const roof = area([{ label: ceiling ? "Flat ceiling" : `Roof (${q.pitch}/12 pitch)`, sqft: ceiling ? W * L : W * L * Math.sqrt(1 + p * p) }], roofOpen, rf);
    const floor = area([{ label: "Floor", sqft: W * L }], 0, 1);
    return { ok: problems.length === 0, problems, walls, roof: { ...roof, label: ceiling ? "Ceiling" : "Roof" }, floor, arch: null };
  }

  // Quonset: a circular arc from one side to the other. rise = how tall the arch itself is.
  const side = q.shape === "arch_walls" ? q.side : 0;
  const rise = q.peak - side;
  if (q.peak <= 0) problems.push("Type the peak height (floor to the top of the arch).");
  else if (rise <= 0) problems.push("The peak height has to be more than the sidewall height.");
  let radius = 0, curve = 0, under = 0;
  if (rise > 0 && W > 0) {
    radius = (W * W / 4 + rise * rise) / (2 * rise);
    const ang = Math.acos((radius - rise) / radius);
    curve = 2 * radius * ang;
    // The arch-shaped part of an end wall: a circular segment.
    under = radius * radius * ang - (radius - rise) * Math.sqrt(Math.max(0, 2 * radius * rise - rise * rise));
  }
  const walls = area(
    [
      ...(side > 0 ? [{ label: "Straight sidewalls (2)", sqft: 2 * L * side }, { label: `${endName}, straight part (${E})`, sqft: E * W * side }] : []),
      { label: `${endName} under the arch (${E})`, sqft: E * under },
    ],
    wallOpen,
    wf,
  );
  const roof = area([{ label: "Arch", sqft: curve * L }], roofOpen, rf);
  const floor = area([{ label: "Floor", sqft: W * L }], 0, 1);
  return { ok: problems.length === 0, problems, walls, roof: { ...roof, label: "Arch" }, floor, arch: rise > 0 && W > 0 ? { rise, radius, curve } : null };
}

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

const COLOR: Record<QuickFoam, string[]> = { closed_cell: ["#e33527", "#7c3aed"], open_cell: ["#2563eb", "#0d9488"] };

export function quickItems(q: QuickBid): QuickItem[] {
  const a = quickAreas(q);
  if (!a.ok) return [];
  const out: QuickItem[] = [];
  const ceiling = q.shape === "gable" && q.top === "ceiling";
  const parts: { part: QuickPart; spray: number; label: string; assembly: string | null; code: string }[] = [
    { part: q.walls, spray: a.walls.spray, label: "Exterior walls", assembly: "exterior_walls", code: "EW" },
    { part: q.roof, spray: a.roof.spray, label: ceiling ? "Ceiling" : "Roof line", assembly: ceiling ? null : "roof_line", code: ceiling ? "CL" : "RL" },
    { part: q.floor, spray: a.floor.spray, label: "Floor", assembly: null, code: "FL" },
  ];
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
        color: COLOR[l.foam][i] ?? COLOR[l.foam][0],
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

/** "40' x 60' Quonset, 20' peak" for lists and the takeoff's notes. */
export function quickSummary(q: QuickBid): string {
  const dims = `${q.width}' × ${q.length}'`;
  if (q.shape === "gable") return `${dims} metal building, ${q.eave}' eave, ${q.pitch}/12 ${q.top === "ceiling" ? "(flat ceiling)" : "roof"}`;
  return `${dims} Quonset, ${q.peak}' peak${q.shape === "arch_walls" ? ` on ${q.side}' sidewalls` : ""}`;
}
