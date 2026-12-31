"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CircleDot,
  CircleHelp,
  Crosshair,
  Eye,
  EyeOff,
  FileSignature,
  FileText,
  FileUp,
  Hand,
  Layers,
  Paintbrush,
  LoaderCircle,
  Maximize,
  Minus,
  RotateCcw,
  RotateCw,
  MousePointer2,
  Pencil,
  Pentagon,
  Plus,
  RulerDimensionLine,
  Scissors,
  Send,
  ShoppingCart,
  Sparkles,
  Spline,
  Tag,
  Redo2,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createClient } from "@/lib/supabase/client";
import { DEFAULT_WORK_AREAS, type WorkArea } from "@/lib/ops/defaults";
import { TEAM_PITCH } from "@/lib/takeoff/guide";
import { PrescanDialog } from "@/components/takeoff/prescan";
import type { ScanResult } from "@/lib/takeoff/prescan";
import { AiReadDialog, AiSheetCard, AlertsTab, type RunState } from "@/components/takeoff/ai-panel";
import { checkAlert, garageCheckAi, paintElevationAi, reconcileAi, saveSheetAi, setTakeoffBuilder, type ReadInput, type ReadResult, type TileInput, type TileResult } from "@/app/(app)/takeoff/ai-actions";
import { planLevelHeights, type SettledHeight } from "@/lib/takeoff/heights";
import { PAINT_KEYS, PAINT_LABEL, isElevation, paintColor, painted, readPaint, takenAssemblies, type PaintKey, type SheetPaint } from "@/lib/takeoff/paint";
import { ASSEMBLIES, assemblyFor, assemblyOf, colorOf, type AssemblyKey } from "@/lib/takeoff/assemblies";
import { readSetup, setupLines, setupMaterial, slabTaken, type TakeoffSetup } from "@/lib/takeoff/setup";
import { SKIP_LABEL, isTucked, triage, type SkipReason } from "@/lib/takeoff/triage";
import { TILE_OVER_PT, mergeTiles, partOf, tileLayout, type TilePart } from "@/lib/takeoff/ai-tiles";
import { overGarage } from "@/lib/takeoff/garage";
import { JobSetupDialog } from "@/components/takeoff/job-setup";
import { PricingDialog } from "@/components/takeoff/pricing-dialog";
import { OverlayPanel, type OvlStep } from "@/components/takeoff/overlay-panel";
import { footprint, normDeg, overhangs, place, readOverlay, turnOverlay, unplace, type FloorOverlay } from "@/lib/takeoff/envelope";
import { defaultPricing, estimate, hubPerSqft, type TakeoffPricing } from "@/lib/takeoff/pricing";
import { packageMath, priceAt, type CostBook } from "@/lib/ops/cost-hub";
import { planApply, type ApplyPlan, type ComponentRow, type SheetWithAi } from "@/lib/takeoff/ai-apply";
import type { ReadShape, SheetAi, TakeoffAi } from "@/lib/takeoff/ai-read";
import {
  COLORS,
  MATERIALS,
  SCALES,
  STATUS_TEXT,
  assembly,
  feetInches,
  ftPerPt,
  isFoam,
  itemTotals,
  mainQty,
  num,
  optLabel,
  optOf,
  parseInches,
  parseLength,
  pitchChoices, pitchFactor,
  polygonArea,
  polylineLength,
  readScale,
  subQty,
  withOpt,
  type Pt,
  type TItem,
  type TMark,
  type TSheet,
} from "@/lib/takeoff/calc";

export type TFile = { id: string; path: string; file_name: string; size: number | null; pages: number | null; url: string | null };
export type TakeoffInfo = {
  id: string;
  name: string;
  customer: string | null;
  address: string | null;
  due_date: string | null;
  status: string;
  ops_company_id?: string | null;
  lead_id?: string | null;
  ops_customer_id?: string | null;
  ai_scan?: unknown;
  builder?: string | null;
  ai_read?: TakeoffAi | null;
  /** The job setup questionnaire (0133). */
  setup?: unknown;
  /** When the sheets were sorted (0133); undefined before that database update. */
  sheets_sorted_at?: string | null;
  /** The live estimate's numbers and the 2nd floor overlay (0135). */
  pricing?: unknown;
  overlay?: unknown;
};

type Tool = "select" | "pan" | "scale" | "area" | "linear" | "count" | "cutout" | "overlay" | "paint";
type View = { z: number; x: number; y: number };
type Toast = { kind: "ok" | "err" | "info"; text: string } | null;
type Draft = Partial<TItem> & { id?: string };

// ---------------------------------------------------------------- undo / redo
// Every change to the takeoff is a step that can be undone and redone (shapes, corners, items, scales).
// New rows get their id here, so undoing a delete puts back the very same row.
type SheetScale = { id: string; ft_per_pt: number | null; scale_label: string | null; scale_source: string | null };
type ItemFields = Partial<Omit<TItem, "id">>;
type Change =
  | { t: "addMark"; mark: TMark }
  | { t: "delMark"; mark: TMark }
  | { t: "addMarks"; marks: TMark[] }
  | { t: "delMarks"; marks: TMark[] }
  | { t: "movePts"; id: string; before: Pt[]; after: Pt[] }
  | { t: "addItem"; item: TItem; marks: TMark[] }
  | { t: "delItem"; item: TItem; marks: TMark[] }
  | { t: "editItem"; id: string; before: ItemFields; after: ItemFields }
  | { t: "scale"; before: SheetScale[]; after: SheetScale[] }
  /** AI shapes accepted (ai: false) or put back to unchecked. */
  | { t: "flagMarks"; ids: string[]; before: boolean; after: boolean }
  /** Shapes moved to another item (a shape moved to Option 2, 0169). */
  | { t: "markItems"; moves: { id: string; from: string; to: string }[] }
  /** An elevation's painted highlights fixed by hand (a picture for the report: nothing is measured from it). */
  | { t: "paint"; sheet: string; before: SheetPaint | null; after: SheetPaint | null };
type Step = { label: string; changes: Change[] };
const HISTORY = 60;

function invert(c: Change): Change {
  switch (c.t) {
    case "addMark":
      return { t: "delMark", mark: c.mark };
    case "delMark":
      return { t: "addMark", mark: c.mark };
    case "addMarks":
      return { t: "delMarks", marks: c.marks };
    case "delMarks":
      return { t: "addMarks", marks: c.marks };
    case "movePts":
      return { t: "movePts", id: c.id, before: c.after, after: c.before };
    case "addItem":
      return { t: "delItem", item: c.item, marks: c.marks };
    case "delItem":
      return { t: "addItem", item: c.item, marks: c.marks };
    case "editItem":
      return { t: "editItem", id: c.id, before: c.after, after: c.before };
    case "scale":
      return { t: "scale", before: c.after, after: c.before };
    case "flagMarks":
      return { t: "flagMarks", ids: c.ids, before: c.after, after: c.before };
    case "markItems":
      return { t: "markItems", moves: c.moves.map((m) => ({ id: m.id, from: m.to, to: m.from })) };
    case "paint":
      return { t: "paint", sheet: c.sheet, before: c.after, after: c.before };
  }
}

/** The closest point on the segment a-b to p. */
function onSegment(p: Pt, a: Pt, b: Pt): { q: Pt; d: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const k = len2 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  const q: Pt = [a[0] + k * dx, a[1] + k * dy];
  return { q, d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
}

const TOOLS: { id: Tool; label: string; key: string; icon: LucideIcon; hint: string }[] = [
  { id: "select", label: "Select", key: "V", icon: MousePointer2, hint: "Click a shape to select it (Delete removes it). Drag to move around; scroll to zoom." },
  { id: "pan", label: "Move", key: "H", icon: Hand, hint: "Drag to move around the plan. Scroll to zoom." },
  { id: "scale", label: "Scale", key: "S", icon: RulerDimensionLine, hint: "Click both ends of a dimension you know, then type how long it really is." },
  { id: "area", label: "Area", key: "A", icon: Pentagon, hint: "Click each corner. Click the first corner again or press Enter to finish. Hold Shift for straight lines. Click and drag to move the plan." },
  { id: "linear", label: "Linear", key: "L", icon: Spline, hint: "Click along the wall. Double-click or press Enter to finish. Hold Shift for straight lines. Click and drag to move the plan." },
  { id: "count", label: "Count", key: "C", icon: CircleDot, hint: "Click each one." },
  { id: "cutout", label: "Cutout", key: "X", icon: Scissors, hint: "Trace an area to take out of the selected area item (stairwells, open to below)." },
];

/** Drawing a highlight on an elevation (the report's picture): not a measured shape. */
const PAINT_TOOL = { id: "paint" as Tool, label: "Highlight", key: "", icon: Paintbrush, hint: "Click each corner of the highlight. Click the first corner again or press Enter to close it. Hold Shift for straight lines. It's only a picture: no footage changes." };

/** Tracing an outline for the floor overlay (0135): not a measured shape. */
const OVERLAY_TOOL = { id: "overlay" as Tool, label: "Overlay", key: "", icon: Layers, hint: "Click each corner of the outline. Click the first corner again or press Enter to close it. Hold Shift for straight lines." };

const TOOL_KIND: Partial<Record<Tool, TItem["kind"]>> = { area: "area", cutout: "area", linear: "linear", count: "count" };
const toolFor = (it: Pick<TItem, "kind">): Tool => (it.kind === "area" ? "area" : it.kind === "linear" ? "linear" : "count");

/** Items that roll up together: same assembly and the same features (material, thickness, R-value). */
const groupKey = (it: TItem) => {
  const a = assemblyFor(it);
  if (!a || it.kind === "count") return `item:${it.id}`;
  return [a, it.kind, it.material ?? "", it.thickness_in ?? "", (it.r_value ?? "").replace(/[^0-9.]/g, ""), it.shape ?? "", `o${optOf(it)}`].join("|");
};
/** The middle of a shape (the average of its corners). */
const centerOf = (pts: Pt[]): Pt => [pts.reduce((a, p) => a + p[0], 0) / Math.max(1, pts.length), pts.reduce((a, p) => a + p[1], 0) / Math.max(1, pts.length)];
/** Whether a point is inside a polygon (ray casting). */
function insidePoly(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}
const groupLabel = (it: TItem) => assemblyOf(assemblyFor(it))?.label ?? it.name;
/** Material, thickness and R-value (what makes 2x4 and 2x6 walls different lines). */
const features = (it: TItem) => {
  const bits = [it.material ? MATERIALS.find((m) => m.id === it.material)?.label ?? "" : ""];
  if (it.thickness_in) bits.push(`${num(Number(it.thickness_in), 2)}"`);
  if (it.r_value) bits.push(/^r-?/i.test(it.r_value) ? it.r_value.toUpperCase().replace(/^R(?!-)/, "R-") : `R-${it.r_value}`);
  return bits.filter(Boolean).join(" · ");
};

// The assemblies in AMBIT's measuring guide (lib/takeoff/guide.ts), with the team's starting heights and its
// 10/10 (12/12) pitch; change them to what the plans say.
const PRESETS: { label: string; item: Draft }[] = [
  { label: "Exterior walls", item: { assembly: "exterior_walls", name: "Exterior walls", kind: "linear", material: "open_cell", thickness_in: 5.5, height_ft: 9, area_code: "EW" } },
  { label: "Garage partition walls", item: { assembly: "garage_partition_walls", name: "Garage partition walls", kind: "linear", material: "fiberglass_batts", height_ft: 9, area_code: "EW" } },
  { label: "Knee walls", item: { assembly: "knee_walls", name: "Knee walls", kind: "linear", material: "open_cell", thickness_in: 5.5, height_ft: 4, area_code: "KW" } },
  { label: "Attic demising wall", item: { assembly: "attic_demising_walls", name: "Attic demising wall", kind: "linear", material: "open_cell", thickness_in: 5.5, height_ft: 6, area_code: "DW" } },
  { label: "Gable (GA), on an elevation", item: { assembly: "gable", name: "Gable (GA)", kind: "area", material: "open_cell", thickness_in: 5.5, area_code: "GA" } },
  { label: "Garage gable (GGA), on an elevation", item: { assembly: "garage_gable", name: "Garage gable (GGA)", kind: "area", material: "open_cell", thickness_in: 5.5, area_code: "GGA" } },
  { label: "Gable or dormer wall", item: { assembly: "attic_gable_walls", name: "Gable & dormer walls", kind: "linear", material: "open_cell", thickness_in: 5.5, shape: "gable", pitch: TEAM_PITCH, area_code: "RL" } },
  { label: "Foundation walls", item: { assembly: "foundation_walls", name: "Foundation walls", kind: "linear", material: "closed_cell", thickness_in: 2, height_ft: 8 } },
  { label: "Rim joist to outdoors", item: { assembly: "rim_joist_ambient", name: "Rim joist to outdoors", kind: "linear", material: "closed_cell", thickness_in: 3, height_ft: 11.25 / 12, area_code: "RJ" } },
  { label: "Rim joist to attic", item: { assembly: "rim_joist_attic", name: "Rim joist to attic", kind: "linear", material: "closed_cell", thickness_in: 3, height_ft: 11.25 / 12, area_code: "RJ" } },
  { label: "Attic ceiling (flat)", item: { assembly: "attic_ceilings", name: "Attic ceiling (flat)", kind: "area", material: "blown_fiberglass", area_code: "CL" } },
  { label: "Under decking", item: { assembly: "under_decking", name: "Under decking", kind: "area", material: "fiberglass_batts", area_code: "CL" } },
  { label: "Vaulted ceiling", item: { assembly: "vaulted_ceilings", name: "Vaulted ceiling", kind: "area", material: "blown_fiberglass", pitch: TEAM_PITCH, area_code: "CL" } },
  { label: "Cathedral ceiling", item: { assembly: "cathedral_ceilings", name: "Cathedral ceiling", kind: "area", material: "blown_fiberglass", pitch: TEAM_PITCH, area_code: "CL" } },
  { label: "Sloped ceiling", item: { assembly: "sloped_ceilings", name: "Sloped ceiling", kind: "area", material: "open_cell", thickness_in: 5.5, pitch: TEAM_PITCH, area_code: "RL" } },
  { label: "Roof line (sealed attic)", item: { assembly: "roof_line", name: "Roof line", kind: "area", material: "open_cell", thickness_in: 7, pitch: TEAM_PITCH, area_code: "RL" } },
  { label: "Garage roof line", item: { assembly: "garage_roof_line", name: "Garage roof line", kind: "area", material: "open_cell", thickness_in: 7, pitch: TEAM_PITCH, area_code: "RL" } },
  { label: "Garage ceiling", item: { assembly: "garage_ceiling", name: "Garage ceiling", kind: "area", material: "blown_fiberglass", area_code: "CL" } },
  { label: "Slab (area and perimeter)", item: { assembly: "slab", name: "Slab", kind: "area" } },
  { label: "Floor over garage", item: { assembly: "floor_over_garage", name: "Floor over garage", kind: "area", material: "closed_cell", thickness_in: 3 } },
  { label: "Floor over outdoors", item: { assembly: "floor_over_ambient", name: "Floor over outdoors", kind: "area", material: "closed_cell", thickness_in: 3 } },
  { label: "Garage exterior walls", item: { assembly: "garage_exterior_walls", name: "Garage exterior walls", kind: "linear", material: "fiberglass_batts", height_ft: 9, area_code: "EW" } },
  { label: "Sound walls", item: { assembly: "sound_walls", name: "Sound walls", kind: "linear", material: "fiberglass_batts", height_ft: 9, area_code: "EW" } },
  { label: "Sound floors", item: { assembly: "sound_floors", name: "Sound floors", kind: "area", material: "fiberglass_batts", area_code: "FL" } },
  { label: "Can lights (count)", item: { name: "Recessed lights", kind: "count", material: "other" } },
];

// ------------------------------------------------------------------ pdf.js (loaded only on this screen)
type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjsLoad: Promise<PdfJs> | null = null;
function pdfjs(): Promise<PdfJs> {
  pdfjsLoad ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return m;
  });
  return pdfjsLoad;
}

type TextItem = { str?: string; transform?: number[]; height?: number };

/** Sheet number from the title block (bottom-right corner) and the scale written on the sheet. */
function readSheet(items: TextItem[], toView: (x: number, y: number) => number[], W: number, H: number) {
  const SHEET_NO = /^[A-Z]{1,3}\s?[-.]?\s?\d{1,3}(?:\.\d{1,3})?[A-Z]?$/;
  let best: { s: string; h: number; corner: boolean } | null = null;
  const words: string[] = [];
  for (const it of items) {
    const s = (it.str ?? "").trim();
    if (!s) continue;
    words.push(s);
    if (!SHEET_NO.test(s) || !it.transform) continue;
    const [vx, vy] = toView(it.transform[4], it.transform[5]);
    const corner = vx > W * 0.6 && vy > H * 0.55;
    const h = it.height ?? 0;
    if (!best || (corner && !best.corner) || (corner === best.corner && h > best.h)) best = { s: s.replace(/\s+/g, ""), h, corner };
  }
  return { name: best && best.h >= 8 ? best.s : null, scale: readScale(words.join(" ")) };
}

/** The sheet's text with sizes and places, for sorting it (lib/takeoff/triage). */
function sheetText(items: TextItem[], toView: (x: number, y: number) => number[], W: number, H: number) {
  return items
    .filter((it) => (it.str ?? "").trim())
    .map((it) => {
      const [vx, vy] = it.transform ? toView(it.transform[4], it.transform[5]) : [0, 0];
      return { s: (it.str ?? "").trim(), h: it.height ?? 0, corner: vx > W * 0.6 && vy > H * 0.55 };
    });
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const money0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);


/**
 * One plan reading, as a plain request (Dec 30, 2026). Server actions from one page run one at a time, which made
 * the "several sheets at once" reading go one part after another; requests run side by side. A dropped connection
 * is tried once more.
 */
async function postReading(kind: "tile", takeoffId: string, input: TileInput): Promise<TileResult>;
async function postReading(kind: "sheet", takeoffId: string, input: ReadInput): Promise<ReadResult>;
async function postReading(kind: "tile" | "sheet", takeoffId: string, input: TileInput | ReadInput): Promise<TileResult | ReadResult> {
  let last = "The reading didn't come back. Check the connection and read it again.";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("/api/takeoff/ai/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, takeoffId, input }) });
      if (res.status === 413) return { ok: false, error: "The sheet's picture was too big to send. Read it again." };
      const type = res.headers.get("content-type") ?? "";
      if (type.includes("application/json")) return (await res.json()) as TileResult | ReadResult;
      if (res.redirected || res.status === 401) return { ok: false, error: "You were signed out. Sign in again, then read the rest." };
      last = `The reading didn't come back (${res.status}). Read it again.`;
    } catch {
      // a dropped connection: once more
    }
  }
  return { ok: false, error: last };
}

