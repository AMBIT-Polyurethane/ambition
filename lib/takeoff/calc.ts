// Takeoff math, shared by the workspace (live numbers) and the report.
// Shapes are stored in PDF points (1/72 inch); each sheet's scale turns points into feet.

export type Pt = [number, number];

export type TSheet = {
  id: string;
  file_id: string;
  page: number;
  name: string | null;
  width_pt: number | null;
  height_pt: number | null;
  ft_per_pt: number | null;
  scale_label: string | null;
  scale_source: string | null;
  sort: number;
  /** Left out (0133): "cover" / "site" aren't read; electrical, HVAC, plumbing... are tucked away too. */
  skip?: string | null;
  /** Turned on screen (0170): 0, 90, 180 or 270 degrees clockwise. Shapes stay in the page's own points. */
  rotation?: number | null;
};

export type TItem = {
  id: string;
  name: string;
  kind: "area" | "linear" | "count";
  color: string;
  material: string | null;
  thickness_in: number | null;
  r_value: string | null;
  height_ft: number | null;
  pitch: number | null;
  deduct_sqft: number;
  hidden: boolean;
  sort: number;
  /** Work area code (EW exterior walls, CL ceiling ...); quotes group by it. */
  area_code?: string | null;
  /** Linear items: "gable" = a triangle wall under the roof (attic demising wall), sized from its pitch. */
  shape?: "gable" | null;
  /** Which assembly it is (lib/takeoff/assemblies.ts), when known. */
  assembly?: string | null;
  /** Set up by the AI. */
  ai?: boolean;
  /** AMBIT-OPS Cost HUB (0136): what this item is priced with (a package, product or service). */
  cost_ref?: CostRef | null;
  /** Quick-Bid (0164): square feet worked out from the building's dimensions, used instead of drawn shapes. */
  fixed_sqft?: number | string | null;
  /** Takeoff options (0169): empty = the base bid; 2, 3 ... = Option 2, Option 3 (not on the base bid). */
  option_no?: number | null;
};

/** Which bid an item is in: 1 = the base bid, 2+ = an option. */
export const optOf = (it: Pick<TItem, "option_no">) => (it.option_no && it.option_no > 1 ? Number(it.option_no) : 1);
export const optLabel = (n: number) => (n > 1 ? `Option ${n}` : "Base bid");
/** An item's name with its option on the end ("Exterior walls (Option 2)"), or without it for the base bid. */
export function withOpt(name: string, n: number): string {
  const bare = name.replace(/\s*\(Option \d+\)\s*$/i, "").trim() || name;
  return n > 1 ? `${bare} (Option ${n})`.slice(0, 120) : bare;
}

export type CostRef = { kind: "package" | "product" | "service"; id: string };

/**
 * One shape on a sheet. `ai`: drawn by the AI and not checked yet (dashed until someone accepts or edits it).
 * `ref`: for reference only (an elevation or section): drawn, never counted.
 */
export type TMark = { id: string; item_id: string; sheet_id: string; points: Pt[]; cutout: boolean; ai?: boolean; ref?: boolean; note?: string | null };

export const STATUS_TEXT: Record<string, { label: string; cls: string }> = {
  in_progress: { label: "In progress", cls: "pill warn" },
  sent: { label: "Sent", cls: "pill grey" },
  won: { label: "Won", cls: "pill ok" },
  lost: { label: "Lost", cls: "pill grey" },
};

export const MATERIALS = [
  { id: "open_cell", label: "Open-cell spray foam", foam: true },
  { id: "closed_cell", label: "Closed-cell spray foam", foam: true },
  { id: "blown_fiberglass", label: "Blown fiberglass", foam: false },
  { id: "fiberglass_batts", label: "Fiberglass batts", foam: false },
  { id: "blown_cellulose", label: "Blown cellulose", foam: false },
  { id: "mineral_wool", label: "Mineral wool", foam: false },
  { id: "rigid_board", label: "Rigid board", foam: false },
  { id: "coating", label: "Coating / sealant", foam: false },
  { id: "other", label: "Other", foam: false },
] as const;

