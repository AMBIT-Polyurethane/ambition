// Painting the envelope on the exterior elevations (0135): for the bid packet, each elevation shows the
// insulated surfaces in the takeoff's colors with the windows and doors cut out. It's a picture only:
// nothing is measured from it. Client-safe (types and what's drawn); the AI call is in ai-actions.

import { assemblyFor, assemblyOf, type AssemblyKey } from "@/lib/takeoff/assemblies";
import type { Pt, TItem, TMark } from "@/lib/takeoff/calc";

/**
 * What can be painted on an elevation. "attic_gable" is a gable end above the ceiling line of a foamed attic
 * (GA), "garage_gable" one over the garage (GGA). The person can draw any of these by hand.
 */
export const PAINT_KEYS = ["exterior_walls", "garage_exterior_walls", "rim_joist_ambient", "foundation_walls", "roof_line", "garage_roof_line", "attic_gable", "garage_gable", "floor_over_ambient"] as const;
export type PaintKey = (typeof PAINT_KEYS)[number];
/** What the AI paints (its answer format lists these). */
export const AI_PAINT_KEYS: PaintKey[] = ["exterior_walls", "garage_exterior_walls", "rim_joist_ambient", "foundation_walls", "roof_line", "garage_roof_line", "attic_gable"];

/** hand: drawn by a person. Those always show, whatever the takeoff has. */
export type PaintFace = { assembly: PaintKey; level: string; points: Pt[]; hand?: boolean };
export type PaintOpening = { kind: "window" | "door" | "garage_door"; points: Pt[] };
/** edited / edited_by: when someone last fixed the highlights by hand (a picture only: no footage changes). */
export type SheetPaint = { v: 1; at: string; model: string; faces: PaintFace[]; openings: PaintOpening[]; cost_cents?: number; edited?: string; edited_by?: string | null };

/** What each kind of highlight is called on screen. */
export const PAINT_LABEL: Record<PaintKey, string> = {
  exterior_walls: "Exterior wall",
  garage_exterior_walls: "Garage wall",
  rim_joist_ambient: "Rim joist",
  foundation_walls: "Foundation wall",
  roof_line: "Roof line",
  garage_roof_line: "Garage roof line",
  attic_gable: "Gable (GA)",
  garage_gable: "Garage gable (GGA)",
  floor_over_ambient: "Cold floor",
};

export const paintColorKey = (k: PaintKey): AssemblyKey => (k === "attic_gable" ? "gable" : k);
export const paintColor = (k: PaintKey) => assemblyOf(paintColorKey(k))?.color ?? "#2563eb";

export function readPaint(v: unknown): SheetPaint | null {
  if (!v || typeof v !== "object") return null;
  const x = v as Partial<SheetPaint>;
  if (!Array.isArray(x.faces)) return null;
  return {
    v: 1,
    at: String(x.at ?? ""),
    model: String(x.model ?? ""),
    faces: x.faces,
    openings: Array.isArray(x.openings) ? x.openings : [],
    cost_cents: x.cost_cents,
    ...(x.edited ? { edited: String(x.edited), edited_by: x.edited_by ?? null } : {}),
  };
}

/** The assemblies taken off on the plans (counted shapes): only those are painted on the elevations. */
export function takenAssemblies(items: TItem[], marks: TMark[]): Set<AssemblyKey> {
  const withMarks = new Set(marks.filter((m) => !m.ref).map((m) => m.item_id));
  const out = new Set<AssemblyKey>();
  for (const it of items) {
    if (it.hidden || !withMarks.has(it.id)) continue;
    const a = assemblyFor(it);
    if (a) out.add(a);
  }
  return out;
}

/** Is this kind of highlight part of the takeoff? (A foamed attic's gables go with its roof line.) */
export function paintWanted(k: PaintKey, taken: Set<AssemblyKey>): boolean {
  if (k === "attic_gable") return taken.has("gable") || taken.has("roof_line") || taken.has("garage_roof_line");
  if (k === "garage_gable") return taken.has("garage_gable") || taken.has("garage_roof_line");
  return taken.has(paintColorKey(k));
}

/** A face shows when it was drawn by hand, or when its assembly was taken off. */
export const painted = (f: PaintFace, taken: Set<AssemblyKey>) => Boolean(f.hand) || paintWanted(f.assembly, taken);

/** Is this sheet an exterior elevation? */
export const isElevation = (s: { name: string | null; ai?: { read: { sheet_kind: string } } | null }) =>
  s.ai?.read.sheet_kind === "elevation" || (!s.ai && /elevation/i.test(s.name ?? ""));
