// ADC items sold one at a time that also come in packs (0174, VB22X48: 50 per bundle). Shared by server pages and
// client components, so it lives outside the "use client" files.

/** A price per piece can be a fraction of a cent ($0.836). */
export const usdEach = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** Pieces in a pack and what it's called, or null. */
export type AdcPack = { n: number; unit: string } | null;
export const adcPack = (i: { pack_qty?: number | null; pack_unit?: string | null }): AdcPack =>
  i.pack_qty && i.pack_qty > 1 ? { n: i.pack_qty, unit: i.pack_unit || "pack" } : null;
