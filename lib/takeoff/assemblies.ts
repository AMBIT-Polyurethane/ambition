// The assemblies the takeoff AI traces: every surface that separates conditioned space from something
// that isn't conditioned. Each traced shape belongs to exactly one. From the Teachable Takeoff AI
// blueprint (Nov 9, 2026) and AMBIT's measuring guide (lib/takeoff/guide.ts). Client-safe.

import { DEFAULT_HEIGHT, TEAM_PITCH } from "@/lib/takeoff/guide";

export type AssemblyKey =
  | "slab"
  | "exterior_walls"
  | "garage_partition_walls"
  | "knee_walls"
  | "attic_demising_walls"
  | "attic_ceilings"
  | "under_decking"
  | "vaulted_ceilings"
  | "cathedral_ceilings"
  | "sloped_ceilings"
  | "roof_line"
  | "garage_roof_line"
  | "garage_ceiling"
  | "floor_over_ambient"
  | "floor_over_garage"
  | "foundation_walls"
  | "rim_joist_ambient"
  | "rim_joist_attic"
  | "garage_exterior_walls"
  | "sound_walls"
  | "sound_floors"
  | "attic_gable_walls"
  | "gable"
  | "garage_gable";

/** line = length x height; area = flat area; sloped = flat area x the pitch factor. */
export type Measure = "line" | "area" | "sloped";

export type Assembly = {
  key: AssemblyKey;
  n: number;
  label: string;
  between: string;
  measure: Measure;
  /** Slab: area and perimeter. */
  perimeter?: boolean;
  what: string;
  /** Starting height (feet) or pitch (rise per 12) when the plans don't say. */
  height?: number;
  pitch?: number;
  /** How the item starts out (the team can change it). */
  material: string | null;
  thickness_in: number | null;
  area_code: string | null;
  color: string;
};

