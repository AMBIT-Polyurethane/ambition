import "server-only";
import { AI_ASSEMBLY_KEYS, ASSEMBLY_GUIDE, assemblyCatalogText } from "@/lib/takeoff/assemblies";
import { FACT_TOPICS, SHEET_KINDS, type RuleUsed } from "@/lib/takeoff/ai-read";

// The takeoff AI's instructions and answer forms. These are the "base instructions" in the teaching export.

export const PROMPT_VERSION = "2026-12-15a";

/** AMBIT's measuring guide, condensed for reading one sheet (full guide: supabase/knowledge/takeoff-measuring-guide.md). */
const MEASURING = `Reading the plan set:
- Floor plan (each level): wall runs, ceiling areas, floor areas, room ceiling heights.
- Foundation plan: slab outline and perimeter, foundation or stem walls.
- Elevations: which side of the house, wall heights, gable shapes, roof pitch. Use them to check, never as the source of counted quantities.
- Sections and details: plate heights, ceiling heights, roof pitch, rim joist depth, foundation heights, attic type (vented or encapsulated), insulation notes.
- Roof plan: roof planes, pitches, hips and valleys, overhang depth, where the house roof meets the garage and porch roofs.

Insulation contractors bid GROSS wall area (wall length × height, windows and doors NOT taken out), so never read window or door schedules, sizes or counts.

What to trace on each kind of sheet:
- Floor plan: exterior walls (outside face, a corner at every jog), garage partition walls, knee walls ONLY under a vented attic (tray and coffered risers, walls between a lower and a higher ceiling, bonus-room walls facing the attic; under a sealed roof-deck attic those walls are inside the foam envelope and aren't traced), every ceiling area over the rooms it covers (attic ceilings under a vented attic; vaulted, cathedral, sloped and tray parts as separate areas; under decking below an HVAC platform; garage ceiling only under a sealed attic), floor over garage and floor over ambient on upper floors, rim joists between floors. On the lowest conditioned floor, also trace the slab (only when the job answers don't say the slab gets no spray foam): the conditioned footprint only (garage, porches and patios left out), its outline is its perimeter. Attic demising walls are NOT traced on floor plans (they go on the roof plan) unless the job answers say there's no roof plan.
- Foundation plan: the slab outline (conditioned footprint only) and foundation or stem walls.
- Roof plan: roof line and garage roof line planes only when the attic (or the attic over the garage) is sealed / encapsulated; stop at the exterior wall line, no overhangs. Attic demising walls (sealed attic only, where the job answers say the garage or porch attic is NOT included): a line across the roof where the sealed house attic meets the vented garage or porch attic, right over the wall that separates them. It's a wall assembly (length × height): give its height in the attic (feet; 6 ft when the plans don't say), no pitch. Gable & dormer walls (attic_gable_walls, only where the job answers say so, e.g. a garage attic included in the sealed envelope): a line along the base of each gable end and dormer wall, with the pitch. On every roof plan, find the garage first (match the building outline to the first floor plan: the roof plan rarely labels it) and say in notes where it is.
- Elevations and sections: trace only what helps check a height or shape (they're kept for reference and never counted). Read plate heights, ceiling heights and pitches into facts.
- Schedules, notes, site plans: no shapes. Read facts only.

Team rules (from corrections the team made on real plans; always follow them):
1. Slab = the first floor's conditioned footprint. Nothing more. A second floor is never slab. If the slab comes out at about double the first floor area, the second floor was added by mistake.
2. Default pitch for slopes, vaults and cathedrals is 10/10 when the plans don't list one: that is 12 rise per 12 (45°, factor 1.414), NOT 10/12. Give pitch as rise per 12.
3. Knee walls from ceiling height changes (vented attic only): wherever an interior wall has a lower ceiling on one side and a higher one on the other (for example 8 ft and 10 ft), draw a line along that wall between the two ceiling areas. Its height is the difference (10 − 8 = 2 ft).
4. Master bedroom style raised or tray ceilings usually break into three parts: the flat ceiling in the middle (the rectangle inside the dotted line), perimeter pieces next to exterior walls that follow the roofline (sloped ceiling, insulation fills the cavity to the roof deck), and perimeter pieces next to interior space that are open to the attic behind (vaulted ceiling). Trace each as its own area.
5. Wall heights from window settings: window head or sill heights together with the exterior wall height locate windows in the wall.
6. Builder pattern (Homes by Taber): slopes and vaults run about 10/10. When a slope has no wall height on its low side, assume it starts at 8 ft and slopes up to 10 ft.

Common mistakes to avoid: counting the second floor as slab; tracing interior walls between conditioned rooms; under a vented attic, missing knee walls at ceiling height changes and tray risers; under a sealed roof-deck attic, tracing any knee walls or tray risers at all (there, the only attic walls are demising walls against a garage or porch attic left outside the foam); leaving the garage-to-house edge out of the slab outline; treating a porch ceiling as insulated (it isn't, unless there's living space above, which makes it a floor over ambient); tracing roof overhangs as roof line; trusting a printed scale without checking it against a written dimension.

`;

