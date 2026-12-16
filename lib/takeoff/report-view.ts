import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadReport, type ReportData } from "@/lib/takeoff/load";
import { feetInches, isFoam, num, optOf, pitchFactor, type TItem, type TMark, type TSheet } from "@/lib/takeoff/calc";
import { assemblyFor } from "@/lib/takeoff/assemblies";
import { readSetup, type TakeoffSetup } from "@/lib/takeoff/setup";
import { defaultPricing, estimate, readPricing } from "@/lib/takeoff/pricing";
import { envelopeModel, readOverlay, type EnvelopeModel } from "@/lib/takeoff/envelope";
import { painted, readPaint, takenAssemblies, type PaintFace, type PaintOpening } from "@/lib/takeoff/paint";

// The takeoff report worked out once: for the takeoff's own report page, and (0162) the color-coded report a
// contractor attaches to a quote for their customer. `db` reads the takeoff: the user's own client, or the service
// client once a proposal link has been checked.

export type ReportView = ReportData & {
  /** The base bid's totals (options, 0169, are in `options`). */
  ocBf: number;
  ccBf: number;
  otherSqft: number;
  counts: number;
  options: { n: number; ocBf: number; ccBf: number; otherSqft: number; counts: number }[];
  unscaledSheets: TSheet[];
  est: ReturnType<typeof estimate>;
  setup: TakeoffSetup | null;
  painted: { sh: TSheet; faces: PaintFace[]; openings: PaintOpening[]; url: string | null }[];
  /** Every sheet with shapes on it, for the plan pages with the takeoff drawn in color (Dec 16 2026). */
  plans: { sh: TSheet; marks: TMark[]; url: string | null }[];
  model: EnvelopeModel | null;
  howMeasured: (id: string) => string;
  qty: (id: string) => string;
  sheetsFor: (id: string) => string;
};

export async function reportView(db: SupabaseClient, id: string): Promise<ReportView | null> {
  const r = await loadReport(db, id);
  if (!r) return null;
  const { t, items, totals, sheets } = r;
  const sums = (list: TItem[]) => ({
    ocBf: list.filter((i) => i.material === "open_cell").reduce((a, i) => a + (totals.get(i.id)?.bf ?? 0), 0),
    ccBf: list.filter((i) => i.material === "closed_cell").reduce((a, i) => a + (totals.get(i.id)?.bf ?? 0), 0),
    otherSqft: list.filter((i) => !isFoam(i.material) && i.kind !== "count").reduce((a, i) => a + (totals.get(i.id)?.sqft ?? 0), 0),
    counts: list.filter((i) => i.kind === "count").reduce((a, i) => a + (totals.get(i.id)?.count ?? 0), 0),
  });
  // The base bid's numbers; each option (0169, not on the base bid) on its own.
  const { ocBf, ccBf, otherSqft, counts } = sums(items.filter((i) => optOf(i) === 1));
  const options = [...new Set(items.map(optOf).filter((n) => n > 1))].sort((a, b) => a - b).map((n) => ({ n, ...sums(items.filter((i) => optOf(i) === n)) }));
  const unscaledSheets = sheets.filter((s) => !s.ft_per_pt && r.marks.some((m) => m.sheet_id === s.id));
  // Sets at the takeoff's yields (0135).
  const extra = t as unknown as { setup?: unknown; overlay?: unknown; pricing?: unknown };
  const est = estimate(readPricing(extra.pricing) ?? defaultPricing(), { ocBf, ccBf, otherSqft });
  // The envelope painted on the elevations, and the envelope in 3D with its volume (0135).
  const setup = readSetup(extra.setup);
  const taken = takenAssemblies(items, r.marks);
  const paintedSheets = sheets
    .map((sh) => {
      const p = readPaint((sh as unknown as { paint?: unknown }).paint);
      return p ? { sh, faces: p.faces.filter((f) => painted(f, taken)), openings: p.openings } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x && x.faces.length));
  // The plan pages: each sheet's counted shapes of items that show (reference shapes and hidden items left out).
  const shown = new Set(items.filter((i) => !i.hidden).map((i) => i.id));
  const planSheets = sheets
    .map((sh) => ({ sh, marks: r.marks.filter((m) => m.sheet_id === sh.id && !m.ref && shown.has(m.item_id) && m.points.length) }))
    .filter((x) => x.marks.length);
  const fileIds = [...new Set([...paintedSheets, ...planSheets].map((x) => x.sh.file_id))];
  const { data: fileRows } = fileIds.length
    ? await db.from("takeoff_files").select("id, path").in("id", fileIds)
    : { data: [] as { id: string; path: string }[] };
  const rows = (fileRows ?? []) as { id: string; path: string }[];
  const signed = rows.length ? (await db.storage.from("plans").createSignedUrls(rows.map((f) => f.path), 60 * 60 * 6)).data ?? [] : [];
  const urlOf = (fileId: string) => {
    const path = rows.find((f) => f.id === fileId)?.path;
    return signed.find((x) => x.path === path)?.signedUrl ?? null;
  };
  const roofPitch =
    setup?.pitch ??
    (() => {
      // The pitch over the most roof (by area), not the pitch on the most pieces: two small 3/12 pieces
      // shouldn't make a 12/12 roof look 3/12 (Dec 16 2026).
      const by = new Map<number, number>();
      for (const i of items) {
        const a = assemblyFor(i);
        if ((a !== "roof_line" && a !== "garage_roof_line") || !i.pitch) continue;
        by.set(Number(i.pitch), (by.get(Number(i.pitch)) ?? 0) + (totals.get(i.id)?.sqft ?? 0));
      }
      return by.size ? [...by.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
    })();
  const model = envelopeModel({ items, marks: r.marks, sheets, overlay: readOverlay(extra.overlay), setup, pitch: roofPitch });
  const howMeasured = (iid: string) => {
    const it = items.find((x) => x.id === iid)!;
    const tot = totals.get(iid)!;
    if (it.kind === "count") return "Count";
    if (it.kind === "linear") {
      const base = `${num(tot.lf ?? 0, 1)} ft`;
      if (!it.height_ft) return `Length: ${base}`;
      return `${base} × ${feetInches(Number(it.height_ft))}${it.deduct_sqft ? ` − ${num(it.deduct_sqft)} sq ft openings` : ""}`;
    }
    const perim = /slab/i.test(it.name) && tot.perim ? ` · ${num(tot.perim, 1)} ft perimeter` : "";
    return (it.pitch ? `Area × ${num(pitchFactor(it.pitch), 3)} (${num(Number(it.pitch), 1)}/12 pitch)` : "Area") + perim;
  };
  const qty = (iid: string) => {
    const it = items.find((x) => x.id === iid)!;
    const tot = totals.get(iid)!;
    if (it.kind === "count") return `${num(tot.count ?? 0)} each`;
    if (tot.sqft !== null) return `${num(tot.sqft)} sq ft`;
    return `${num(tot.lf ?? 0, 1)} ft`;
  };
  const sheetsFor = (iid: string) =>
    [...new Set(r.marks.filter((m) => m.item_id === iid).map((m) => sheets.find((s) => s.id === m.sheet_id)?.name ?? ""))].filter(Boolean).join(", ");
  return {
    ...r,
    ocBf,
    ccBf,
    otherSqft,
    counts,
    options,
    unscaledSheets,
    est,
    setup,
    painted: paintedSheets.map((x) => ({ ...x, url: urlOf(x.sh.file_id) })),
    plans: planSheets.map((x) => ({ ...x, url: urlOf(x.sh.file_id) })),
    model,
    howMeasured,
    qty,
    sheetsFor,
  };
}