export function TakeoffWorkspace(props: {
  takeoff: TakeoffInfo;
  files: TFile[];
  sheets: SheetWithAi[];
  items: TItem[];
  marks: TMark[];
  components?: ComponentRow[];
  workAreas?: WorkArea[];
  ops?: boolean;
  /** AMBIT staff (sees AMBIT's own rules). */
  staff?: boolean;
  /** The live estimate's numbers (0135). */
  pricing?: TakeoffPricing;
  /** The contractor's Cost HUB (0136): items can be priced with a package, product or service. */
  book?: CostBook | null;
  /** A takeoff AMBIT is doing for a contractor (Pro Services desk, 0168): back to the job, and send it to them. */
  proJob?: { id: string; company: string } | null;
  /** Options (0169): the database can keep which items are Option 2, Option 3 (not on the base bid). */
  options?: boolean;
}) {
  const t = props.takeoff;
  const book = props.book && props.book.ready ? props.book : null;
  const supabase = useMemo(() => createClient(), []);
  const [files, setFiles] = useState(props.files);
  const [sheets, setSheets] = useState(props.sheets);
  const [items, setItems] = useState(props.items);
  const [marks, setMarks] = useState(props.marks);
  const [status, setStatus] = useState(t.status);
  const [sheetId, setSheetId] = useState<string | null>((props.sheets.find((x) => !isTucked(x.skip)) ?? props.sheets[0])?.id ?? null);
  const [itemId, setItemId] = useState<string | null>(props.items[0]?.id ?? null);
  const [tool, setTool] = useState<Tool>("select");
  const [draft, setDraft] = useState<Pt[]>([]);
  const [hover, setHover] = useState<Pt | null>(null);
  const [selMark, setSelMark] = useState<string | null>(null);
  // The "Add option" list for the selected shape (0169).
  const [optMenu, setOptMenu] = useState(false);
  /** The toolbar's Highlight menu on an elevation (pick a color, then draw it). */
  const [hiMenu, setHiMenu] = useState(false);
  useEffect(() => setOptMenu(false), [selMark]);
  const [view, setView] = useState<View>({ z: 0.3, x: 0, y: 0 });
  const [renderScale, setRenderScale] = useState(1.5);
  const [rendering, setRendering] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [editor, setEditor] = useState<Draft | null>(null);
  const [scaleDlg, setScaleDlg] = useState<{ dist: number | null } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [labels, setLabels] = useState(true);
  const [help, setHelp] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [sheetQ, setSheetQ] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  // The teachable AI
  const [aiRead, setAiRead] = useState<TakeoffAi | null>(t.ai_read ?? null);
  const [comps, setComps] = useState<ComponentRow[]>(props.components ?? []);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiRun, setAiRun] = useState<RunState | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [tab, setTab] = useState<"items" | "alerts">("items");
  // Only some items on the plan: hovering one in the list (peek), or clicking it (solo, until Esc / Show all).
  const [solo, setSolo] = useState<string[] | null>(null);
  const [peek, setPeek] = useState<string[] | null>(null);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const [builder, setBuilder] = useState(t.builder ?? "");
  // The job setup questionnaire (0133) and the sheets left out.
  const [setup, setSetup] = useState<TakeoffSetup | null>(() => readSetup(t.setup));
  const [setupOpen, setSetupOpen] = useState(false);
  // The live estimate (0135): sets and labor + material as you trace.
  const [pricing, setPricing] = useState<TakeoffPricing>(props.pricing ?? defaultPricing());
  const [pricingOpen, setPricingOpen] = useState(false);
  const [pricingSaving, setPricingSaving] = useState(false);
  // The floor overlay (0135): the 2nd floor laid over the 1st, matched at the stairwell.
  const [overlay, setOverlay] = useState<FloorOverlay | null>(() => readOverlay(t.overlay));
  const [ovl, setOvl] = useState<OvlStep | null>(null);
  // The traced 2nd floor perimeter: drawn, then copied (a clipboard until it's pasted on the 1st floor plan).
  const [ovlDraft, setOvlDraft] = useState<{ upper: string; outline: Pt[] | null; copied?: boolean } | null>(null);
  const [showOvl, setShowOvl] = useState(true);
  const [ovlHover, setOvlHover] = useState<string | null>(null);
  const [ovlAdded, setOvlAdded] = useState<Record<string, string>>({});
  const ovlDrag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const savedOvl = useRef<FloorOverlay | null>(readOverlay(t.overlay));
  // The envelope painted on the elevations (0135).
  const [showPaint, setShowPaint] = useState(true);
  const [painting, setPainting] = useState<string | null>(null);
  // Fixing the painted highlights by hand: the selected highlight, what's being drawn, and the one-time
  // "this is only a picture" note (asked once each time the takeoff is opened).
  const [paintSel, setPaintSel] = useState<number | null>(null);
  const [paintKind, setPaintKind] = useState<PaintKey | null>(null);
  const [paintNote, setPaintNote] = useState<null | (() => void)>(null);
  const paintOk = useRef(false);
  const paintDrag = useRef<{ idx: number; vi: number; before: SheetPaint; moved: boolean; inserted: boolean } | null>(null);
  const [setupSaving, setSetupSaving] = useState(false);
  const afterSetup = useRef<(() => void) | null>(null);
  const [showTucked, setShowTucked] = useState(false);

  const vpRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const docs = useRef(new Map<string, Promise<PDFDocumentProxy>>());
  const hist = useRef<{ undo: Step[]; redo: Step[]; draftRedo: Pt[]; busy: boolean }>({ undo: [], redo: [], draftRedo: [], busy: false });
  const [, setHistV] = useState(0);
  const vertexDrag = useRef<{ markId: string; index: number; before: Pt[]; inserted: boolean; moved: boolean } | null>(null);
  const pending = useRef<{ points: Pt[]; cutout: boolean; kind: TItem["kind"] } | null>(null);
  const keys = useRef({ shift: false, space: false });
  const viewRef = useRef(view);
  viewRef.current = view;

  const sheet = sheets.find((s) => s.id === sheetId) ?? null;
  const W = sheet?.width_pt ?? 0;
  const H = sheet?.height_pt ?? 0;
  // A page turned on screen (Dec 16 2026): shapes stay in the page's own points (so nothing measured moves or
  // changes size); only the picture turns. D = the page as it shows, turned.
  const rot = normDeg(Math.round(Number(sheet?.rotation ?? 0) / 90) * 90);
  const DW = rot === 90 || rot === 270 ? H : W;
  const DH = rot === 90 || rot === 270 ? W : H;
  const toDisp = (p: Pt): Pt => (rot === 90 ? [H - p[1], p[0]] : rot === 180 ? [W - p[0], H - p[1]] : rot === 270 ? [p[1], W - p[0]] : p);
  const fromDisp = (q: Pt): Pt => (rot === 90 ? [q[1], H - q[0]] : rot === 180 ? [W - q[0], H - q[1]] : rot === 270 ? [W - q[1], q[0]] : q);
  /** A move on screen as a move on the page. */
  const vecFromDisp = (v: Pt): Pt => (rot === 90 ? [v[1], -v[0]] : rot === 180 ? [-v[0], -v[1]] : rot === 270 ? [-v[1], v[0]] : v);
  const stageTurn = rot === 90 ? ` translate(${H}px, 0px) rotate(90deg)` : rot === 180 ? ` translate(${W}px, ${H}px) rotate(180deg)` : rot === 270 ? ` translate(0px, ${W}px) rotate(270deg)` : "";
  const sheetMap = useMemo(() => new Map(sheets.map((s) => [s.id, s])), [sheets]);
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const item = itemId ? itemMap.get(itemId) ?? null : null;
  const sheetMarks = useMemo(() => marks.filter((m) => m.sheet_id === sheetId), [marks, sheetId]);
  const vis = useMemo(() => {
    const v = peek ?? solo;
    return v ? new Set(v) : null;
  }, [peek, solo]);
  /** Each assembly's own color (exterior walls blue, garage partition walls green, roof line yellow...). */
  const col = (it: TItem) => colorOf(it);
  /** A preset as a new item: the job setup's insulation for its assembly, and the assembly's color. */
  const fromPreset = (d: Draft): Draft => {
    const a = (d.assembly ?? null) as AssemblyKey | null;
    const m = a ? setupMaterial(setup, a) : null;
    return { ...d, ...(m ? { material: m.material, thickness_in: m.thickness_in } : {}), color: assemblyOf(a)?.color ?? COLORS[items.length % COLORS.length] };
  };

  const flash = useCallback((kind: "ok" | "err" | "info", text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((cur) => (cur && cur.text === text ? null : cur)), kind === "err" ? 7000 : 3500);
  }, []);

  // ---------------------------------------------------------------- loading and drawing the plan
  const loadDoc = useCallback(
    (fileId: string): Promise<PDFDocumentProxy> => {
      let p = docs.current.get(fileId);
      if (!p) {
        const f = files.find((x) => x.id === fileId);
        if (!f?.url) return Promise.reject(new Error("The plan file couldn't be opened. Reload the page."));
        p = pdfjs().then((m) => m.getDocument({ url: f.url!, isEvalSupported: false }).promise);
        docs.current.set(fileId, p);
        p.catch(() => docs.current.delete(fileId));
      }
      return p;
    },
    [files],
  );

  const fit = useCallback(() => {
    const vp = vpRef.current;
    if (!vp || !DW || !DH) return;
    const r = vp.getBoundingClientRect();
    const z = Math.max(0.02, Math.min((r.width - 32) / DW, (r.height - 32) / DH));
    setView({ z, x: (r.width - DW * z) / 2, y: (r.height - DH * z) / 2 });
  }, [DW, DH]);

  useEffect(() => {
    fit();
    setDraft([]);
    setSelMark(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetId, W, H, rot]);

  // Sharper picture as you zoom in (redrawn a moment after zooming stops).
  useEffect(() => {
    if (!W || !H) return;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const cap = Math.sqrt(16_000_000 / (W * H));
    const want = clamp(view.z * dpr, 0.75, cap);
    const steps = [0.75, 1, 1.5, 2, 3, 4, 6, 8, 12];
    const pick = Math.min(steps.find((x) => x >= want * 0.92) ?? steps[steps.length - 1], cap);
    if (Math.abs(pick - renderScale) < 0.01) return;
    const id = window.setTimeout(() => setRenderScale(pick), 220);
    return () => window.clearTimeout(id);
  }, [view.z, W, H, renderScale]);

  useEffect(() => {
    if (!sheet) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    setRendering(true);
    loadDoc(sheet.file_id)
      .then(async (doc) => {
        const page = await doc.getPage(sheet.page);
        if (cancelled) return;
        const vp = page.getViewport({ scale: renderScale });
        const off = document.createElement("canvas");
        off.width = Math.floor(vp.width);
        off.height = Math.floor(vp.height);
        task = page.render({ canvas: off, viewport: vp });
        await task.promise;
        if (cancelled) return;
        const c = canvasRef.current;
        if (c) {
          c.width = off.width;
          c.height = off.height;
          c.getContext("2d")?.drawImage(off, 0, 0);
        }
        setRendering(false);
      })
      .catch((e: { name?: string; message?: string }) => {
        if (cancelled || e?.name === "RenderingCancelledException") return;
        setRendering(false);
        flash("err", e?.message || "The plan didn't open.");
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [sheet?.id, sheet?.file_id, sheet?.page, renderScale, loadDoc, flash]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- zoom and move
  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016));
      setView((v) => {
        const z = clamp(v.z * k, 0.02, 24);
        return { z, x: cx - (cx - v.x) * (z / v.z), y: cy - (cy - v.y) * (z / v.z) };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [sheetId]);

  const zoomBy = (k: number) => {
    const el = vpRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.width / 2;
    const cy = r.height / 2;
    setView((v) => {
      const z = clamp(v.z * k, 0.02, 24);
      return { z, x: cx - (cx - v.x) * (z / v.z), y: cy - (cy - v.y) * (z / v.z) };
    });
  };

  const toPt = (e: { clientX: number; clientY: number }): Pt => {
    const r = vpRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return fromDisp([(e.clientX - r.left - v.x) / v.z, (e.clientY - r.top - v.y) / v.z]);
  };

  // Shift: straight lines (every 45 degrees) from the last point.
  const snap = (p: Pt): Pt => {
    if (!keys.current.shift || !draft.length) return p;
    const [x0, y0] = draft[draft.length - 1];
    const dx = p[0] - x0;
    const dy = p[1] - y0;
    const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return [x0 + Math.cos(a) * len, y0 + Math.sin(a) * len];
  };

  // ---------------------------------------------------------------- history: every change goes through here
  const itemRow = (it: TItem) => ({
    id: it.id,
    takeoff_id: t.id,
    name: it.name,
    kind: it.kind,
    color: it.color,
    material: it.material,
    thickness_in: it.thickness_in,
    r_value: it.r_value,
    height_ft: it.height_ft,
    pitch: it.pitch,
    deduct_sqft: it.deduct_sqft ?? 0,
    hidden: it.hidden ?? false,
    sort: it.sort ?? 0,
    area_code: it.area_code ?? null,
    shape: it.shape ?? null,
    assembly: it.assembly ?? null,
    ai: it.ai ?? false,
    ...(book && it.cost_ref ? { cost_ref: it.cost_ref } : {}),
    ...(props.options ? { option_no: optOf(it) > 1 ? optOf(it) : null } : {}),
  });
  const markRow = (m: TMark) => ({ id: m.id, takeoff_id: t.id, item_id: m.item_id, sheet_id: m.sheet_id, points: m.points, cutout: m.cutout, ai: m.ai ?? false, ref: m.ref ?? false, note: m.note ?? null });

  /** Makes one change: on screen right away, then saved. False if it didn't save (the screen is put back). */
  const run = async (c: Change): Promise<boolean> => {
    let error: { message: string } | null = null;
    switch (c.t) {
      case "addMark": {
        setMarks((m) => [...m.filter((x) => x.id !== c.mark.id), c.mark]);
        ({ error } = await supabase.from("takeoff_marks").insert(markRow(c.mark)));
        if (error) setMarks((m) => m.filter((x) => x.id !== c.mark.id));
        break;
      }
      case "delMark": {
        setMarks((m) => m.filter((x) => x.id !== c.mark.id));
        setSelMark((s) => (s === c.mark.id ? null : s));
        ({ error } = await supabase.from("takeoff_marks").delete().eq("id", c.mark.id));
        if (error) setMarks((m) => [...m, c.mark]);
        break;
      }
      case "addMarks": {
        const ids = new Set(c.marks.map((x) => x.id));
        setMarks((m) => [...m.filter((x) => !ids.has(x.id)), ...c.marks]);
        for (let i = 0; i < c.marks.length && !error; i += 300) ({ error } = await supabase.from("takeoff_marks").insert(c.marks.slice(i, i + 300).map(markRow)));
        if (error) {
          setMarks((m) => m.filter((x) => !ids.has(x.id)));
          await supabase.from("takeoff_marks").delete().in("id", [...ids]);
        }
        break;
      }
      case "delMarks": {
        const ids = new Set(c.marks.map((x) => x.id));
        setMarks((m) => m.filter((x) => !ids.has(x.id)));
        setSelMark((sm) => (sm && ids.has(sm) ? null : sm));
        for (let i = 0; i < c.marks.length && !error; i += 300) ({ error } = await supabase.from("takeoff_marks").delete().in("id", c.marks.slice(i, i + 300).map((x) => x.id)));
        if (error) setMarks((m) => [...m.filter((x) => !ids.has(x.id)), ...c.marks]);
        break;
      }
      case "movePts": {
        setMarks((m) => m.map((x) => (x.id === c.id ? { ...x, points: c.after } : x)));
        ({ error } = await supabase.from("takeoff_marks").update({ points: c.after }).eq("id", c.id));
        if (error) setMarks((m) => m.map((x) => (x.id === c.id ? { ...x, points: c.before } : x)));
        break;
      }
      case "addItem": {
        setItems((l) => [...l.filter((x) => x.id !== c.item.id), c.item].sort((a, b) => a.sort - b.sort));
        setMarks((m) => [...m.filter((x) => !c.marks.some((y) => y.id === x.id)), ...c.marks]);
        ({ error } = await supabase.from("takeoff_items").insert(itemRow(c.item)));
        for (let i = 0; i < c.marks.length && !error; i += 300) ({ error } = await supabase.from("takeoff_marks").insert(c.marks.slice(i, i + 300).map(markRow)));
        if (error) {
          setItems((l) => l.filter((x) => x.id !== c.item.id));
          setMarks((m) => m.filter((x) => x.item_id !== c.item.id));
          await supabase.from("takeoff_items").delete().eq("id", c.item.id);
        }
        break;
      }
      case "delItem": {
        setItems((l) => l.filter((x) => x.id !== c.item.id));
        setMarks((m) => m.filter((x) => x.item_id !== c.item.id));
        setItemId((cur) => (cur === c.item.id ? null : cur));
        ({ error } = await supabase.from("takeoff_items").delete().eq("id", c.item.id));
        if (error) {
          setItems((l) => [...l, c.item].sort((a, b) => a.sort - b.sort));
          setMarks((m) => [...m, ...c.marks]);
        }
        break;
      }
      case "editItem": {
        setItems((l) => l.map((x) => (x.id === c.id ? { ...x, ...c.after } : x)));
        ({ error } = await supabase.from("takeoff_items").update(c.after).eq("id", c.id));
        if (error) setItems((l) => l.map((x) => (x.id === c.id ? { ...x, ...c.before } : x)));
        break;
      }
      case "markItems": {
        const to = new Map(c.moves.map((m) => [m.id, m.to]));
        setMarks((m) => m.map((x) => (to.has(x.id) ? { ...x, item_id: to.get(x.id)! } : x)));
        for (const dest of new Set(c.moves.map((m) => m.to))) {
          if (error) break;
          ({ error } = await supabase.from("takeoff_marks").update({ item_id: dest }).in("id", c.moves.filter((m) => m.to === dest).map((m) => m.id)));
        }
        if (error) {
          const from = new Map(c.moves.map((m) => [m.id, m.from]));
          setMarks((m) => m.map((x) => (from.has(x.id) ? { ...x, item_id: from.get(x.id)! } : x)));
        }
        break;
      }
      case "flagMarks": {
        const ids = new Set(c.ids);
        setMarks((m) => m.map((x) => (ids.has(x.id) ? { ...x, ai: c.after } : x)));
        for (let i = 0; i < c.ids.length && !error; i += 300) ({ error } = await supabase.from("takeoff_marks").update({ ai: c.after }).in("id", c.ids.slice(i, i + 300)));
        if (error) setMarks((m) => m.map((x) => (ids.has(x.id) ? { ...x, ai: c.before } : x)));
        break;
      }
      case "paint": {
        setSheets((l) => l.map((x) => (x.id === c.sheet ? { ...x, paint: c.after } : x)));
        ({ error } = await supabase.from("takeoff_sheets").update({ paint: c.after }).eq("id", c.sheet));
        if (error) setSheets((l) => l.map((x) => (x.id === c.sheet ? { ...x, paint: c.before } : x)));
        break;
      }
      case "scale": {
        const by = new Map(c.after.map((x) => [x.id, x]));
        setSheets((s) => s.map((x) => (by.has(x.id) ? { ...x, ...by.get(x.id)! } : x)));
        for (const x of c.after) {
          const r = await supabase.from("takeoff_sheets").update({ ft_per_pt: x.ft_per_pt, scale_label: x.scale_label, scale_source: x.scale_source }).eq("id", x.id);
          if (r.error) error = r.error;
        }
        break;
      }
    }
    if (error) flash("err", `Didn't save: ${error.message}`);
    return !error;
  };

  const bump = () => setHistV((v) => v + 1);

  /** A new change: made, saved, and remembered so it can be undone. */
  const commit = async (step: Step) => {
    const h = hist.current;
    let ok = true;
    for (const c of step.changes) if (!(await run(c))) ok = false;
    if (!ok) return false;
    h.undo.push(step);
    if (h.undo.length > HISTORY) h.undo.shift();
    h.redo = [];
    bump();
    return true;
  };

  const undo = async () => {
    const h = hist.current;
    if (draft.length) {
      h.draftRedo.push(draft[draft.length - 1]);
      setDraft((d) => d.slice(0, -1));
      return;
    }
    if (h.busy) return;
    const step = h.undo.pop();
    if (!step) return flash("info", "Nothing to undo.");
    h.busy = true;
    bump();
    for (const c of [...step.changes].reverse().map(invert)) await run(c);
    h.redo.push(step);
    h.busy = false;
    bump();
    flash("info", `Undone: ${step.label}`);
  };

  const redo = async () => {
    const h = hist.current;
    if (draft.length && h.draftRedo.length) {
      const p = h.draftRedo.pop()!;
      setDraft((d) => [...d, p]);
      return;
    }
    if (h.busy) return;
    const step = h.redo.pop();
    if (!step) return flash("info", "Nothing to redo.");
    h.busy = true;
    bump();
    for (const c of step.changes) await run(c);
    h.undo.push(step);
    h.busy = false;
    bump();
    flash("info", `Redone: ${step.label}`);
  };

  // ---------------------------------------------------------------- saving shapes
  const addMark = async (points: Pt[], cutout = false, forItem?: TItem) => {
    if (!sheet) return;
    const kind = TOOL_KIND[cutout ? "cutout" : tool] ?? (points.length === 1 ? "count" : null);
    let target = forItem ?? item;
    if (!target || (kind && target.kind !== kind)) {
      // The selected item measures something else: use the latest item of the right kind, or make one.
      const alt = [...items].reverse().find((i) => i.kind === kind);
      if (alt && !forItem) {
        target = alt;
        setItemId(alt.id);
      } else {
        pending.current = { points, cutout, kind: kind ?? "area" };
        setEditor({ kind: kind ?? "area", color: COLORS[items.length % COLORS.length] });
        flash("info", `Name what you just ${kind === "count" ? "counted" : "traced"} and it's saved to it.`);
        return;
      }
    }
    if (cutout && target.kind !== "area") {
      flash("err", "Cutouts come out of an area item. Pick an area item first.");
      return;
    }
    const pts = points.map((p) => [round2(p[0]), round2(p[1])] as Pt);
    const mark: TMark = { id: crypto.randomUUID(), item_id: target.id, sheet_id: sheet.id, points: pts, cutout };
    const saved = await commit({ label: `${cutout ? "cutout from" : target.kind === "count" ? "count on" : "shape on"} ${target.name}`, changes: [{ t: "addMark", mark }] });
    if (saved && !sheet.ft_per_pt && target.kind !== "count") flash("info", "Saved. This sheet has no scale yet, so it has no size until you set one (Scale tool).");
  };

  const deleteMark = async (id: string) => {
    const gone = marks.find((m) => m.id === id);
    if (!gone) return;
    setSelMark(null);
    await commit({ label: `deleted shape on ${itemMap.get(gone.item_id)?.name ?? "an item"}`, changes: [{ t: "delMark", mark: gone }] });
  };

  const finish = () => {
    if (tool === "paint") {
      if (draft.length >= 3) addFace(draft.map((q) => [round2(q[0]), round2(q[1])] as Pt));
      else if (draft.length) flash("info", "A highlight needs at least 3 corners.");
      setDraft([]);
      hist.current.draftRedo = [];
      setTool("select");
      setPaintKind(null);
      return;
    }
    if (tool === "overlay") {
      if (draft.length >= 3) overlayShape(draft);
      else if (draft.length) flash("info", "An outline needs at least 3 corners.");
      setDraft([]);
      hist.current.draftRedo = [];
      return;
    }
    if ((tool === "area" || tool === "cutout") && draft.length >= 3) void addMark(draft, tool === "cutout");
    else if (tool === "linear" && draft.length >= 2) void addMark(draft);
    else if (draft.length) flash("info", tool === "linear" ? "A line needs at least 2 points." : "An area needs at least 3 corners.");
    setDraft([]);
    hist.current.draftRedo = [];
  };

  // ---------------------------------------------------------------- editing corners of a shape (Select tool)
  /** Starts dragging corner `index` of a shape; `insertAt` adds a new corner there first (clicked on a side). */
  const lastPress = useRef<{ key: string; at: number } | null>(null);
  const startVertex = (e: React.PointerEvent, m: TMark, index: number, insertAt?: Pt) => {
    e.stopPropagation();
    e.preventDefault();
    if (!insertAt) {
      // A second press on the same corner within a moment: remove that corner.
      const key = `${m.id}:${index}`;
      const now = Date.now();
      if (lastPress.current && lastPress.current.key === key && now - lastPress.current.at < 400) {
        lastPress.current = null;
        const kind = itemMap.get(m.item_id)?.kind ?? "area";
        removeVertex(m, index, kind);
        return;
      }
      lastPress.current = { key, at: now };
    }
    const before = m.points.map((p) => [p[0], p[1]] as Pt);
    let pts = before;
    if (insertAt) {
      pts = [...before.slice(0, index), insertAt, ...before.slice(index)];
      setMarks((list) => list.map((x) => (x.id === m.id ? { ...x, points: pts } : x)));
    }
    vertexDrag.current = { markId: m.id, index, before, inserted: Boolean(insertAt), moved: false };
    vpRef.current?.setPointerCapture(e.pointerId);
  };

  const removeVertex = (m: TMark, index: number, kind: TItem["kind"]) => {
    const min = kind === "area" ? 3 : kind === "linear" ? 2 : 1;
    if (m.points.length <= min) {
      flash("info", kind === "count" ? "Delete the shape instead (Delete key)." : `A${kind === "area" ? "n area needs at least 3 corners" : " line needs at least 2 points"}.`);
      return;
    }
    const after = m.points.filter((_, i) => i !== index);
    const changes: Change[] = [{ t: "movePts", id: m.id, before: m.points, after }];
    if (m.ai) changes.push({ t: "flagMarks", ids: [m.id], before: true, after: false });
    void commit({ label: "removed a corner", changes });
  };

  const finishVertex = () => {
    const d = vertexDrag.current;
    vertexDrag.current = null;
    if (!d) return;
    const m = marks.find((x) => x.id === d.markId);
    if (!m) return;
    if (!d.moved && !d.inserted) return;
    const after = m.points.map((p) => [round2(p[0]), round2(p[1])] as Pt);
    // Editing an AI shape counts as checking it.
    const changes: Change[] = [{ t: "movePts", id: m.id, before: d.before, after }];
    if (m.ai) changes.push({ t: "flagMarks", ids: [m.id], before: true, after: false });
    void commit({ label: d.inserted ? "added a corner" : "moved a corner", changes });
  };

  const pickTool = (id: Tool) => {
    setTool(id);
    setDraft([]);
    if (id !== "paint") setPaintKind(null);
    if (id !== "select") {
      setSelMark(null);
      setPaintSel(null);
    }
    if (id === "scale") flash("info", "Click both ends of a dimension you know, like an outside wall.");
  };

  // ---------------------------------------------------------------- mouse / touch on the plan
  // Click and hold, then drag, moves the plan in every tool (a click without dragging still places a point).
  // `pan`: this press only moves the plan (Move tool, middle button, Space held).
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean; pan: boolean } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    if (e.button === 2 || !sheet) return;
    // Buttons floating over the plan (the no-scale note) work as buttons.
    if ((e.target as HTMLElement).closest("button, a, input, select, label")) return;
    const pan = tool === "pan" || tool === "select" || e.button === 1 || keys.current.space;
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, pan };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const pd = paintDrag.current;
    if (pd && sheet) {
      const p = toPt(e);
      pd.moved = true;
      const sid = sheet.id;
      setSheets((l) =>
        l.map((x) => {
          const pp = x.id === sid ? readPaint(x.paint) : null;
          if (!pp) return x;
          return { ...x, paint: { ...pp, faces: pp.faces.map((f, i) => (i === pd.idx ? { ...f, points: f.points.map((q, j) => (j === pd.vi ? p : q)) } : f)) } };
        }),
      );
      return;
    }
    const od = ovlDrag.current;
    if (od) {
      const z0 = viewRef.current.z;
      const mv = vecFromDisp([(e.clientX - od.x) / z0, (e.clientY - od.y) / z0]);
      setOverlay((o) => (o ? { ...o, dx: round2(od.dx + mv[0]), dy: round2(od.dy + mv[1]) } : o));
      return;
    }
    const vd = vertexDrag.current;
    if (vd) {
      const p = toPt(e);
      vd.moved = true;
      setMarks((list) => list.map((x) => (x.id === vd.markId ? { ...x, points: x.points.map((q, i) => (i === vd.index ? p : q)) } : x)));
      return;
    }
    const d = drag.current;
    if (d) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) > 5) d.moved = true;
      if (d.moved) setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
    }
    if (tool !== "select" && tool !== "pan" && sheet) setHover(snap(toPt(e)));
  };
  const onUp = (e: React.PointerEvent) => {
    if (paintDrag.current) {
      finishPaintVertex();
      return;
    }
    if (ovlDrag.current) {
      ovlDrag.current = null;
      return;
    }
    if (vertexDrag.current) {
      finishVertex();
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || !sheet) return;
    if (tool === "select") {
      setSelMark(null);
      setPaintSel(null);
      return;
    }
    if (d.pan) return;
    const p = snap(toPt(e));
    if (tool === "count") {
      void addMark([p]);
      return;
    }
    if (tool === "scale") {
      const pts = [...draft, p];
      if (pts.length >= 2) {
        setDraft(pts.slice(0, 2));
        setScaleDlg({ dist: dist(pts[0], pts[1]) });
      } else setDraft(pts);
      return;
    }
    if (draft.length) {
      const last = draft[draft.length - 1];
      if (dist(p, last) * view.z < 6) {
        finish(); // second click of a double-click
        return;
      }
      if ((tool === "area" || tool === "cutout" || tool === "overlay" || tool === "paint") && draft.length >= 3 && dist(p, draft[0]) * view.z < 12) {
        finish();
        return;
      }
    }
    setDraft((dft) => [...dft, p]);
  };

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Shift") keys.current.shift = true;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, [contenteditable=true]") || editor || scaleDlg || setupOpen || paintNote) return;
      if (e.key === " ") {
        keys.current.space = true;
        e.preventDefault();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void (e.shiftKey ? redo() : undo());
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        void redo();
        return;
      }
      // The 2nd floor overlay: Copy the traced perimeter, Paste it on the 1st floor plan.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "c" && ovl === "copy") {
        e.preventDefault();
        ovlCopy();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "v" && ovlDraft?.outline && ovlDraft.copied && !overlay) {
        e.preventDefault();
        ovlPaste();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (ovl === "place" && (e.key === "[" || e.key === "]" || e.key === "{" || e.key === "}")) {
        e.preventDefault();
        ovlTurn(e.key === "[" ? -1 : e.key === "]" ? 1 : e.key === "{" ? -90 : 90);
        return;
      }
      if (ovl === "place" && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key as "ArrowUp"] ?? [0, 0];
        ovlNudge(d[0], d[1], e.shiftKey);
        return;
      }
      if (e.key === "Escape") {
        if (draft.length) setDraft([]);
        else if (tool === "paint") pickTool("select");
        else if (paintSel !== null) setPaintSel(null);
        else if (ovl) ovlClose();
        else if (selMark) setSelMark(null);
        else if (solo) setSolo(null);
        else pickTool("select");
        return;
      }
      if (e.key === "Enter") {
        if (ovl === "place" && !draft.length) ovlDone();
        else finish();
        return;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        if (draft.length) setDraft((d) => d.slice(0, -1));
        else if (selMark) void deleteMark(selMark);
        else if (paintSel !== null && tool === "select") deleteFace(paintSel);
        else if (ovl && ovl !== "outline" && ovl !== "lower") ovlDelete();
        return;
      }
      if (e.key === "+" || e.key === "=") return zoomBy(1.25);
      if (e.key === "-") return zoomBy(0.8);
      if (e.key.toLowerCase() === "f") return fit();
      const tk = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (tk) pickTool(tk.id);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") keys.current.shift = false;
      if (e.key === " ") keys.current.space = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  });

  // ---------------------------------------------------------------- job setup and sheet sorting (0133)
  /** Has database update 0133 run? (The takeoff row then has these columns.) */
  const v133 = "sheets_sorted_at" in t || "setup" in t;
  const saveSetup = async (v: TakeoffSetup) => {
    setSetupSaving(true);
    const row: TakeoffSetup = { ...v, at: new Date().toISOString() };
    const { error } = await supabase.from("takeoffs").update({ setup: row }).eq("id", t.id);
    setSetupSaving(false);
    if (error) {
      flash("err", /setup|column/i.test(error.message) ? "The job setup needs database update 0133 first." : error.message);
      return;
    }
    setSetup(row);
    setSetupOpen(false);
    flash("ok", "Job setup saved. The AI follows it on every sheet.");
    const next = afterSetup.current;
    afterSetup.current = null;
    next?.();
  };
  // Plans uploaded and no answers yet: ask before the takeoff starts.
  useEffect(() => {
    if (v133 && sheets.length && !setup) setSetupOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Sorts sheets from their text (lib/takeoff/triage): left out ones are saved with why. */
  const sortSheets = async (list: TSheet[]): Promise<{ id: string; skip: SkipReason }[]> => {
    const out: { id: string; skip: SkipReason }[] = [];
    const pages = new Map(files.map((f) => [f.id, f.pages ?? 0]));
    for (const sh of list) {
      try {
        const doc = await loadDoc(sh.file_id);
        const page = await doc.getPage(sh.page);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();
        const why = triage({ number: sh.name, page: sh.page, pages: pages.get(sh.file_id) || doc.numPages, items: sheetText(tc.items as TextItem[], (x, y) => vp.convertToViewportPoint(x, y), vp.width, vp.height) });
        page.cleanup();
        if (why) out.push({ id: sh.id, skip: why });
      } catch {
        // a page that won't open stays as it is
      }
    }
    return out;
  };
  const sortedNote = (found: { skip: SkipReason }[]) => {
    const tucked = found.filter((x) => isTucked(x.skip));
    const kinds = [...new Set(tucked.map((x) => SKIP_LABEL[x.skip].toLowerCase()))];
    const cover = found.filter((x) => x.skip === "cover" || x.skip === "site").length;
    return [
      tucked.length ? `${tucked.length} sheet${tucked.length === 1 ? "" : "s"} tucked away (${kinds.join(", ")})` : "",
      cover ? `${cover} cover/site sheet${cover === 1 ? "" : "s"} won't be read` : "",
    ].filter(Boolean).join("; ");
  };
  // Takeoffs from before sheet sorting: sort their sheets once.
  const sortedOnce = useRef(false);
  useEffect(() => {
    if (sortedOnce.current || !v133 || t.sheets_sorted_at || !sheets.length || sheets.some((x) => x.skip)) return;
    sortedOnce.current = true;
    void (async () => {
      const found = await sortSheets(sheets);
      for (const k of [...new Set(found.map((x) => x.skip))]) {
        const ids = found.filter((x) => x.skip === k).map((x) => x.id);
        await supabase.from("takeoff_sheets").update({ skip: k }).in("id", ids);
      }
      await supabase.from("takeoffs").update({ sheets_sorted_at: new Date().toISOString() }).eq("id", t.id);
      if (found.length) {
        const by = new Map(found.map((x) => [x.id, x.skip]));
        setSheets((l) => l.map((x) => (by.has(x.id) ? { ...x, skip: by.get(x.id)! } : x)));
        if (sheetId && isTucked(by.get(sheetId))) setSheetId(sheets.find((x) => !isTucked(by.get(x.id) ?? x.skip))?.id ?? sheetId);
        flash("info", `Sheets sorted: ${sortedNote(found)}. Undo any of it from the sheet list.`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files.length]);

  const setSkip = (sh: TSheet, skip: string | null) => {
    void saveSheets([sh.id], { skip });
    if (skip && isTucked(skip) && sh.id === sheetId) setSheetId(sheets.find((x) => x.id !== sh.id && !isTucked(x.skip))?.id ?? sheetId);
  };

  // ---------------------------------------------------------------- uploading plans
  const upload = async (list: FileList | File[]) => {
    const pdfs = Array.from(list).filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (!pdfs.length) {
      flash("err", "Plans need to be PDF files.");
      return;
    }
    let firstNew: string | null = null;
    let sort = sheets.length;
    for (const file of pdfs) {
      try {
        setBusy(`Uploading ${file.name} (${num(file.size / 1048576, 1)} MB)…`);
        const path = `${t.id}/${crypto.randomUUID()}.pdf`;
        const up = await supabase.storage.from("plans").upload(path, file, { contentType: "application/pdf", upsert: false });
        if (up.error) throw new Error(`${file.name} didn't upload: ${up.error.message}`);
        setBusy(`Opening ${file.name}…`);
        const m = await pdfjs();
        const doc = await m.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
        const { data: frow, error: fe } = await supabase
          .from("takeoff_files")
          .insert({ takeoff_id: t.id, path, file_name: file.name.slice(0, 200), size: file.size, pages: doc.numPages })
          .select("id, path, file_name, size, pages")
          .single<Omit<TFile, "url">>();
        if (fe || !frow) throw new Error(fe?.message ?? "Couldn't save the file.");
        const signed = await supabase.storage.from("plans").createSignedUrl(path, 60 * 60 * 12);
        docs.current.set(frow.id, Promise.resolve(doc));
        setFiles((f) => [...f, { ...frow, url: signed.data?.signedUrl ?? null }]);

        const rows: Omit<TSheet, "id">[] = [];
        const skipped: { i: number; skip: SkipReason }[] = [];
        let scaled = 0;
        for (let p = 1; p <= doc.numPages; p++) {
          setBusy(`Reading ${file.name}: sheet ${p} of ${doc.numPages}…`);
          const page = await doc.getPage(p);
          const vp = page.getViewport({ scale: 1 });
          let name: string | null = null;
          let scale: { label: string; ftPerIn: number } | null = null;
          let skip: SkipReason | null = null;
          try {
            const tc = await page.getTextContent();
            const r = readSheet(tc.items as TextItem[], (x, y) => vp.convertToViewportPoint(x, y), vp.width, vp.height);
            name = r.name;
            scale = r.scale;
            skip = triage({ number: r.name, page: p, pages: doc.numPages, items: sheetText(tc.items as TextItem[], (x, y) => vp.convertToViewportPoint(x, y), vp.width, vp.height) });
          } catch {
            // no text on this page (a scan): name and scale by hand
          }
          if (skip) skipped.push({ i: rows.length, skip });
          if (scale) scaled++;
          rows.push({
            file_id: frow.id,
            page: p,
            name: name ?? (doc.numPages > 1 ? `Page ${p}` : file.name.replace(/\.pdf$/i, "").slice(0, 60)),
            width_pt: round2(vp.width),
            height_pt: round2(vp.height),
            ft_per_pt: scale ? ftPerPt(scale.ftPerIn) : null,
            scale_label: scale?.label ?? null,
            scale_source: scale ? "read" : null,
            sort: ++sort,
            // Sorted as it's uploaded (0133): electrical, HVAC, plumbing... tucked away; the cover isn't read.
            ...(v133 ? { skip: skipped.find((x) => x.i === rows.length)?.skip ?? null } : {}),
          });
          page.cleanup();
        }
        const saved: TSheet[] = [];
        for (let i = 0; i < rows.length; i += 200) {
          const { data, error } = await supabase
            .from("takeoff_sheets")
            .insert(rows.slice(i, i + 200).map((r) => ({ ...r, takeoff_id: t.id })))
            .select("*");
          if (error) throw new Error(error.message);
          saved.push(...((data ?? []) as TSheet[]).map((s) => ({ ...s, width_pt: Number(s.width_pt), height_pt: Number(s.height_pt), ft_per_pt: s.ft_per_pt === null ? null : Number(s.ft_per_pt) })));
        }
        saved.sort((a, b) => a.sort - b.sort);
        setSheets((s) => [...s, ...saved]);
        firstNew ??= (saved.find((x) => !isTucked(x.skip)) ?? saved[0])?.id ?? null;
        if (v133) await supabase.from("takeoffs").update({ sheets_sorted_at: new Date().toISOString() }).eq("id", t.id);
        flash("ok", `${file.name}: ${saved.length} sheet${saved.length === 1 ? "" : "s"} added${scaled ? `, scale read on ${scaled}` : ""}.${skipped.length ? ` ${sortedNote(skipped)}.` : ""}`);
      } catch (e) {
        flash("err", e instanceof Error ? e.message : String(e));
      }
    }
    setBusy(null);
    if (firstNew) setSheetId(firstNew);
    // Before the takeoff starts: the job setup questions.
    if (firstNew && v133 && !setup) setSetupOpen(true);
  };

  // ---------------------------------------------------------------- sheets
  const saveSheets = async (ids: string[], patch: Partial<TSheet>) => {
    setSheets((s) => s.map((x) => (ids.includes(x.id) ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("takeoff_sheets").update(patch).in("id", ids);
    if (error) flash("err", `Didn't save: ${error.message}`);
  };

  const applyScale = (ftPt: number, label: string, source: string, scope: "this" | "unscaled" | "all") => {
    if (!sheet) return;
    const ids =
      scope === "this" ? [sheet.id] : scope === "all" ? sheets.map((s) => s.id) : sheets.filter((s) => !s.ft_per_pt || s.id === sheet.id).map((s) => s.id);
    const before: SheetScale[] = sheets.filter((s) => ids.includes(s.id)).map((s) => ({ id: s.id, ft_per_pt: s.ft_per_pt, scale_label: s.scale_label, scale_source: s.scale_source }));
    void commit({ label: `scale ${label}`, changes: [{ t: "scale", before, after: ids.map((id) => ({ id, ft_per_pt: ftPt, scale_label: label, scale_source: source })) }] });
    setScaleDlg(null);
    setDraft([]);
    setTool("select");
    flash("ok", `Scale set on ${ids.length} sheet${ids.length === 1 ? "" : "s"}: ${label}.`);
  };

  const deleteFile = async (f: TFile) => {
    const n = sheets.filter((s) => s.file_id === f.id).length;
    if (!window.confirm(`Remove ${f.file_name} (${n} sheet${n === 1 ? "" : "s"}) and everything measured on it?`)) return;
    const { error } = await supabase.from("takeoff_files").delete().eq("id", f.id);
    if (error) return flash("err", error.message);
    await supabase.storage.from("plans").remove([f.path]);
    const gone = new Set(sheets.filter((s) => s.file_id === f.id).map((s) => s.id));
    setSheets((s) => s.filter((x) => !gone.has(x.id)));
    setMarks((m) => m.filter((x) => !gone.has(x.sheet_id)));
    setFiles((x) => x.filter((y) => y.id !== f.id));
    if (sheetId && gone.has(sheetId)) setSheetId(sheets.find((s) => !gone.has(s.id))?.id ?? null);
    // Steps that touched those sheets can't come back now.
    hist.current = { undo: [], redo: [], draftRedo: [], busy: false };
    bump();
  };

  // ---------------------------------------------------------------- items
  const saveItem = async (d: Draft) => {
    const kind = d.kind ?? "area";
    const asm = assemblyOf(d.assembly ?? null);
    // Options (0169): moved to Option 2 (or back to the base bid), its name says so.
    const optN = props.options ? optOf({ option_no: d.option_no ?? null }) : 1;
    const wasN = d.id && itemMap.get(d.id) ? optOf(itemMap.get(d.id)!) : 1;
    const rawName = (d.name || "").trim() || "Untitled item";
    const row: ItemFields = {
      name: optN !== wasN ? withOpt(rawName, optN) : rawName,
      kind,
      color: asm?.color ?? d.color ?? COLORS[0],
      assembly: asm?.key ?? null,
      material: d.material || null,
      thickness_in: d.thickness_in ?? null,
      r_value: d.r_value?.toString().trim() || null,
      height_ft: kind === "linear" && d.shape !== "gable" ? d.height_ft ?? null : null,
      pitch: kind === "area" || d.shape === "gable" ? d.pitch ?? null : null,
      deduct_sqft: kind === "linear" ? Number(d.deduct_sqft ?? 0) : 0,
      area_code: d.area_code || null,
      shape: kind === "linear" && d.shape === "gable" ? "gable" : null,
      ...(book ? { cost_ref: d.cost_ref && d.cost_ref.id ? d.cost_ref : null } : {}),
      ...(props.options ? { option_no: optN > 1 ? optN : null } : {}),
    };
    if (d.id) {
      const cur = itemMap.get(d.id);
      if (!cur) return;
      const before = Object.fromEntries(Object.keys(row).map((k) => [k, cur[k as keyof TItem] ?? null])) as ItemFields;
      if (await commit({ label: `changes to ${row.name}`, changes: [{ t: "editItem", id: d.id, before, after: row }] })) setEditor(null);
      return;
    }
    const it: TItem = { ...(row as Omit<TItem, "id">), id: crypto.randomUUID(), hidden: false, sort: Math.max(0, ...items.map((x) => x.sort)) + 1 } as TItem;
    const p = pending.current;
    pending.current = null;
    // The shape that was traced before the item had a name joins it in the same step.
    const first: TMark[] =
      p && p.kind === it.kind && sheet
        ? [{ id: crypto.randomUUID(), item_id: it.id, sheet_id: sheet.id, points: p.points.map((q) => [round2(q[0]), round2(q[1])] as Pt), cutout: p.cutout }]
        : [];
    if (!(await commit({ label: `new item ${it.name}`, changes: [{ t: "addItem", item: it, marks: first }] }))) return;
    setItemId(it.id);
    setEditor(null);
    if (!first.length) {
      setDraft([]);
      setTool(toolFor(it));
    }
  };

  /** Options (0169): a shape (and the cutouts inside it) into Option n, not on the base bid, or back to the base
   *  bid (n = 1). It joins that bid's item with the same name and features, or a new one is made for it. */
  const shapeToOption = async (markId: string, n: number) => {
    setOptMenu(false);
    const m = marks.find((x) => x.id === markId);
    const src = m ? itemMap.get(m.item_id) : undefined;
    if (!m || !src || optOf(src) === n) return;
    const moving = [m];
    if (src.kind === "area" && !m.cutout) {
      for (const c of marks) if (c.cutout && c.id !== m.id && c.item_id === src.id && c.sheet_id === m.sheet_id && insidePoly(centerOf(c.points), m.points)) moving.push(c);
    }
    const bare = withOpt(src.name, 1);
    const same = (x: TItem) =>
      x.id !== src.id && optOf(x) === n && x.kind === src.kind && withOpt(x.name, 1) === bare && (x.material ?? null) === (src.material ?? null) &&
      Number(x.thickness_in ?? 0) === Number(src.thickness_in ?? 0) && (x.r_value ?? null) === (src.r_value ?? null) &&
      Number(x.height_ft ?? 0) === Number(src.height_ft ?? 0) && Number(x.pitch ?? 0) === Number(src.pitch ?? 0) &&
      (x.shape ?? null) === (src.shape ?? null) && (x.assembly ?? null) === (src.assembly ?? null);
    const changes: Change[] = [];
    let dest = items.find(same);
    if (!dest) {
      dest = { ...src, id: crypto.randomUUID(), name: withOpt(src.name, n), option_no: n > 1 ? n : null, deduct_sqft: 0, hidden: false, ai: false, fixed_sqft: null, sort: Math.max(0, ...items.map((x) => x.sort)) + 1 };
      changes.push({ t: "addItem", item: dest, marks: [] });
    }
    const to = dest.id;
    changes.push({ t: "markItems", moves: moving.map((x) => ({ id: x.id, from: x.item_id, to })) });
    // An option's item left with no shapes goes away (its heading too), in the same step.
    const left = marks.filter((x) => x.item_id === src.id && !moving.some((y) => y.id === x.id)).length;
    if (optOf(src) > 1 && !left) changes.push({ t: "delItem", item: src, marks: [] });
    if (await commit({ label: n > 1 ? `shape moved to ${optLabel(n)}` : "shape moved back to the base bid", changes })) {
      setItemId(to);
      flash("ok", n > 1 ? `Moved to ${optLabel(n)} (not on the base bid). It's its own item on the right.` : "Moved back to the base bid.");
    }
  };

  const deleteItem = async (id: string) => {
    const it = itemMap.get(id);
    if (!it) return;
    if (await commit({ label: `deleted ${it.name}`, changes: [{ t: "delItem", item: it, marks: marks.filter((m) => m.item_id === id) }] })) setEditor(null);
  };

  const toggleHidden = async (it: TItem) => {
    setItems((l) => l.map((x) => (x.id === it.id ? { ...x, hidden: !x.hidden } : x)));
    await supabase.from("takeoff_items").update({ hidden: !it.hidden }).eq("id", it.id);
  };

  const saveStatus = async (s: string) => {
    setStatus(s);
    const { error } = await supabase.from("takeoffs").update({ status: s }).eq("id", t.id);
    if (error) flash("err", error.message);
  };

  // ---------------------------------------------------------------- AI pre-scan
  /** A sheet as pictures Claude can read (whole, plus two larger halves on big sheets) and its own text. */
  const sheetForAi = async (sh: TSheet): Promise<{ images: string[]; text: string }> => {
    const doc = await loadDoc(sh.file_id);
    const page = await doc.getPage(sh.page);
    const base = page.getViewport({ scale: 1 });
    const LONG = 1568;
    const jpeg = (c: HTMLCanvasElement) => c.toDataURL("image/jpeg", 0.72);
    const render = async (scale: number) => {
      const vp = page.getViewport({ scale });
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvas: c, viewport: vp }).promise;
      return c;
    };
    const whole = await render(LONG / Math.max(base.width, base.height));
    const images = [jpeg(whole)];
    if (Math.max(base.width, base.height) > 1100) {
      const wide = base.width >= base.height;
      const halfW = wide ? base.width / 2 : base.width;
      const halfH = wide ? base.height : base.height / 2;
      const big = await render(LONG / Math.max(halfW, halfH));
      for (const k of [0, 1]) {
        const c = document.createElement("canvas");
        c.width = wide ? Math.floor(big.width / 2) : big.width;
        c.height = wide ? big.height : Math.floor(big.height / 2);
        c.getContext("2d")!.drawImage(big, wide ? -k * c.width : 0, wide ? 0 : -k * c.height);
        images.push(jpeg(c));
      }
    }
    let text = "";
    try {
      const tc = await page.getTextContent();
      text = (tc.items as TextItem[]).map((i) => i.str ?? "").join(" ");
    } catch {
      // a scanned sheet has no text
    }
    page.cleanup();
    return { images, text };
  };

  const createFromScan = async (list: Partial<TItem>[]) => {
    let sort = Math.max(0, ...items.map((x) => x.sort));
    const made: TItem[] = list.map((d, i) => ({
      id: crypto.randomUUID(),
      name: d.name ?? "Item",
      kind: d.kind ?? "area",
      color: COLORS[(items.length + i) % COLORS.length],
      material: d.material ?? null,
      thickness_in: d.thickness_in ?? null,
      r_value: d.r_value ?? null,
      height_ft: d.kind === "linear" && d.shape !== "gable" ? d.height_ft ?? null : null,
      pitch: d.kind === "area" || d.shape === "gable" ? d.pitch ?? null : null,
      deduct_sqft: 0,
      hidden: false,
      sort: ++sort,
      area_code: d.area_code ?? null,
      shape: d.shape ?? null,
    }));
    if (await commit({ label: `${made.length} items from the AI pre-scan`, changes: made.map((it) => ({ t: "addItem" as const, item: it, marks: [] })) })) {
      setItemId(made[0]?.id ?? null);
      if (made[0]) pickTool(toolFor(made[0]));
      flash("ok", `${made.length} items set up. Pick one and trace it on the plan.`);
    }
  };

  // ---------------------------------------------------------------- the teachable AI
  // The AI answers in pixels of the picture it's shown, so the picture is never shrunk by the API: it starts
  // at this size, and if the model takes less, the server says what fits and the sheet is drawn again at that.
  const aiLimit = useRef<{ edge: number; pixels: number }>({ edge: 2576, pixels: 3_750_000 });
  useEffect(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem("to-ai-img") ?? "null") as { edge?: number; pixels?: number } | null;
      if (v?.edge && v.pixels) aiLimit.current = { edge: v.edge, pixels: v.pixels };
    } catch {
      // first time
    }
  }, []);
  const live = useRef({ items, marks, comps, sheets });
  live.current = { items, marks, comps, sheets };

  /** The sheet as one picture for the AI (exactly `exact` pixels for a correction), with its PDF text. */
  const renderForAi = async (sh: SheetWithAi, exact?: { w: number; h: number }) => {
    const doc = await loadDoc(sh.file_id);
    const page = await doc.getPage(sh.page);
    const base = page.getViewport({ scale: 1 });
    const L = aiLimit.current;
    const scale = exact ? exact.w / base.width : Math.min(L.edge / Math.max(base.width, base.height), Math.sqrt(L.pixels / (base.width * base.height)));
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = exact ? exact.w : Math.floor(vp.width);
    c.height = exact ? exact.h : Math.floor(vp.height);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, viewport: vp }).promise;
    // Uploads to the server are capped at about 4 MB: a busy (scanned) sheet is compressed more.
    let image = c.toDataURL("image/jpeg", 0.86);
    for (const q of [0.7, 0.55, 0.4]) if (image.length > 3_700_000) image = c.toDataURL("image/jpeg", q);
    let text = "";
    try {
      const tc = await page.getTextContent();
      text = (tc.items as TextItem[]).map((i) => i.str ?? "").join(" ");
    } catch {
      // a scanned sheet has no text
    }
    page.cleanup();
    return { image, px_per_pt: c.width / base.width, text };
  };

  /** Reads one sheet (with a correction, at the same picture size as before). */
  const readOne = async (sh: SheetWithAi, correction?: ReadInput["correction"]) => {
    const exact = correction && sh.ai ? { w: sh.ai.w, h: sh.ai.h } : undefined;
    let r = await postReading("sheet", t.id, { sheet_id: sh.id, ...(await renderForAi(sh, exact)), correction: correction ?? null });
    if (!r.ok && /bigger than the AI takes/i.test(r.error) && !exact) {
      const fit = r.resize ?? { w: 1568, h: 733 };
      aiLimit.current = { edge: Math.max(fit.w, fit.h), pixels: r.resize ? fit.w * fit.h : 1_150_000 };
      try {
        window.localStorage.setItem("to-ai-img", JSON.stringify(aiLimit.current));
      } catch {
        // fine
      }
      r = await postReading("sheet", t.id, { sheet_id: sh.id, ...(await renderForAi(sh)), correction: null });
    }
    return r;
  };

  /** Big sheets (over 15 in) are read as 4 zoomed-in parts, as in the separate takeoff app. */
  const bigSheet = (sh: TSheet) => Math.max(Number(sh.width_pt ?? 0), Number(sh.height_pt ?? 0)) > TILE_OVER_PT;

  /**
   * Reads a big sheet in 4 zoomed-in quarters (each with a small picture of the whole sheet for context), puts
   * the parts back together (lib/takeoff/ai-tiles) and saves the reading. With a correction, each part gets
   * what it read last time.
   */
  const readTiled = async (sh: SheetWithAi, correction?: ReadInput["correction"], onPart?: (done: number) => void): Promise<ReadResult> => {
    const doc = await loadDoc(sh.file_id);
    const page = await doc.getPage(sh.page);
    const base = page.getViewport({ scale: 1 });
    const rects = tileLayout(base.width, base.height);
    const prev = correction && sh.ai && (sh.ai.tiles ?? 1) > 1 ? sh.ai : null;
    const tw = Math.max(...rects.map((r) => r.box[2] - r.box[0]));
    const th = Math.max(...rects.map((r) => r.box[3] - r.box[1]));
    let text = "";
    try {
      const tc = await page.getTextContent();
      text = (tc.items as TextItem[]).map((i) => i.str ?? "").join(" ");
    } catch {
      // a scanned sheet has no text
    }
    const paint = async (scale: number, box?: [number, number, number, number]) => {
      const vp = page.getViewport({ scale, offsetX: box ? -box[0] * scale : 0, offsetY: box ? -box[1] * scale : 0 });
      const c = document.createElement("canvas");
      c.width = Math.floor((box ? box[2] - box[0] : base.width) * scale);
      c.height = Math.floor((box ? box[3] - box[1] : base.height) * scale);
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvas: c, viewport: vp }).promise;
      return c;
    };
    const jpeg = (c: HTMLCanvasElement, cap: number) => {
      let out = c.toDataURL("image/jpeg", 0.86);
      for (const q of [0.72, 0.6, 0.48, 0.38]) if (out.length > cap) out = c.toDataURL("image/jpeg", q);
      return out;
    };
    // The whole sheet, small, with each part outlined in red (context for the AI).
    const ovScale = 900 / Math.max(base.width, base.height);
    const ov = await paint(ovScale);
    const overviewFor = (r: (typeof rects)[number]) => {
      const c = document.createElement("canvas");
      c.width = ov.width;
      c.height = ov.height;
      const g = c.getContext("2d")!;
      g.drawImage(ov, 0, 0);
      g.strokeStyle = "#e33527";
      g.lineWidth = 4;
      g.strokeRect(r.box[0] * ovScale, r.box[1] * ovScale, (r.box[2] - r.box[0]) * ovScale, (r.box[3] - r.box[1]) * ovScale);
      return c.toDataURL("image/jpeg", 0.6);
    };
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const L = aiLimit.current;
        const scale = prev ? prev.px_per_pt : Math.min(L.edge / Math.max(tw, th), Math.sqrt(L.pixels / (tw * th)));
        const parts: TilePart[] = [];
        let cost = 0;
        let model = "";
        let rules: SheetAi["rules"] = [];
        let failed: { error: string; resize?: { w: number; h: number } } | null = null;
        let next = 0;
        let done = 0;
        const worker = async () => {
          while (next < rects.length && !failed) {
            const r = rects[next++];
            const img = jpeg(await paint(scale, r.box), 3_400_000);
            const res = await postReading("tile", t.id, {
              sheet_id: sh.id,
              image: img,
              overview: overviewFor(r),
              tile: { i: r.i, of: rects.length, label: r.label },
              px_per_pt: scale,
              text,
              correction: correction ? { text: correction.text } : null,
              previous: prev ? partOf(prev.read, r, prev.px_per_pt) : undefined,
            });
            if (!res.ok) {
              failed ??= { error: `${r.label} part: ${res.error}`, resize: res.resize };
              return;
            }
            parts.push({ rect: r, read: res.read });
            cost += res.cost_cents;
            model = res.model;
            rules = res.rules;
            onPart?.(++done);
          }
        };
        await Promise.all([worker(), worker()]);
        if (failed) {
          const f: { error: string; resize?: { w: number; h: number } } = failed;
          if (!prev && attempt === 0 && /bigger than the AI takes/i.test(f.error)) {
            const fit = f.resize ?? { w: 1568, h: 733 };
            aiLimit.current = { edge: Math.max(fit.w, fit.h), pixels: f.resize ? fit.w * fit.h : 1_150_000 };
            try {
              window.localStorage.setItem("to-ai-img", JSON.stringify(aiLimit.current));
            } catch {
              // fine
            }
            continue;
          }
          return { ok: false, error: f.error };
        }
        parts.sort((a, b) => a.rect.i - b.rect.i);
        const W = Math.round(base.width * scale);
        const H = Math.round(base.height * scale);
        const ai: SheetAi = { v: 1, at: new Date().toISOString(), model, w: W, h: H, px_per_pt: scale, read: mergeTiles(parts, scale, W, H), rules, cost_cents: Math.round(cost * 1000) / 1000, correction: correction?.text ?? null, tiles: rects.length };
        return await saveSheetAi(t.id, sh.id, ai, correction ?? null);
      }
      return { ok: false, error: "The sheet's picture was bigger than the AI takes." };
    } finally {
      page.cleanup();
    }
  };

  /** Any sheet: big ones in parts; a correction to a sheet read whole stays whole (same picture as before). */
  const readAny = (sh: SheetWithAi, correction?: ReadInput["correction"], onPart?: (done: number) => void) =>
    bigSheet(sh) && !(correction && sh.ai && !(sh.ai.tiles && sh.ai.tiles > 1)) ? readTiled(sh, correction, onPart) : readOne(sh, correction);

  // ---------------------------------------------------------------- fixing the painted highlights by hand
  // The highlights on an elevation are a picture for the report: moving them never changes a footage.
  /** Runs `go` after the one-time note that this is a picture, not the takeoff (once each time the takeoff opens). */
  const paintEdit = (go: () => void) => {
    if (paintOk.current) go();
    else setPaintNote(() => go);
  };
  /** Saves a change to the highlights on this sheet (Undo takes it back like any other change). */
  const savePaint = (before: SheetPaint | null, after: SheetPaint, label: string) => {
    if (!sheet) return Promise.resolve(false);
    const stamped: SheetPaint = { ...after, faces: after.faces.map((f) => ({ ...f, points: f.points.map((q) => [round2(q[0]), round2(q[1])] as Pt) })), edited: new Date().toISOString() };
    return commit({ label, changes: [{ t: "paint", sheet: sheet.id, before, after: stamped }] });
  };
  const pickFace = (e: React.PointerEvent, idx: number) => {
    if (tool !== "select") return;
    e.stopPropagation();
    paintEdit(() => {
      setPaintSel(idx);
      setSelMark(null);
    });
  };
  /** Starts dragging corner `vi` of highlight `idx`; `insertAt` adds a corner there first (a click on a side). */
  const startPaintVertex = (e: React.PointerEvent, idx: number, vi: number, insertAt?: Pt) => {
    const cur = sheet ? readPaint(sheet.paint) : null;
    const face = cur?.faces[idx];
    if (!sheet || !cur || !face) return;
    e.stopPropagation();
    e.preventDefault();
    if (!insertAt) {
      // A second press on the same corner within a moment: remove that corner.
      const key = `paint:${idx}:${vi}`;
      const now = Date.now();
      if (lastPress.current && lastPress.current.key === key && now - lastPress.current.at < 400) {
        lastPress.current = null;
        if (face.points.length <= 3) {
          flash("info", "A highlight needs at least 3 corners. Delete the highlight instead.");
          return;
        }
        void savePaint(cur, { ...cur, faces: cur.faces.map((f, i) => (i === idx ? { ...f, points: f.points.filter((_, j) => j !== vi) } : f)) }, "removed a corner of a highlight");
        return;
      }
      lastPress.current = { key, at: now };
    }
    if (insertAt) {
      const sid = sheet.id;
      setSheets((l) =>
        l.map((x) => {
          const pp = x.id === sid ? readPaint(x.paint) : null;
          if (!pp) return x;
          return { ...x, paint: { ...pp, faces: pp.faces.map((f, i) => (i === idx ? { ...f, points: [...f.points.slice(0, vi), insertAt, ...f.points.slice(vi)] } : f)) } };
        }),
      );
    }
    paintDrag.current = { idx, vi, before: cur, moved: false, inserted: Boolean(insertAt) };
    vpRef.current?.setPointerCapture(e.pointerId);
  };
  const finishPaintVertex = () => {
    const d = paintDrag.current;
    paintDrag.current = null;
    if (!d || !sheet || (!d.moved && !d.inserted)) return;
    const cur = readPaint(sheet.paint);
    if (cur) void savePaint(d.before, cur, d.inserted ? "added a corner to a highlight" : "moved a corner of a highlight");
  };
  const deleteFace = (idx: number) => {
    const cur = sheet ? readPaint(sheet.paint) : null;
    if (!cur || !cur.faces[idx]) return;
    setPaintSel(null);
    void savePaint(cur, { ...cur, faces: cur.faces.filter((_, i) => i !== idx) }, "deleted a highlight");
  };
  const faceKind = (idx: number, kind: PaintKey) => {
    const cur = sheet ? readPaint(sheet.paint) : null;
    if (!cur || !cur.faces[idx] || cur.faces[idx].assembly === kind) return;
    void savePaint(cur, { ...cur, faces: cur.faces.map((f, i) => (i === idx ? { ...f, assembly: kind, hand: true } : f)) }, `made a highlight a ${PAINT_LABEL[kind].toLowerCase()}`);
  };
  /** Draw a new highlight (a part the AI missed). */
  const startPaintDraw = (kind: PaintKey) =>
    paintEdit(() => {
      setPaintKind(kind);
      setShowPaint(true);
      setHiMenu(false);
      setPaintSel(null);
      setSelMark(null);
      setDraft([]);
      setTool("paint");
      flash("info", `Click each corner of the ${PAINT_LABEL[kind].toLowerCase()}, then click the first corner again (or press Enter).`);
    });
  const addFace = (pts: Pt[]) => {
    if (!sheet || !paintKind) return;
    const cur = readPaint(sheet.paint);
    const before = cur ?? { v: 1 as const, at: new Date().toISOString(), model: "by hand", faces: [], openings: [] };
    void savePaint(cur, { ...before, faces: [...before.faces, { assembly: paintKind, level: "", points: pts, hand: true }] }, `added a ${PAINT_LABEL[paintKind].toLowerCase()} highlight`).then((ok) => {
      if (ok) setPaintSel(before.faces.length);
    });
  };

  /** Paints the takeoff's surfaces on an elevation sheet (windows and doors cut out) for the bid packet. */
  const paintSheet = async (sh: SheetWithAi, quiet = false) => {
    if (!quiet && readPaint(sh.paint)?.edited && !window.confirm("Painting again replaces the highlights you fixed by hand on this sheet. Paint it again?")) return;
    setPaintSel(null);
    setPainting(sh.id);
    try {
      const pic = await renderForAi(sh);
      const r = await paintElevationAi(t.id, { sheet_id: sh.id, image: pic.image, px_per_pt: pic.px_per_pt });
      if (!r.ok) {
        if (!quiet) flash("err", r.error);
        return false;
      }
      setSheets((l) => l.map((x) => (x.id === sh.id ? { ...x, paint: r.paint } : x)));
      setShowPaint(true);
      if (!quiet) flash("ok", `Painted ${r.paint.faces.length} surface${r.paint.faces.length === 1 ? "" : "s"} with ${r.paint.openings.length} windows and doors cut out.`);
      return true;
    } catch (e) {
      if (!quiet) flash("err", e instanceof Error ? e.message : "The elevation didn't paint.");
      return false;
    } finally {
      setPainting(null);
    }
  };

  type Work = { items: TItem[]; marks: TMark[]; comps: ComponentRow[]; sheets: SheetWithAi[] };
  /** Puts a sheet's reading on the takeoff (one undo step); returns the takeoff as it is after. */
  const applyAi = async (sh: SheetWithAi, ai: SheetAi, work: Work): Promise<{ work: Work; plan: ApplyPlan }> => {
    const plan = planApply({ sheet: sh, ai, sheets: work.sheets, items: work.items, marks: work.marks, components: work.comps, newId: () => crypto.randomUUID(), setup });
    const changes: Change[] = [];
    if (plan.delMarks.length) changes.push({ t: "delMarks", marks: plan.delMarks });
    for (const x of plan.newItems) changes.push({ t: "addItem", item: x.item, marks: x.marks });
    if (plan.addMarks.length) changes.push({ t: "addMarks", marks: plan.addMarks });
    for (const x of plan.delItems) changes.push({ t: "delItem", item: x.item, marks: x.marks });
    if (changes.length) await commit({ label: `AI reading of ${sh.name || `page ${sh.page}`}`, changes });
    // Windows and doors aren't taken off anymore (walls are bid gross): clear what an older reading left.
    await supabase.from("takeoff_components").delete().eq("sheet_id", sh.id).eq("ai", true);
    setComps((l) => l.filter((c) => !(c.sheet_id === sh.id && c.ai)));
    const gone = new Set(plan.delMarks.map((m) => m.id));
    const goneItems = new Set(plan.delItems.map((x) => x.item.id));
    return {
      plan,
      work: {
        items: [...work.items.filter((i) => !goneItems.has(i.id)), ...plan.newItems.map((x) => x.item)],
        marks: [...work.marks.filter((m) => !gone.has(m.id)), ...plan.addMarks, ...plan.newItems.flatMap((x) => x.marks)],
        comps: work.comps.filter((c) => !(c.sheet_id === sh.id && c.ai)),
        sheets: work.sheets.map((x) => (x.id === sh.id ? { ...x, ai } : x)),
      },
    };
  };

  /** A whole sheet, small (for a look that puts two sheets side by side). */
  const renderSmall = async (sh: SheetWithAi, edge = 1400) => {
    const doc = await loadDoc(sh.file_id);
    const page = await doc.getPage(sh.page);
    const base = page.getViewport({ scale: 1 });
    const scale = edge / Math.max(base.width, base.height);
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, viewport: vp }).promise;
    page.cleanup();
    let image = c.toDataURL("image/jpeg", 0.75);
    for (const q of [0.6, 0.45]) if (image.length > 1_800_000) image = c.toDataURL("image/jpeg", q);
    return { image, px_per_pt: c.width / base.width };
  };

  /**
   * The garage check (sealed attic with a garage attic): a roof plan read in parts can miss the garage, since it's
   * rarely labeled there. The first floor plan and the roof plan go to the AI side by side, and what it finds joins
   * the roof plan's reading: the demising wall (garage attic left out) or the garage roof line with its gable and
   * dormer walls (garage attic included). Skipped when the roof plan already has them.
   */
  const garageCheck = async (work: Work): Promise<{ work: Work; note: string | null } | null> => {
    const mode = setup?.attic === "roof_deck" && (setup.garage_attic === "separate" || setup.garage_attic === "included") ? setup.garage_attic : null;
    if (!mode) return null;
    const roof = work.sheets.find((x) => x.ai?.read.sheet_kind === "roof");
    if (!roof?.ai) return null;
    // Always looked at (the garage's outline also cleans the roof line); what the parts already traced isn't added twice.
    const hasDemising = roof.ai.read.assemblies.some((a) => a.assembly === "attic_demising_walls" && /garage/i.test(a.instance));
    const hasGarageRoof = roof.ai.read.assemblies.some((a) => a.assembly === "garage_roof_line");
    const hasGables = roof.ai.read.assemblies.some((a) => a.assembly === "attic_gable_walls");
    const floors = work.sheets.filter((x) => x.ai?.read.sheet_kind === "floor_plan");
    const withGarage = floors.filter((x) => x.ai!.read.assemblies.some((a) => a.assembly === "garage_partition_walls" || a.assembly === "garage_ceiling"));
    const floor = withGarage.find((x) => !/second|2nd|upper|third|3rd|bonus/i.test(x.ai!.read.level)) ?? withGarage[0] ?? floors.find((x) => /first|1st|main|ground/i.test(x.ai!.read.level)) ?? floors[0];
    if (!floor) return null;
    const [rp, fp] = await Promise.all([renderSmall(roof), renderSmall(floor, 1200)]);
    const res = await garageCheckAi(t.id, { roof_sheet_id: roof.id, floor_sheet_id: floor.id, roof: rp.image, floor: fp.image, px_per_pt: rp.px_per_pt });
    if (!res.ok) return { work, note: `Garage check didn't run: ${res.error}` };
    if (!res.found) return { work, note: `Garage check: the garage wasn't found on ${roof.name || "the roof plan"}${res.notes[0] ? ` (${res.notes[0]})` : ""}. Trace the garage ${mode === "separate" ? "demising wall" : "roof line"} by hand.` };
    const k = roof.ai.px_per_pt / rp.px_per_pt;
    // Roof planes the parts traced over the garage: out (garage attic left out) or garage roof line (included).
    const outline = res.outline.map(([px, py]) => [px * k, py * k] as [number, number]);
    const notes: string[] = [];
    let kept = roof.ai.read.assemblies;
    let converted = 0;
    if (outline.length >= 3) {
      kept = [];
      for (const s of roof.ai.read.assemblies) {
        if (s.assembly !== "roof_line" || s.points.length < 3) {
          kept.push(s);
          continue;
        }
        const share = overGarage(s.points, outline);
        if (share >= 0.6) {
          if (mode === "included") {
            kept.push({ ...s, assembly: "garage_roof_line", note: `Garage check: over the garage. ${s.note}`.slice(0, 240) });
            converted++;
          } else notes.push(`Garage check: took "${s.instance || "a roof plane"}" out of the roof line: it's the garage roof (the garage attic is left out).`);
          continue;
        }
        if (share >= 0.15) notes.push(`Garage check: roof line "${s.instance || "a roof plane"}" runs about ${Math.round(share * 100)}% over the garage roof. Trim it to the house${mode === "included" ? " and trace that part as garage roof line" : ""}.`);
        kept.push(s);
      }
    }
    const skip = (a: string) => (a === "attic_demising_walls" && hasDemising) || (a === "garage_roof_line" && (converted > 0 || hasGarageRoof)) || (a === "attic_gable_walls" && hasGables);
    const added: ReadShape[] = res.shapes.filter((x) => !skip(x.assembly)).map((x) => ({
      assembly: x.assembly,
      instance: x.instance || "garage",
      shape: x.assembly === "garage_roof_line" ? "polygon" : "line",
      points: x.points.map(([px, py]) => [Math.round(px * k * 10) / 10, Math.round(py * k * 10) / 10] as [number, number]),
      height_ft: x.height_ft ?? null,
      pitch: x.assembly === "attic_demising_walls" ? null : x.pitch,
      source: "plan",
      note: `Garage check: ${x.note}`.slice(0, 240),
    }));
    const ai: SheetAi = { ...roof.ai, cost_cents: Math.round((roof.ai.cost_cents + res.cost_cents) * 1000) / 1000, read: { ...roof.ai.read, assemblies: [...kept, ...added], notes: [...roof.ai.read.notes, `Garage check: ${res.where}`, ...notes] } };
    const saved = await saveSheetAi(t.id, roof.id, ai);
    if (!saved.ok) return { work, note: `Garage check didn't save: ${saved.error}` };
    const next = (await applyAi(roof, saved.ai, work)).work;
    setSheets((l) => l.map((x) => (x.id === roof.id ? { ...x, ai: saved.ai } : x)));
    const moved = roof.ai.read.assemblies.length - kept.length;
    return {
      work: next,
      note: `Garage check on ${roof.name || "the roof plan"}: added ${added.length} ${mode === "separate" ? "garage demising wall" : "garage roof line / gable"} shape${added.length === 1 ? "" : "s"}${moved ? `, took ${moved} garage roof plane${moved === 1 ? "" : "s"} out of the roof line` : ""}${converted ? `, made ${converted} roof plane${converted === 1 ? "" : "s"} over the garage garage roof line` : ""}.`,
    };
  };

  const recheck = async () => {
    setChecking(true);
    const rec = await reconcileAi(t.id);
    setChecking(false);
    if (rec.ok) setAiRead(rec.ai);
    else flash("err", rec.error);
    return rec.ok ? rec.ai : null;
  };

  /**
   * The wall heights the plans give (often only on the elevations' level lines) put on the wall and rim items that
   * still have the starting height, floor by floor (one undo step). `quiet`: after a reading, no message when
   * there's nothing to change.
   */
  const applyHeights = async (heights: SettledHeight[], work?: { items: TItem[]; marks: TMark[]; sheets: SheetWithAi[] }, quiet = false) => {
    const w = work ?? live.current;
    const plan = planLevelHeights({ items: w.items, marks: w.marks, sheets: w.sheets, heights, newId: () => crypto.randomUUID() });
    const changes: Change[] = [
      ...plan.newItems.map((x): Change => ({ t: "addItem", item: x.item, marks: x.marks })),
      ...(plan.moves.length ? [{ t: "markItems", moves: plan.moves } as Change] : []),
      ...plan.edits.map((e): Change => ({ t: "editItem", id: e.id, before: e.before, after: e.after })),
    ];
    if (!changes.length) {
      if (!quiet) flash("info", "The walls already have the heights the plans give (only walls still at the 9' start are changed).");
      return;
    }
    const ok = await commit({ label: "wall heights from the plans", changes });
    if (ok) flash("ok", `Wall heights from the plans: ${plan.said.join("; ")}. Undo puts them back.`);
  };

  /**
   * Keeps the computer awake and asks before the page is closed while the AI is reading (Dec 30, 2026): the reading
   * runs in this page, so a sleeping computer or a closed tab stops it. Gives back the function that lets go.
   */
  const holdAwake = async () => {
    let lock: { release: () => Promise<void> } | null = null;
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request: (k: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (wl) lock = await wl.request("screen");
    } catch {
      // not allowed here: the warning below still helps
    }
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      void lock?.release().catch(() => undefined);
    };
  };

  /** "Read plan set with AI": three big sheets at a time (two parts of each), then each applied, then the cross-sheet check. */
  const runAi = async (ids: string[], b: string) => {
    if (b !== builder) {
      setBuilder(b);
      await setTakeoffBuilder(t.id, b);
    }
    const list = sheets.filter((s) => ids.includes(s.id));
    // Sheets read earlier whose shapes never got put on the plan go on with this reading (no new AI reading for them).
    const carry = unplaced.filter((x) => !ids.includes(x.id));
    const st: RunState = {
      phase: "reading",
      sheets: { ...Object.fromEntries(carry.map((s) => [s.id, { state: "done" as const, msg: "Read earlier" }])), ...Object.fromEntries(list.map((s) => [s.id, { state: "waiting" as const }])) },
      cost: 0,
    };
    const show = () => setAiRun({ ...st, sheets: { ...st.sheets } });
    show();
    const release = await holdAwake();
    try {
      const got = new Map<string, SheetAi>();
      let next = 0;
      const worker = async () => {
        while (next < list.length) {
          const sh = list[next++];
          st.sheets[sh.id] = { state: "reading", msg: bigSheet(sh) ? "Reading 4 zoomed-in parts…" : undefined };
          show();
          try {
            const r = await readAny(sh, undefined, (n) => {
              st.sheets[sh.id] = { state: "reading", msg: `Zoomed-in parts: ${n} of 4 read…` };
              show();
            });
            if (r.ok) {
              got.set(sh.id, r.ai);
              st.cost += r.ai.cost_cents;
              st.sheets[sh.id] = { state: "done", msg: `${r.ai.read.assemblies.length} shapes` };
            } else st.sheets[sh.id] = { state: "error", msg: r.error };
          } catch (e) {
            st.sheets[sh.id] = { state: "error", msg: e instanceof Error ? e.message : "Didn't read." };
          }
          show();
        }
      };
      // Big sheets send 2 parts at a time each: 3 sheets at once keeps about 6 readings going side by side.
      await Promise.all(Array.from({ length: Math.min(list.some(bigSheet) ? 3 : 6, list.length) }, worker));
      for (const x of carry) got.set(x.id, x.ai!);
      await finishRun(sheets.filter((x) => ids.includes(x.id) || carry.some((c) => c.id === x.id)), got, st, show);
    } finally {
      release();
    }
  };

  /**
   * After the reading: each sheet's shapes put on the plan (in sheet order), the garage check, the cross-sheet check,
   * wall heights and the painted elevations.
   */
  const finishRun = async (list: SheetWithAi[], got: Map<string, SheetAi>, st: RunState, show: () => void) => {
    let work: Work = { ...live.current, sheets: live.current.sheets.map((x) => (got.has(x.id) ? { ...x, ai: got.get(x.id)! } : x)) };
    for (const sh of list) {
      const ai = got.get(sh.id);
      if (ai) work = (await applyAi(sh, ai, work)).work;
    }
    setSheets((l) => l.map((x) => (got.has(x.id) ? { ...x, ai: got.get(x.id)! } : x)));
    if (got.size && setup?.attic === "roof_deck" && (setup.garage_attic === "separate" || setup.garage_attic === "included")) {
      st.phase = "garage";
      show();
      try {
        const g = await garageCheck(work);
        if (g) {
          work = g.work;
          if (g.note) flash(/didn't|wasn't/.test(g.note) ? "err" : "ok", g.note);
        }
      } catch (e) {
        flash("err", `Garage check didn't run: ${e instanceof Error ? e.message : "error"}`);
      }
    }
    if (got.size) {
      st.phase = "checking";
      show();
      const checked = await recheck();
      // Wall heights the floor plans didn't give, from the elevations' level lines (settled by the check).
      if (checked?.reconcile.heights.length) await applyHeights(checked.reconcile.heights, work, true);
      if (!sheetId || !got.has(sheetId)) setSheetId(list.find((s) => got.has(s.id))?.id ?? sheetId);
      // The bid packet's highlighted elevations: the takeoff's surfaces painted on each exterior elevation.
      const elevations = list.filter((x) => got.get(x.id)?.read.sheet_kind === "elevation");
      if (elevations.length) {
        st.phase = "painting";
        show();
        for (const el of elevations) await paintSheet({ ...el, ai: got.get(el.id)! }, true);
      }
    }
    st.phase = "done";
    show();
  };

  /**
   * Sheets the AI read whose shapes never got put on the plan (the reading stopped before the end, Dec 30, 2026):
   * the saved readings are put on the plan and checked, with no new reading (no AI cost for the sheets).
   */
  const unplaced = aiOpen
    ? sheets.filter((x) => {
        if (x.skip || !x.ai || !x.ai.read.assemblies.length || marks.some((m) => m.sheet_id === x.id)) return false;
        // Only when putting it on the plan would add shapes (a reading with nothing to count isn't offered again).
        const p = planApply({ sheet: x, ai: x.ai, sheets, items, marks, components: comps, newId: () => "dry-run", setup });
        return p.addMarks.length > 0 || p.newItems.length > 0;
      })
    : [];
  const placeSaved = async () => {
    const list = unplaced;
    if (!list.length) return;
    const st: RunState = { phase: "reading", sheets: Object.fromEntries(list.map((s) => [s.id, { state: "done" as const, msg: "Read earlier" }])), cost: 0 };
    const show = () => setAiRun({ ...st, sheets: { ...st.sheets } });
    show();
    const release = await holdAwake();
    try {
      await finishRun(list, new Map(list.map((x) => [x.id, x.ai!])), st, show);
    } finally {
      release();
    }
  };

  const acceptSheet = () => {
    const ids = marks.filter((m) => m.sheet_id === sheetId && m.ai).map((m) => m.id);
    if (ids.length) void commit({ label: `accepted ${ids.length} AI shapes`, changes: [{ t: "flagMarks", ids, before: true, after: false }] }).then((ok) => ok && flash("ok", `${ids.length} shape${ids.length === 1 ? "" : "s"} accepted.`));
  };

  const discardSheet = async () => {
    const del = marks.filter((m) => m.sheet_id === sheetId && m.ai);
    if (!del.length) return;
    const gone = new Set(del.map((m) => m.id));
    const left = new Set(marks.filter((m) => !gone.has(m.id)).map((m) => m.item_id));
    const empty = items.filter((i) => i.ai && !left.has(i.id));
    const ok = await commit({ label: `discarded ${del.length} AI shapes`, changes: [{ t: "delMarks", marks: del }, ...empty.map((item) => ({ t: "delItem" as const, item, marks: [] as TMark[] }))] });
    if (!ok) return;
    await supabase.from("takeoff_components").delete().eq("sheet_id", sheetId!).eq("ai", true);
    setComps((l) => l.filter((c) => !(c.sheet_id === sheetId && c.ai)));
    flash("info", "AI shapes on this sheet removed. Undo brings them back.");
  };

  /** Reads the sheet on screen again, with a correction or without. */
  const fixSheet = async (correction: ReadInput["correction"] | null) => {
    if (!sheet) return;
    setAiBusy(correction ? "Fixing it…" : "Reading it again…");
    try {
      const r = await readAny(sheet, correction ?? undefined);
      if (!r.ok) {
        flash("err", r.error);
        return;
      }
      if (correction?.remember === "builder" && correction.builder && !builder) setBuilder(correction.builder);
      const { plan } = await applyAi(sheet, r.ai, live.current);
      setSheets((l) => l.map((x) => (x.id === sheet.id ? { ...x, ai: r.ai } : x)));
      flash(
        "ok",
        `${correction ? "Fixed" : "Read again"}: ${plan.counts.shapes} shape${plan.counts.shapes === 1 ? "" : "s"}${plan.counts.skipped ? ` (${plan.counts.skipped} you'd already checked kept)` : ""}.${r.rule ? " Remembered as a rule." : ""}`,
      );
      setAiBusy("Checking the sheets against each other…");
      await recheck();
    } finally {
      setAiBusy(null);
    }
  };

  const toggleAlert = async (key: string, on: boolean) => {
    setAiRead((a) => (a ? { ...a, checked: on ? [...a.checked, key] : a.checked.filter((k) => k !== key) } : a));
    const r = await checkAlert(t.id, key, on);
    if (!r.ok) flash("err", "Didn't save.");
  };

  const goSheetNamed = (name: string) => {
    const n = name.trim().toLowerCase();
    const hit = sheets.find((s) => (s.name ?? "").toLowerCase() === n || (s.ai?.read.sheet_number ?? "").toLowerCase() === n) ?? sheets.find((s) => (s.name ?? "").toLowerCase().includes(n));
    if (hit) setSheetId(hit.id);
    else flash("info", `No sheet named ${name}.`);
  };

  // ---------------------------------------------------------------- the floor overlay (0135)
  const saveOverlay = async (o: FloorOverlay | null) => {
    setOverlay(o);
    savedOvl.current = o;
    const { error } = await supabase.from("takeoffs").update({ overlay: o }).eq("id", t.id);
    if (error) flash("err", /overlay/.test(error.message) ? "The overlay needs database update 0135 first." : error.message);
  };
  /** The Overlay button (or a click on a purple outline): open the overlay where it stands, or start one. */
  const startOverlay = () => {
    if (overlay) {
      setOvl(overlay.placed ? "result" : "place");
      if (sheetId !== overlay.lower && sheetMap.has(overlay.lower)) setSheetId(overlay.lower);
      pickTool("select");
      return;
    }
    if (ovlDraft?.outline) {
      setOvl(ovlDraft.copied ? "paste" : "copy");
      pickTool("select");
      return;
    }
    if (!sheet) return;
    setOvlDraft({ upper: sheet.id, outline: null });
    setOvl("outline");
    setTool("overlay");
    setDraft([]);
    setSelMark(null);
  };
  /** A traced outline for the overlay: the 2nd floor's perimeter, or the 1st floor's outline. */
  const overlayShape = (pts: Pt[]) => {
    const r = pts.map((q) => [round2(q[0]), round2(q[1])] as Pt);
    if (ovl === "outline") {
      setOvlDraft({ upper: sheetId!, outline: r });
      setOvl("copy");
      setTool("select");
      return;
    }
    if (ovl === "lower" && overlay) {
      void saveOverlay({ ...overlay, lowerOutline: r });
      setOvl("result");
      setTool("select");
    }
  };
  /** Copy: the traced perimeter waits to be pasted on the 1st floor plan. */
  const ovlCopy = () => {
    if (!ovlDraft?.outline) return;
    setOvlDraft({ ...ovlDraft, copied: true });
    setOvl("paste");
    flash("ok", "Copied. Open the sheet to paste it on, then Paste.");
  };
  /** Paste: the 2nd floor lands in the middle of the screen on this sheet (the 1st floor plan), ready to drag. */
  const ovlPaste = () => {
    if (!ovlDraft?.outline || !sheet) return;
    if (sheet.id === ovlDraft.upper) {
      flash("info", "This is the sheet you copied it from. Open another sheet, then paste.");
      setOvl("paste");
      return;
    }
    const up = sheetMap.get(ovlDraft.upper);
    const scaled = Boolean(up?.ft_per_pt && sheet.ft_per_pt);
    // Two sheets drawn at different scales: k sizes the 2nd floor to match the 1st floor plan.
    const k = scaled ? Number(up!.ft_per_pt) / Number(sheet.ft_per_pt) : 1;
    const xs = ovlDraft.outline.map((q) => q[0]);
    const ys = ovlDraft.outline.map((q) => q[1]);
    const cx = ((Math.min(...xs) + Math.max(...xs)) / 2) * k;
    const cy = ((Math.min(...ys) + Math.max(...ys)) / 2) * k;
    const r = vpRef.current?.getBoundingClientRect();
    const mid: Pt = r ? toPt({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }) : [W / 2, H / 2];
    void saveOverlay({ v: 1, upper: ovlDraft.upper, lower: sheet.id, outline: ovlDraft.outline, stair: null, dx: round2(mid[0] - cx), dy: round2(mid[1] - cy), k, placed: false, lowerOutline: null, at: new Date().toISOString() });
    setOvlDraft(null);
    setOvlAdded({});
    setOvl("place");
    pickTool("select");
    flash(scaled ? "ok" : "info", scaled ? "Pasted. Drag it into place." : "Pasted. One of the two plans has no scale yet, so the size may not match: set the scale on both (Scale tool).");
  };
  /** Done dragging: it's saved where it sits. */
  const ovlDone = () => {
    if (!overlay) return;
    void saveOverlay({ ...overlay, placed: true, at: new Date().toISOString() });
    setOvl("result");
    flash("ok", "Placed. Click the purple outline any time to move or delete it.");
  };
  /** Delete the overlay (and anything traced or copied for it). */
  const ovlDelete = () => {
    const had = Boolean(overlay || ovlDraft?.outline);
    if (overlay || savedOvl.current) void saveOverlay(null);
    setOvlDraft(null);
    setOvlAdded({});
    setOvl(null);
    setDraft([]);
    if (tool === "overlay") setTool("select");
    if (had) flash("ok", "Overlay deleted.");
  };
  /** Close the panel: the overlay stays (and where it was dragged to is kept). */
  const ovlClose = () => {
    setOvl(null);
    if (tool === "overlay") pickTool("select");
    if (!ovlDraft?.outline) setOvlDraft(null);
    if (overlay && JSON.stringify(overlay) !== JSON.stringify(savedOvl.current)) void saveOverlay(overlay);
  };
  const startOvlDrag = (e: React.PointerEvent) => {
    if (!overlay) return;
    e.stopPropagation();
    e.preventDefault();
    ovlDrag.current = { x: e.clientX, y: e.clientY, dx: overlay.dx, dy: overlay.dy };
    vpRef.current?.setPointerCapture(e.pointerId);
  };
  const ovlNudge = (x: number, y: number, fine: boolean) => {
    const lo = overlay ? sheetMap.get(overlay.lower) : null;
    const step = lo?.ft_per_pt ? (fine ? 1 / 12 : 1) / Number(lo.ft_per_pt) : fine ? 1 : 12;
    const mv = vecFromDisp([x * step, y * step]);
    setOverlay((o) => (o ? { ...o, dx: round2(o.dx + mv[0]), dy: round2(o.dy + mv[1]) } : o));
  };
  /** Turn the overlay (clockwise on screen) about its middle: by `by` degrees, or to `to` degrees. */
  const ovlTurn = (by: number, to?: number) => setOverlay((o) => (o ? turnOverlay(o, to ?? (o.rot ?? 0) + by) : o));
  /** Turn this page on screen a quarter turn (saved for everyone on the takeoff). */
  const turnPage = (by: 90 | -90) => {
    if (!sheet) return;
    const next = normDeg(rot + by);
    setSheets((l) => l.map((x) => (x.id === sheet.id ? { ...x, rotation: next } : x)));
    void (async () => {
      const { error } = await supabase.from("takeoff_sheets").update({ rotation: next }).eq("id", sheet.id);
      if (error) flash("err", /rotation/.test(error.message) ? "Turned for now. To keep it turned, the database needs update 0170 first (ask Claude to run it)." : `Didn't save the turn: ${error.message}`);
    })();
  };
  const ovlLowerFp = useMemo(() => (overlay ? footprint(overlay.lower, items, marks, sheetMap, overlay.lowerOutline) : null), [overlay, items, marks, sheetMap]);
  const ovlRegions = useMemo(() => {
    if (!overlay?.placed || !ovlLowerFp) return [];
    const ft = Number(sheetMap.get(overlay.lower)?.ft_per_pt ?? 0);
    if (!ft) return [];
    return overhangs(overlay.outline.map((p) => place(overlay, p)), ovlLowerFp.all, ft).map((r, i) => ({ ...r, key: `${i}:${Math.round(r.sqft)}` }));
  }, [overlay, ovlLowerFp, sheetMap]);
  const ovlTraced = useMemo(() => {
    const out = { garage: 0, ambient: 0 };
    if (!overlay) return out;
    for (const it of items) {
      const a = assemblyFor(it);
      if (a !== "floor_over_garage" && a !== "floor_over_ambient") continue;
      const v = itemTotals(it, marks, sheetMap, overlay.upper).sqft ?? 0;
      if (a === "floor_over_garage") out.garage += v;
      else out.ambient += v;
    }
    return out;
  }, [overlay, items, marks, sheetMap]);
  const ovlAdd = async (key: string, as: "floor_over_garage" | "floor_over_ambient") => {
    const r = ovlRegions.find((x) => x.key === key);
    if (!r || !overlay) return;
    const def = assemblyOf(as)!;
    const pts = r.points.map((p) => unplace(overlay, p)).map((q) => [round2(q[0]), round2(q[1])] as Pt);
    let it = items.find((i) => assemblyFor(i) === as && i.kind === "area" && !i.pitch);
    const changes: Change[] = [];
    const markId = crypto.randomUUID();
    if (it) changes.push({ t: "addMark", mark: { id: markId, item_id: it.id, sheet_id: overlay.upper, points: pts, cutout: false, note: "from the overlay" } });
    else {
      const m = setupMaterial(setup, as);
      it = {
        id: crypto.randomUUID(),
        name: def.label,
        kind: "area",
        color: def.color,
        material: m?.material ?? def.material,
        thickness_in: m ? m.thickness_in : def.thickness_in,
        r_value: null,
        height_ft: null,
        pitch: null,
        deduct_sqft: 0,
        hidden: false,
        sort: Math.max(0, ...items.map((i) => i.sort)) + 1,
        area_code: def.area_code,
        shape: null,
        assembly: as,
      };
      changes.push({ t: "addItem", item: it, marks: [{ id: markId, item_id: it.id, sheet_id: overlay.upper, points: pts, cutout: false, note: "from the overlay" }] });
    }
    if (await commit({ label: `${def.label} from the overlay`, changes })) {
      setOvlAdded((x) => ({ ...x, [key]: def.label }));
      flash("ok", `${num(r.sqft)} sq ft added to ${def.label} on the 2nd floor.`);
    }
  };
  // ---------------------------------------------------------------- what's on screen
  const totals = useMemo(() => new Map(items.map((i) => [i.id, itemTotals(i, marks, sheetMap)])), [items, marks, sheetMap]);
  const here = useMemo(() => new Map(items.map((i) => [i.id, itemTotals(i, marks, sheetMap, sheetId ?? undefined)])), [items, marks, sheetMap, sheetId]);
  // The estimate is the base bid's; each option (0169) gets its own, shown under it.
  const optionsUsed = [...new Set(items.map(optOf).filter((n) => n > 1))].sort((a, b) => a - b);
  const nextOpt = Math.max(1, ...optionsUsed) + 1;
  const estFor = (list: TItem[]) => {
  const foamBf = (mat: string) => list.filter((i) => i.material === mat).reduce((a, i) => a + (totals.get(i.id)?.bf ?? 0), 0);
  // Items priced from the Cost HUB add their own material and labor; the rest of "other" uses the $/sq ft.
  const hubEst = (() => {
    if (!book) return undefined;
    const out = { material: 0, labor: 0, missing: [] as string[], ids: new Set<string>() };
    for (const i of list) {
      if (!i.cost_ref || i.kind === "count" || isFoam(i.material)) continue;
      const per = hubPerSqft(book, i.cost_ref, i);
      if (!per) continue;
      const sq = totals.get(i.id)?.sqft ?? 0;
      out.material += per.material * sq;
      out.labor += per.labor * sq;
      if (per.missing && !out.missing.includes(per.missing)) out.missing.push(per.missing);
      out.ids.add(i.id);
    }
    return out;
  })();
  const otherSqft = list.filter((i) => !isFoam(i.material) && i.kind !== "count" && !hubEst?.ids.has(i.id)).reduce((a, i) => a + (totals.get(i.id)?.sqft ?? 0), 0);
  const ocBf = foamBf("open_cell");
  const ccBf = foamBf("closed_cell");
  return { ocBf, ccBf, otherSqft, est: estimate(pricing, { ocBf, ccBf, otherSqft, hub: hubEst }) };
  };
  const baseBid = estFor(items.filter((i) => optOf(i) === 1));
  const est = baseBid.est;
  const foamBf = (mat: string) => (mat === "open_cell" ? baseBid.ocBf : baseBid.ccBf);
  const otherSqft = baseBid.otherSqft;
  const savePricing = async (p: TakeoffPricing) => {
    setPricingSaving(true);
    const { error } = await supabase.from("takeoffs").update({ pricing: p }).eq("id", t.id);
    setPricingSaving(false);
    if (error) return flash("err", /pricing/.test(error.message) ? "The estimate numbers need database update 0135 first." : error.message);
    setPricing(p);
    setPricingOpen(false);
    flash("ok", "Estimate numbers saved for this takeoff.");
  };
  const ftPt = sheet?.ft_per_pt ?? null;
  const z = view.z;

  const liveLabel = (() => {
    if (!hover || !draft.length || !sheet) return null;
    const pts = [...draft, hover];
    if (tool === "scale") return `${num(dist(draft[0], hover) / 72, 2)}" on paper`;
    if (!ftPt) return "No scale yet";
    if (tool === "linear") {
      const seg = dist(draft[draft.length - 1], hover) * ftPt;
      const all = polylineLength(pts) * ftPt;
      return draft.length > 1 ? `${feetInches(seg)} · total ${feetInches(all)}` : feetInches(seg);
    }
    if (pts.length >= 3) return `${num(polygonArea(pts) * ftPt * ftPt * (tool === "area" && item ? pitchFactor(item.pitch) : 1))} sq ft`;
    return feetInches(dist(draft[draft.length - 1], hover) * ftPt);
  })();

  const markLabel = (m: TMark, it: TItem): { x: number; y: number; text: string } | null => {
    if (!ftPt || it.kind === "count") return null;
    if (it.kind === "area") {
      const cx = m.points.reduce((a, p) => a + p[0], 0) / m.points.length;
      const cy = m.points.reduce((a, p) => a + p[1], 0) / m.points.length;
      const a = polygonArea(m.points) * ftPt * ftPt * pitchFactor(it.pitch);
      return { x: cx, y: cy, text: `${m.cutout ? "−" : ""}${num(a)} sq ft` };
    }
    let best = 0;
    let bestLen = -1;
    for (let i = 0; i < m.points.length - 1; i++) {
      const l = dist(m.points[i], m.points[i + 1]);
      if (l > bestLen) {
        bestLen = l;
        best = i;
      }
    }
    const a = m.points[best];
    const b = m.points[best + 1] ?? a;
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, text: feetInches(polylineLength(m.points) * ftPt) };
  };

  const filteredSheets = sheets.filter((s) => !sheetQ.trim() || `${s.name ?? ""} ${s.page}`.toLowerCase().includes(sheetQ.trim().toLowerCase()));
  const activeTool = TOOLS.find((x) => x.id === tool) ?? (tool === "paint" ? PAINT_TOOL : OVERLAY_TOOL);
  const drawing = draft.length > 0 && (tool === "area" || tool === "linear" || tool === "cutout" || tool === "overlay" || tool === "paint");

  return (
    <div className="to-ws">
      {/* ------------------------------------------------ top bar */}
      <header className="to-top">
        {props.proJob ? (
          <Link href={`/ops/pro-services/jobs/${props.proJob.id}`} className="to-back" aria-label="Back to the Pro Services job">
            <ChevronLeft size={18} />
            <span>Pro job</span>
          </Link>
        ) : (
          <Link href={props.staff && !props.ops ? "/takeoff?ops=0" : "/takeoff"} className="to-back" aria-label="All takeoffs">
            <ChevronLeft size={18} />
            <span>Takeoffs</span>
          </Link>
        )}
        <div className="to-title">
          <b className="ellipsis">{t.name}</b>
          <span className="ellipsis">{[t.customer, t.address].filter(Boolean).join(" · ") || "Takeoff"}</span>
        </div>
        <label className="to-status">
          <span className="sr-only">Status</span>
          <select className="select sm" value={status} onChange={(e) => void saveStatus(e.target.value)}>
            {Object.entries(STATUS_TEXT).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
        </label>
        <button type="button" className="to-iconbtn" onClick={() => setHelp((h) => !h)} aria-label="Shortcuts and tips" aria-expanded={help}>
          <CircleHelp size={18} />
        </button>
        <Link href={`/ops/materials?takeoff=${t.id}`} className="btn sm dark to-hide-sm" title="Turn what's measured into an AMBIT order">
          <ShoppingCart size={16} /> <span>Material order</span>
        </Link>
        {props.ops ? (
          <Link href={`/ops/quotes/new?takeoff=${t.id}${t.lead_id ? `&lead=${t.lead_id}` : ""}`} className="btn sm dark" title="Price this takeoff for the customer">
            <FileSignature size={16} /> <span>Quote it</span>
          </Link>
        ) : null}
        <Link href={`/takeoff/${t.id}/report`} className="btn sm">
          <FileText size={16} /> <span>Report</span>
        </Link>
        {props.proJob ? (
          <Link href={`/ops/pro-services/jobs/${props.proJob.id}`} className="btn sm dark" title={`Send this takeoff to ${props.proJob.company}'s AMBIT-OPS`}>
            <Send size={16} /> <span className="to-hide-sm">Send to {props.proJob.company}</span>
          </Link>
        ) : null}
      </header>

      {/* ------------------------------------------------ sheets */}
      <aside className="to-sheets" aria-label="Plan sheets">
        <div className="to-panel-head">
          <span className="eyebrow">Sheets · {sheets.length}</span>
          <button type="button" className="to-mini" onClick={() => fileInput.current?.click()} disabled={Boolean(busy)}>
            <FileUp size={14} /> Add plans
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) void upload(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
        {sheets.length > 8 ? (
          <input className="input sm to-find" type="search" placeholder="Find a sheet" value={sheetQ} onChange={(e) => setSheetQ(e.target.value)} aria-label="Find a sheet" />
        ) : null}
        <div className="to-sheet-list">
          {files.map((f) => {
            const mine = filteredSheets.filter((s) => s.file_id === f.id && (showTucked || !isTucked(s.skip)));
            if (!mine.length && sheetQ) return null;
            return (
              <div key={f.id} className="to-file">
                <div className="to-file-name">
                  <span className="ellipsis" title={f.file_name}>{f.file_name}</span>
                  <button type="button" className="to-x" onClick={() => void deleteFile(f)} aria-label={`Remove ${f.file_name}`}>
                    <Trash2 size={13} />
                  </button>
                </div>
                {mine.map((s) => {
                  const n = marks.filter((m) => m.sheet_id === s.id).length;
                  const on = s.id === sheetId;
                  return renaming === s.id ? (
                    <form
                      key={s.id}
                      className="to-rename"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const v = String(new FormData(e.currentTarget).get("n") ?? "").trim().slice(0, 80);
                        if (v) void saveSheets([s.id], { name: v });
                        setRenaming(null);
                      }}
                    >
                      <input className="input sm" name="n" defaultValue={s.name ?? ""} autoFocus aria-label="Sheet name" onBlur={(e) => e.currentTarget.form?.requestSubmit()} />
                    </form>
                  ) : (
                    <div key={s.id} className={`to-sheet${on ? " on" : ""}`}>
                      <button type="button" className="to-sheet-open" onClick={() => setSheetId(s.id)} aria-current={on ? "page" : undefined}>
                        <span className="pg">{s.page}</span>
                        <span className="col tight" style={{ minWidth: 0 }}>
                          <b className="ellipsis">{s.name || `Page ${s.page}`}</b>
                          <span className={s.ft_per_pt ? "faint" : "warn-text"}>
                            {s.ft_per_pt ? s.scale_label || "Scale set" : "No scale"}
                            {n ? ` · ${n} shape${n === 1 ? "" : "s"}` : ""}
                          </span>
                          {s.ai ? (() => {
                            const todo = marks.filter((m) => m.sheet_id === s.id && m.ai).length;
                            return <span className={`tiny ${todo ? "ai-text" : "faint"}`}><Sparkles size={10} /> {todo ? `${todo} to check` : "AI read"}</span>;
                          })() : null}
                          {s.skip ? <span className="tiny faint to-skip">{SKIP_LABEL[s.skip as SkipReason] ?? "Left out"} · not read</span> : null}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="to-x"
                        onClick={() => setSkip(s, s.skip ? null : "hidden")}
                        aria-label={s.skip ? `Use ${s.name ?? `page ${s.page}`} again` : `Hide ${s.name ?? `page ${s.page}`} (not used)`}
                        title={s.skip ? "Use this sheet (the AI reads it)" : "Not used: hide it and don't read it"}
                      >
                        {s.skip ? <Eye size={13} /> : <EyeOff size={13} />}
                      </button>
                      <button type="button" className="to-x" onClick={() => setRenaming(s.id)} aria-label={`Rename ${s.name ?? `page ${s.page}`}`}>
                        <Pencil size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {!files.length ? <p className="tiny faint" style={{ margin: "4px 6px" }}>No plans yet.</p> : null}
          {(() => {
            const tucked = sheets.filter((x) => isTucked(x.skip));
            if (!tucked.length) return null;
            const kinds = [...new Set(tucked.map((x) => SKIP_LABEL[x.skip as SkipReason] ?? "Hidden"))];
            return (
              <button type="button" className="to-tucked" onClick={() => setShowTucked((v) => !v)} aria-expanded={showTucked}>
                {showTucked ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{showTucked ? "Hide" : "Show"} {tucked.length} sheet{tucked.length === 1 ? "" : "s"} not used <span className="faint">({kinds.join(", ").toLowerCase()})</span></span>
              </button>
            );
          })()}
        </div>
      </aside>

      {/* ------------------------------------------------ plan */}
      <section className="to-center" aria-label="Plan">
        <div className="to-tools" role="toolbar" aria-label="Measuring tools">
          {TOOLS.map((x) => {
            const I = x.icon;
            return (
              <button key={x.id} type="button" className={`to-tool${tool === x.id ? " on" : ""}`} onClick={() => pickTool(x.id)} aria-pressed={tool === x.id} title={`${x.label} (${x.key})`} disabled={!sheet}>
                <I size={16} />
                <span>{x.label}</span>
                <kbd>{x.key}</kbd>
              </button>
            );
          })}
          <button type="button" className={`to-tool${ovl || (overlay && showOvl) ? " on2" : ""}`} onClick={startOverlay} disabled={!sheet} title="Copy a perimeter: trace it on any sheet, copy it, paste it on another sheet (the roof plan, another floor...) and drag it into place">
            <Layers size={16} />
            <span>Overlay</span>
          </button>
          {sheet && isElevation(sheet) ? (
            <span className="to-optwrap">
              <button
                type="button"
                className={`to-tool${tool === "paint" ? " on" : ""}`}
                onClick={() => setHiMenu((v) => !v)}
                aria-expanded={hiMenu}
                aria-haspopup="menu"
                title="Color part of this elevation (a picture for the report: no footage)"
              >
                <Paintbrush size={16} />
                <span>Highlight</span>
              </button>
              {hiMenu ? (
                <span className="to-optmenu down" role="menu" aria-label="Highlight color">
                  <span className="tiny faint">A picture only: no footage changes.</span>
                  {PAINT_KEYS.map((k) => (
                    <button key={k} type="button" role="menuitem" onClick={() => { setHiMenu(false); startPaintDraw(k); }}>
                      <i className="to-swatch" style={{ background: paintColor(k) }} /> {PAINT_LABEL[k]}
                    </button>
                  ))}
                </span>
              ) : null}
            </span>
          ) : null}
          <span className="grow" />
          <div className="to-history" role="group" aria-label="Undo and redo">
            <button
              type="button"
              className="to-tool"
              onClick={() => void undo()}
              disabled={!drawing && !hist.current.undo.length}
              title={drawing ? "Take back the last point (Ctrl/⌘ Z)" : hist.current.undo.length ? `Undo ${hist.current.undo[hist.current.undo.length - 1].label} (Ctrl/⌘ Z)` : "Nothing to undo"}
            >
              <Undo2 size={16} /> <span>{drawing ? "Undo point" : "Undo"}</span>
              {!drawing && hist.current.undo.length ? <i className="to-count">{hist.current.undo.length}</i> : null}
            </button>
            <button
              type="button"
              className="to-tool"
              onClick={() => void redo()}
              disabled={drawing ? !hist.current.draftRedo.length : !hist.current.redo.length}
              title={hist.current.redo.length && !drawing ? `Redo ${hist.current.redo[hist.current.redo.length - 1].label} (Ctrl/⌘ Shift Z)` : "Redo (Ctrl/⌘ Shift Z)"}
            >
              <Redo2 size={16} /> <span>Redo</span>
              {!drawing && hist.current.redo.length ? <i className="to-count">{hist.current.redo.length}</i> : null}
            </button>
          </div>
          {drawing ? (
            <button type="button" className="to-tool on" onClick={finish} title="Finish (Enter)">
              <Check size={16} /> <span>Finish</span>
            </button>
          ) : null}
          <button type="button" className={`to-tool${labels ? " on2" : ""}`} onClick={() => setLabels((v) => !v)} aria-pressed={labels} title="Show sizes on the plan">
            <Tag size={16} /> <span>Sizes</span>
          </button>
          <div className="to-zoom">
            <button type="button" onClick={() => zoomBy(0.8)} aria-label="Zoom out"><Minus size={15} /></button>
            <span>{Math.round(z * 100)}%</span>
            <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in"><Plus size={15} /></button>
            <button type="button" onClick={fit} aria-label="Fit the sheet on screen" title="Fit (F)"><Maximize size={15} /></button>
            <button type="button" onClick={() => turnPage(-90)} disabled={!sheet} aria-label="Turn the page left" title="Turn the page left (a quarter turn)"><RotateCcw size={15} /></button>
            <button type="button" onClick={() => turnPage(90)} disabled={!sheet} aria-label="Turn the page right" title="Turn the page right (a quarter turn)"><RotateCw size={15} /></button>
          </div>
        </div>

        <div
          ref={vpRef}
          className={`to-vp tool-${tool}${dropping ? " dropping" : ""}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={() => setHover(null)}
          onDragOver={(e) => {
            e.preventDefault();
            setDropping(true);
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDropping(false);
            if (e.dataTransfer.files?.length) void upload(e.dataTransfer.files);
          }}
        >
          {sheet && W && H ? (
            <div className={`to-stage${rot ? ` r${rot}` : ""}`} style={{ width: W, height: H, transform: `translate(${view.x}px, ${view.y}px) scale(${z})${stageTurn}` }}>
              <canvas ref={canvasRef} style={{ width: W, height: H }} />
              <svg className="to-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H}>
                <defs>
                  <pattern id="to-ovl-hatch" width={10 / z} height={10 / z} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width={10 / z} height={10 / z} fill="rgba(220,38,38,0.16)" />
                    <line x1="0" y1="0" x2="0" y2={10 / z} stroke="#dc2626" strokeWidth={2 / z} />
                  </pattern>
                  <pattern id="to-hatch" width={8 / z} height={8 / z} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width={8 / z} height={8 / z} fill="rgba(255,255,255,0.6)" />
                    <line x1="0" y1="0" x2="0" y2={8 / z} stroke="#18181b" strokeWidth={1.4 / z} />
                  </pattern>
                </defs>
                {(() => {
                  // The envelope painted on an elevation (0135): the takeoff's colors, windows and doors cut out.
                  const pnt = sheet && showPaint ? readPaint(sheet.paint) : null;
                  if (!pnt) return null;
                  const taken = takenAssemblies(items, marks);
                  // Each highlight with its place in the saved list (that's how a fix by hand finds it again).
                  const faces = pnt.faces.map((f, i) => ({ ...f, i })).filter((f) => painted(f, taken));
                  if (!faces.length) return null;
                  return (
                    <g className="to-paint">
                      <mask id="to-paint-cut" maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
                        <rect x={0} y={0} width={W} height={H} fill="#fff" />
                        {pnt.openings.map((o, i) => <polygon key={i} points={o.points.map((q) => q.join(",")).join(" ")} fill="#000" />)}
                      </mask>
                      <g mask="url(#to-paint-cut)">
                        {faces.map((f) => (
                          <polygon
                            key={f.i}
                            points={f.points.map((q) => q.join(",")).join(" ")}
                            fill={paintColor(f.assembly)}
                            fillOpacity={paintSel === f.i ? 0.52 : 0.38}
                            stroke={paintColor(f.assembly)}
                            strokeWidth={(paintSel === f.i ? 3.5 : 1.6) / z}
                            strokeLinejoin="round"
                            onPointerDown={(e) => pickFace(e, f.i)}
                            style={{ pointerEvents: tool === "select" ? "visiblePainted" : "none", cursor: tool === "select" ? "pointer" : undefined }}
                          >
                            <title>{PAINT_LABEL[f.assembly]} highlight (a picture for the report): click to fix its shape</title>
                          </polygon>
                        ))}
                      </g>
                      {pnt.openings.map((o, i) => <polygon key={`o${i}`} points={o.points.map((q) => q.join(",")).join(" ")} fill="none" stroke="rgba(24,24,27,.55)" strokeWidth={1 / z} />)}
                    </g>
                  );
                })()}
                {(() => {
                  // A click on a purple overlay outline (Select tool) opens the overlay, to move or delete it. These sit
                  // under the traced shapes, so a wall traced on the same line still gets its own click.
                  if (tool !== "select" || ovl) return null;
                  const hits: Pt[][] = [];
                  if (ovlDraft?.outline && sheetId === ovlDraft.upper) hits.push(ovlDraft.outline);
                  if (overlay && showOvl && sheetId === overlay.upper) hits.push(overlay.outline);
                  if (overlay && showOvl && sheetId === overlay.lower) hits.push(overlay.outline.map((q) => place(overlay, q)));
                  if (!hits.length) return null;
                  const open = (e: React.PointerEvent) => {
                    e.stopPropagation();
                    startOverlay();
                  };
                  return (
                    <g className="to-ovl-hit">
                      {hits.map((h, i) => (
                        <polygon key={i} points={h.map((q) => q.join(",")).join(" ")} fill="none" stroke="transparent" strokeWidth={14 / z} style={{ pointerEvents: "stroke", cursor: "pointer" }} onPointerDown={open}>
                          <title>Copied perimeter: click to move or delete it</title>
                        </polygon>
                      ))}
                    </g>
                  );
                })()}
                {sheetMarks.map((m) => {
                  const it = itemMap.get(m.item_id);
                  if (!it || it.hidden || (vis && !vis.has(it.id))) return null;
                  const sel = m.id === selMark;
                  // AI shapes nobody checked yet are dashed; reference shapes (elevations) dotted and faint.
                  const dash = m.ref ? `${2 / z} ${4 / z}` : m.ai ? `${9 / z} ${5 / z}` : undefined;
                  const act = it.id === itemId;
                  const pick = (e: React.PointerEvent) => {
                    if (tool !== "select") return;
                    e.stopPropagation();
                    setSelMark(m.id);
                    setPaintSel(null);
                    setItemId(it.id);
                  };
                  const pe = tool === "select" ? "visiblePainted" : "none";
                  if (it.kind === "count") {
                    return m.points.map((p, i) => (
                      <circle key={`${m.id}-${i}`} cx={p[0]} cy={p[1]} r={(sel ? 9 : 7) / z} fill={col(it)} stroke="#fff" strokeWidth={2 / z} onPointerDown={pick} style={{ pointerEvents: pe }} />
                    ));
                  }
                  const pts = m.points.map((p) => p.join(",")).join(" ");
                  // An option's shapes (0169) say which option they're in, in the middle.
                  const on = optOf(it);
                  const tag = on > 1 && !m.cutout && !m.ref && m.points.length ? (() => {
                    // Just inside the top of an area (the sizes sit in its middle); at the start of a line.
                    const xs = m.points.map((q) => q[0]);
                    const ys = m.points.map((q) => q[1]);
                    const c: Pt = it.kind === "area" ? [(Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...ys) + 16 / z] : [m.points[0][0], m.points[0][1] - 14 / z];
                    return (
                      <text x={c[0]} y={c[1]} className="to-lbl to-opt-lbl" fontSize={13 / z} strokeWidth={3 / z} textAnchor="middle" dominantBaseline="middle" style={{ pointerEvents: "none" }}>
                        {optLabel(on)}
                      </text>
                    );
                  })() : null;
                  if (it.kind === "area") {
                    return (
                      <g key={m.id}>
                        <polygon
                          points={pts}
                          fill={m.cutout ? "url(#to-hatch)" : col(it)}
                          fillOpacity={m.cutout ? 1 : m.ref ? 0.05 : sel ? 0.42 : act ? 0.3 : m.ai ? 0.14 : 0.2}
                          stroke={m.cutout ? "#18181b" : col(it)}
                          strokeOpacity={m.ref ? 0.6 : 1}
                          strokeWidth={(sel ? 4 : act ? 2.5 : 1.8) / z}
                          strokeDasharray={m.cutout ? `${6 / z} ${4 / z}` : dash}
                          strokeLinejoin="round"
                          onPointerDown={pick}
                          style={{ pointerEvents: pe }}
                        />
                        {tag}
                      </g>
                    );
                  }
                  return (
                    <g key={m.id}>
                      <polyline
                        points={pts}
                        fill="none"
                        stroke={col(it)}
                        strokeOpacity={sel ? 1 : m.ref ? 0.45 : 0.82}
                        strokeWidth={(sel ? 8 : act ? 6 : m.ref ? 3 : 5) / z}
                        strokeDasharray={dash}
                        strokeLinejoin="round"
                        strokeLinecap={dash ? "butt" : "round"}
                        onPointerDown={pick}
                        style={{ pointerEvents: pe }}
                      />
                      {tag}
                    </g>
                  );
                })}
                {(() => {
                  // The selected highlight's corners (a picture only): drag to move, click a side to add one,
                  // double-click to remove.
                  if (tool !== "select" || paintSel === null || !showPaint) return null;
                  const f = sheet ? readPaint(sheet.paint)?.faces[paintSel] : null;
                  if (!f) return null;
                  const c = paintColor(f.assembly);
                  return (
                    <g className="to-edit">
                      {f.points.map((a, i) => {
                        const b = f.points[(i + 1) % f.points.length];
                        return (
                          <line key={`ps${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="to-side" strokeWidth={14 / z} onPointerDown={(e) => startPaintVertex(e, paintSel, i + 1, onSegment(toPt(e), a, b).q)}>
                            <title>Click to add a corner here</title>
                          </line>
                        );
                      })}
                      {f.points.map((q, i) => (
                        <circle key={`pv${i}`} cx={q[0]} cy={q[1]} r={6 / z} className="to-vertex" stroke={c} strokeWidth={2.2 / z} onPointerDown={(e) => startPaintVertex(e, paintSel, i)}>
                          <title>Drag to move · double-click to remove</title>
                        </circle>
                      ))}
                    </g>
                  );
                })()}
                {(() => {
                  // The selected shape's corners: drag to move, click a side to add one, double-click to remove.
                  if (tool !== "select" || !selMark) return null;
                  const m = sheetMarks.find((x) => x.id === selMark);
                  const it = m ? itemMap.get(m.item_id) : null;
                  if (!m || !it || it.hidden || (vis && !vis.has(it.id))) return null;
                  const closedShape = it.kind === "area";
                  const sides = it.kind === "count" ? 0 : closedShape ? m.points.length : m.points.length - 1;
                  return (
                    <g className="to-edit">
                      {Array.from({ length: sides }, (_, i) => {
                        const a = m.points[i];
                        const b = m.points[(i + 1) % m.points.length];
                        return (
                          <line
                            key={`s${i}`}
                            x1={a[0]}
                            y1={a[1]}
                            x2={b[0]}
                            y2={b[1]}
                            className="to-side"
                            strokeWidth={14 / z}
                            onPointerDown={(e) => startVertex(e, m, i + 1, onSegment(toPt(e), a, b).q)}
                          >
                            <title>Click to add a corner here</title>
                          </line>
                        );
                      })}
                      {m.points.map((p, i) => (
                        <circle
                          key={`v${i}`}
                          cx={p[0]}
                          cy={p[1]}
                          r={6 / z}
                          className="to-vertex"
                          stroke={col(it)}
                          strokeWidth={2.2 / z}
                          onPointerDown={(e) => startVertex(e, m, i)}
                        >
                          <title>Drag to move · double-click to remove</title>
                        </circle>
                      ))}
                    </g>
                  );
                })()}
                {labels
                  ? sheetMarks.map((m) => {
                      const it = itemMap.get(m.item_id);
                      if (!it || it.hidden || (vis && !vis.has(it.id)) || (it.id !== itemId && m.id !== selMark)) return null;
                      const l = markLabel(m, it);
                      if (!l) return null;
                      return (
                        <text key={`l-${m.id}`} x={l.x} y={l.y} className="to-lbl" fontSize={12 / z} strokeWidth={3.5 / z} textAnchor="middle" dominantBaseline="middle">
                          {l.text}
                        </text>
                      );
                    })
                  : null}
                {(() => {
                  // The floor overlay (0135): the 2nd floor's outline and stairwell, and where it sits on the 1st floor.
                  const poly = (pts: Pt[]) => pts.map((q) => q.join(",")).join(" ");
                  const out: React.ReactNode[] = [];
                  const up = ovlDraft?.outline && sheetId === ovlDraft.upper ? ovlDraft : overlay && showOvl && sheetId === overlay.upper ? overlay : null;
                  if (up?.outline) out.push(<polygon key="ovl-u" points={poly(up.outline)} className="to-ovl-line" strokeWidth={2.5 / z} strokeDasharray={`${10 / z} ${6 / z}`} />);
                  // A stairwell traced with the first version of the overlay (it's not asked for any more).
                  const upStair = !ovlDraft?.outline && overlay && showOvl && sheetId === overlay.upper ? overlay.stair : null;
                  if (upStair) out.push(<polygon key="ovl-us" points={poly(upStair)} className="to-ovl-stair" strokeWidth={2 / z} />);
                  if (overlay && sheetId === overlay.lower && (showOvl || ovl === "place" || ovl === "result")) {
                    const placing = ovl === "place";
                    if ((ovl === "result" || !placing) && overlay.placed) {
                      if (ovlLowerFp) ovlLowerFp.all.forEach((o, i) => out.push(<polygon key={`ovl-lf${i}`} points={poly(o)} fill="none" stroke="#0f766e" strokeWidth={1.6 / z} strokeDasharray={`${4 / z} ${4 / z}`} />));
                      for (const r of ovlRegions) out.push(<polygon key={`ovl-r-${r.key}`} points={poly(r.points)} fill="url(#to-ovl-hatch)" stroke="#dc2626" strokeWidth={(ovlHover === r.key ? 4 : 2) / z} />);
                    }
                    out.push(
                      <g key="ovl-l" className={`to-ovl${placing ? " drag" : ""}`} onPointerDown={placing ? startOvlDrag : undefined} style={{ pointerEvents: placing ? "visiblePainted" : "none" }}>
                        <polygon points={poly(overlay.outline.map((q) => place(overlay, q)))} className={`to-ovl-line${placing ? " fill" : ""}`} strokeWidth={2.5 / z} strokeDasharray={`${10 / z} ${6 / z}`} />
                        {overlay.stair ? <polygon points={poly(overlay.stair.map((q) => place(overlay, q)))} className="to-ovl-stair" strokeWidth={2 / z} /> : null}
                      </g>,
                    );
                  }
                  return out;
                })()}
                {draft.length ? (
                  <g className="to-draft">
                    {tool === "area" || tool === "cutout" || tool === "overlay" || tool === "paint" ? (
                      <polygon points={[...draft, ...(hover ? [hover] : [])].map((p) => p.join(",")).join(" ")} fill={tool === "paint" && paintKind ? paintColor(paintKind) : tool === "overlay" ? "#7c3aed" : tool === "cutout" ? "#18181b" : (item ? col(item) : "#e33527")} fillOpacity={tool === "paint" ? 0.3 : 0.15} stroke="none" />
                    ) : null}
                    <polyline
                      points={[...draft, ...(hover ? [hover] : [])].map((p) => p.join(",")).join(" ")}
                      fill="none"
                      stroke={tool === "scale" ? "#0ea5e9" : tool === "paint" && paintKind ? paintColor(paintKind) : tool === "overlay" ? "#7c3aed" : tool === "cutout" ? "#18181b" : (item ? col(item) : "#e33527")}
                      strokeWidth={3 / z}
                      strokeDasharray={`${8 / z} ${5 / z}`}
                    />
                    {draft.map((p, i) => (
                      <circle key={i} cx={p[0]} cy={p[1]} r={(i === 0 && draft.length >= 3 ? 7 : 4.5) / z} fill="#fff" stroke="#18181b" strokeWidth={1.6 / z} />
                    ))}
                  </g>
                ) : null}
              </svg>
            </div>
          ) : (
            <div className="to-empty">
              <FileUp size={34} />
              <b>{busy ? "Working on your plans…" : "Drop your plan PDFs here"}</b>
              <span>Every page becomes a sheet. Sheet numbers and scales are read for you when the PDF has them.</span>
              <button type="button" className="btn" onClick={() => fileInput.current?.click()} disabled={Boolean(busy)}>
                <FileUp size={18} /> Choose PDF files
              </button>
            </div>
          )}

          {liveLabel && hover ? (
            <div className="to-live" style={{ left: toDisp(hover)[0] * z + view.x + 14, top: toDisp(hover)[1] * z + view.y + 14 }}>
              {liveLabel}
            </div>
          ) : null}
          {rendering && sheet ? (
            <div className="to-loading">
              <LoaderCircle size={16} className="spin" /> Drawing the sheet…
            </div>
          ) : null}
          {busy ? (
            <div className="to-busy" role="status">
              <LoaderCircle size={18} className="spin" /> {busy}
            </div>
          ) : null}
          {sheet && !sheet.ft_per_pt && !busy ? (
            <div className="to-banner">
              This sheet has no scale yet.
              <button type="button" className="linkbtn" onClick={() => pickTool("scale")}>Measure a dimension</button>
              or
              <button type="button" className="linkbtn" onClick={() => setScaleDlg({ dist: null })}>pick the scale</button>
            </div>
          ) : null}
          {solo && solo.some((id) => itemMap.has(id)) ? (
            <div className="to-solo" role="status">
              <Crosshair size={15} /> Showing only <b>{solo.length === 1 ? itemMap.get(solo[0])?.name : `${itemMap.get(solo[0])?.name ? groupLabel(itemMap.get(solo[0])!) : "these"} (${solo.length})`}</b>
              <button type="button" className="btn sm dark" onClick={() => setSolo(null)}><ChevronLeft size={14} /> Back to everything <kbd>Esc</kbd></button>
            </div>
          ) : null}
          {ovl ? (
            <OverlayPanel
              step={ovl}
              sheetName={sheet?.name || (sheet ? `Page ${sheet.page}` : "")}
              placedOn={(() => {
                const lo = overlay ? sheetMap.get(overlay.lower) : null;
                return lo ? lo.name || `Page ${lo.page}` : null;
              })()}
              onUpper={Boolean(sheet && ovlDraft && sheet.id === ovlDraft.upper)}
              sqft={(() => {
                const o = ovlDraft?.outline;
                const ft = Number(sheetMap.get(ovlDraft?.upper ?? "")?.ft_per_pt ?? 0);
                return o && ft ? polygonArea(o) * ft * ft : null;
              })()}
              regions={ovlRegions.map((r) => ({ key: r.key, sqft: r.sqft, added: ovlAdded[r.key] ?? null }))}
              lowerFrom={ovlLowerFp?.from ?? null}
              traced={ovlTraced}
              show={showOvl}
              onShow={setShowOvl}
              onCopy={ovlCopy}
              onPaste={ovlPaste}
              onRetrace={() => {
                if (ovlDraft?.upper && sheetMap.has(ovlDraft.upper)) setSheetId(ovlDraft.upper);
                setOvlDraft((d) => (d ? { ...d, outline: null } : d));
                setOvl("outline");
                setTool("overlay");
                setDraft([]);
              }}
              onNudge={ovlNudge}
              rot={overlay?.rot ?? 0}
              onTurn={ovlTurn}
              onDone={ovlDone}
              onTraceLower={() => {
                if (!overlay) return;
                setSheetId(overlay.lower);
                setOvl("lower");
                setTool("overlay");
                setDraft([]);
              }}
              onMoveAgain={() => {
                if (!overlay) return;
                setSheetId(overlay.lower);
                setOverlay({ ...overlay, placed: false });
                setOvl("place");
                pickTool("select");
              }}
              onAdd={(k, a) => void ovlAdd(k, a)}
              onHover={setOvlHover}
              onDelete={ovlDelete}
              onClose={ovlClose}
            />
          ) : null}
          {dropping ? <div className="to-dropzone">Drop PDFs to add them</div> : null}
        </div>

        <div className="to-foot">
          <span>
            Scale <b>{sheet?.scale_label || (sheet?.ft_per_pt ? "set" : "not set")}</b>
            {sheet?.scale_source === "read" ? <span className="faint"> (read from the sheet)</span> : null}
            {sheet ? (
              <button type="button" className="linkbtn" onClick={() => setScaleDlg({ dist: null })}>Change</button>
            ) : null}
          </span>
          <span className="grow ellipsis faint">
            {tool === "select" && selMark ? "Drag a corner to move it · click a side to add a corner · double-click a corner to remove it · Delete removes the shape" : activeTool.hint}
          </span>
          {selMark && props.options ? (() => {
            const cur = itemMap.get(marks.find((x) => x.id === selMark)?.item_id ?? "");
            const curN = cur ? optOf(cur) : 1;
            return (
              <span className="to-optwrap">
                <button type="button" className="linkbtn" onClick={() => setOptMenu((v) => !v)} aria-expanded={optMenu} aria-haspopup="menu">
                  <Layers size={13} /> {curN > 1 ? `${optLabel(curN)} · change` : "Add option"}
                </button>
                {optMenu ? (
                  <span className="to-optmenu" role="menu" aria-label="Move this shape to">
                    <span className="tiny faint">Move this shape to</span>
                    {optionsUsed.filter((n) => n !== curN).map((n) => (
                      <button key={n} type="button" role="menuitem" onClick={() => void shapeToOption(selMark, n)}>
                        <b>{optLabel(n)}</b> <span className="faint">(not on base bid)</span>
                      </button>
                    ))}
                    <button type="button" role="menuitem" onClick={() => void shapeToOption(selMark, nextOpt)}>
                      <Plus size={13} /> <b>{optLabel(nextOpt)}</b> <span className="faint">(not on base bid)</span>
                    </button>
                    {curN > 1 ? (
                      <button type="button" role="menuitem" onClick={() => void shapeToOption(selMark, 1)}>
                        Back to the <b>base bid</b>
                      </button>
                    ) : null}
                  </span>
                ) : null}
              </span>
            );
          })() : null}
          {selMark ? (
            <button type="button" className="linkbtn" onClick={() => void deleteMark(selMark)}>
              <Trash2 size={13} /> Delete shape
            </button>
          ) : null}
        </div>
      </section>

      {/* ------------------------------------------------ items */}
      <aside className="to-items" aria-label="Measured items">
        <div className="to-ai-top">
          <button
            type="button"
            className="to-ai-read"
            onClick={() => {
              if (!aiRun || aiRun.phase === "done") setAiRun(null);
              if (v133 && !setup) {
                // The AI follows the job answers: those come first.
                afterSetup.current = () => setAiOpen(true);
                setSetupOpen(true);
                return;
              }
              setAiOpen(true);
            }}
            disabled={!sheets.length}
          >
            {aiRun && aiRun.phase !== "done" ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
            {aiRun && aiRun.phase !== "done" ? (aiRun.phase === "checking" ? "Checking the sheets…" : "Reading the plans…") : "Read plan set with AI"}
          </button>
        </div>
        {v133 ? (
          <button type="button" className={`to-setup${setup ? "" : " todo"}`} onClick={() => setSetupOpen(true)} title={setup ? setupLines(setup).join("\n") : "Answer a few questions before the takeoff"}>
            <ClipboardList size={15} />
            <span className="grow ellipsis">{setup ? setupLines(setup).slice(0, 2).join(" · ") : "Job setup: answer before the takeoff starts"}</span>
            <span className="linkbtn tiny">{setup ? "Edit" : "Answer"}</span>
          </button>
        ) : null}
        <div className="to-tabs" role="tablist" aria-label="Panel">
          {(
            [
              ["items", "Items", items.length],
              ["alerts", "Alerts", aiRead ? aiRead.reconcile.discrepancies.filter((d) => !aiRead.checked.includes(d.key)).length : 0],
            ] as const
          ).map(([k, label, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`to-tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>
              {label} {n ? <i className={k === "alerts" ? "warn" : ""}>{n}</i> : null}
            </button>
          ))}
        </div>
        {tab === "alerts" ? (
          <div className="to-item-list" style={{ paddingTop: 10 }}>
            <AlertsTab ai={aiRead} onCheck={(k, on) => void toggleAlert(k, on)} onSheetName={goSheetNamed} busy={checking} onRecheck={() => void recheck()} onUseHeights={aiRead?.reconcile.heights.length ? () => void applyHeights(aiRead.reconcile.heights) : undefined} />
          </div>
        ) : (
        <>
        <div className="to-panel-head">
          <span className="eyebrow">Items · {items.length}</span>
          <span className="row" style={{ gap: 6 }}>

            <button type="button" className="to-mini ai" onClick={() => setScanOpen(true)} disabled={!sheets.length} title="AI reads the notes and sets up the items to trace (no shapes)">
              <Sparkles size={14} /> Quick scan
            </button>
            <button type="button" className="to-mini" onClick={() => setEditor({ kind: "area", color: COLORS[items.length % COLORS.length] })}>
              <Plus size={14} /> New item
            </button>
          </span>
        </div>
        {sheet && isElevation(sheet) ? (() => {
          const pnt = readPaint(sheet.paint);
          // Any kind of highlight can be drawn by hand (a picture only): the person decides what the elevation shows.
          const kinds = [...PAINT_KEYS];
          const selFace = paintSel !== null ? pnt?.faces[paintSel] ?? null : null;
          return (
            <>
              <div className="to-paintbar">
                <Paintbrush size={14} />
                <span className="grow tiny">
                  {pnt ? `Envelope painted for the bid packet${pnt.edited ? " · fixed by hand" : ""}. Click a highlight to fix its shape.` : "Paint the takeoff's surfaces on this elevation for the bid packet"}
                </span>
                {pnt && painting !== sheet.id ? (
                  <>
                    <button type="button" className="linkbtn tiny" onClick={() => setShowPaint((v) => !v)}>{showPaint ? "Hide" : "Show"}</button>
                    <button type="button" className="linkbtn tiny" onClick={() => void paintSheet(sheet)} disabled={Boolean(painting)}>Paint again</button>
                  </>
                ) : (
                  <button type="button" className="to-mini ai" onClick={() => void paintSheet(sheet)} disabled={Boolean(painting)}>
                    {painting === sheet.id ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />} {painting === sheet.id ? "Painting…" : "Paint"}
                  </button>
                )}
              </div>
              {(pnt || kinds.length) && painting !== sheet.id && showPaint ? (
                <div className="to-paintbar to-paintfix">
                  {selFace ? (
                    <>
                      <span className="grow tiny">
                        <b>{PAINT_LABEL[selFace.assembly]}</b> highlight: drag a corner to move it, click a side to add a corner, double-click a corner to remove it. Picture only: no footages change.
                      </span>
                      <select className="select sm" value={selFace.assembly} onChange={(e) => faceKind(paintSel!, e.target.value as PaintKey)} aria-label="What this highlight is">
                        {PAINT_KEYS.map((k) => <option key={k} value={k}>{PAINT_LABEL[k]}</option>)}
                      </select>
                      <button type="button" className="linkbtn tiny danger-text" onClick={() => deleteFace(paintSel!)}>Delete</button>
                      <button type="button" className="linkbtn tiny" onClick={() => setPaintSel(null)}>Done</button>
                    </>
                  ) : tool === "paint" && paintKind ? (
                    <>
                      <span className="grow tiny">Drawing a <b>{PAINT_LABEL[paintKind].toLowerCase()}</b> highlight: click each corner, then the first corner again.</span>
                      <button type="button" className="linkbtn tiny" onClick={() => pickTool("select")}>Cancel</button>
                    </>
                  ) : kinds.length ? (
                    <>
                      <span className="grow tiny">Add a color (picture only, no footage):</span>
                      <select
                        className="select sm"
                        value=""
                        onChange={(e) => {
                          if (e.target.value) startPaintDraw(e.target.value as PaintKey);
                        }}
                        aria-label="Draw a highlight"
                      >
                        <option value="">+ Draw a highlight…</option>
                        {kinds.map((k) => <option key={k} value={k}>{PAINT_LABEL[k]}</option>)}
                      </select>
                    </>
                  ) : null}
                </div>
              ) : null}
            </>
          );
        })() : null}
        <div className="to-item-list" onMouseLeave={() => setPeek(null)}>
          {sheet?.ai ? (
            <AiSheetCard
              key={`${sheet.id}-${sheet.ai.at}`}
              sheet={sheet}
              unchecked={sheetMarks.filter((m) => m.ai).length}
              alerts={aiRead ? aiRead.reconcile.discrepancies.filter((d) => !aiRead.checked.includes(d.key) && d.sheets.some((x) => [sheet.name, sheet.ai?.read.sheet_number].filter(Boolean).map((y) => y!.toLowerCase()).includes(x.toLowerCase()))).length : 0}
              builder={builder}
              busy={aiBusy}
              staff={Boolean(props.staff)}
              onAccept={acceptSheet}
              onDiscard={() => void discardSheet()}
              onCorrect={(text, remember, b) => void fixSheet({ text, remember, builder: b || null })}
              onReread={() => void fixSheet(null)}
              scaleCheck={(() => {
                const dc = sheet.ai.read.dimension_check;
                if (!dc) return null;
                const distPt = Math.hypot(dc.x2 - dc.x1, dc.y2 - dc.y1) / sheet.ai.px_per_pt;
                if (distPt < 20) return null;
                return {
                  written: dc.feet,
                  quote: dc.quote,
                  measured: sheet.ft_per_pt ? distPt * sheet.ft_per_pt : null,
                  onUse: () => applyScale(dc.feet / distPt, `From ${dc.quote || `${dc.feet} ft`} (AI)`, "calibrated", "this"),
                };
              })()}
            />
          ) : null}
          {items.length === 0 ? (
            <div className="to-hint">
              {sheets.length ? (
                <button type="button" className="btn sm" onClick={() => setScanOpen(true)}><Sparkles size={15} /> Let AI read the plans first</button>
              ) : null}
              <b>Start with what you&apos;re measuring.</b>
              <span>Pick one to start, then trace it on the plan:</span>
              <div className="to-presets">
                {PRESETS.map((p) => (
                  <button key={p.label} type="button" className="chip sm" onClick={() => setEditor(fromPreset(p.item))}>
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {(() => {
            // Items of the same assembly and the same features (material, thickness, R-value) roll up into one line
            // with their total; its dropdown shows each one (8', 9', 10' walls...).
            const groups = new Map<string, TItem[]>();
            for (const it of items) groups.set(groupKey(it), [...(groups.get(groupKey(it)) ?? []), it]);
            const shown = new Set<string>();
            const row = (it: TItem, child: boolean) => {
              const tot = totals.get(it.id)!;
              const h = here.get(it.id)!;
              const on = it.id === itemId;
              return (
                <div key={it.id} className={`to-item${on ? " on" : ""}${child ? " child" : ""}${solo?.length === 1 && solo[0] === it.id ? " solo" : ""}`} style={{ borderColor: on ? col(it) : undefined }} onMouseEnter={() => setPeek([it.id])}>
                  <button
                    type="button"
                    className="to-item-main"
                    onClick={() => {
                      setItemId(it.id);
                      setSolo([it.id]);
                      // Ready to draw it: the matching tool (an area item keeps Cutout if that's what's picked).
                      if (!(tool === "cutout" && it.kind === "area") && TOOL_KIND[tool] !== it.kind) pickTool(toolFor(it));
                    }}
                  >
                    <span className={`sw ${it.kind}`} style={{ background: col(it) }} aria-hidden="true" />
                    <span className="col tight" style={{ minWidth: 0 }}>
                      <b className="ellipsis">{it.name}</b>
                      {!child && assembly(it) ? <span className="tiny muted ellipsis">{assembly(it)}</span> : null}
                      <span className="qty">{mainQty(it, tot)}</span>
                      {subQty(it, tot) ? <span className="tiny faint">{subQty(it, tot)}</span> : null}
                      {sheet && h.marks && h.marks !== tot.marks ? <span className="tiny faint">This sheet: {mainQty(it, h)}</span> : null}
                      {(() => {
                        const todo = marks.filter((m) => m.item_id === it.id && m.ai && !m.ref).length;
                        const refs = marks.filter((m) => m.item_id === it.id && m.ref).length;
                        return todo || refs ? (
                          <span className="tiny ai-text">
                            {todo ? `${todo} AI shape${todo === 1 ? "" : "s"} to check` : ""}
                            {todo && refs ? " · " : ""}
                            {refs ? <span className="faint">{refs} for reference (not counted)</span> : null}
                          </span>
                        ) : null;
                      })()}
                    </span>
                  </button>
                  <div className="to-item-actions">
                    <button type="button" onClick={() => void toggleHidden(it)} aria-label={`${it.hidden ? "Show" : "Hide"} ${it.name}`} title={it.hidden ? "Show" : "Hide"}>
                      {it.hidden ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    <button type="button" onClick={() => setEditor({ ...it, assembly: assemblyFor(it) })} aria-label={`Edit ${it.name}`} title="Edit">
                      <Pencil size={15} />
                    </button>
                  </div>
                </div>
              );
            };
            const listOf = (bid: TItem[]) => bid.map((it) => {
              const k = groupKey(it);
              const list = groups.get(k)!;
              if (list.length < 2) return row(it, false);
              if (shown.has(k)) return null;
              shown.add(k);
              const ids = list.map((x) => x.id);
              const open = openGroups.has(k);
              const tots = list.map((x) => totals.get(x.id)!);
              const allSq = tots.every((x) => x.sqft !== null);
              const sum = allSq ? `${num(tots.reduce((a, x) => a + (x.sqft ?? 0), 0))} sq ft` : `${num(tots.reduce((a, x) => a + (x.lf ?? 0), 0), 1)} ft`;
              const bf = tots.some((x) => x.bf !== null) ? tots.reduce((a, x) => a + (x.bf ?? 0), 0) : null;
              const isSolo = Boolean(solo && solo.length === ids.length && ids.every((id) => solo.includes(id)));
              return (
                <div key={k} className={`to-group${open ? " open" : ""}${isSolo ? " solo" : ""}`}>
                  <div className="to-item to-group-head" style={{ borderColor: isSolo ? col(list[0]) : undefined }} onMouseEnter={() => setPeek(ids)}>
                    <button
                      type="button"
                      className="to-item-main"
                      aria-expanded={open}
                      onClick={() => {
                        setOpenGroups((g) => {
                          const n = new Set(g);
                          if (n.has(k)) n.delete(k);
                          else n.add(k);
                          return n;
                        });
                        setSolo(ids);
                      }}
                    >
                      <span className={`sw ${list[0].kind}`} style={{ background: col(list[0]) }} aria-hidden="true" />
                      <span className="col tight" style={{ minWidth: 0 }}>
                        <b className="ellipsis">{groupLabel(list[0])}</b>
                        {features(list[0]) ? <span className="tiny muted ellipsis">{features(list[0])}</span> : null}
                        <span className="qty">{sum}</span>
                        <span className="tiny faint">{bf !== null ? `${num(bf)} board ft · ` : ""}{list.length} takeoffs{list[0].kind === "linear" ? `: ${list.map((x) => (x.height_ft ? feetInches(x.height_ft) : x.shape === "gable" ? "gable" : "length")).join(", ")}` : ""}</span>
                      </span>
                    </button>
                    <span className="to-group-chev" aria-hidden="true">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
                  </div>
                  {open ? <div className="to-group-kids">{list.map((x) => row(x, true))}</div> : null}
                </div>
              );
            });
            // Options (0169): the base bid, then each option under its own heading with what it adds.
            if (!optionsUsed.length) return listOf(items);
            return [1, ...optionsUsed].map((n) => {
              const bid = items.filter((i) => optOf(i) === n);
              const e = n > 1 ? estFor(bid) : baseBid;
              const bf = e.ocBf + e.ccBf;
              return (
                <div key={`bid-${n}`} className={`to-bid${n > 1 ? " opt" : ""}`}>
                  <div className="to-bid-head">
                    <b>{optLabel(n)}</b>
                    {n > 1 ? <span className="tiny faint">Not on the base bid</span> : null}
                    <span className="grow" />
                    <span className="tiny">{bf ? `${num(bf)} bd ft · ` : ""}{n > 1 ? "+" : ""}{money0(e.est.total)}</span>
                  </div>
                  {bid.length ? listOf(bid) : <span className="tiny faint" style={{ padding: "6px 10px" }}>Nothing here yet.</span>}
                </div>
              );
            });
          })()}
        </div>
        </>
        )}
        <div className="to-sum">
          <div><b>{num(foamBf("open_cell"))}</b><span>open-cell board ft</span><em>{est.ocSets.toFixed(2)} sets</em></div>
          <div><b>{num(foamBf("closed_cell"))}</b><span>closed-cell board ft</span><em>{est.ccSets.toFixed(2)} sets</em></div>
          <div><b>{num(otherSqft)}</b><span>sq ft other</span></div>
        </div>
        <button type="button" className={`to-est${est.missing.length ? " todo" : ""}`} onClick={() => setPricingOpen(true)} title="Yield, material and labor per set: click to change">
          <span className="col tight" style={{ minWidth: 0 }}>
            <b className="small">Estimate <span className="faint" style={{ fontWeight: 600 }}>labor + material</span></b>
            <span className="tiny faint ellipsis">
              {est.missing.length ? `Add ${est.missing[0]}${est.missing.length > 1 ? ` (+${est.missing.length - 1})` : ""}` : `Material ${money0(est.material)} · labor ${money0(est.labor)}${est.other ? ` · other ${money0(est.other)}` : ""}`}
            </span>
          </span>
          <b>{money0(est.total)}</b>
        </button>
        {optionsUsed.length ? (
          <span className="tiny faint to-est-note">
            Base bid only. {optionsUsed.map((n) => `${optLabel(n)} adds ${money0(estFor(items.filter((i) => optOf(i) === n)).est.total)}`).join(" · ")}.
          </span>
        ) : null}
      </aside>

      {toast ? (
        <div className={`to-toast ${toast.kind}`} role={toast.kind === "err" ? "alert" : "status"}>
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Close"><X size={15} /></button>
        </div>
      ) : null}

      {help ? (
        <div className="to-help" role="dialog" aria-label="Shortcuts">
          <div className="row between"><b>Shortcuts</b><button type="button" className="to-x" onClick={() => setHelp(false)} aria-label="Close"><X size={15} /></button></div>
          <ul>
            {TOOLS.map((x) => <li key={x.id}><kbd>{x.key}</kbd> {x.label}</li>)}
            <li><kbd>Enter</kbd> finish the shape</li>
            <li><kbd>Esc</kbd> cancel</li>
            <li><kbd>Backspace</kbd> take back a point, or delete the selected shape</li>
            <li><kbd>Ctrl/⌘ Z</kbd> undo · <kbd>Ctrl/⌘ Shift Z</kbd> redo (up to {HISTORY} steps)</li>
            <li>Select a shape, then drag a corner, click a side to add a corner, or double-click a corner to remove it</li>
            <li><kbd>Shift</kbd> straight lines (every 45°)</li>
            <li>Click and drag to move the plan in any tool (a click without dragging places a point)</li>
            <li><kbd>F</kbd> fit the sheet · scroll to zoom</li>
          </ul>
        </div>
      ) : null}

      {pricingOpen ? <PricingDialog initial={pricing} ops={Boolean(props.ops)} saving={pricingSaving} onSave={(p) => void savePricing(p)} onClose={() => setPricingOpen(false)} /> : null}

      {paintNote ? (
        <div className="to-modal" role="dialog" aria-modal="true" aria-label="Editing the elevation picture">
          <div className="to-modal-panel" style={{ width: "min(460px, 100%)" }}>
            <b style={{ fontSize: 17 }}><Paintbrush size={17} style={{ verticalAlign: -3, color: "var(--red)" }} /> This is only a picture</b>
            <span className="small">
              The colored highlights on the elevations are a visual for the report. Changing them here <b>doesn&apos;t change any footages, square feet or prices</b>.
            </span>
            <span className="small muted">
              To change the takeoff itself, go to the floor plan or roof plan where that surface was traced and fix it there.
            </span>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  paintOk.current = true;
                  const go = paintNote;
                  setPaintNote(null);
                  go();
                }}
              >
                Edit the picture
              </button>
              <button type="button" className="btn dark" onClick={() => setPaintNote(null)}>Cancel</button>
            </div>
          </div>
        </div>
      ) : null}
      {setupOpen ? (
        <JobSetupDialog
          initial={setup}
          roofHint={sheets.some((x) => /roof\s*(framing\s*)?plan/i.test(x.name ?? "") || x.ai?.read.sheet_kind === "roof") || null}
          saving={setupSaving}
          onSave={(v) => void saveSetup(v)}
          onClose={() => {
            afterSetup.current = null;
            setSetupOpen(false);
          }}
        />
      ) : null}

      {aiOpen ? (
        <AiReadDialog
          sheets={sheets.filter((x) => !x.skip)}
          builder={builder}
          run={aiRun}
          onStart={(ids, b) => void runAi(ids, b)}
          unplaced={unplaced.length}
          onPlace={() => void placeSaved()}
          onClose={() => setAiOpen(false)}
          staff={Boolean(props.staff)}
        />
      ) : null}

      {scanOpen ? (
        <PrescanDialog
          takeoffId={t.id}
          sheets={sheets.filter((x) => !x.skip)}
          saved={(t.ai_scan as ScanResult | null) ?? null}
          snap={sheetForAi}
          onCreate={createFromScan}
          noSlab={Boolean(setup) && !slabTaken(setup)}
          onClose={() => setScanOpen(false)}
        />
      ) : null}

      {editor ? (
        <ItemEditor
          draft={editor}
          fromPreset={fromPreset}
          used={editor.id ? marks.filter((m) => m.item_id === editor.id).length : 0}
          areas={props.workAreas ?? DEFAULT_WORK_AREAS}
          onCancel={() => {
            pending.current = null;
            setEditor(null);
          }}
          onSave={(d) => void saveItem(d)}
          onDelete={editor.id ? () => void deleteItem(editor.id!) : undefined}
          book={book}
          bids={props.options ? optionsUsed : null}
        />
      ) : null}

      {scaleDlg && sheet ? (
        <ScaleDialog
          dist={scaleDlg.dist}
          sheet={sheet}
          unscaled={sheets.filter((s) => !s.ft_per_pt).length}
          total={sheets.length}
          onCancel={() => {
            setScaleDlg(null);
            setDraft([]);
          }}
          onApply={applyScale}
        />
      ) : null}
    </div>
  );
}

// ======================================================================================

/** Cost HUB (0136): what a non-foam item is priced with on the estimate and the quote. */
function PriceWith({ book, d, set }: { book: CostBook; d: Draft; set: (p: Partial<Draft>) => void }) {
  const ref = d.cost_ref ?? null;
  const [tab, setTab] = useState<"package" | "product" | "service">(ref?.kind ?? "package");
  const options =
    tab === "package"
      ? book.packages.filter((x) => x.active).map((x) => ({ id: x.id, label: `${x.name} · $${packageMath(book, x).cost.toFixed(3)}/sq ft` }))
      : book.products
          .filter((p) => p.active && !p.kind.startsWith("foam") && (tab === "service" ? p.item_type === "service" : p.item_type === "product"))
          .map((p) => ({ id: p.id, label: p.name }));
  const per = ref ? hubPerSqft(book, ref, { r_value: d.r_value ?? null, thickness_in: d.thickness_in ?? null, kind: d.kind ?? "area" }) : null;
  const margin = ref?.kind === "package" ? book.packages.find((x) => x.id === ref.id)?.margin_pct ?? 40 : null;
  return (
    <div className="field">
      <span className="label">Price it with (Cost HUB)</span>
      <div className="seg" role="radiogroup" aria-label="Price it with">
        {(["product", "service", "package"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{k[0].toUpperCase() + k.slice(1)}</button>
        ))}
      </div>
      <select className="select sm" value={ref?.kind === tab ? ref.id : ""} onChange={(e) => set({ cost_ref: e.target.value ? { kind: tab, id: e.target.value } : null })} aria-label={`Pick a ${tab}`}>
        <option value="">{ref && ref.kind !== tab ? "Keep what's picked" : "None (the estimate's $/sq ft)"}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      {per ? (
        <span className="tiny faint">
          {per.name}: material ${per.material.toFixed(3)} + labor ${per.labor.toFixed(3)} = <b>${(per.material + per.labor).toFixed(3)}/sq ft</b>
          {margin !== null ? <> · ${priceAt(per.material + per.labor, margin).toFixed(2)} at {margin}%</> : null}
          {per.missing ? <> · <span className="warn-text">{per.missing}</span></> : null}
        </span>
      ) : (
        <span className="tiny faint">Batts and blown-in take the item&apos;s R-value; walls blow at 2x4 or 2x6 by the thickness.</span>
      )}
      {ref ? <button type="button" className="linkbtn tiny" style={{ alignSelf: "flex-start" }} onClick={() => set({ cost_ref: null })}>Clear</button> : null}
    </div>
  );
}

function ItemEditor({ draft, fromPreset, used, areas, onCancel, onSave, onDelete, book, bids }: { draft: Draft; fromPreset: (d: Draft) => Draft; used: number; areas: WorkArea[]; onCancel: () => void; onSave: (d: Draft) => void; onDelete?: () => void; book?: CostBook | null; /** Options (0169): the options the takeoff has (2, 3 ...); null before that database update. */ bids?: number[] | null }) {
  const [d, setD] = useState<Draft>(draft);
  const [sure, setSure] = useState(false);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const numOrNull = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  // What's typed stays exactly as typed ("3.", "5 1/2"); the number underneath updates once it reads as one.
  const [thk, setThk] = useState(draft.thickness_in === null || draft.thickness_in === undefined ? "" : String(draft.thickness_in));
  const [ded, setDed] = useState(draft.deduct_sqft ? String(draft.deduct_sqft) : "");
  return (
    <div className="to-modal" role="dialog" aria-modal="true" aria-label={d.id ? "Edit item" : "New item"} onClick={onCancel}>
      <form
        className="to-modal-panel"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSave(d);
        }}
      >
        <div className="row between">
          <b style={{ fontSize: 17 }}>{d.id ? "Edit item" : "New item"}</b>
          <button type="button" className="to-x" onClick={onCancel} aria-label="Close"><X size={16} /></button>
        </div>
        {!d.id ? (
          <div className="to-presets">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" className="chip sm" onClick={() => { const q = fromPreset(p.item); setD((x) => ({ ...x, material: null, thickness_in: null, r_value: null, height_ft: null, pitch: null, shape: null, area_code: null, assembly: null, ...q })); setThk(q.thickness_in ? String(q.thickness_in) : ""); }}>{p.label}</button>
            ))}
          </div>
        ) : null}
        <label className="field">
          <span className="label">Name</span>
          <input className="input sm" value={d.name ?? ""} onChange={(e) => set({ name: e.target.value })} placeholder="Exterior walls" autoFocus required maxLength={80} />
        </label>
        <label className="field">
          <span className="label">Type (each type has its own color)</span>
          <select
            className="select sm"
            value={d.assembly ?? ""}
            onChange={(e) => {
              const def = assemblyOf(e.target.value || null);
              set({ assembly: def?.key ?? null, ...(def ? { color: def.color } : {}) });
            }}
          >
            <option value="">Other (pick a color)</option>
            {ASSEMBLIES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select>
        </label>
        <div className="field">
          <span className="label">Measured as</span>
          <div className="seg" role="radiogroup" aria-label="Measured as">
            {([
              ["area", "Area"],
              ["linear", "Walls / lengths"],
              ["count", "Count"],
            ] as const).map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={d.kind === k} className={d.kind === k ? "on" : ""} disabled={used > 0 && d.kind !== k} onClick={() => set({ kind: k })}>
                {l}
              </button>
            ))}
          </div>
          {used > 0 ? <span className="tiny faint">{used} shape{used === 1 ? "" : "s"} drawn, so this can&apos;t change.</span> : null}
        </div>
        <label className="field">
          <span className="label">Work area</span>
          <select className="select sm" value={d.area_code ?? ""} onChange={(e) => set({ area_code: e.target.value || null })}>
            <option value="">Pick one (quotes group by it)</option>
            {areas.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
            {d.area_code && !areas.some((a) => a.code === d.area_code) ? <option value={d.area_code}>{d.area_code}</option> : null}
          </select>
        </label>
        {bids ? (
          <label className="field">
            <span className="label">Bid</span>
            <select className="select sm" value={String(optOf({ option_no: d.option_no ?? null }))} onChange={(e) => set({ option_no: Number(e.target.value) > 1 ? Number(e.target.value) : null })}>
              {[...new Set([1, ...bids, Math.max(1, ...bids) + 1, optOf({ option_no: d.option_no ?? null })])].sort((a, b) => a - b).map((n) => (
                <option key={n} value={n}>{n > 1 ? `${optLabel(n)} (not on base bid)${bids.includes(n) ? "" : ": new"}` : "Base bid"}</option>
              ))}
            </select>
          </label>
        ) : null}
        {d.kind === "linear" ? (
          <div className="field">
            <span className="label">Wall shape</span>
            <div className="seg" role="radiogroup" aria-label="Wall shape">
              <button type="button" role="radio" aria-checked={d.shape !== "gable"} className={d.shape !== "gable" ? "on" : ""} onClick={() => set({ shape: null })}>Wall height</button>
              <button type="button" role="radio" aria-checked={d.shape === "gable"} className={d.shape === "gable" ? "on" : ""} onClick={() => set({ shape: "gable", pitch: d.pitch ?? 6 })}>Gable (triangle from the pitch)</button>
            </div>
            {d.shape === "gable" ? <span className="tiny faint">Trace the bottom of the wall. Its height comes from the roof pitch: a triangle up to the ridge.</span> : null}
          </div>
        ) : null}
        <div className="grid2">
          <label className="field">
            <span className="label">Material</span>
            <select className="select sm" value={d.material ?? ""} onChange={(e) => set({ material: e.target.value || null })}>
              <option value="">None</option>
              {MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
          {d.kind !== "count" ? (
            <label className="field">
              <span className="label">Thickness (inches)</span>
              <input className={`input sm${thk.trim() && parseInches(thk) === null ? " bad" : ""}`} inputMode="decimal" value={thk}
                onChange={(e) => { const v = e.target.value.replace(/[^\d./ "-]/g, ""); setThk(v); set({ thickness_in: parseInches(v) }); }}
                placeholder={isFoam(d.material) ? "5.5 or 5 1/2" : "Optional"} />
            </label>
          ) : null}
          <label className="field">
            <span className="label">R-value</span>
            <input className="input sm" value={d.r_value ?? ""} onChange={(e) => set({ r_value: e.target.value })} placeholder="Optional, e.g. R-21" maxLength={20} />
          </label>
          {d.kind === "linear" && d.shape !== "gable" ? (
            <label className="field">
              <span className="label">Wall height</span>
              <input
                className="input sm"
                defaultValue={d.height_ft ? feetInches(d.height_ft) : ""}
                onChange={(e) => set({ height_ft: parseLength(e.target.value) })}
                placeholder={`9'-0" (blank = length only)`}
              />
            </label>
          ) : null}
          {d.kind === "linear" && d.shape === "gable" ? (
            <label className="field">
              <span className="label">Roof pitch</span>
              <select className="select sm" value={d.pitch ?? ""} onChange={(e) => set({ pitch: numOrNull(e.target.value) })}>
                {pitchChoices(d.pitch).map((r) => <option key={r} value={r}>{r}/12</option>)}
              </select>
            </label>
          ) : null}
          {d.kind === "linear" && Number(draft.deduct_sqft ?? 0) > 0 ? (
            // Walls are bid gross (windows and doors left in). Only an older takeoff can still have openings out.
            <label className="field">
              <span className="label">Openings taken out (sq ft): walls are bid gross, clear this</span>
              <input className="input sm" inputMode="decimal" value={ded} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setDed(v); set({ deduct_sqft: numOrNull(v) ?? 0 }); }} placeholder="0" />
            </label>
          ) : null}
          {d.kind === "area" ? (
            <label className="field">
              <span className="label">Slope</span>
              <select className="select sm" value={d.pitch ?? ""} onChange={(e) => set({ pitch: numOrNull(e.target.value) })}>
                <option value="">Flat</option>
                {pitchChoices(d.pitch).map((r) => <option key={r} value={r}>{r}/12 pitch (× {num(pitchFactor(r), 3)})</option>)}
              </select>
            </label>
          ) : null}
        </div>
        {assemblyOf(d.assembly ?? null) ? (
          <div className="field">
            <span className="label">Color</span>
            <span className="row small muted" style={{ gap: 8 }}><i className="to-swatch" style={{ background: assemblyOf(d.assembly ?? null)!.color }} /> Set by its type ({assemblyOf(d.assembly ?? null)!.label})</span>
          </div>
        ) : (
          <div className="field">
            <span className="label">Color</span>
            <div className="to-colors" role="radiogroup" aria-label="Color">
              {COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={d.color === c} aria-label={c} className={d.color === c ? "on" : ""} style={{ background: c }} onClick={() => set({ color: c })} />
              ))}
            </div>
          </div>
        )}
        {isFoam(d.material) && d.thickness_in && d.kind !== "count" ? (
          <p className="tiny faint" style={{ margin: 0 }}>Board feet = square feet × {num(Number(d.thickness_in), 2)}&quot;.</p>
        ) : null}
        {book && d.kind !== "count" && !isFoam(d.material) ? <PriceWith book={book} d={d} set={set} /> : null}
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button type="submit" className="btn sm">{d.id ? "Save" : "Add item"}</button>
          <button type="button" className="btn sm dark" onClick={onCancel}>Cancel</button>
          <span className="grow" />
          {onDelete ? (
            sure ? (
              <button type="button" className="btn sm danger" onClick={onDelete}>Delete it{used ? ` and ${used} shape${used === 1 ? "" : "s"}` : ""}</button>
            ) : (
              <button type="button" className="btn sm ghost" onClick={() => setSure(true)}><Trash2 size={14} /> Delete</button>
            )
          ) : null}
        </div>
      </form>
    </div>
  );
}