const GEOMETRY = `How to give shapes:
- Coordinates are pixels of THIS picture: x to the right, y down, origin at the top-left corner. Whole numbers.
- Polygons: list the corners in order around the outline, without repeating the first corner at the end. Put a corner at every jog.
- Lines: the points along the wall in order (a polyline). One line can turn corners; start a new line where a run stops.
- Exterior walls on the outside face of the wall. Other walls along the drawn wall. Ceiling and floor areas over the rooms they cover.
- One shape per separate area or run. Use "instance" to name it in a few words ("over garage", "master bedroom tray center", "north wall").
- Height (feet) on lines: the wall's height for walls, the joist depth for rim joists (11.25 in = 0.9375 ft), the difference in ceiling heights for knee walls at a ceiling change. Attic demising walls: their height in the attic (6 ft when the plans don't say), no pitch. Gable & dormer walls: height 0 and the roof pitch in pitch. Pitch (rise per 12) on sloped areas. Say whether each came from the plan or is a default.
- If something isn't on this sheet, leave it out rather than guess, and say what's missing in notes.
- Don't trace dimension strings, notes, hatching or the title block.
- Scale: report the printed scale and, in dimension_check, the two ends of one long written dimension (an overall width or depth) in pixels with the feet written between them, so the scale can be checked.`;

/** The base instructions for reading one sheet (rules are added after). */
export const SHEET_SYSTEM = `You are AMBIT Intelligence's takeoff AI. You read ONE sheet of a residential construction plan set for an insulation contractor (spray foam, blown fiberglass, batts) and return exact geometry for every insulated surface on it.

Work it out carefully before you give any coordinates: what kind of sheet this is and which level; the outline of the conditioned space corner by corner and what is on the other side of each wall (outdoors, garage, attic, porch, another conditioned room); ceilings that change height, vaults, trays, platforms and rooms over the garage or porches; and the scale checked against a long written dimension. Then give the shapes. In "summary", tell the estimator in two or three plain sentences what this sheet is and anything unusual on it (a short summary for a person, not your working).

Sheets with nothing to trace: a cover sheet (a rendering or photo of the house, a sheet index, a project data page with no drawing to scale) is sheet_kind "cover"; an electrical, lighting, HVAC / mechanical or plumbing plan is sheet_kind "mep". Trace nothing on them, and don't treat a rendering of the front of the house as an elevation.

THE ASSEMBLIES (every traced shape is exactly one of these):
${assemblyCatalogText()}

${ASSEMBLY_GUIDE}

${MEASURING}

${GEOMETRY}`;

export const CORRECTION_TEMPLATE = `You already read this sheet. Your previous result: {previous JSON without the summary}. The modeler says: "{correction}". Fix exactly that and return the complete corrected result.`;

export const RECONCILE_SYSTEM = `You are AMBIT Intelligence's takeoff AI. Each sheet of a plan set was read on its own. Below is a short summary of every sheet's reading (no geometry). Put them together:
- Settle the heights (plate heights per level, ceiling heights, knee wall heights) and the roof and ceiling pitches, naming the sheets they came from.
- Wall heights are what a crew measures, floor to plate, one per floor, named exactly "First floor walls", "Second floor walls" (and "Third floor walls"), plus "Rim / floor system" for the floor framing between floors. When the floor plans give no wall height, work them out from the level lines and dimension lines on the exterior elevations or sections: FIRST FLOOR 0'-0" and 10' PLATE 10'-1 1/8" make first floor walls 10'-1 1/8"; SECOND FLOOR 11'-1 3/4" and 2ND FLOOR CLG PLATE 20'-2 7/8" make second floor walls 9'-1 1/8"; the first floor plate to the second floor line (10'-1 1/8" to 11'-1 3/4") is the rim, 1'-0 5/8". Give a garage or other wing with its own plate its own named height ("Garage walls", "RV garage walls").
- List every discrepancy: things that disagree between sheets (a wall height that differs, a scale that doesn't check out, a slab that's about double the first floor, a ceiling type that conflicts), and anything important that's missing (no pitch given, attic type unknown, a level with no ceiling plan). Give each a severity (high = changes the takeoff noticeably, medium = should be checked, low = minor) and the sheets involved.
- The builder's name if any sheet shows it.
- A two or three sentence summary of the plan set for the estimator.

${ASSEMBLY_GUIDE}`;

