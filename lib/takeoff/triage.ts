// Sorting a plan set's sheets as soon as it's uploaded (0133): the cover sheet (a picture of the house, the
// sheet index) and the site plan stay in the list but aren't read; electrical, HVAC/mechanical, plumbing, fire
// and landscape sheets are tucked away. From the sheet number and the big words on the sheet (its titles), not
// the small notes ("see electrical plan" on a floor plan doesn't hide it). Client-safe. Wrong calls are one click
// to undo.

export type SkipReason = "cover" | "site" | "electrical" | "mechanical" | "plumbing" | "fire" | "landscape" | "hidden";

export const SKIP_LABEL: Record<SkipReason, string> = {
  cover: "Cover sheet",
  site: "Site plan",
  electrical: "Electrical",
  mechanical: "HVAC / mechanical",
  plumbing: "Plumbing",
  fire: "Fire protection",
  landscape: "Landscape",
  hidden: "Hidden",
};

/** Tucked away (not just "not read"). */
export const TUCKED: SkipReason[] = ["electrical", "mechanical", "plumbing", "fire", "landscape", "hidden"];
export const isTucked = (s: string | null | undefined) => TUCKED.includes(s as SkipReason);

/** Drawings an insulation takeoff uses: if a sheet's titles name one of these, it's never sorted away. */
const USEFUL = /\b(FLOOR\s+PLAN|FOUNDATION|ROOF\s+PLAN|ELEVATIONS?|SECTIONS?|DETAILS?|FRAMING|CEILING\s+PLAN|ATTIC|BUILDING\s+SECTION|WALL\s+SECTION)\b/;

const BY_NUMBER: [RegExp, SkipReason][] = [
  [/^(E|EL|ELEC)[-.\s]?\d/i, "electrical"],
  [/^(M|MH|HVAC)[-.\s]?\d/i, "mechanical"],
  [/^(P|PL|PLB)[-.\s]?\d/i, "plumbing"],
  [/^(FP|FA|FS)[-.\s]?\d/i, "fire"],
  [/^(L|LS|LA)[-.\s]?\d/i, "landscape"],
  [/^MEP[-.\s]?\d/i, "mechanical"],
];

const BY_TITLE: [RegExp, SkipReason][] = [
  [/\b(ELECTRICAL|LIGHTING|POWER)\s+(PLAN|LAYOUT|DRAWINGS?)\b|\bELECTRICAL\b.*\bLEGEND\b/, "electrical"],
  [/\b(MECHANICAL|HVAC|DUCT(WORK)?)\s+(PLAN|LAYOUT|DRAWINGS?)\b/, "mechanical"],
  [/\bPLUMBING\s+(PLAN|LAYOUT|RISER|DRAWINGS?)\b|\bPLUMBING\s+ISOMETRIC\b/, "plumbing"],
  [/\bFIRE\s+(SPRINKLER|PROTECTION|ALARM)\b/, "fire"],
  [/\bLANDSCAPE\s+(PLAN|LAYOUT)\b|\bPLANTING\s+PLAN\b/, "landscape"],
];

const COVER_NUMBER = /^(A|G|T|CS|C)?[-.\s]?0+(\.0+)?$|^(CS|CV|COVER|T)[-.\s]?\d?$|^TITLE$/i;
const COVER_TITLE = /\b(COVER\s+(SHEET|PAGE)|TITLE\s+SHEET|RENDERING|PERSPECTIVE)\b/;

export type SheetText = {
  /** The sheet number read from the title block, if any. */
  number: string | null;
  /** Page of its PDF (1 = first), and how many pages the PDF has. */
  page: number;
  pages: number;
  /** Text pieces with their height (pt) and whether they sit in the title block corner. */
  items: { s: string; h: number; corner: boolean }[];
};

/** Why this sheet is left out, or null to read it. */
export function triage(t: SheetText): SkipReason | null {
  const num = (t.number ?? "").trim();
  // Titles: big text, or text in the title block corner (where the sheet title is printed).
  const titles = t.items.filter((i) => i.h >= 9 || (i.corner && i.h >= 6)).map((i) => i.s.toUpperCase()).join(" ");
  const all = t.items.map((i) => i.s.toUpperCase()).join(" ");
  const useful = USEFUL.test(titles.replace(/\b(ELECTRICAL|LIGHTING|POWER|MECHANICAL|HVAC|PLUMBING)\s+(FLOOR\s+)?PLAN/g, ""));

  for (const [re, why] of BY_NUMBER) if (re.test(num)) return why;
  if (!useful) for (const [re, why] of BY_TITLE) if (re.test(titles)) return why;

  if (num && COVER_NUMBER.test(num)) return "cover";
  if (COVER_TITLE.test(titles) && !useful) return "cover";
  // The first page with no drawing titles at all: a cover (rendering of the house, sheet index, notes).
  if (t.page === 1 && t.pages > 2 && !useful && !/\bSITE\s+PLAN\b/.test(titles)) {
    if (/\b(SHEET|DRAWING)\s+(INDEX|LIST)\b|\bINDEX\s+OF\s+(DRAWINGS|SHEETS)\b/.test(all) || t.items.length < 400) return "cover";
  }
  if (/\b(SITE|PLOT)\s+PLAN\b/.test(titles) && !useful) return "site";
  return null;
}
