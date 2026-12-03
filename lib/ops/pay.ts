// Installer pay (0134): pay type, and for piece rate / per sq ft / per set a table of rates by product,
// unit and depth or R-value. A trip's piece pay is worked out from its work and split between its piece-rate
// installers by percent (piece rate isn't doubled when two ride the truck: it's split). Client-safe.

export const PAY_TYPES = [
  { key: "hourly", label: "Hourly" },
  { key: "piece", label: "Piece rate" },
  { key: "psf", label: "Per sq ft (PSF)" },
  { key: "per_set", label: "Per set" },
  { key: "other", label: "Other" },
] as const;
export type PayType = (typeof PAY_TYPES)[number]["key"];

/** Everything that can be installed (and removal, a service with no inventory). */
export const PAY_ITEMS = [
  { key: "closed_cell", label: "Closed cell foam", by: "depth" },
  { key: "open_cell", label: "Open cell foam", by: "depth" },
  { key: "roof_foam", label: "Roofing foam", by: "depth" },
  { key: "blown_attic", label: "Blow-in attic (loose fill)", by: "r" },
  { key: "blown_walls", label: "Net and blow walls (dense pack)", by: "depth" },
  { key: "netting", label: "Netting / BIBS mesh", by: "none" },
  { key: "batts", label: "Batts", by: "r" },
  { key: "removal", label: "Insulation removal", by: "none" },
  { key: "air_seal", label: "Air sealing", by: "none" },
  { key: "coating", label: "Coating", by: "none" },
  { key: "other", label: "Other (type it)", by: "none" },
] as const;
export type PayItem = (typeof PAY_ITEMS)[number]["key"];

export const PAY_UNITS = [
  { key: "sqft", label: "Per sq ft" },
  { key: "set", label: "Per set" },
  { key: "bf", label: "Per board foot" },
  { key: "bag", label: "Per bag" },
  { key: "lf", label: "Per linear ft" },
  { key: "flat", label: "Flat per job" },
  { key: "hour", label: "Per hour" },
  { key: "each", label: "Each" },
] as const;
export type PayUnit = (typeof PAY_UNITS)[number]["key"];

/** Units that make sense for each item (the first is the usual one). */
export const UNITS_FOR: Record<PayItem, PayUnit[]> = {
  closed_cell: ["sqft", "set", "bf"],
  open_cell: ["sqft", "set", "bf"],
  roof_foam: ["sqft", "set", "bf"],
  blown_attic: ["sqft", "bag", "flat"],
  blown_walls: ["sqft", "bag"],
  netting: ["sqft", "lf"],
  batts: ["sqft", "bag"],
  removal: ["sqft", "bag", "hour", "flat"],
  air_seal: ["hour", "flat", "each"],
  coating: ["sqft", "flat"],
  other: ["sqft", "set", "bf", "bag", "lf", "flat", "hour", "each"],
};

/** One row of an installer's rate table. depth: inches; r: an R-value ("R-38") or "all". */
export type PayRate = { id: string; item: PayItem; label?: string; unit: PayUnit; depth: number | null; r: string | null; rate: number };
export type CrewPay = { pay_type: PayType; hourly_rate: number | null; pay_note: string | null; rates: PayRate[] };

export const itemLabel = (r: Pick<PayRate, "item" | "label">) => (r.item === "other" ? r.label || "Other" : PAY_ITEMS.find((x) => x.key === r.item)?.label ?? r.item);
export const unitLabel = (u: string) => PAY_UNITS.find((x) => x.key === u)?.label ?? u;
export const payTypeLabel = (t: string) => PAY_TYPES.find((x) => x.key === t)?.label ?? t;
export const isPiece = (t: string | null | undefined) => !!t && t !== "hourly";

const num = (v: unknown, lo: number, hi: number) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[$,\s"]/g, ""));
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 10000) / 10000 : null;
};
/** "R38", "r-38", "38" -> "R-38"; "all" stays. */
export const cleanR = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/^all$/i.test(s)) return "all";
  const m = /(\d{1,2}(?:\.\d)?)/.exec(s);
  return m ? `R-${m[1]}` : null;
};

/** A pay setup as saved: known types and units, numbers in range, at most 120 rows. */
export function cleanPay(v: unknown): CrewPay {
  const o = (v ?? {}) as Record<string, unknown>;
  const pay_type = (PAY_TYPES.some((x) => x.key === o.pay_type) ? o.pay_type : "hourly") as PayType;
  const rates: PayRate[] = (Array.isArray(o.rates) ? o.rates : [])
    .map((x, i) => {
      const r = (x ?? {}) as Record<string, unknown>;
      const item = (PAY_ITEMS.some((p) => p.key === r.item) ? r.item : "other") as PayItem;
      const unit = (PAY_UNITS.some((u) => u.key === r.unit) ? r.unit : UNITS_FOR[item][0]) as PayUnit;
      const by = PAY_ITEMS.find((p) => p.key === item)!.by;
      return {
        id: String(r.id ?? `r${i}`).slice(0, 40),
        item,
        label: item === "other" ? String(r.label ?? "").trim().slice(0, 60) : undefined,
        unit,
        depth: by === "depth" ? num(r.depth, 0.25, 30) : null,
        r: by === "r" ? cleanR(r.r) : null,
        rate: num(r.rate, 0, 100000) ?? 0,
      };
    })
    .filter((r) => r.rate > 0 || r.item)
    .slice(0, 120);
  return {
    pay_type,
    hourly_rate: num(o.hourly_rate, 0, 1000),
    pay_note: String(o.pay_note ?? "").trim().slice(0, 300) || null,
    rates: pay_type === "hourly" ? [] : rates,
  };
}