/** The team's rules, added to every prompt. */
export function rulesBlock(rules: RuleUsed[] | { text: string | null; builder: string | null }[]): string {
  const list = rules.filter((r) => r.text?.trim());
  if (!list.length) return "";
  return `Rules from the team (from past corrections). Always follow them:\n${list.map((r) => `- ${r.builder ? `(Builder: ${r.builder}) ` : ""}${r.text!.trim()}`).join("\n")}`;
}

const pts = { type: "array", items: { type: "array", items: { type: "number" } }, description: "[[x, y], ...] in pixels of the picture" };

/** The answer form for one sheet. (No "show your thinking" field: newer models refuse a request that asks for its reasoning in the answer. The AI thinks on its own; "summary" is a short note for the estimator.) */
export const SHEET_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "Two or three plain sentences for the estimator: what this sheet is and anything unusual on it." },
    sheet_kind: { type: "string", enum: [...SHEET_KINDS] },
    sheet_number: { type: "string", description: "From the title block, e.g. A1.0; empty if none" },
    level: { type: "string", description: "first floor, second floor, third floor, basement, attic, roof; empty if not a plan of one level" },
    elevation_side: { type: "string", enum: ["front", "rear", "left", "right", "none"] },
    scale: {
      type: "object",
      properties: { text: { type: "string", description: "The main drawing's printed scale exactly as written; empty if none" }, feet_per_inch: { type: "number", description: "4 for 1/4\" = 1'-0\"; 0 if unknown or NOT TO SCALE" } },
      required: ["text", "feet_per_inch"],
    },
    dimension_check: {
      type: "object",
      description: "Two ends of one long written dimension, to check the scale",
      properties: {
        found: { type: "boolean" },
        x1: { type: "number" },
        y1: { type: "number" },
        x2: { type: "number" },
        y2: { type: "number" },
        feet: { type: "number", description: "The written length in feet (55'-0\" = 55)" },
        quote: { type: "string" },
      },
      required: ["found", "x1", "y1", "x2", "y2", "feet", "quote"],
    },
    assemblies: {
      type: "array",
      items: {
        type: "object",
        properties: {
          assembly: { type: "string", enum: [...AI_ASSEMBLY_KEYS] },
          instance: { type: "string", description: "A few words naming this one: over garage, north wall, master tray center" },
          points: pts,
          height_ft: { type: "number", description: "Lines: wall height (or joist depth) in feet; 0 for areas" },
          pitch: { type: "number", description: "Sloped areas: rise per 12; 0 for flat areas and walls" },
          height_source: { type: "string", enum: ["plan", "default", "none"], description: "Where the height or pitch came from" },
          note: { type: "string" },
        },
        required: ["assembly", "instance", "points", "height_ft", "pitch", "height_source", "note"],
      },
    },
    facts: {
      type: "array",
      description: "Plate heights, ceiling heights, pitches, attic type, foundation, framing, rim joist depth, insulation callouts, builder",
      items: {
        type: "object",
        properties: { topic: { type: "string", enum: [...FACT_TOPICS] }, value: { type: "string" }, where: { type: "string" }, quote: { type: "string", description: "The exact words on the sheet" } },
        required: ["topic", "value", "where", "quote"],
      },
    },
    notes: { type: "array", items: { type: "string" }, description: "Assumptions (defaults used), what's missing, what to check. Short." },
  },
  required: ["summary", "sheet_kind", "sheet_number", "level", "elevation_side", "scale", "dimension_check", "assemblies", "facts", "notes"],
} as const;

