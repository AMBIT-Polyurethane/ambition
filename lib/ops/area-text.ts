// What a product says on a proposal, by work area (0144): "5.5" Open Cell Spray Foam insulation at all exterior
// walls." Each product keeps its own wording per work area code, plus "*" for any other work area, with
// placeholders filled from the quote line: {depth} {r} {area} {product}. Spray foam has built-in wording until
// the contractor saves their own.

export type AreaTexts = Record<string, string>;
export const ANY_AREA = "*";

const OC = "Open Cell Spray Foam insulation";
const CC = "Closed Cell Spray Foam insulation";

/** Built-in wording for spray foam (Jeremiah, Dec 7 2026). */
export function builtInAreaText(kind: string, code: string | null): string | null {
  const what = kind === "foam_oc" ? OC : kind === "foam_cc" ? CC : null;
  if (!what) return null;
  if (code === "EW") return `{depth}" ${what} at all exterior walls.`;
  if (code === "RL") return `{depth}" ${what} at all roofline and associated assemblies.`;
  return `{depth}" ${what} at the {area}.`;
}

export function areaTextsOf(raw: unknown): AreaTexts {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: AreaTexts = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === "string" && v.trim()) out[k] = v;
  return out;
}

/** The wording for this product in this work area: its own for the area, its own for any area, else built-in. */
export function areaTemplate(p: { kind: string; area_descriptions?: AreaTexts | null } | null, code: string | null): string | null {
  if (!p) return null;
  const own = p.area_descriptions ?? {};
  return (code && own[code]) || own[ANY_AREA] || builtInAreaText(p.kind, code);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const inchStr = (d: number) => (Number.isInteger(d) ? String(d) : String(Math.round(d * 100) / 100));

/** Typed wording back into a template: this line's depth and R-value become {depth} and {r}, so it fits any depth.
 * With `area` (saving for every work area), that work area's name becomes {area}. */
export function toTemplate(text: string, v: { depth?: number | null; r?: number | null; area?: string | null }): string {
  let t = text;
  if (v.area && v.area.trim().length > 2) t = t.replace(new RegExp(`\\b${esc(v.area.trim())}\\b`, "gi"), "{area}");
  if (v.depth) t = t.replace(new RegExp(`(?<![\\d.])${esc(inchStr(v.depth))}(?=\\s*(?:"|”|''|-?\\s?inch|in\\b))`, "g"), "{depth}");
  if (v.r) t = t.replace(new RegExp(`\\bR-?\\s?${esc(String(v.r))}\\b`, "gi"), "{r}");
  return t;
}
