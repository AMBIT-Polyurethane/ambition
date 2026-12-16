// The job setup questionnaire (0133): what the estimator knows before the takeoff starts. It's asked once
// after the plans are uploaded, saved on the takeoff (takeoffs.setup), handed to the AI with every sheet it
// reads, and used to set the material on new items. Client-safe.

import type { AssemblyKey } from "@/lib/takeoff/assemblies";

export const INSULATION = [
  { id: "batts", label: "Fiberglass batts", material: "fiberglass_batts" },
  { id: "blown", label: "Fiberglass / cellulose blown-in", material: "blown_fiberglass" },
  { id: "open_cell", label: "Open-cell foam", material: "open_cell" },
  { id: "closed_cell", label: "Closed-cell foam", material: "closed_cell" },
  { id: "rock_wool", label: "Rock wool", material: "mineral_wool" },
  { id: "other", label: "Other", material: "other" },
] as const;
export type InsulationId = (typeof INSULATION)[number]["id"];
/** inches: the depth the estimator entered (null/missing = the default for that insulation and assembly). */
export type InsulationPick = { type: InsulationId; other?: string; inches?: number | null };

export const FOUNDATIONS = [
  { id: "slab", label: "Slab" },
  { id: "basement", label: "Basement" },
  { id: "crawlspace", label: "Crawlspace" },
  { id: "stilt", label: "Exposed (stilt)" },
] as const;

export type TakeoffSetup = {
  v: 1;
  foundation: (typeof FOUNDATIONS)[number]["id"];
  /** Insulation at the ceilings (vented attic) or at the roof deck (encapsulated attic). */
  attic: "ceiling" | "roof_deck";
  /** Basement or crawlspace: inside the envelope (insulate its walls) or not (insulate the floor above it). */
  below: "envelope" | "floor" | null;
  walls: InsulationPick;
  floors: InsulationPick;
  ceilings: InsulationPick;
  /** Encapsulated attic only: the attic over the garage / porches sprayed with the house, or walled off. */
  garage_attic: "included" | "separate" | "none" | null;
  porch_attic: "included" | "separate" | "none" | null;
  /** Garage exterior walls insulated. null = no garage. */
  garage_walls: boolean | null;
  /**
   * Slab foundation only: a slab is taken off only when spray foam goes under it (closed cell, so many inches).
   * Missing on takeoffs set up before this question was asked (then the slab is traced as before).
   */
  slab?: { insulated: boolean; foam: boolean; inches: number | null } | null;
  /** Is there a roof plan in the set? Demising walls are traced on it; without one, the pitch is asked here. */
  roof_plan?: boolean | null;
  /** Roof pitch (rise per 12) when there's no roof plan. */
  pitch?: number | null;
  /** walls_in / floors_in: the sound walls' and sound floors' own depth (they never take the thermal walls' or floors'). */
  sound: { on: boolean; where: string; walls_in?: number | null; floors_in?: number | null };
  at?: string;
  by?: string | null;
};

const pickIn = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const INS_IDS = INSULATION.map((x) => x.id) as InsulationId[];
/** A depth in inches the estimator entered, or null (empty, zero or silly). */
export const cleanInches = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= 24 ? Math.round(n * 100) / 100 : null;
};
const cleanPick = (v: unknown, d: InsulationId): InsulationPick => {
  const x = (v ?? {}) as { type?: unknown; other?: unknown; inches?: unknown };
  const type = pickIn(x.type, INS_IDS, d);
  const inches = cleanInches(x.inches);
  return { type, ...(type === "other" ? { other: String(x.other ?? "").trim().slice(0, 80) } : {}), ...(inches !== null ? { inches } : {}) };
};

const cleanPitch = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= 24 ? Math.round(n * 100) / 100 : null;
};
const cleanSlab = (v: unknown): TakeoffSetup["slab"] => {
  if (!v || typeof v !== "object") return null;
  const x = v as { insulated?: unknown; foam?: unknown; inches?: unknown };
  const insulated = x.insulated === true;
  const foam = insulated && x.foam === true;
  const inches = foam ? Number(x.inches) : NaN;
  return { insulated, foam, inches: foam && Number.isFinite(inches) && inches > 0 && inches <= 12 ? Math.round(inches * 100) / 100 : null };
};

/** Is the slab taken off? Only when spray foam goes under it (older setups without the question: yes). */
export const slabTaken = (s: TakeoffSetup | null | undefined) => !s || (s.foundation === "slab" && (s.slab === undefined || s.slab === null ? true : s.slab.foam));