// ------------------------------------------------------------------ a trip's piece pay
/** The work on a trip, line by line (sold numbers, or what the crew logged when they have). */
export type PayWork = { kind: string; name: string; sqft: number; depth: number | null; r: number | null; units: number; unit: string | null; bf: number; hours: number; framing: string | null };
export type PayLine = { what: string; qty: number; unit: PayUnit; rate: number; amount: number; note?: string };

const ITEM_FOR = (w: PayWork): PayItem | null => {
  if (w.kind === "foam_cc") return "closed_cell";
  if (w.kind === "foam_oc") return "open_cell";
  if (w.kind === "foam_roof") return "roof_foam";
  if (w.kind === "blown") return w.framing ? "blown_walls" : "blown_attic";
  if (w.kind === "bibs_mesh") return "netting";
  if (w.kind === "batt") return "batts";
  if (w.kind === "removal") return "removal";
  if (w.kind === "air_seal") return "air_seal";
  if (w.kind === "coating" || w.kind === "intumescent") return "coating";
  return null;
};
const fmtQty = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** What one installer's rates pay for this work (before the split). */
export function piecePay(pay: CrewPay, work: PayWork[]): { total: number; lines: PayLine[]; unpriced: string[] } {
  const lines: PayLine[] = [];
  const unpriced: string[] = [];
  const flatDone = new Set<string>();
  for (const w of work) {
    const item = ITEM_FOR(w);
    if (!item) continue;
    const rows = pay.rates.filter((r) => r.item === item && r.rate > 0);
    if (!rows.length) {
      unpriced.push(w.name);
      continue;
    }
    // The closest depth (foam, dense pack) or the same R-value ("all" covers every R-value).
    const byDepth = (rs: PayRate[]) => {
      if (w.depth === null) return rs.find((r) => r.depth === null) ?? rs[0];
      return [...rs].sort((a, b) => Math.abs((a.depth ?? 0) - w.depth!) - Math.abs((b.depth ?? 0) - w.depth!))[0];
    };
    const byR = (rs: PayRate[]) => rs.find((r) => w.r !== null && r.r === `R-${w.r}`) ?? rs.find((r) => r.r === "all" || r.r === null) ?? null;
    const pick = (unit: PayUnit) => {
      const rs = rows.filter((r) => r.unit === unit);
      if (!rs.length) return null;
      const by = PAY_ITEMS.find((p) => p.key === item)!.by;
      return by === "depth" ? byDepth(rs) : by === "r" ? byR(rs) : rs[0];
    };
    const order: PayUnit[] = ["sqft", "bf", "set", "bag", "lf", "hour", "each", "flat"];
    let done = false;
    for (const unit of order) {
      const r = pick(unit);
      if (!r) continue;
      const qty = unit === "sqft" ? w.sqft : unit === "bf" ? w.bf : unit === "set" || unit === "bag" || unit === "each" ? w.units : unit === "hour" ? w.hours : unit === "lf" ? w.sqft : 1;
      if (unit === "flat") {
        if (flatDone.has(r.id)) {
          done = true;
          break;
        }
        flatDone.add(r.id);
      } else if (!(qty > 0)) continue;
      const note = r.depth !== null && w.depth !== null && Math.abs(r.depth - w.depth) > 0.01 ? `rate for ${r.depth}"` : undefined;
      lines.push({ what: w.name, qty: unit === "flat" ? 1 : qty, unit, rate: r.rate, amount: Math.round((unit === "flat" ? r.rate : qty * r.rate) * 100) / 100, note });
      done = true;
      break;
    }
    if (!done) unpriced.push(w.name);
  }
  return { total: Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100, lines, unpriced };
}

/** Each piece-rate installer's share: the percent set on the trip, else an even split. */
export function splits(crew: { crew_id: string; pay_pct: number | null; piece: boolean }[]): Map<string, number> {
  const piece = crew.filter((c) => c.piece);
  const out = new Map<string, number>();
  if (!piece.length) return out;
  const set = piece.filter((c) => c.pay_pct !== null);
  if (set.length === piece.length) for (const c of piece) out.set(c.crew_id, Number(c.pay_pct));
  else {
    const left = Math.max(0, 100 - set.reduce((s, c) => s + Number(c.pay_pct), 0));
    const even = left / (piece.length - set.length);
    for (const c of piece) out.set(c.crew_id, c.pay_pct !== null ? Number(c.pay_pct) : Math.round(even * 100) / 100);
  }
  return out;
}

export const payLineText = (l: PayLine) => `${l.what}: ${l.unit === "flat" ? "flat" : `${fmtQty(l.qty)} ${l.unit === "sqft" ? "sq ft" : l.unit === "bf" ? "bd ft" : l.unit}`} × $${l.rate.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}${l.note ? ` (${l.note})` : ""}`;
