// The customer's proposal (what ops_proposal returns), shared by the proposal page and its PDF.

import { DEFAULT_WORK_AREAS, type WorkArea } from "@/lib/ops/defaults";

export type PLine = {
  id: string;
  option_id: string | null;
  area_code: string | null;
  kind: string;
  name: string;
  detail: string | null;
  measure: string;
  sqft: number | null;
  lf: number | null;
  qty: number | null;
  bf: number | null;
  depth_in: number | null;
  r_value: number | null;
  price: number;
  product_id: string | null;
  /** 0137: the line's description (what the customer reads under it), and a custom entry's SKU and rate. */
  description?: string | null;
  sku?: string | null;
  rate?: number | null;
  unit?: string | null;
};

export type Proposal = {
  quote: {
    id: string;
    number: number;
    title: string | null;
    status: "draft" | "sent" | "viewed" | "signed" | "declined";
    intro: string | null;
    terms: string | null;
    valid_until: string | null;
    sent_at: string | null;
    tax_rate: number | null;
    tax_exempt: boolean;
    deposit_pct: number | null;
    /**
     * The customer's totals. surcharge (0161): set only when the contractor shows it as its own line; when it's built
     * into the prices, the prices here (and on the lines) already have it and there's no surcharge to show.
     * discount (0163): its description and %; each price is before it, and its amount is in each option and add-on.
     */
    totals: {
      options?: Record<string, { price: number; discount?: number; surcharge?: number; tax: number; total: number; deposit: number; min_adj: number }>;
      addons?: Record<string, { price: number; discount?: number; surcharge?: number; tax: number; total: number }>;
      surcharge?: { pct: number; label: string } | null;
      discount?: { pct: number; label: string } | null;
    };
    signed_at: string | null;
    signed_name: string | null;
    signature: string | null;
    signed_option_id: string | null;
    signed_addons: string[] | null;
    signed_total: number | null;
    declined_at: string | null;
    bid_style?: "lump" | "lines" | null;
    /** 0162: a color-coded takeoff report is attached (opened at /p/[token]/report). */
    report?: boolean;
  };
  company: { name: string; logo_path: string | null; phone: string | null; email: string | null; website: string | null; address: string | null; license_no: string | null; color: string | null; show_line_prices: boolean; work_areas: WorkArea[] | null };
  customer: { name: string; email: string | null; phone: string | null } | null;
  property: { street: string | null; city: string | null; state: string | null; zip: string | null } | null;
  options: { id: string; name: string; note: string | null; scope?: string | null }[];
  lines: PLine[];
  /** Made from a Quick-Bid (0164): the building for the cover (the 3D envelope and the cutouts). Added by the server. */
  envelope?: import("@/lib/takeoff/quick").QuickBid | null;
};

export function proposalOf(raw: unknown): Proposal | null {
  if (!raw || typeof raw !== "object" || !(raw as Proposal).quote) return null;
  const p = raw as Proposal;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    ...p,
    quote: { ...p.quote, tax_rate: num(p.quote.tax_rate), deposit_pct: num(p.quote.deposit_pct), signed_total: num(p.quote.signed_total), totals: p.quote.totals ?? {} },
    lines: (p.lines ?? []).map((l) => ({ ...l, price: Number(l.price ?? 0), sqft: num(l.sqft), lf: num(l.lf), qty: num(l.qty), bf: num(l.bf), depth_in: num(l.depth_in), r_value: num(l.r_value) })),
  };
}

/** Is this a lump sum proposal (one price and one description per option)? */
export const isLump = (p: Pick<Proposal, "quote">) => p.quote.bid_style === "lump";

type ScopeLine = { kind: string; name: string; description?: string | null; area_code: string | null; depth_in: number | null; r_value: number | null };
const inch = (d: number) => (Number.isInteger(d) ? String(d) : String(Math.round(d * 100) / 100));
/** One line of a lump sum scope: the line's own wording, else its name, depth or R-value and work area. */
export function scopeLine(l: ScopeLine, areas: WorkArea[] | null): string {
  const own = (l.description ?? "").trim();
  if (own) return own;
  const foam = l.kind.startsWith("foam");
  const what = foam && l.depth_in ? `${inch(l.depth_in)}" ${l.name}` : l.r_value ? `${l.name}, R-${l.r_value}` : l.name;
  const area = areaNameOf(areas, l.area_code);
  return `${what}${area ? ` at the ${area.toLowerCase()}` : ""}.`;
}
/** A lump sum option's scope of work: its own (typed), else one line per line of work (credits are shown apart). */
export function scopeText(scope: string | null | undefined, lines: ScopeLine[], areas: WorkArea[] | null): string {
  const own = (scope ?? "").trim();
  if (own) return own;
  return lines.filter((l) => l.kind !== "credit").map((l) => scopeLine(l, areas)).join("\n");
}

export const areaNameOf = (areas: WorkArea[] | null, code: string | null) => (code ? (areas ?? DEFAULT_WORK_AREAS).find((a) => a.code === code)?.name ?? code : null);

/** Lines grouped by work area, in the contractor's work-area order. */
export function groupByArea(lines: PLine[], areas: WorkArea[] | null) {
  const order = (areas ?? DEFAULT_WORK_AREAS).map((a) => a.code);
  const groups = new Map<string, PLine[]>();
  for (const l of lines) {
    const k = l.area_code ?? "";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(l);
  }
  return [...groups.entries()]
    .sort((a, b) => (order.indexOf(a[0]) < 0 ? 98 : order.indexOf(a[0])) - (order.indexOf(b[0]) < 0 ? 98 : order.indexOf(b[0])))
    .map(([code, ls]) => ({ code: code || null, name: areaNameOf(areas, code || null) ?? "Other", lines: ls, total: ls.reduce((a, l) => a + l.price, 0) }));
}

export const isExpired = (p: Proposal) => !!p.quote.valid_until && p.quote.valid_until < new Date().toISOString().slice(0, 10) && ["sent", "viewed"].includes(p.quote.status);