function ScaleDialog({
  dist: measured,
  sheet,
  unscaled,
  total,
  onCancel,
  onApply,
}: {
  dist: number | null;
  sheet: TSheet;
  unscaled: number;
  total: number;
  onCancel: () => void;
  onApply: (ftPt: number, label: string, source: string, scope: "this" | "unscaled" | "all") => void;
}) {
  const [len, setLen] = useState("");
  const [preset, setPreset] = useState(sheet.scale_label ?? "");
  const [scope, setScope] = useState<"this" | "unscaled" | "all">("this");
  const real = parseLength(len);
  const fromMeasure = measured && real ? real / measured : null;
  const near = fromMeasure ? SCALES.find((s) => Math.abs(ftPerPt(s.ftPerIn) - fromMeasure) / fromMeasure < 0.03) : null;
  const picked = SCALES.find((s) => s.label === preset);
  const apply = () => {
    if (measured) {
      if (!fromMeasure) return;
      onApply(near ? ftPerPt(near.ftPerIn) : fromMeasure, near ? near.label : `Measured: ${feetInches(real!)} = ${num(measured / 72, 2)}"`, "calibrated", scope);
    } else if (picked) onApply(ftPerPt(picked.ftPerIn), picked.label, "picked", scope);
  };
  return (
    <div className="to-modal" role="dialog" aria-modal="true" aria-label="Set the scale" onClick={onCancel}>
      <form
        className="to-modal-panel"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div className="row between">
          <b style={{ fontSize: 17 }}>Set the scale</b>
          <button type="button" className="to-x" onClick={onCancel} aria-label="Close"><X size={16} /></button>
        </div>
        {measured ? (
          <>
            <p className="small muted" style={{ margin: 0 }}>
              The line you drew is {num(measured / 72, 2)}&quot; long on the paper. How long is it in real life?
            </p>
            <label className="field">
              <span className="label">Real length</span>
              <input className="input" value={len} onChange={(e) => setLen(e.target.value)} placeholder={`24'-0"`} autoFocus inputMode="text" />
            </label>
            {fromMeasure ? (
              <p className="small" style={{ margin: 0 }}>
                {near ? (
                  <>That matches <b>{near.label}</b>. The exact standard scale will be used.</>
                ) : (
                  <>About 1&quot; = {num(fromMeasure * 72, 2)}&apos; on paper. Check another dimension after.</>
                )}
              </p>
            ) : len ? (
              <p className="small warn-text" style={{ margin: 0 }}>Type it like 24&apos;-0&quot;, 24.5 or 294&quot;.</p>
            ) : null}
          </>
        ) : (
          <label className="field">
            <span className="label">Scale written on the sheet</span>
            <select className="select" value={preset} onChange={(e) => setPreset(e.target.value)}>
              <option value="">Pick one</option>
              {SCALES.map((s) => <option key={s.label} value={s.label}>{s.label}</option>)}
            </select>
            <span className="tiny faint">Not sure? Close this, pick the Scale tool and click both ends of a dimension you know.</span>
          </label>
        )}
        {total > 1 ? (
          <div className="field">
            <span className="label">Use it on</span>
            <div className="seg" role="radiogroup" aria-label="Use it on">
              <button type="button" role="radio" aria-checked={scope === "this"} className={scope === "this" ? "on" : ""} onClick={() => setScope("this")}>This sheet</button>
              <button type="button" role="radio" aria-checked={scope === "unscaled"} className={scope === "unscaled" ? "on" : ""} onClick={() => setScope("unscaled")}>No-scale sheets ({unscaled})</button>
              <button type="button" role="radio" aria-checked={scope === "all"} className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>All {total}</button>
            </div>
          </div>
        ) : null}
        <div className="row" style={{ gap: 8 }}>
          <button type="submit" className="btn sm" disabled={measured ? !fromMeasure : !picked}>Use this scale</button>
          <button type="button" className="btn sm dark" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