/** A saved setup, checked (null when there isn't one). */
export function readSetup(v: unknown): TakeoffSetup | null {
  if (!v || typeof v !== "object") return null;
  const x = v as Record<string, unknown>;
  if (!x.foundation || !x.attic) return null;
  const foundation = pickIn(x.foundation, FOUNDATIONS.map((f) => f.id), "slab");
  const attic = pickIn(x.attic, ["ceiling", "roof_deck"] as const, "ceiling");
  const sound = (x.sound ?? {}) as { on?: unknown; where?: unknown; walls_in?: unknown; floors_in?: unknown };
  return {
    v: 1,
    foundation,
    attic,
    below: foundation === "basement" || foundation === "crawlspace" ? pickIn(x.below, ["envelope", "floor"] as const, "floor") : null,
    walls: cleanPick(x.walls, "open_cell"),
    floors: cleanPick(x.floors, "closed_cell"),
    ceilings: cleanPick(x.ceilings, "blown"),
    garage_attic: attic === "roof_deck" ? pickIn(x.garage_attic, ["included", "separate", "none"] as const, "separate") : null,
    porch_attic: attic === "roof_deck" ? pickIn(x.porch_attic, ["included", "separate", "none"] as const, "none") : null,
    garage_walls: x.garage_walls === null ? null : x.garage_walls === true,
    slab: foundation === "slab" ? cleanSlab(x.slab) : null,
    roof_plan: x.roof_plan === true ? true : x.roof_plan === false ? false : null,
    pitch: x.roof_plan === false ? cleanPitch(x.pitch) : null,
    sound:
      sound.on === true
        ? { on: true, where: String(sound.where ?? "").trim().slice(0, 600), walls_in: cleanInches(sound.walls_in), floors_in: cleanInches(sound.floors_in) }
        : { on: false, where: "" },
    at: typeof x.at === "string" ? x.at : undefined,
    by: typeof x.by === "string" ? x.by : null,
  };
}

const insLabel = (p: InsulationPick) => (p.type === "other" ? p.other || "Other" : INSULATION.find((x) => x.id === p.type)!.label);
/** For the screen: the type, with the depth when one was entered or foam has a default (open cell 5.5", closed cell 2"). */
const insDepth = (p: InsulationPick, q: DepthQuestion) => {
  const n = p.inches ?? defaultInches(p.type, q);
  return `${insLabel(p)}${n ? ` ${n}"` : ""}`;
};

/** One line per answer, for the screen. */
export function setupLines(s: TakeoffSetup): string[] {
  const slabTxt = s.foundation === "slab" && s.slab ? (s.slab.foam ? ` (${s.slab.inches ?? "?"}" closed cell under it)` : s.slab.insulated ? " (insulated, no spray foam: no takeoff)" : " (not insulated)") : "";
  const lines = [
    `Foundation: ${FOUNDATIONS.find((f) => f.id === s.foundation)!.label}${slabTxt}${s.below ? (s.below === "envelope" ? " (inside the envelope)" : " (floor above it insulated)") : ""}`,
    s.attic === "roof_deck" ? "Attic: encapsulated (insulated at the roof deck)" : "Attic: vented (insulated at the ceilings)",
    `Walls: ${insDepth(s.walls, "walls")} · Floors: ${insDepth(s.floors, "floors")} · Ceilings/roof: ${insDepth(s.ceilings, "ceilings")}`,
  ];
  if (s.attic === "roof_deck") {
    const a = (v: TakeoffSetup["garage_attic"], what: string) => (v === "none" ? `No ${what} attic` : v === "included" ? `${what[0].toUpperCase()}${what.slice(1)} attic sprayed with the house` : `${what[0].toUpperCase()}${what.slice(1)} attic walled off (demising wall)`);
    lines.push(`${a(s.garage_attic, "garage")} · ${a(s.porch_attic, "porch")}`);
  }
  lines.push(s.garage_walls === null ? "No attached garage" : s.garage_walls ? "Garage exterior walls insulated" : "Garage exterior walls not insulated");
  if (s.roof_plan === false) lines.push(`No roof plan · roof pitch ${s.pitch ?? "?"}/12`);
  else if (s.roof_plan === true) lines.push("Roof plan in the set");
  if (s.sound.on) {
    const sw = s.sound.walls_in ?? defaultInches(s.walls.type, "walls");
    const sf = s.sound.floors_in ?? defaultInches(s.floors.type, "floors");
    const depth = [sw ? `walls ${sw}"` : "", sf ? `floors ${sf}"` : ""].filter(Boolean).join(", ");
    lines.push(`Sound insulation: ${s.sound.where || "yes"}${depth ? ` (${depth})` : ""}`);
  }
  return lines;
}