export const materialLabel = (m: string | null | undefined) => MATERIALS.find((x) => x.id === m)?.label ?? "No material";
export const isFoam = (m: string | null | undefined) => Boolean(MATERIALS.find((x) => x.id === m)?.foam);

export const COLORS = ["#e33527", "#2563eb", "#7c3aed", "#d97706", "#0d9488", "#db2777", "#16a34a", "#0891b2", "#4f46e5", "#ca8a04"];

// Common plan scales: paper inches -> real feet per inch.
export const SCALES: { label: string; ftPerIn: number }[] = [
  { label: '1/16" = 1\'-0"', ftPerIn: 16 },
  { label: '3/32" = 1\'-0"', ftPerIn: 32 / 3 },
  { label: '1/8" = 1\'-0"', ftPerIn: 8 },
  { label: '3/16" = 1\'-0"', ftPerIn: 16 / 3 },
  { label: '1/4" = 1\'-0"', ftPerIn: 4 },
  { label: '3/8" = 1\'-0"', ftPerIn: 8 / 3 },
  { label: '1/2" = 1\'-0"', ftPerIn: 2 },
  { label: '3/4" = 1\'-0"', ftPerIn: 4 / 3 },
  { label: '1" = 1\'-0"', ftPerIn: 1 },
  { label: '1" = 10\'', ftPerIn: 10 },
  { label: '1" = 20\'', ftPerIn: 20 },
  { label: '1" = 30\'', ftPerIn: 30 },
  { label: '1" = 40\'', ftPerIn: 40 },
  { label: '1" = 50\'', ftPerIn: 50 },
  { label: '1" = 100\'', ftPerIn: 100 },
];
export const ftPerPt = (ftPerIn: number) => ftPerIn / 72;

export function polygonArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

