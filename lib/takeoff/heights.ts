// Wall heights from the elevations (Dec 15 2026): floor plans often show no wall height, so the AI started every
// wall at the 9' default even when the exterior elevations spelled it out (FIRST FLOOR 0'-0", 10' PLATE 10'-1 1/8",
// SECOND FLOOR 11'-1 3/4", 2ND FLOOR CLG PLATE 20'-2 7/8"). The cross-sheet check settles those heights; this puts
// them on the wall and rim items, floor by floor. Pure: the workspace turns the plan into one undo step.

import { assemblyFor, assemblyOf, type AssemblyKey } from "@/lib/takeoff/assemblies";
import { DEFAULT_HEIGHT } from "@/lib/takeoff/guide";
import { feetInches, type TItem, type TMark } from "@/lib/takeoff/calc";

export type SettledHeight = { what: string; height_ft: number; sheets: string[] };
export type Level = 1 | 2 | 3;
export type LevelHeights = { walls: Partial<Record<Level, number>>; rim: number | null };

/** Which floor a sheet or a note is about ("first floor", "2nd floor plan", "upper level"). */
export function levelOf(text: string | null | undefined): Level | null {
  const t = (text ?? "").toLowerCase();
  if (/\b(third|3rd)\b/.test(t)) return 3;
  if (/\b(second|2nd|upper)\b/.test(t)) return 2;
  if (/\b(first|1st|main|ground)\b/.test(t)) return 1;
  return null;
}

/** The wall height of each floor and the rim (floor system) depth, from what the cross-sheet check settled. */
export function levelHeights(hs: SettledHeight[]): LevelHeights {
  const walls: Partial<Record<Level, number>> = {};
  const exact: Partial<Record<Level, boolean>> = {};
  let rim: number | null = null;
  for (const h of hs) {
    const what = h.what.toLowerCase();
    const ft = Number(h.height_ft);
    if (!Number.isFinite(ft) || ft <= 0) continue;
    if (/\b(rim|band)\b|floor system|floor framing|floor joist/.test(what)) {
      if (ft >= 0.5 && ft <= 2.5 && rim === null) rim = ft;
      continue;
    }
    // A wall height, not a level datum, a ceiling, a garage's own plate or a footing.
    if (!/\bwalls?\b|\bplate\b/.test(what) || /garage|footing|foundation|ceiling|clg|knee|vault|tray|tall|level above|datum/.test(what)) continue;
    const lv = levelOf(what);
    if (!lv || ft < 6 || ft > 16) continue;
    const isWall = /\bwalls?\b/.test(what);
    if (walls[lv] === undefined || (isWall && !exact[lv])) {
      walls[lv] = ft;
      exact[lv] = isWall;
    }
  }
  return { walls, rim };
}

const WALLS: AssemblyKey[] = ["exterior_walls", "garage_exterior_walls", "garage_partition_walls", "sound_walls"];
const RIMS: AssemblyKey[] = ["rim_joist_ambient", "rim_joist_attic"];
const near = (a: number | null | undefined, b: number) => a !== null && a !== undefined && Math.abs(Number(a) - b) < 0.02;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** "Exterior walls · 9'-0"" -> "Exterior walls · 10'-1"" (or the height added when the name has none). */
export function withHeight(name: string, ft: number): string {
  const h = feetInches(ft);
  return / · \d+'-\d+"$/.test(name) ? name.replace(/ · \d+'-\d+"$/, ` · ${h}`) : `${name} · ${h}`;
}

export type HeightPlan = {
  edits: { id: string; before: Partial<TItem>; after: Partial<TItem> }[];
  newItems: { item: TItem; marks: TMark[] }[];
  moves: { id: string; from: string; to: string }[];
  /** For the message: "Exterior walls → 10'-1"". */
  said: string[];
};

/**
 * Wall and rim items still at the starting height take the plan's height for their floor. An item with shapes on
 * two floors is split: the floor with the most shapes keeps the item, the other floor's shapes move to an item at
 * that floor's height. Items someone set to another height are left alone.
 */
