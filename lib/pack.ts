// Items sold one at a time that also come in packs (0174): VB22X48 rafter vents, 50 per bundle.
// The item's unit is "each" (stock is counted one at a time and the price is per piece); the pack is a shortcut:
// "2 bundles" is ordered as 100. Nothing is ever stored in packs.

export type Pack = { n: number; unit: string };

/** The pack an item comes in, or null (pack_qty 2 or more). */
export function packOf(p: { pack_qty?: number | null; pack_unit?: string | null } | null | undefined): Pack | null {
  const n = Number(p?.pack_qty);
  if (!Number.isFinite(n) || n < 2) return null;
  return { n: Math.round(n), unit: (p?.pack_unit || "pack").trim().toLowerCase() || "pack" };
}

export const plural = (n: number, word: string) => (n === 1 ? word : /(s|x|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`);

/** "2 bundles", "2 bundles + 10", "10" for a quantity of single pieces. */
export function packText(qty: number, pack: Pack, single = "each"): string {
  const whole = Math.floor(qty / pack.n + 1e-9);
  const rest = Math.round(qty - whole * pack.n);
  if (!whole) return `${rest} ${single}`;
  return `${whole} ${plural(whole, pack.unit)}${rest ? ` + ${rest}` : ""}`;
}

/** "Bundle of 50" */
export const packLabel = (pack: Pack) => `${pack.unit.replace(/^\w/, (c) => c.toUpperCase())} of ${pack.n}`;