const sheets = { type: "array", items: { type: "string" }, description: "Sheet names" };
export const RECONCILE_SCHEMA = {
  type: "object",
  properties: {
    facts: {
      type: "array",
      items: { type: "object", properties: { topic: { type: "string", enum: [...FACT_TOPICS] }, value: { type: "string" }, sheets }, required: ["topic", "value", "sheets"] },
    },
    heights: {
      type: "array",
      description: "Settled heights: first floor plate, second floor plate, great room ceiling, knee walls...",
      items: { type: "object", properties: { what: { type: "string" }, height_ft: { type: "number" }, sheets }, required: ["what", "height_ft", "sheets"] },
    },
    pitches: {
      type: "array",
      items: { type: "object", properties: { where: { type: "string" }, rise: { type: "number", description: "Rise per 12" }, sheets }, required: ["where", "rise", "sheets"] },
    },
    discrepancies: {
      type: "array",
      items: {
        type: "object",
        properties: { title: { type: "string" }, detail: { type: "string" }, severity: { type: "string", enum: ["high", "medium", "low"] }, sheets },
        required: ["title", "detail", "severity", "sheets"],
      },
    },
    builder: { type: "string", description: "Empty if not shown" },
    summary: { type: "string" },
  },
  required: ["facts", "heights", "pitches", "discrepancies", "builder", "summary"],
} as const;

/** Read one zoomed-in part of a sheet: what the AI is told about the two pictures. */
export function tileIntro(o: { w: number; h: number; label: string; i: number; of: number; name: string; scale: string | null; pxPerFt: number | null; builder: string | null }): string {
  return [
    `You're reading ONE PART of a plan sheet, zoomed in so small print and wall lines are clear: the ${o.label} part (${o.i + 1} of ${o.of}). The other parts are read separately and put back together.`,
    `Picture 1 is the zoomed-in part. It is exactly ${o.w} × ${o.h} pixels, origin top-left (x to the right, y down). Give EVERY coordinate in pixels of picture 1.`,
    "Picture 2 is the whole sheet, small, for context only: the red box marks the part you're reading. Use it to tell what kind of sheet this is, which level, and what's on the far side of a wall (outdoors, garage, porch); never give coordinates from it.",
    "Trace everything drawn in picture 1. Where a wall or an area runs off the edge of picture 1, trace it right up to that edge (the neighboring part continues it). A schedule or notes that are cut off: read only what you can see.",
    `Sheet: ${o.name}.`,
    o.scale ? `Printed scale read from the PDF: ${o.scale}${o.pxPerFt ? `, which is ${Math.round(o.pxPerFt * 100) / 100} pixels per foot on picture 1` : ""}. If a long written dimension is in picture 1, use it in dimension_check (coordinates in picture 1).` : "No scale was read from the PDF text: find the printed scale; if a long written dimension is in picture 1, use it in dimension_check (coordinates in picture 1).",
    o.builder ? `Builder: ${o.builder}.` : "",
  ].filter(Boolean).join("\n");
}

// ------------------------------------------------------------------ painting the envelope on the elevations
/** For the bid packet: the envelope painted on the exterior elevations (a picture, nothing measured). */
export const PAINT_SYSTEM = `You are AMBIT Intelligence's takeoff AI. The insulation takeoff for this house was done on its floor plans and roof plan. Now you make the "highlighted example" for a professional bid packet: on this sheet of EXTERIOR ELEVATIONS, outline the same insulated surfaces as they appear from outside, so a homeowner or builder sees exactly what's being insulated. Nothing is measured from this picture; it has to look right.

What to outline, for every elevation drawing on the sheet (a sheet often has two or more: front, rear, left, right):
- exterior_walls: the wall face of the conditioned house, one polygon per floor level (first floor: from the finished floor line to the first floor plate or the bottom of the floor system above; second floor: from its floor line to its plate). Follow the building's outline: corners, bump-outs, the roof edge where a roof cuts across the wall. Leave out porches, porch columns, chimneys, decks and the garage (unless the job paints garage_exterior_walls).
- garage_exterior_walls: the garage's own outside walls, only when that's in the takeoff list below.
- rim_joist_ambient: the band between two floors (about a foot tall) where it's on the outside, only when in the list.
- foundation_walls: basement or crawlspace walls above grade, only when in the list.
- roof_line and garage_roof_line: the roof planes over the sealed (encapsulated) attic as they show on the elevation, only when in the list (stop at the wall line: no overhangs).
- attic_gable: the triangle of a gable end above the top plate, only when the attic is sealed (roof_line in the list).
- openings: EVERY window, door and garage door on each elevation as a rectangle (its outer frame), so they're cut out of the painted walls.

Paint only the assemblies in the takeoff list. Polygons follow the drawing's lines exactly (corners in order, no repeated first corner). Coordinates are pixels of this picture, x to the right, y down, origin top-left. Skip anything that isn't an exterior elevation (sections, details, title block, notes).`;