export const ASSEMBLIES: Assembly[] = [
  {
    key: "slab", n: 1, label: "Slab", between: "Conditioned space ↔ ground (on grade)", measure: "area", perimeter: true,
    what: "The first floor slab under conditioned space. Record its area and full perimeter, including the edge between the garage and living space. Area always equals the first floor conditioned footprint; never count the second floor.",
    material: null, thickness_in: null, area_code: null, color: "#64748b",
  },
  {
    key: "exterior_walls", n: 2, label: "Exterior walls", between: "Conditioned space ↔ outdoors", measure: "line", height: DEFAULT_HEIGHT.wall,
    what: "Vertical walls that separate conditioned space from outdoors. Trace the outside face.",
    material: "open_cell", thickness_in: 5.5, area_code: "EW", color: "#2563eb",
  },
  {
    key: "garage_partition_walls", n: 3, label: "Garage partition walls", between: "Conditioned space ↔ unconditioned attached garage", measure: "line", height: DEFAULT_HEIGHT.wall,
    what: "Vertical walls between living space and an attached garage.",
    material: "fiberglass_batts", thickness_in: null, area_code: "EW", color: "#16a34a",
  },
  {
    key: "knee_walls", n: 4, label: "Knee walls", between: "Conditioned space ↔ vented attic", measure: "line", height: DEFAULT_HEIGHT.knee,
    what: "Vertical walls between conditioned space and a vented attic, plus tray or coffered ceiling risers, dormer cheek walls and bonus-room walls that face the attic over the garage. Also wherever an interior wall has a lower ceiling on one side and a higher one on the other; the height is the difference.",
    material: "open_cell", thickness_in: 5.5, area_code: "KW", color: "#9333ea",
  },
  {
    key: "attic_demising_walls", n: 5, label: "Attic demising walls", between: "Encapsulated (sealed) attic ↔ vented attic", measure: "line", height: DEFAULT_HEIGHT.demising,
    what: "Walls inside the attic that separate a spray-foamed sealed attic from vented attic space, such as over a porch or an unconditioned garage. A wall assembly: its length times its height (Jeremiah, Dec 16 2026), not a pitched gable.",
    material: "open_cell", thickness_in: 5.5, area_code: "DW", color: "#0891b2",
  },
  {
    key: "attic_ceilings", n: 6, label: "Attic ceilings", between: "Conditioned space below ↔ vented attic above", measure: "area",
    what: "Flat, horizontal ceilings under a vented attic.",
    material: "blown_fiberglass", thickness_in: null, area_code: "CL", color: "#14b8a6",
  },
  {
    key: "under_decking", n: 7, label: "Under decking", between: "Conditioned space below ↔ vented attic above, under a platform", measure: "area",
    what: "Ceiling sections under an HVAC platform or other attic decking. They can't be blown in later, so they're listed on their own.",
    material: "fiberglass_batts", thickness_in: null, area_code: "CL", color: "#92400e",
  },
  {
    key: "vaulted_ceilings", n: 8, label: "Vaulted ceilings", between: "Conditioned space ↔ vented attic behind", measure: "sloped", pitch: TEAM_PITCH,
    what: "A one-sided diagonal ceiling that is open to the attic on its back side.",
    material: "blown_fiberglass", thickness_in: null, area_code: "CL", color: "#4f46e5",
  },
  {
    key: "cathedral_ceilings", n: 9, label: "Cathedral ceilings", between: "Conditioned space ↔ vented attic behind", measure: "sloped", pitch: TEAM_PITCH,
    what: "A two-sided diagonal ceiling that is open to the attic on its back side.",
    material: "blown_fiberglass", thickness_in: null, area_code: "CL", color: "#c026d3",
  },
  {
    key: "sloped_ceilings", n: 10, label: "Sloped ceilings", between: "Conditioned space ↔ roof deck and outdoors (no attic)", measure: "sloped", pitch: TEAM_PITCH,
    what: "A one-sided diagonal ceiling where the insulation fills the cavity from drywall to roof sheathing. There is no attic behind it.",
    material: "open_cell", thickness_in: 5.5, area_code: "RL", color: "#db2777",
  },
  {
    key: "roof_line", n: 11, label: "Roof line", between: "Sealed attic ↔ outdoors", measure: "sloped", pitch: TEAM_PITCH,
    what: "The roof plane that gets spray foam when the attic is encapsulated. It stops at the exterior wall line; overhangs are not included.",
    material: "open_cell", thickness_in: 7, area_code: "RL", color: "#eab308",
  },
  {
    key: "garage_roof_line", n: 12, label: "Garage roof line", between: "Sealed attic over the garage ↔ outdoors", measure: "sloped", pitch: TEAM_PITCH,
    what: "The roof plane over the garage when the attic above the garage is encapsulated as part of the whole encapsulation.",
    material: "open_cell", thickness_in: 7, area_code: "RL", color: "#f97316",
  },
  {
    key: "garage_ceiling", n: 13, label: "Garage ceiling", between: "Garage below ↔ sealed attic above", measure: "area",
    what: "The garage ceiling under an encapsulated attic. Keep it as its own line, because the garage can't share air with the house even when insulated.",
    material: "blown_fiberglass", thickness_in: null, area_code: "CL", color: "#84cc16",
  },
  {
    key: "floor_over_ambient", n: 14, label: "Floor over ambient", between: "Conditioned space above ↔ outdoors below", measure: "area",
    what: "A floor with living space above and outdoors below: a second floor cantilevered past the first floor footprint, or a room over an open or unconditioned porch.",
    material: "closed_cell", thickness_in: 3, area_code: "FL", color: "#dc2626",
  },
  {
    key: "floor_over_garage", n: 15, label: "Floor over garage", between: "Conditioned space above ↔ unconditioned garage below", measure: "area",
    what: "A floor with living space above (for example a bonus room) and the garage below.",
    material: "closed_cell", thickness_in: 3, area_code: "FL", color: "#b45309",
  },
  {
    key: "foundation_walls", n: 16, label: "Foundation walls", between: "Conditioned space ↔ ground or outside air", measure: "line", height: DEFAULT_HEIGHT.foundation,
    what: "Basement walls, above or below grade, or stem walls of an encapsulated crawlspace.",
    material: "closed_cell", thickness_in: 2, area_code: null, color: "#57534e",
  },
  {
    key: "rim_joist_ambient", n: 17, label: "Rim joist (to ambient)", between: "Conditioned space ↔ outdoors", measure: "line", height: DEFAULT_HEIGHT.rim,
    what: "The band or rim joist between two conditioned floors, exposed to outdoors.",
    material: "closed_cell", thickness_in: 3, area_code: "RJ", color: "#e11d48",
  },
  {
    key: "rim_joist_attic", n: 18, label: "Rim joist (to attic)", between: "Conditioned space ↔ unconditioned attic", measure: "line", height: DEFAULT_HEIGHT.rim,
    what: "The band or rim joist between conditioned space and an unconditioned attic.",
    material: "closed_cell", thickness_in: 3, area_code: "RJ", color: "#7e22ce",
  },
  {
    key: "garage_exterior_walls", n: 19, label: "Garage exterior walls", between: "Attached garage ↔ outdoors", measure: "line", height: DEFAULT_HEIGHT.wall,
    what: "The garage's own outside walls, only when the estimator says the garage walls are insulated. Trace the outside face.",
    material: "fiberglass_batts", thickness_in: null, area_code: "EW", color: "#166534",
  },
  {
    key: "sound_walls", n: 20, label: "Sound walls", between: "Conditioned space ↔ conditioned space (sound only)", measure: "line", height: DEFAULT_HEIGHT.wall,
    what: "Interior partition walls that get sound insulation, only where the estimator says (around bathrooms, between bedrooms and living areas...).",
    material: "fiberglass_batts", thickness_in: null, area_code: "EW", color: "#1e3a8a",
  },
  {
    key: "sound_floors", n: 21, label: "Sound floors", between: "Conditioned floor ↔ conditioned floor (sound only)", measure: "area",
    what: "Floors between two conditioned levels that get sound insulation, only when the estimator says so.",
    material: "fiberglass_batts", thickness_in: null, area_code: "FL", color: "#38bdf8",
  },
  {
    key: "attic_gable_walls", n: 22, label: "Gable & dormer walls", between: "Sealed attic ↔ outdoors (gable ends, dormer walls)", measure: "line", height: DEFAULT_HEIGHT.demising,
    what: "The vertical triangle walls of a sealed attic: a gable end above the top plate, and a dormer's face and cheek walls. Traced on the roof plan along the base of the wall, with the roof's pitch: the triangle comes from it.",
    material: "open_cell", thickness_in: 5.5, area_code: "RL", color: "#ea580c",
  },
  {
    key: "gable", n: 23, label: "Gable (GA)", between: "Spray-foamed (sealed) attic ↔ outdoors, above the ceiling line", measure: "area",
    what: "A gable end (or a dormer face) above the ceiling line of a spray-foamed attic. Measured as an area on a scaled exterior elevation: it's its own shape, so its footage counts (unlike the elevation highlights). A gable of a vaulted, cathedral or sloped room is an exterior wall, not a gable.",
    material: "open_cell", thickness_in: 5.5, area_code: "GA", color: "#f59e0b",
  },
  {
    key: "garage_gable", n: 24, label: "Garage gable (GGA)", between: "Spray-foamed attic over the garage ↔ outdoors", measure: "area",
    what: "A gable end above the ceiling line over the garage when the garage attic is foamed. Measured as an area on a scaled exterior elevation.",
    material: "open_cell", thickness_in: 5.5, area_code: "GGA", color: "#c2410c",
  },
];