/** For the AI: the answers and what they mean for what gets traced. */
export function setupPrompt(s: TakeoffSetup | null): string {
  if (!s) return "";
  const out: string[] = ["THE JOB, FROM THE ESTIMATOR (these answers are facts about this job: follow them over anything you'd assume):"];
  out.push(`- Foundation: ${s.foundation}.`);
  if (s.foundation === "slab") {
    if (slabTaken(s))
      out.push(`  Spray foam goes under the slab${s.slab?.inches ? ` (${s.slab.inches} in. of closed cell)` : ""}: trace the slab (conditioned footprint and its perimeter). No floor insulation over a slab.`);
    else out.push("  The slab gets no spray foam: DON'T trace the slab at all (no slab shapes on any sheet). No floor insulation over a slab.");
  }
  if (s.foundation === "stilt") out.push("  The house sits on stilts: the whole first floor is floor_over_ambient (outdoors below). No slab.");
  if (s.foundation === "basement" || s.foundation === "crawlspace") {
    out.push(
      s.below === "envelope"
        ? `  The ${s.foundation} is inside the envelope: trace its walls as foundation_walls and its rim joist as rim_joist_ambient. Don't insulate the floor between it and the main floor.`
        : `  The ${s.foundation} is outside the envelope: the floor between it and the main floor is insulated. Trace that floor as floor_over_ambient (what's below isn't conditioned). No foundation walls, no slab.`,
    );
  }
  if (s.attic === "roof_deck") {
    out.push("- The attic is ENCAPSULATED (spray foam at the roof deck): trace roof_line on the roof (stop at the exterior wall line, no overhangs). Don't trace attic_ceilings: the ceilings under a sealed attic aren't insulated.");
    out.push(
      "- NO KNEE WALLS on this job: with the foam at the roof deck, the attic is inside the foam envelope. Don't trace knee_walls anywhere: walls between a room and the attic, bonus-room walls, and the walls of two-story rooms (a two-story foyer or great room) beside attic or storage space are all INSIDE the envelope, and so are the walls where a ceiling steps from one height to another. Tray and coffered ceiling risers aren't traced either. The only attic walls that get insulated are attic_demising_walls against an attic that stays OUTSIDE the foam (a separate garage or porch attic, see below).",
    );
    if (s.garage_attic === "included")
      out.push(
        "- The garage attic is INCLUDED in the encapsulation: on the roof plan trace garage_roof_line for every roof plane over the garage (dormer roofs too), and attic_gable_walls for the garage attic's gable ends and its dormer face and cheek walls (a line along the base, with the roof pitch). On the floor plan trace the garage_ceiling (the garage's area). There is NO demising wall between the house attic and the garage attic.",
      );
    if (s.garage_attic === "separate")
      out.push(
        "- The garage attic is NOT included: trace an attic_demising_walls line (vertical wall in the attic) where the house attic meets the garage attic, with the instance \"garage\". The roof plan usually doesn't label the garage: find it on the first floor plan and match the building's outline. No garage_roof_line, no garage_ceiling.",
      );
    if (s.porch_attic === "included") out.push("- Porch attics are included in the encapsulation: the roof over the porches is part of roof_line.");
    if (s.porch_attic === "separate") out.push("- Porch attics are NOT included: trace an attic_demising_walls line where the house attic meets each porch attic. The porch roof is not roof_line.");
  } else {
    out.push("- The attic is VENTED: insulation goes at the ceilings. Trace attic_ceilings, vaulted, cathedral and sloped ceilings, knee walls and under decking. No roof_line, garage_roof_line or garage_ceiling.");
  }
  if (s.garage_walls === true) out.push("- The garage's own exterior walls (garage to outdoors) are insulated: trace them as garage_exterior_walls, separate from the garage partition walls.");
  else if (s.garage_walls === false) out.push("- The garage's exterior walls are not insulated: don't trace garage_exterior_walls.");
  else out.push("- There is no attached garage.");
  if (s.attic === "roof_deck" && (s.garage_attic === "separate" || s.porch_attic === "separate")) {
    out.push(
      s.roof_plan === false
        ? "- There is NO ROOF PLAN in this set: trace attic_demising_walls on the top floor plan, along the wall between the house and the garage or porch. It's a wall: give its height in the attic (feet), 6 ft when the plans don't say."
        : "- Attic demising walls are traced on the ROOF PLAN, never on a floor plan: a line across the roof where the sealed house attic meets the vented garage or porch attic (over the wall that separates them). It's a wall assembly (length × height): give its height in the attic (feet), 6 ft when the plans don't say, and no pitch.",
    );
  }
  if (s.roof_plan === false && s.pitch) out.push(`- Roof pitch: ${s.pitch}/12 (from the estimator; there's no roof plan). Use it for roof lines, sloped ceilings and gable walls unless a sheet shows a different pitch.`);
  out.push(`- Insulation: walls ${insLabel(s.walls)}; floors ${insLabel(s.floors)}; ceilings/roof ${insLabel(s.ceilings)}.`);
  if (s.sound.on) {
    out.push(
      `- SOUND insulation at interior partitions: ${s.sound.where || "where the plans show it"}. Trace those interior walls as sound_walls (wall height like the exterior walls) and floors between levels as sound_floors (area), only where the estimator says. These are the only interior surfaces that get traced.`,
    );
  } else out.push("- No sound insulation: never trace interior walls or floors between conditioned spaces.");
  return out.join("\n");
}