export function planLevelHeights(o: {
  items: TItem[];
  marks: TMark[];
  sheets: { id: string; name: string | null; ai?: { read: { level?: string | null } } | null }[];
  heights: SettledHeight[];
  newId: () => string;
}): HeightPlan {
  const lh = levelHeights(o.heights);
  const out: HeightPlan = { edits: [], newItems: [], moves: [], said: [] };
  const levelOfSheet = new Map(o.sheets.map((s) => [s.id, levelOf(s.ai?.read.level) ?? levelOf(s.name)]));
  let sort = Math.max(0, ...o.items.map((i) => i.sort));
  for (const it of o.items) {
    if (it.kind !== "linear" || it.shape === "gable") continue;
    const a = assemblyFor(it);
    if (!a) continue;
    const isRim = RIMS.includes(a);
    if (!isRim && !WALLS.includes(a)) continue;
    const start = isRim ? DEFAULT_HEIGHT.rim : DEFAULT_HEIGHT.wall;
    if (!near(it.height_ft, start)) continue;
    const mine = o.marks.filter((m) => m.item_id === it.id && !m.ref);
    if (!mine.length) continue;
    if (isRim) {
      if (lh.rim === null || near(lh.rim, Number(it.height_ft))) continue;
      out.edits.push({ id: it.id, before: { height_ft: it.height_ft, name: it.name }, after: { height_ft: r4(lh.rim), name: withHeight(it.name, lh.rim) } });
      out.said.push(`${assemblyOf(a)?.label ?? it.name} → ${feetInches(lh.rim)}`);
      continue;
    }
    // The shapes by floor (shapes on a sheet with no floor go with the item's main floor).
    const byLevel = new Map<Level, TMark[]>();
    const loose: TMark[] = [];
    for (const m of mine) {
      const lv = levelOfSheet.get(m.sheet_id) ?? null;
      if (lv && lh.walls[lv] !== undefined) byLevel.set(lv, [...(byLevel.get(lv) ?? []), m]);
      else loose.push(m);
    }
    if (!byLevel.size) continue;
    const levels = [...byLevel.entries()].sort((x, y) => y[1].length - x[1].length || x[0] - y[0]);
    const [mainLv] = levels[0];
    const mainFt = lh.walls[mainLv]!;
    if (!near(mainFt, Number(it.height_ft))) {
      out.edits.push({ id: it.id, before: { height_ft: it.height_ft, name: it.name }, after: { height_ft: r4(mainFt), name: withHeight(it.name, mainFt) } });
      out.said.push(`${assemblyOf(a)?.label ?? it.name}${levels.length > 1 ? ` (floor ${mainLv})` : ""} → ${feetInches(mainFt)}`);
    }
    for (const [lv, ms] of levels.slice(1)) {
      const ft = lh.walls[lv]!;
      if (near(ft, mainFt)) continue;
      const same = o.items.find((x) => x.id !== it.id && x.kind === "linear" && assemblyFor(x) === a && near(x.height_ft, ft) && (x.option_no ?? null) === (it.option_no ?? null))
        ?? out.newItems.find((x) => assemblyFor(x.item) === a && near(x.item.height_ft, ft))?.item;
      let to = same?.id;
      if (!to) {
        const label = assemblyOf(a)?.label ?? it.name.replace(/ · .*$/, "");
        const item: TItem = { ...it, id: o.newId(), name: withHeight(`${label} · floor ${lv}`, ft), height_ft: r4(ft), sort: ++sort };
        out.newItems.push({ item, marks: [] });
        to = item.id;
      }
      for (const m of ms) out.moves.push({ id: m.id, from: it.id, to });
      out.said.push(`${assemblyOf(a)?.label ?? it.name} (floor ${lv}) → ${feetInches(ft)}`);
    }
  }
  return out;
}