/** Measured on the exterior elevations by the estimator (gables), not traced by the AI on the plans. */
export const ELEVATION_KEYS: AssemblyKey[] = ["gable", "garage_gable"];

/** Walls traced as a line along their base, sized as a triangle from the roof pitch. */
/** Measured as a gable triangle from the roof pitch. Attic demising walls are walls (length × height), not gables (Dec 16 2026). */
export const GABLE_KEYS: AssemblyKey[] = ["attic_gable_walls"];
export const isGableKey = (k: string | null | undefined) => GABLE_KEYS.includes(k as AssemblyKey);

export const ASSEMBLY_KEYS = ASSEMBLIES.map((a) => a.key) as AssemblyKey[];
/** What the plan-reading AI may trace (the elevation gables are measured by the estimator). */
export const AI_ASSEMBLY_KEYS = ASSEMBLY_KEYS.filter((k) => !ELEVATION_KEYS.includes(k));
export const assemblyOf = (k: string | null | undefined) => ASSEMBLIES.find((a) => a.key === k) ?? null;

/** Items made before items carried their assembly: the assembly from the name ("Exterior walls · 9'-0""). */
const BY_NAME: [RegExp, AssemblyKey][] = [
  [/\(GGA\)|^garage gable/i, "garage_gable"],
  [/\(GA\)|^gables?$/i, "gable"],
  [/^garage roof/i, "garage_roof_line"],
  [/^garage ceiling/i, "garage_ceiling"],
  [/^garage (partition|common|house)/i, "garage_partition_walls"],
  [/^garage (exterior|outside)/i, "garage_exterior_walls"],
  [/^exterior wall/i, "exterior_walls"],
  [/^knee wall/i, "knee_walls"],
  [/^(attic )?demising/i, "attic_demising_walls"],
  [/^(gable|dormer)/i, "attic_gable_walls"],
  [/^attic ceiling/i, "attic_ceilings"],
  [/^under deck/i, "under_decking"],
  [/^vault/i, "vaulted_ceilings"],
  [/^cathedral/i, "cathedral_ceilings"],
  [/^sloped/i, "sloped_ceilings"],
  [/^roof ?line/i, "roof_line"],
  [/^floor over garage/i, "floor_over_garage"],
  [/^floor over (outdoors|ambient|porch|crawl|basement)/i, "floor_over_ambient"],
  [/^foundation wall/i, "foundation_walls"],
  [/^rim joist (to )?(outdoors|ambient)/i, "rim_joist_ambient"],
  [/^rim joist (to )?attic/i, "rim_joist_attic"],
  [/^slab/i, "slab"],
  [/^sound wall/i, "sound_walls"],
  [/^sound floor/i, "sound_floors"],
];

