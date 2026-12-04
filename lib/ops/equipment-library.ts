// AMBIT-OPS equipment library: AMBIT's built-in list of makes and models (from the Insulation Equipment Master,
// Dec 2026), plus whatever a contractor or AMBIT adds (ops_equipment_catalog, 0138). Client-safe.
import data from "./equipment-library.json";
import type { EquipKind } from "./equipment";

export type LibEntry = { kind: EquipKind; make: string; series: string | null; model: string | null; spec: string | null; own?: boolean };

export const LIBRARY: LibEntry[] = (data as [EquipKind, string, string | null, string | null, string | null][]).map(([kind, make, series, model, spec]) => ({ kind, make, series, model, spec }));

/** How a make and model reads on the screen ("Graco Reactor 3 E-30"). */
export const modelText = (e: Pick<LibEntry, "series" | "model">) => [e.series && !/^(pickup|chassis cab|van|heavy duty|enclosed|utility)/i.test(e.series) ? e.series : null, e.model].filter(Boolean).join(" ");
export const entryText = (e: LibEntry) => [e.make, modelText(e)].filter(Boolean).join(" ");

/** Search one kind's list (and the contractor's own additions): every word has to match. */
export function searchLibrary(kind: EquipKind, q: string, extra: LibEntry[] = [], limit = 40): LibEntry[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const pool = [...extra.filter((e) => e.kind === kind), ...LIBRARY.filter((e) => e.kind === kind)];
  const hit = words.length ? pool.filter((e) => words.every((w) => `${e.make} ${e.series ?? ""} ${e.model ?? ""} ${e.spec ?? ""}`.toLowerCase().includes(w))) : pool;
  return hit.slice(0, limit);
}