export function polylineLength(p: Pt[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return l;
}

export const pitchFactor = (rise: number | null | undefined) => (rise && rise > 0 ? Math.sqrt(1 + (rise / 12) ** 2) : 1);
/** Roof pitches to pick from: 1/12 up to 18/12 (Dec 16 2026), plus any other pitch already set (7.5/12, from the plans...). */
export const PITCH_MAX = 18;
export const pitchChoices = (...have: (number | null | undefined)[]): number[] =>
  [...new Set([...Array.from({ length: PITCH_MAX }, (_, i) => i + 1), ...have.filter((x): x is number => typeof x === "number" && x > 0)])].sort((a, b) => a - b);

/**
 * A gable-shaped wall (an attic demising wall between a conditioned attic and a vented porch or garage
 * attic): the line drawn is its bottom, the roof pitch gives its peak. Triangle: base x (base / 2 x pitch / 12) / 2.
 */
export const gableSqft = (base: number, pitch: number | null | undefined) => (pitch && pitch > 0 ? (base * base * pitch) / 48 : 0);

/** One shape's raw size: square feet (area, before pitch) or feet (linear) or 1 (count). */
export function markSize(m: TMark, kind: TItem["kind"], ftPt: number | null): number | null {
  if (kind === "count") return m.points.length;
  if (!ftPt) return null;
  if (kind === "area") return polygonArea(m.points) * ftPt * ftPt;
  return polylineLength(m.points) * ftPt;
}

export type Totals = {
  sqft: number | null; // area items, and linear items with a wall height
  lf: number | null; // linear items
  count: number | null; // count items
  bf: number | null; // spray foam: square feet x inches
  /** Area items: the outline's length around (slab perimeter), cutouts left out. */
  perim: number | null;
  marks: number;
  unscaled: number; // shapes on sheets with no scale (left out)
};

/** Totals for one item, over every sheet or just one. */
export function itemTotals(item: TItem, marks: TMark[], sheets: Map<string, TSheet>, onlySheet?: string): Totals {
  // Reference shapes (elevations) are never counted.
  const mine = marks.filter((m) => m.item_id === item.id && !m.ref && (!onlySheet || m.sheet_id === onlySheet));
  let area = 0;
  let lf = 0;
  let count = 0;
  let unscaled = 0;
  let gable = 0;
  let perim = 0;
  for (const m of mine) {
    const s = sheets.get(m.sheet_id);
    const size = markSize(m, item.kind, s?.ft_per_pt ? Number(s.ft_per_pt) : null);
    if (size === null) {
      unscaled++;
      continue;
    }
    if (item.kind === "area") {
      area += m.cutout ? -size : size;
      if (!m.cutout && m.points.length > 2) perim += polylineLength([...m.points, m.points[0]]) * Number(s?.ft_per_pt);
    }
    else if (item.kind === "linear") {
      lf += m.cutout ? -size : size;
      if (item.shape === "gable") gable += gableSqft(size, item.pitch);
    } else count += size;
  }
  const out: Totals = { sqft: null, lf: null, count: null, bf: null, perim: item.kind === "area" ? perim : null, marks: mine.length, unscaled };
  if (item.kind === "area") out.sqft = Math.max(0, area) * pitchFactor(item.pitch);
  // A Quick-Bid item: its square feet are already worked out (openings out, panel factor in).
  const fixed = item.fixed_sqft === null || item.fixed_sqft === undefined || item.fixed_sqft === "" ? null : Number(item.fixed_sqft);
  if (item.kind === "area" && fixed !== null && Number.isFinite(fixed) && !onlySheet) out.sqft = Math.max(0, fixed);
  if (item.kind === "linear") {
    out.lf = Math.max(0, lf);
    if (item.shape === "gable") {
      const deduct = onlySheet ? 0 : Number(item.deduct_sqft || 0);
      out.sqft = item.pitch ? Math.max(0, gable - deduct) : null;
    } else if (item.height_ft && item.height_ft > 0) {
      // Openings come out of the whole item, not out of one sheet's share.
      const deduct = onlySheet ? 0 : Number(item.deduct_sqft || 0);
      out.sqft = Math.max(0, out.lf * Number(item.height_ft) - deduct);
    }
  }
  if (item.kind === "count") out.count = count;
  if (out.sqft !== null && isFoam(item.material) && item.thickness_in) out.bf = out.sqft * Number(item.thickness_in);
  return out;
}

// ------------------------------------------------------------------ display
export const num = (n: number, d = 0) => n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

/** 12.333 -> 12'-4" */
export function feetInches(ft: number): string {
  const neg = ft < 0;
  let total = Math.round(Math.abs(ft) * 12);
  const f = Math.floor(total / 12);
  total -= f * 12;
  return `${neg ? "-" : ""}${f.toLocaleString("en-US")}'-${total}"`;
}

/** The headline quantity for an item: "1,244 sq ft", "162 ft", "14 each". */
export function mainQty(item: TItem, t: Totals): string {
  if (item.kind === "count") return `${num(t.count ?? 0)} each`;
  if (t.sqft !== null) return `${num(t.sqft)} sq ft`;
  if (t.lf !== null) return `${num(t.lf, 1)} ft`;
  return "–";
}

export function subQty(item: TItem, t: Totals): string {
  const bits: string[] = [];
  if (item.kind === "linear" && t.lf !== null && t.sqft !== null)
    bits.push(item.shape === "gable" ? `${num(t.lf, 1)} ft wide, gable at ${num(Number(item.pitch), 1)}/12` : `${num(t.lf, 1)} ft × ${feetInches(Number(item.height_ft))}`);
  if (item.kind === "area" && t.perim && /slab/i.test(item.name)) bits.push(`${num(t.perim, 1)} ft perimeter`);
  if (t.bf !== null) bits.push(`${num(t.bf)} board ft`);
  if (t.unscaled) bits.push(`${t.unscaled} on sheets with no scale`);
  return bits.join(" · ");
}

export function assembly(item: TItem): string {
  const bits = [materialLabel(item.material)];
  if (item.thickness_in) bits.push(`${num(Number(item.thickness_in), 2)}"`);
  if (item.r_value) bits.push(/^r-?/i.test(item.r_value) ? item.r_value.toUpperCase().replace(/^R(?!-)/, "R-") : `R-${item.r_value}`);
  if (item.pitch) bits.push(`${num(Number(item.pitch), 1)}/12 pitch`);
  if (item.shape === "gable") bits.push("gable wall");
  return item.material || item.thickness_in || item.r_value || item.shape ? bits.join(" · ") : "";
}

/** Reads a typed length: 12'-6", 12' 6", 12.5, 150" -> feet. */
/** Inches as people write them: 5.5, .5, 5 1/2, 5-1/2, 1/2, 3.5" or 3 1/2 in. Null when it isn't a number yet. */
export function parseInches(t: string): number | null {
  const s = t.trim().replace(/[”″"]/g, "").replace(/\s*(in|inch|inches)$/i, "").trim();
  if (!s) return null;
  const m = /^(?:(\d+\.?\d*|\.\d+)|(\d+)[\s-]+(\d+)\/(\d+)|(\d+)\/(\d+))$/.exec(s);
  if (!m) return null;
  if (m[1] !== undefined) return Number(m[1]);
  if (m[2] !== undefined) return Number(m[4]) ? Number(m[2]) + Number(m[3]) / Number(m[4]) : null;
  return Number(m[6]) ? Number(m[5]) / Number(m[6]) : null;
}

export function parseLength(t: string): number | null {
  const s = t.trim().replace(/[’′]/g, "'").replace(/[”″]/g, '"');
  if (!s) return null;
  // 9'-6", 9' 6 1/2", 9'6.5"
  const fi = /^(\d+(?:\.\d+)?)\s*'\s*-?\s*([\d./ -]*?)\s*(?:"|in)?$/i.exec(s);
  if (fi) { const inch = fi[2].trim() ? parseInches(fi[2]) : 0; return inch === null ? null : Number(fi[1]) + inch / 12; }
  if (/(?:"|in|inch|inches)$/i.test(s)) { const inch = parseInches(s); if (inch !== null) return inch / 12; }
  const ft = /^(\d+(?:\.\d+)?)\s*(?:ft|feet)?$/i.exec(s);
  if (ft) return Number(ft[1]);
  return null;
}

/** A plan's scale written on the sheet: 1/4" = 1'-0", 1" = 20'. Returns feet per inch. */
export function readScale(text: string): { label: string; ftPerIn: number } | null {
  const t = text
    .replace(/[’′]/g, "'")
    .replace(/[”″“]/g, '"')
    .replace(/¼/g, "1/4").replace(/½/g, "1/2").replace(/¾/g, "3/4")
    .replace(/⅛/g, "1/8").replace(/⅜/g, "3/8").replace(/⅝/g, "5/8").replace(/⅞/g, "7/8")
    .replace(/(\d)\s*\/\s*(\d)/g, "$1/$2");
  const arch = /(\d+\/\d+|\d+(?:\.\d+)?)\s*"?\s*=\s*1\s*'\s*-?\s*0?\s*"?/g;
  const eng = /\b1\s*"\s*=\s*(\d+(?:\.\d+)?)\s*'/g;
  const found: { label: string; ftPerIn: number }[] = [];
  for (const m of t.matchAll(arch)) {
    const frac = m[1].includes("/") ? Number(m[1].split("/")[0]) / Number(m[1].split("/")[1]) : Number(m[1]);
    if (frac > 0 && frac <= 3) found.push({ label: `${m[1]}" = 1'-0"`, ftPerIn: 1 / frac });
  }
  for (const m of t.matchAll(eng)) {
    const ft = Number(m[1]);
    if (ft >= 2 && ft <= 1000) found.push({ label: `1" = ${m[1]}'`, ftPerIn: ft });
  }
  if (!found.length) return null;
  // The scale that shows up most often on the sheet (the main drawing's, not a detail's).
  const tally = new Map<string, { s: { label: string; ftPerIn: number }; n: number }>();
  for (const f of found) tally.set(f.label, { s: f, n: (tally.get(f.label)?.n ?? 0) + 1 });
  return [...tally.values()].sort((a, b) => b.n - a.n)[0].s;
}