/** The item's assembly: the one it carries, or the one its name says. */
export function assemblyFor(it: { assembly?: string | null; name: string }): AssemblyKey | null {
  if (it.assembly && assemblyOf(it.assembly)) return it.assembly as AssemblyKey;
  const n = it.name.trim();
  return BY_NAME.find(([re]) => re.test(n))?.[1] ?? null;
}

/** Every assembly has its own color on the plan (exterior walls blue, garage partition walls green, roof line yellow...). */
export function colorOf(it: { assembly?: string | null; name: string; color: string }): string {
  return assemblyOf(assemblyFor(it))?.color ?? it.color;
}

/** For the prompt: one line per assembly. */
export function assemblyCatalogText(): string {
  const how = { line: "line (length × height)", area: "polygon (flat area)", sloped: "polygon (flat area × pitch factor)" } as const;
  return ASSEMBLIES.filter((a) => !ELEVATION_KEYS.includes(a.key)).map((a) => `${a.n}. ${a.key} — ${a.label}. Between: ${a.between}. Traced as: ${how[a.measure]}${a.perimeter ? ", plus its full perimeter" : ""}. ${a.what}`).join("\n");
}

export const ASSEMBLY_GUIDE = `An assembly is a surface that separates CONDITIONED space from something that isn't conditioned. Every traced shape belongs to exactly one assembly.
Ask two questions about every surface:
1. Is there conditioned space on one side? If not, skip it.
2. What is on the other side? The answer picks the assembly.
Interior walls and floors between two conditioned spaces are never assemblies.

Picking the assembly. If you're unsure which one fits, work out what is on each side of the surface first; that decides it. Common confusions:
- Vaulted or sloped: is there attic air behind it (vaulted), or is the cavity filled to the roof deck (sloped)?
- Attic ceiling or garage ceiling: a garage ceiling is only an assembly when the attic above it is sealed. Under a vented attic it doesn't separate conditioned space from anything, so it's skipped.
- Floor over garage or floor over ambient: check what is below. Garage = floor over garage; outdoors, an open porch, or a crawlspace or basement outside the envelope = floor over ambient.
- Garage exterior walls, sound walls and sound floors are traced ONLY when the estimator's job answers say so.
- Gables: a gable facing outdoors from a vaulted, cathedral or sloped room is an exterior wall. A gable above the ceiling line of a spray-foamed attic is a Gable (GA), or a Garage gable (GGA) over the garage; the estimator measures those as areas on the scaled elevations, so don't trace them.
- Small shed or decorative roofs that kick out past the living space (porch sheds, bay or window roofs) are not insulated: no roof line, demising wall or gable for them.

Default heights and pitches when the plans don't say: 9 ft exterior and garage partition walls; 4 ft knee walls; 6 ft attic demising walls; 8 ft foundation walls; 11.25 in (a 2x12) rim joists; 10/10 pitch (= 12 rise per 12, slope factor 1.414) for vaulted, cathedral and sloped ceilings and roof lines. Always replace a default with the plan's real number, and say in notes when a default was used.`;