const WALLS: AssemblyKey[] = ["exterior_walls", "garage_partition_walls", "garage_exterior_walls", "knee_walls", "attic_demising_walls", "attic_gable_walls", "sound_walls"];
const FLOORS: AssemblyKey[] = ["floor_over_ambient", "floor_over_garage", "sound_floors"];
const CEILINGS: AssemblyKey[] = ["attic_ceilings", "under_decking", "vaulted_ceilings", "cathedral_ceilings", "sloped_ceilings", "roof_line", "garage_roof_line", "garage_ceiling"];
const ROOF: AssemblyKey[] = ["roof_line", "garage_roof_line", "sloped_ceilings"];

/** Which depth question an assembly takes its depth from (sound walls and sound floors have their own). */
export type DepthQuestion = "walls" | "floors" | "ceilings" | "sound_walls" | "sound_floors";

/**
 * Today's default depth for a question (what the setup form prefills): open cell 5.5" (7" at the roof deck /
 * ceilings), closed cell 2" in walls and 3" elsewhere. Other insulation has no default depth.
 */
export function defaultInches(type: InsulationId, q: DepthQuestion): number | null {
  if (type === "open_cell") return q === "ceilings" ? 7 : 5.5;
  if (type === "closed_cell") return q === "walls" || q === "sound_walls" ? 2 : 3;
  return null;
}

/** The material (and foam thickness) the setup gives an assembly; null = keep the assembly's own default. */
export function setupMaterial(s: TakeoffSetup | null, a: AssemblyKey): { material: string; thickness_in: number | null } | null {
  if (!s) return null;
  if (a === "slab") return s.slab?.foam ? { material: "closed_cell", thickness_in: s.slab.inches ?? 2 } : null;
  const pick = WALLS.includes(a) ? s.walls : FLOORS.includes(a) ? s.floors : CEILINGS.includes(a) ? s.ceilings : null;
  if (!pick) return null;
  // Under decking can't be blown in later: it stays batts unless it's foamed.
  if (a === "under_decking" && pick.type !== "open_cell" && pick.type !== "closed_cell") return null;
  // Blown-in on a sloped plane doesn't stay: keep the default (foam) there.
  if (ROOF.includes(a) && (pick.type === "blown" || pick.type === "batts")) return null;
  const material = INSULATION.find((x) => x.id === pick.type)!.material;
  // The default when no depth was entered (as before the depth questions; the garage ceiling, like the other
  // ceilings that aren't on the roof plane, gets the wall-cavity 5.5" of open cell).
  const fallback =
    pick.type === "open_cell" ? (ROOF.includes(a) ? 7 : 5.5) : pick.type === "closed_cell" ? (WALLS.includes(a) ? 2 : 3) : null;
  // Sound walls and sound floors take only their own depth, never the thermal walls' or floors'.
  const entered = a === "sound_walls" ? s.sound.walls_in : a === "sound_floors" ? s.sound.floors_in : pick.inches;
  return { material, thickness_in: entered ?? fallback };
}