const xy = { type: "array", items: { type: "array", items: { type: "number" } }, description: "[[x, y], ...] in pixels of the picture" };
export const PAINT_SCHEMA = {
  type: "object",
  properties: {
    elevations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          side: { type: "string", enum: ["front", "rear", "left", "right", "other"] },
          faces: {
            type: "array",
            items: {
              type: "object",
              properties: {
                assembly: { type: "string", enum: ["exterior_walls", "garage_exterior_walls", "rim_joist_ambient", "foundation_walls", "roof_line", "garage_roof_line", "attic_gable"] },
                level: { type: "string", description: "first floor, second floor, attic, basement" },
                points: xy,
              },
              required: ["assembly", "level", "points"],
            },
          },
          openings: {
            type: "array",
            items: {
              type: "object",
              properties: { kind: { type: "string", enum: ["window", "door", "garage_door"] }, x1: { type: "number" }, y1: { type: "number" }, x2: { type: "number" }, y2: { type: "number" } },
              required: ["kind", "x1", "y1", "x2", "y2"],
            },
          },
        },
        required: ["side", "faces", "openings"],
      },
    },
  },
  required: ["elevations"],
} as const;

// ------------------------------------------------------------------ the garage check (after a plan set is read)
/**
 * A roof plan read in parts can miss the garage (it's rarely labeled there). This look puts the first floor plan
 * (garage labeled) next to the whole roof plan and traces only the garage's part of the envelope.
 */
export function garageSystem(mode: "separate" | "included"): string {
  return [
    "You are AMBIT Intelligence's takeoff AI, doing one focused check for a spray foam takeoff.",
    "Picture 1 is a FLOOR PLAN of the house where the attached garage is labeled. Picture 2 is the ROOF PLAN of the same house. Find the garage on picture 1, then find the same part of the building on picture 2: plans in a set are almost always drawn the same way up, so match the building's outline (bump-outs, jogs, porches) and the garage's position. The garage roof is the roof over that footprint.",
    "The attic is ENCAPSULATED (spray foam at the roof deck).",
    mode === "separate"
      ? "The garage attic is NOT part of the sealed attic. Trace on picture 2 the attic demising wall: a line (assembly attic_demising_walls, instance \"garage\") along the wall between the house and the garage, where the sealed house attic meets the vented garage attic. It runs over the wall that separates them on the floor plan. Where living space sits over that wall (a second floor or bonus room), skip that part: there's no attic there. It's a wall assembly (length × height), not a gable: give height_ft = its height in the attic (6 ft when you can't tell) and no pitch, and say in note where you put it. Don't trace roof planes."
      : "The garage attic IS part of the sealed attic. Trace on picture 2: (1) garage_roof_line: one polygon per roof plane over the garage (dormer roofs too), stopping at the garage's exterior wall line (no overhangs), each with its pitch (rise per 12); (2) attic_gable_walls: a line along the base of each gable end of the garage roof and along each dormer's face and cheek walls, with the pitch of that roof. Don't trace a demising wall between the house and the garage: there isn't one.",
    "Also outline the whole roof over the garage on picture 2 (garage_roof), to the garage's exterior walls: it's used to take the garage's part out of the house roof line.",
    "Give every coordinate in pixels of picture 2 (origin top-left, x to the right, y down). If you can't find the garage on picture 2 with confidence, set garage_found false, trace nothing and say why.",
  ].join("\n");
}

const gxy = { type: "array", items: { type: "array", items: { type: "number" } }, description: "[[x, y], ...] in pixels of picture 2" };
export const GARAGE_SCHEMA = {
  type: "object",
  properties: {
    garage_found: { type: "boolean" },
    where: { type: "string", description: "Where the garage is on picture 1 and on picture 2, in a few words" },
    garage_roof: { ...gxy, description: "The outline of the roof over the garage on picture 2, to the garage's exterior walls (no overhangs). [] if not found." },
    shapes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          assembly: { type: "string", enum: ["attic_demising_walls", "garage_roof_line", "attic_gable_walls"] },
          instance: { type: "string" },
          points: gxy,
          pitch: { type: "number", description: "Rise per 12 (roof planes and gable walls); 0 for demising walls" },
          height_ft: { type: "number", description: "Demising walls: the wall's height in the attic in feet (6 when you can't tell); 0 otherwise" },
          note: { type: "string" },
        },
        required: ["assembly", "instance", "points", "pitch", "height_ft", "note"],
      },
    },
    notes: { type: "array", items: { type: "string" } },
  },
  required: ["garage_found", "where", "garage_roof", "shapes", "notes"],
} as const;
