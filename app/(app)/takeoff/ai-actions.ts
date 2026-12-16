"use server";

import type Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { revalidatePath } from "next/cache";
import { takeoffAccess, type TakeoffAccess } from "@/lib/takeoff/access";
import { ClaudeStop, claudeReady, costCents, friendlyClaudeError, streamForm } from "@/lib/ai/claude";
import { CORRECTION_TEMPLATE, GARAGE_SCHEMA, PAINT_SCHEMA, PAINT_SYSTEM, RECONCILE_SCHEMA, RECONCILE_SYSTEM, SHEET_SCHEMA, SHEET_SYSTEM, garageSystem, rulesBlock, tileIntro } from "@/lib/takeoff/ai-prompts";
import { AI_PAINT_KEYS, paintColorKey, paintWanted, type PaintFace, type PaintKey, type PaintOpening, type SheetPaint } from "@/lib/takeoff/paint";
import { assemblyFor, assemblyOf, type AssemblyKey } from "@/lib/takeoff/assemblies";
import { readSetup, setupPrompt } from "@/lib/takeoff/setup";
import { fakeReconcile, fakeSheetRead } from "@/lib/takeoff/ai-fake";
import {
  COMPONENT_KINDS,
  FACT_TOPICS,
  SIDES,
  cleanRead,
  readForCorrection,
  readSummary,
  type Discrepancy,
  type Reconciled,
  type RuleUsed,
  type SheetAi,
  type SheetRead,
  type TakeoffAi,
} from "@/lib/takeoff/ai-read";

// The teachable takeoff AI: it reads one sheet at a time (shapes as JSON in pixels of the picture), puts
// the sheets together in a short text-only check, and takes corrections that can be remembered as rules.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Plans are read with the most careful model (set TAKEOFF_AI_MODEL in Vercel to change it). */
const PLAN_MODEL = () => process.env.TAKEOFF_AI_MODEL?.trim() || "claude-opus-5-5";
const fake = () => process.env.TAKEOFF_AI_FAKE === "1";

type TakeoffRow = { id: string; name: string; builder: string | null; ops_company_id: string | null; ai_read: TakeoffAi | null; setup?: unknown };
type SheetRow = { id: string; name: string | null; page: number; ft_per_pt: number | null; scale_label: string | null; ai: SheetAi | null };

async function load(takeoffId: string): Promise<{ a: TakeoffAccess; t: TakeoffRow } | { error: string }> {
  const a = await takeoffAccess();
  if (!a) return { error: "Not allowed." };
  if (!UUID.test(takeoffId)) return { error: "Takeoff not found." };
    // "*": the job setup (0133) comes along once that database update has run.
  const { data: t } = await a.supabase.from("takeoffs").select("*").eq("id", takeoffId).maybeSingle<TakeoffRow>();
  if (!t) return { error: "Takeoff not found." };
  return { a, t };
}

/** The team's active rules for this takeoff. Contractors don't get the text of AMBIT's own rules back. */
async function rulesFor(a: TakeoffAccess, t: TakeoffRow): Promise<{ prompt: string; used: RuleUsed[] }> {
  const { data } = await a.supabase.rpc("takeoff_rules_for", { p_takeoff: t.id, p_kind: "plans" });
  const rows = (data ?? []) as { id: string; text: string; builder: string | null; mine: boolean }[];
  const hide = Boolean(t.ops_company_id);
  return {
    prompt: rulesBlock(rows),
    used: rows.map((r) => ({ id: r.id, text: hide && !r.mine ? null : r.text, builder: r.builder, mine: r.mine })),
  };
}

/** The sheet-reading instructions, then the estimator's job answers (0133), then the team's rules. */
function systemFor(t: TakeoffRow, rules: string): Anthropic.Messages.TextBlockParam[] {
  const system: Anthropic.Messages.TextBlockParam[] = [{ type: "text", text: SHEET_SYSTEM, cache_control: { type: "ephemeral" } }];
  const job = setupPrompt(readSetup(t.setup));
  if (job) system.push({ type: "text", text: job });
  if (rules) system.push({ type: "text", text: rules });
  return system;
}

async function log(a: TakeoffAccess, t: TakeoffRow, row: { sheet_id?: string | null; sheet_name?: string | null; kind: "read" | "correct" | "reconcile" | "paint" | "garage"; model: string; ok: boolean; error?: string | null; usage?: Anthropic.Messages.Usage | null; ms?: number; rules?: number; result?: unknown }) {
  await a.supabase.from("takeoff_ai_calls").insert({
    takeoff_id: t.id,
    sheet_id: row.sheet_id ?? null,
    sheet_name: row.sheet_name ?? null,
    kind: row.kind,
    model: row.model,
    ok: row.ok,
    error: row.error ? String(row.error).slice(0, 500) : null,
    input_tokens: row.usage?.input_tokens ?? null,
    output_tokens: row.usage?.output_tokens ?? null,
    cost_cents: row.usage ? costCents(row.model, row.usage) : null,
    ms: row.ms ?? null,
    rules: row.rules ?? null,
    result: row.result ?? null,
    ops_company_id: t.ops_company_id,
    created_by_name: a.profile.full_name || a.profile.email,
  });
}

export type ReadInput = {
  sheet_id: string;
  /** The sheet as a JPEG or PNG data URL, sized to fit what the AI takes. */
  image: string;
  /** Pixels of that picture per PDF point. */
  px_per_pt: number;
  /** The PDF's own text on this sheet (out of order). */
  text: string;
  correction?: { text: string; remember: "once" | "all" | "builder"; builder?: string | null } | null;
};
export type ReadResult =
  | { ok: true; ai: SheetAi; rule: { id: string; text: string; builder: string | null } | null }
  | { ok: false; error: string; resize?: { w: number; h: number } };

/** Reads one plan sheet (or re-reads it with a correction). The reading is saved on the sheet. */
export async function readSheetAi(takeoffId: string, input: ReadInput): Promise<ReadResult> {
  const l = await load(takeoffId);
  if ("error" in l) return { ok: false, error: l.error };
  const { a, t } = l;
  if (!UUID.test(input.sheet_id)) return { ok: false, error: "Sheet not found." };
  const { data: sheet } = await a.supabase.from("takeoff_sheets").select("id, name, page, ft_per_pt, scale_label, ai").eq("id", input.sheet_id).eq("takeoff_id", t.id).maybeSingle<SheetRow>();
  if (!sheet) return { ok: false, error: "Sheet not found." };
  if (!claudeReady() && !fake()) return { ok: false, error: "The AI isn't set up in this app yet (ANTHROPIC_API_KEY)." };

  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(input.image ?? "");
  if (!m || m[2].length > 4_200_000) return { ok: false, error: "The sheet's picture didn't come through (too big). Try again." };
  // The picture's exact size: the AI answers in its pixels.
  let w = 0;
  let h = 0;
  try {
    const meta = await sharp(Buffer.from(m[2], "base64")).metadata();
    w = meta.width ?? 0;
    h = meta.height ?? 0;
  } catch {
    // checked below
  }
  const pxPerPt = Number(input.px_per_pt);
  if (!w || !h || !(pxPerPt > 0)) return { ok: false, error: "The sheet's picture didn't come through. Try again." };

  const corr = input.correction?.text?.trim() ? { ...input.correction, text: input.correction.text.trim().slice(0, 2000) } : null;
  const prev = sheet.ai;
  if (corr && (!prev || prev.w !== w || prev.h !== h)) return { ok: false, error: "Read this sheet first, then tell the AI what to fix." };

  const name = (sheet.name || `Page ${sheet.page}`).slice(0, 60);
  const rules = await rulesFor(a, t);
  const pxPerFt = sheet.ft_per_pt ? pxPerPt / Number(sheet.ft_per_pt) : null;
  const intro = [
    `This image is exactly ${w} × ${h} pixels, origin top-left (x to the right, y down). Give every coordinate in pixels of this image.`,
    `Sheet: ${name}.`,
    sheet.scale_label ? `Printed scale read from the PDF: ${sheet.scale_label}${pxPerFt ? `, which is ${Math.round(pxPerFt * 100) / 100} pixels per foot on this image` : ""}. Check it against a long written dimension.` : "No scale was read from the PDF text: find the printed scale and check it against a long written dimension.",
    t.builder ? `Builder: ${t.builder}.` : "",
  ].filter(Boolean).join("\n");
  const content: Anthropic.Messages.ContentBlockParam[] = [
    { type: "text", text: intro },
    { type: "image", source: { type: "base64", media_type: m[1] === "png" ? "image/png" : "image/jpeg", data: m[2] } },
  ];
  const pdfText = String(input.text ?? "").replace(/\s+/g, " ").trim().slice(0, 9000);
  if (pdfText) content.push({ type: "text", text: `Text found on this sheet in the PDF (out of order; use it to read small print exactly):\n"""\n${pdfText}\n"""` });
  if (corr && prev) {
    content.push({
      type: "text",
      text: CORRECTION_TEMPLATE.replace("{previous JSON without the summary}", JSON.stringify(readForCorrection(prev.read))).replace("{correction}", corr.text.replace(/"/g, "'")),
    });
  }
  const system = systemFor(t, rules.prompt);

  const model = fake() ? "stand-in" : PLAN_MODEL();
  const kind = corr ? "correct" : "read";
  let raw: unknown;
  let usage: Anthropic.Messages.Usage | null = null;
  let ms = 0;
  try {
    if (fake()) raw = fakeSheetRead(w, h, name, corr?.text, pdfText);
    else {
      const r = await streamForm<Record<string, unknown>>({
        model,
        maxTokens: 64000,
        system,
        content,
        schema: SHEET_SCHEMA as unknown as Record<string, unknown>,
        effort: "high",
        // A picture this size is never shrunk by any model, so it needs no guard.
        guardImages: !(Math.max(w, h) <= 1568 && w * h <= 1_150_000),
      });
      raw = r.data;
      usage = r.usage;
      ms = r.ms;
    }
  } catch (e) {
    const msg = e instanceof ClaudeStop ? e.message : friendlyClaudeError(e);
    await log(a, t, { sheet_id: sheet.id, sheet_name: name, kind, model, ok: false, error: e instanceof Error ? e.message : String(e), rules: rules.used.length });
    if (e instanceof ClaudeStop && e.kind === "oversized") return { ok: false, error: msg, resize: e.fit };
    return { ok: false, error: msg };
  }
  const read = cleanRead(raw, w, h);
  const cost = usage ? costCents(model, usage) : 0;
  // Contractors never see what a reading cost (Dec 16 2026); AMBIT's call log keeps the real cost.
  const ai: SheetAi = { v: 1, at: new Date().toISOString(), model, w, h, px_per_pt: pxPerPt, read, rules: rules.used, cost_cents: a.staff ? cost : 0, correction: corr?.text ?? null };
  const { error } = await a.supabase.from("takeoff_sheets").update({ ai, ai_at: ai.at }).eq("id", sheet.id);
  await log(a, t, { sheet_id: sheet.id, sheet_name: name, kind, model, ok: !error, error: error?.message, usage, ms, rules: rules.used.length, result: read });
  if (error) return { ok: false, error: `The reading didn't save: ${error.message}` };

  // The correction is kept; "remember" makes it a rule for every future reading.
  const rule = corr ? await keepCorrection(a, t, sheet.id, name, corr) : null;
  return { ok: true, ai, rule };
}

type Corr = { text: string; remember: "once" | "all" | "builder"; builder?: string | null };
/** A correction is kept; "remember" makes it a rule for every future reading. */
async function keepCorrection(a: TakeoffAccess, t: TakeoffRow, sheetId: string, name: string, corr: Corr): Promise<{ id: string; text: string; builder: string | null } | null> {
  let rule: { id: string; text: string; builder: string | null } | null = null;
  const who = { created_by: a.user.id, created_by_name: a.profile.full_name || a.profile.email };
  const builder = corr.remember === "builder" ? (corr.builder?.trim() || t.builder?.trim() || "").slice(0, 80) || null : null;
  if (corr.remember === "all" || (corr.remember === "builder" && builder)) {
    const { data: r } = await a.supabase
      .from("takeoff_ai_rules")
      .insert({ text: corr.text, kind: "plans", builder, ops_company_id: t.ops_company_id, source: "correction", source_takeoff_id: t.id, source_sheet: name, ...who })
      .select("id, text, builder")
      .single<{ id: string; text: string; builder: string | null }>();
    rule = r ?? null;
    if (builder && !t.builder) await a.supabase.from("takeoffs").update({ builder }).eq("id", t.id);
  }
  await a.supabase.from("takeoff_ai_corrections").insert({
    takeoff_id: t.id,
    sheet_id: sheetId,
    sheet_name: name,
    builder: builder ?? t.builder,
    text: corr.text,
    remember: rule ? corr.remember : "once",
    rule_id: rule?.id ?? null,
    ops_company_id: t.ops_company_id,
    ...who,
  });
  return rule;
}

// ------------------------------------------------------------------ zoomed-in parts (big sheets)
export type TileInput = {
  sheet_id: string;
  /** The zoomed-in part, as a JPEG data URL. */
  image: string;
  /** The whole sheet, small, with this part outlined. */
  overview: string;
  tile: { i: number; of: number; label: string };
  /** Pixels of the zoomed picture per PDF point. */
  px_per_pt: number;
  text: string;
  correction?: { text: string } | null;
  /** With a correction: what was read in this part last time (pixels of the zoomed picture). */
  previous?: unknown;
};
export type TileResult =
  | { ok: true; read: SheetRead; w: number; h: number; model: string; cost_cents: number; rules: RuleUsed[] }
  | { ok: false; error: string; resize?: { w: number; h: number } };

const dataUrl = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/;

/** Reads one zoomed-in part of a sheet. Nothing is saved: the browser puts the parts together (saveSheetAi). */
export async function readTileAi(takeoffId: string, input: TileInput): Promise<TileResult> {
  const l = await load(takeoffId);
  if ("error" in l) return { ok: false, error: l.error };
  const { a, t } = l;
  if (!UUID.test(input.sheet_id)) return { ok: false, error: "Sheet not found." };
  const { data: sheet } = await a.supabase.from("takeoff_sheets").select("id, name, page, ft_per_pt, scale_label, ai").eq("id", input.sheet_id).eq("takeoff_id", t.id).maybeSingle<SheetRow>();
  if (!sheet) return { ok: false, error: "Sheet not found." };
  if (!claudeReady() && !fake()) return { ok: false, error: "The AI isn't set up in this app yet (ANTHROPIC_API_KEY)." };
  const m = dataUrl.exec(input.image ?? "");
  const o = dataUrl.exec(input.overview ?? "");
  if (!m || !o || m[2].length + o[2].length > 3_900_000) return { ok: false, error: "The sheet's picture didn't come through (too big). Try again." };
  let w = 0;
  let h = 0;
  try {
    const meta = await sharp(Buffer.from(m[2], "base64")).metadata();
    w = meta.width ?? 0;
    h = meta.height ?? 0;
  } catch {
    // checked below
  }
  const pxPerPt = Number(input.px_per_pt);
  if (!w || !h || !(pxPerPt > 0)) return { ok: false, error: "The sheet's picture didn't come through. Try again." };
  const tile = { i: Math.max(0, Math.min(15, Math.round(Number(input.tile?.i) || 0))), of: Math.max(1, Math.min(16, Math.round(Number(input.tile?.of) || 4))), label: String(input.tile?.label ?? "").slice(0, 30) || "part" };

  const name = (sheet.name || `Page ${sheet.page}`).slice(0, 60);
  const rules = await rulesFor(a, t);
  const pxPerFt = sheet.ft_per_pt ? pxPerPt / Number(sheet.ft_per_pt) : null;
  const content: Anthropic.Messages.ContentBlockParam[] = [
    { type: "text", text: tileIntro({ w, h, label: tile.label, i: tile.i, of: tile.of, name, scale: sheet.scale_label, pxPerFt, builder: t.builder }) },
    { type: "image", source: { type: "base64", media_type: m[1] === "png" ? "image/png" : "image/jpeg", data: m[2] } },
    { type: "image", source: { type: "base64", media_type: o[1] === "png" ? "image/png" : "image/jpeg", data: o[2] } },
  ];
  const pdfText = String(input.text ?? "").replace(/\s+/g, " ").trim().slice(0, 9000);
  if (pdfText) content.push({ type: "text", text: `Text found on the whole sheet in the PDF (out of order; use it to read small print exactly):\n"""\n${pdfText}\n"""` });
  const corr = input.correction?.text?.trim() ? input.correction.text.trim().slice(0, 2000) : null;
  if (corr) {
    content.push({
      type: "text",
      text: CORRECTION_TEMPLATE.replace("{previous JSON without the summary}", JSON.stringify(input.previous ?? {}).slice(0, 60000)).replace("{correction}", corr.replace(/"/g, "'")) +
        " (This is only one part of the sheet: apply the correction to what's in this part.)",
    });
  }
  const model = fake() ? "stand-in" : PLAN_MODEL();
  const label = `${name} · ${tile.label}`;
  let raw: unknown;
  let usage: Anthropic.Messages.Usage | null = null;
  let ms = 0;
  try {
    if (fake()) raw = fakeSheetRead(w, h, label, corr ?? undefined, pdfText);
    else {
      const r = await streamForm<Record<string, unknown>>({
        model,
        maxTokens: 64000,
        system: systemFor(t, rules.prompt),
        content,
        schema: SHEET_SCHEMA as unknown as Record<string, unknown>,
        effort: "high",
        guardImages: true,
      });
      raw = r.data;
      usage = r.usage;
      ms = r.ms;
    }
  } catch (e) {
    const msg = e instanceof ClaudeStop ? e.message : friendlyClaudeError(e);
    await log(a, t, { sheet_id: sheet.id, sheet_name: label, kind: corr ? "correct" : "read", model, ok: false, error: e instanceof Error ? e.message : String(e), rules: rules.used.length });
    if (e instanceof ClaudeStop && e.kind === "oversized") return { ok: false, error: msg, resize: e.fit };
    return { ok: false, error: msg };
  }
  const read = cleanRead(raw, w, h);
  await log(a, t, { sheet_id: sheet.id, sheet_name: label, kind: corr ? "correct" : "read", model, ok: true, usage, ms, rules: rules.used.length, result: read });
  return { ok: true, read, w, h, model, cost_cents: a.staff && usage ? costCents(model, usage) : 0, rules: rules.used };
}

/** Saves a sheet's reading put together from its zoomed-in parts (checked again here), and keeps a correction. */
export async function saveSheetAi(
  takeoffId: string,
  sheetId: string,
  ai: SheetAi,
  correction?: { text: string; remember: "once" | "all" | "builder"; builder?: string | null } | null,
): Promise<ReadResult> {
  const l = await load(takeoffId);
  if ("error" in l) return { ok: false, error: l.error };
  const { a, t } = l;
  if (!UUID.test(sheetId)) return { ok: false, error: "Sheet not found." };
  const { data: sheet } = await a.supabase.from("takeoff_sheets").select("id, name, page").eq("id", sheetId).eq("takeoff_id", t.id).maybeSingle<{ id: string; name: string | null; page: number }>();
  if (!sheet) return { ok: false, error: "Sheet not found." };
  const w = Math.round(Number(ai?.w));
  const h = Math.round(Number(ai?.h));
  const pxPerPt = Number(ai?.px_per_pt);
  if (!(w > 0 && h > 0 && w < 40000 && h < 40000 && pxPerPt > 0)) return { ok: false, error: "That reading didn't come through." };
  const corr = correction?.text?.trim() ? { ...correction, text: correction.text.trim().slice(0, 2000) } : null;
  const clean: SheetAi = {
    v: 1,
    at: new Date().toISOString(),
    model: String(ai.model ?? "").slice(0, 60),
    w,
    h,
    px_per_pt: pxPerPt,
    read: cleanRead(ai.read, w, h),
    rules: Array.isArray(ai.rules) ? ai.rules.slice(0, 200) : [],
    cost_cents: a.staff ? Math.max(0, Number(ai.cost_cents) || 0) : 0,
    correction: corr?.text ?? null,
    tiles: Math.max(1, Math.min(16, Math.round(Number(ai.tiles) || 1))),
  };
  const { error } = await a.supabase.from("takeoff_sheets").update({ ai: clean, ai_at: clean.at }).eq("id", sheet.id);
  if (error) return { ok: false, error: `The reading didn't save: ${error.message}` };
  const name = (sheet.name || `Page ${sheet.page}`).slice(0, 60);
  const rule = corr ? await keepCorrection(a, t, sheet.id, name, corr) : null;
  return { ok: true, ai: clean, rule };
}

const sheetsOf = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim().slice(0, 40)).filter(Boolean).slice(0, 20) : []);
const s = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const keyOf = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 80);

function cleanReconcile(raw: unknown): Reconciled {
  const r = (raw ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 100) / 100 : null);
  const seen = new Set<string>();
  const disc: Discrepancy[] = [];
  for (const d of arr(r.discrepancies).slice(0, 40)) {
    const title = s(d.title, 140);
    if (!title) continue;
    let key = keyOf(title);
    while (seen.has(key)) key += "+";
    seen.add(key);
    disc.push({ key, title, detail: s(d.detail, 600), severity: (["high", "medium", "low"].includes(String(d.severity)) ? d.severity : "medium") as Discrepancy["severity"], sheets: sheetsOf(d.sheets) });
  }
  return {
    facts: arr(r.facts).slice(0, 40).map((f) => ({ topic: (FACT_TOPICS.includes(f.topic as never) ? f.topic : "other") as Reconciled["facts"][number]["topic"], value: s(f.value, 200), sheets: sheetsOf(f.sheets) })).filter((f) => f.value),
    heights: arr(r.heights).slice(0, 30).map((x) => ({ what: s(x.what, 80), height_ft: n(x.height_ft, 0.25, 60) ?? 0, sheets: sheetsOf(x.sheets) })).filter((x) => x.what && x.height_ft),
    pitches: arr(r.pitches).slice(0, 20).map((x) => ({ where: s(x.where, 80), rise: n(x.rise, 0.5, 30) ?? 0, sheets: sheetsOf(x.sheets) })).filter((x) => x.rise),
    components: arr(r.components).slice(0, 120).map((c) => ({
      kind: (COMPONENT_KINDS.includes(c.kind as never) ? c.kind : "window") as Reconciled["components"][number]["kind"],
      code: s(c.code, 30),
      width_ft: n(c.width_ft, 0.5, 40),
      height_ft: n(c.height_ft, 0.5, 30),
      qty: Math.max(1, Math.min(200, Math.round(Number(c.qty) || 1))),
      side: (SIDES.includes(c.side as never) ? c.side : "unknown") as Reconciled["components"][number]["side"],
      sheets: sheetsOf(c.sheets),
    })),
    discrepancies: disc,
    builder: s(r.builder, 80) || null,
    summary: s(r.summary, 800),
  };
}

/** Puts every sheet's reading together: merged windows, settled heights and pitches, and what disagrees. */
export async function reconcileAi(takeoffId: string): Promise<{ ok: true; ai: TakeoffAi } | { ok: false; error: string }> {
  const l = await load(takeoffId);
  if ("error" in l) return { ok: false, error: l.error };
  const { a, t } = l;
  const { data } = await a.supabase.from("takeoff_sheets").select("id, name, page, ft_per_pt, scale_label, ai").eq("takeoff_id", t.id).not("ai", "is", null).order("sort").order("page");
  const sheets = (data ?? []) as SheetRow[];
  if (!sheets.length) return { ok: false, error: "No sheets have been read yet." };
  const summaries = sheets.map((sh) => readSummary(sh.name || `Page ${sh.page}`, sh.ai!.read, sh.ft_per_pt ? sh.ai!.px_per_pt / Number(sh.ft_per_pt) : null));
  const rules = await rulesFor(a, t);
  const model = fake() ? "stand-in" : PLAN_MODEL();
  let raw: unknown;
  let usage: Anthropic.Messages.Usage | null = null;
  let ms = 0;
  try {
    if (fake()) raw = fakeReconcile(summaries.map((x) => x.sheet));
    else {
      const system: Anthropic.Messages.TextBlockParam[] = [{ type: "text", text: RECONCILE_SYSTEM }];
      const job = setupPrompt(readSetup(t.setup));
      if (job) system.push({ type: "text", text: job });
      if (rules.prompt) system.push({ type: "text", text: rules.prompt });
      const r = await streamForm<Record<string, unknown>>({
        model,
        maxTokens: 32000,
        system,
        content: [{ type: "text", text: `Plan set: ${t.name}${t.builder ? ` (builder: ${t.builder})` : ""}. Each sheet's reading:\n${JSON.stringify(summaries)}` }],
        schema: RECONCILE_SCHEMA as unknown as Record<string, unknown>,
        effort: "medium",
      });
      raw = r.data;
      usage = r.usage;
      ms = r.ms;
    }
  } catch (e) {
    await log(a, t, { kind: "reconcile", model, ok: false, error: e instanceof Error ? e.message : String(e), rules: rules.used.length });
    return { ok: false, error: e instanceof ClaudeStop ? e.message : friendlyClaudeError(e) };
  }
  const rec = cleanReconcile(raw);
  const prevChecked = new Set(t.ai_read?.checked ?? []);
  const ai: TakeoffAi = {
    at: new Date().toISOString(),
    model,
    reconcile: rec,
    checked: rec.discrepancies.map((d) => d.key).filter((k) => prevChecked.has(k)),
    cost_cents: a.staff && usage ? costCents(model, usage) : 0,
    rules: rules.used.length,
  };
  const patch: Record<string, unknown> = { ai_read: ai };
  if (rec.builder && !t.builder) patch.builder = rec.builder;
  const { error } = await a.supabase.from("takeoffs").update(patch).eq("id", t.id);
  await log(a, t, { kind: "reconcile", model, ok: !error, error: error?.message, usage, ms, rules: rules.used.length, result: rec });
  if (error) return { ok: false, error: error.message };
  return { ok: true, ai };
}

/** "Checked it" on an alert (or undo that). */
export async function checkAlert(takeoffId: string, key: string, checked: boolean): Promise<{ ok: boolean; checked?: string[] }> {
  const l = await load(takeoffId);
  if ("error" in l || !l.t.ai_read) return { ok: false };
  const cur = new Set(l.t.ai_read.checked ?? []);
  if (checked) cur.add(String(key).slice(0, 90));
  else cur.delete(String(key));
  const ai = { ...l.t.ai_read, checked: [...cur] };
  const { error } = await l.a.supabase.from("takeoffs").update({ ai_read: ai }).eq("id", l.t.id);
  return { ok: !error, checked: ai.checked };
}

/** The builder on this takeoff (rules can be remembered for one builder). */
export async function setTakeoffBuilder(takeoffId: string, builder: string): Promise<{ ok: boolean }> {
  const l = await load(takeoffId);
  if ("error" in l) return { ok: false };
  const { error } = await l.a.supabase.from("takeoffs").update({ builder: builder.trim().slice(0, 80) || null }).eq("id", l.t.id);
  revalidatePath(`/takeoff/${takeoffId}`);
  return { ok: !error };
}

// ------------------------------------------------------------------ painting the envelope on the elevations (0135)
export type PaintInput = { sheet_id: string; image: string; px_per_pt: number };
export type PaintResult = { ok: true; paint: SheetPaint } | { ok: false; error: string };

/**
 * Paints the takeoff's insulated surfaces on one sheet of exterior elevations (windows and doors cut out), for
 * the bid packet. Only the assemblies taken off on the plans are painted. Saved on the sheet (takeoff_sheets.paint).
 */
export async function paintElevationAi(takeoffId: string, input: PaintInput): Promise<PaintResult> {
  const l = await load(takeoffId);
  if ("error" in l) return { ok: false, error: l.error };
  const { a, t } = l;
  if (!UUID.test(input.sheet_id)) return { ok: false, error: "Sheet not found." };
  const { data: sheet } = await a.supabase.from("takeoff_sheets").select("id, name, page").eq("id", input.sheet_id).eq("takeoff_id", t.id).maybeSingle<{ id: string; name: string | null; page: number }>();
  if (!sheet) return { ok: false, error: "Sheet not found." };
  if (!claudeReady() && !fake()) return { ok: false, error: "The AI isn't set up in this app yet (ANTHROPIC_API_KEY)." };
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(input.image ?? "");
  if (!m || m[2].length > 4_200_000) return { ok: false, error: "The sheet's picture didn't come through (too big). Try again." };
  let w = 0;
  let h = 0;
  try {
    const meta = await sharp(Buffer.from(m[2], "base64")).metadata();
    w = meta.width ?? 0;
    h = meta.height ?? 0;
  } catch {
    // checked below
  }
  const pxPerPt = Number(input.px_per_pt);
  if (!w || !h || !(pxPerPt > 0)) return { ok: false, error: "The sheet's picture didn't come through. Try again." };

  // What's taken off on the plans (counted shapes): only that gets painted.
  const [{ data: items }, { data: marks }] = await Promise.all([
    a.supabase.from("takeoff_items").select("id, name, assembly, hidden").eq("takeoff_id", t.id),
    a.supabase.from("takeoff_marks").select("item_id, ref").eq("takeoff_id", t.id).range(0, 19999),
  ]);
  const counted = new Set(((marks ?? []) as { item_id: string; ref: boolean | null }[]).filter((x) => !x.ref).map((x) => x.item_id));
  const taken = new Set<AssemblyKey>();
  for (const it of (items ?? []) as { id: string; name: string; assembly: string | null; hidden: boolean }[]) {
    if (it.hidden || !counted.has(it.id)) continue;
    const k = assemblyFor(it);
    if (k) taken.add(k);
  }
  const want = AI_PAINT_KEYS.filter((k) => paintWanted(k, taken));
  if (!want.length) return { ok: false, error: "Take off the walls on the floor plans first: the elevations are painted to match the takeoff." };

  const name = (sheet.name || `Page ${sheet.page}`).slice(0, 60);
  const job = setupPrompt(readSetup(t.setup));
  const content: Anthropic.Messages.ContentBlockParam[] = [
    {
      type: "text",
      text: [
        `This image is exactly ${w} × ${h} pixels, origin top-left (x to the right, y down). Give every coordinate in pixels of this image.`,
        `Sheet: ${name}.`,
        `The takeoff list (paint only these): ${want.map((k) => `${k}${k === "attic_gable" ? " (gable ends above the ceiling line of the foamed attic)" : ` (${assemblyOf(paintColorKey(k))?.label ?? k})`}`).join(", ")}.`,
        job,
      ].filter(Boolean).join("\n"),
    },
    { type: "image", source: { type: "base64", media_type: m[1] === "png" ? "image/png" : "image/jpeg", data: m[2] } },
  ];

  const model = fake() ? "stand-in" : PLAN_MODEL();
  let raw: unknown;
  let usage: Anthropic.Messages.Usage | null = null;
  let ms = 0;
  try {
    if (fake()) raw = fakePaint(w, h);
    else {
      const r = await streamForm<Record<string, unknown>>({
        model,
        maxTokens: 32000,
        system: PAINT_SYSTEM,
        content,
        schema: PAINT_SCHEMA as unknown as Record<string, unknown>,
        effort: "medium",
        guardImages: !(Math.max(w, h) <= 1568 && w * h <= 1_150_000),
      });
      raw = r.data;
      usage = r.usage;
      ms = r.ms;
    }
  } catch (e) {
    const msg = e instanceof ClaudeStop ? e.message : friendlyClaudeError(e);
    await log(a, t, { sheet_id: sheet.id, sheet_name: name, kind: "paint", model, ok: false, error: e instanceof Error ? e.message : String(e) });
    return { ok: false, error: msg };
  }

  // Pixels of the picture to PDF points; shapes that don't fit the picture are dropped.
  const k = 1 / pxPerPt;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const inPic = (p: unknown): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]));
  const clampPt = (x: number, y: number): [number, number] => [r2(Math.min(w, Math.max(0, x)) * k), r2(Math.min(h, Math.max(0, y)) * k)];
  const faces: PaintFace[] = [];
  const openings: PaintOpening[] = [];
  const els = Array.isArray((raw as { elevations?: unknown })?.elevations) ? ((raw as { elevations: unknown[] }).elevations as Record<string, unknown>[]) : [];
  for (const el of els.slice(0, 12)) {
    for (const f of (Array.isArray(el.faces) ? el.faces : []).slice(0, 80) as Record<string, unknown>[]) {
      const key = String(f.assembly) as PaintKey;
      if (!want.includes(key)) continue;
      const pts = (Array.isArray(f.points) ? f.points : []).filter(inPic).slice(0, 200).map((p) => clampPt(Number(p[0]), Number(p[1])));
      if (pts.length >= 3) faces.push({ assembly: key, level: String(f.level ?? "").slice(0, 40), points: pts });
    }
    for (const o of (Array.isArray(el.openings) ? el.openings : []).slice(0, 200) as Record<string, unknown>[]) {
      const [x1, y1, x2, y2] = [o.x1, o.y1, o.x2, o.y2].map(Number);
      if (![x1, y1, x2, y2].every(Number.isFinite) || Math.abs(x2 - x1) < 2 || Math.abs(y2 - y1) < 2) continue;
      const kind = o.kind === "door" || o.kind === "garage_door" ? o.kind : "window";
      const [a1, b1] = clampPt(Math.min(x1, x2), Math.min(y1, y2));
      const [a2, b2] = clampPt(Math.max(x1, x2), Math.max(y1, y2));
      openings.push({ kind, points: [[a1, b1], [a2, b1], [a2, b2], [a1, b2]] });
    }
  }
  const cost = usage ? costCents(model, usage) : 0;
  const paint: SheetPaint = { v: 1, at: new Date().toISOString(), model, faces, openings, cost_cents: a.staff ? cost : 0 };
  const { error } = await a.supabase.from("takeoff_sheets").update({ paint }).eq("id", sheet.id);
  await log(a, t, { sheet_id: sheet.id, sheet_name: name, kind: "paint", model, ok: !error, error: error?.message, usage, ms, result: { faces: faces.length, openings: openings.length } });
  if (error) return { ok: false, error: /paint/.test(error.message) ? "Painting the elevations needs database update 0135 first." : `The painting didn't save: ${error.message}` };
  return { ok: true, paint };
}

/** The sandbox stand-in: one wall per level across the middle of the sheet, with a few windows and a door. */
function fakePaint(w: number, h: number) {
  const x0 = Math.round(w * 0.15);
  const x1 = Math.round(w * 0.75);
  const yTop = Math.round(h * 0.25);
  const yMid = Math.round(h * 0.38);
  const yBot = Math.round(h * 0.5);
  const win = (x: number, y: number) => ({ kind: "window", x1: x, y1: y, x2: x + Math.round(w * 0.03), y2: y + Math.round(h * 0.05) });
  return {
    elevations: [
      {
        side: "front",
        faces: [
          { assembly: "exterior_walls", level: "first floor", points: [[x0, yMid], [x1, yMid], [x1, yBot], [x0, yBot]] },
          { assembly: "exterior_walls", level: "second floor", points: [[x0, yTop], [x1, yTop], [x1, yMid - 6], [x0, yMid - 6]] },
          { assembly: "attic_gable", level: "attic", points: [[x0, yTop], [Math.round((x0 + x1) / 2), Math.round(h * 0.12)], [x1, yTop]] },
        ],
        openings: [win(x0 + 40, yMid + 20), win(x0 + 200, yMid + 20), win(x0 + 40, yTop + 20), { kind: "door", x1: Math.round((x0 + x1) / 2), y1: yMid + 12, x2: Math.round((x0 + x1) / 2) + 40, y2: yBot }],
      },
    ],
  };
}

// ------------------------------------------------------------------ the garage check
export type GarageInput = {
  roof_sheet_id: string;
  floor_sheet_id: string;
  /** The whole roof plan and the floor plan with the garage, as JPEG data URLs. */
  roof: string;
  floor: string;
  /** Pixels of the roof picture per PDF point. */
  px_per_pt: number;
};
export type GarageShape = { assembly: "attic_demising_walls" | "garage_roof_line" | "attic_gable_walls"; instance: string; points: [number, number][]; pitch: number | null; height_ft?: number | null; note: string };
export type GarageResult = { ok: true; found: boolean; where: string; outline: [number, number][]; shapes: GarageShape[]; notes: string[]; w: number; h: number; cost_cents: number } | { ok: false; error: string };

/**
 * The garage's part of the envelope, from the floor plan and the roof plan side by side: the demising wall when
 * the garage attic is left out, or the garage roof line and its gable and dormer walls when it's included.
 * Nothing is saved here: the browser adds the shapes to the roof plan's reading.
 */
export async function garageCheckAi(takeoffId: string, input: GarageInput): Promise<GarageResult> {
  const l = await load(takeoffId);
  if ("error" in l) return { ok: false, error: l.error };
  const { a, t } = l;
  const setup = readSetup(t.setup);
  const mode = setup?.attic === "roof_deck" && (setup.garage_attic === "separate" || setup.garage_attic === "included") ? setup.garage_attic : null;
  if (!mode) return { ok: false, error: "The job setup doesn't call for a garage check (sealed attic with a garage attic)." };
  if (!UUID.test(input.roof_sheet_id) || !UUID.test(input.floor_sheet_id)) return { ok: false, error: "Sheet not found." };
  const { data: rows } = await a.supabase.from("takeoff_sheets").select("id, name, page").eq("takeoff_id", t.id).in("id", [input.roof_sheet_id, input.floor_sheet_id]);
  if ((rows ?? []).length < 2) return { ok: false, error: "Sheet not found." };
  if (!claudeReady() && !fake()) return { ok: false, error: "The AI isn't set up in this app yet (ANTHROPIC_API_KEY)." };
  const r = dataUrl.exec(input.roof ?? "");
  const f = dataUrl.exec(input.floor ?? "");
  if (!r || !f || r[2].length + f[2].length > 3_900_000) return { ok: false, error: "The plan pictures didn't come through (too big)." };
  let w = 0;
  let h = 0;
  try {
    const meta = await sharp(Buffer.from(r[2], "base64")).metadata();
    w = meta.width ?? 0;
    h = meta.height ?? 0;
  } catch {
    // checked below
  }
  if (!w || !h) return { ok: false, error: "The roof plan picture didn't come through." };
  const roofName = (rows ?? []).find((x) => x.id === input.roof_sheet_id)?.name ?? "roof plan";
  const model = fake() ? "stand-in" : PLAN_MODEL();
  let raw: unknown;
  let usage: Anthropic.Messages.Usage | null = null;
  let ms = 0;
  try {
    if (fake()) {
      raw = {
        garage_found: true,
        where: "Stand-in: the right side of the building.",
        garage_roof: [[w * 0.55, h * 0.28], [w * 0.7, h * 0.28], [w * 0.7, h * 0.68], [w * 0.55, h * 0.68]],
        shapes:
          mode === "separate"
            ? [{ assembly: "attic_demising_walls", instance: "garage", points: [[w * 0.7, h * 0.3], [w * 0.7, h * 0.6]], pitch: 8, note: "Stand-in garage demising wall." }]
            : [
                { assembly: "garage_roof_line", instance: "garage", points: [[w * 0.7, h * 0.3], [w * 0.9, h * 0.3], [w * 0.9, h * 0.6], [w * 0.7, h * 0.6]], pitch: 8, note: "Stand-in garage roof." },
                { assembly: "attic_gable_walls", instance: "garage gable", points: [[w * 0.9, h * 0.3], [w * 0.9, h * 0.6]], pitch: 8, note: "Stand-in gable end." },
              ],
        notes: [],
      };
    } else {
      const job = setupPrompt(setup);
      const out = await streamForm<Record<string, unknown>>({
        model,
        maxTokens: 16000,
        system: [{ type: "text", text: garageSystem(mode) }, ...(job ? [{ type: "text" as const, text: job }] : [])],
        content: [
          { type: "text", text: `Picture 1: the floor plan with the garage. Picture 2: the roof plan (${roofName}), exactly ${w} × ${h} pixels.` },
          { type: "image", source: { type: "base64", media_type: f[1] === "png" ? "image/png" : "image/jpeg", data: f[2] } },
          { type: "image", source: { type: "base64", media_type: r[1] === "png" ? "image/png" : "image/jpeg", data: r[2] } },
        ],
        schema: GARAGE_SCHEMA as unknown as Record<string, unknown>,
        effort: "high",
        guardImages: true,
      });
      raw = out.data;
      usage = out.usage;
      ms = out.ms;
    }
  } catch (e) {
    await log(a, t, { sheet_id: input.roof_sheet_id, sheet_name: `${roofName} · garage check`, kind: "garage", model, ok: false, error: e instanceof Error ? e.message : String(e) });
    return { ok: false, error: e instanceof ClaudeStop ? e.message : friendlyClaudeError(e) };
  }
  const x = (raw ?? {}) as { garage_found?: unknown; where?: unknown; garage_roof?: unknown; shapes?: unknown; notes?: unknown };
  const outline = (Array.isArray(x.garage_roof) ? x.garage_roof : [])
    .map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [NaN, NaN]) as [number, number])
    .filter(([px, py]) => Number.isFinite(px) && Number.isFinite(py))
    .map(([px, py]) => [Math.max(0, Math.min(w, px)), Math.max(0, Math.min(h, py))] as [number, number])
    .slice(0, 60);
  const allowed = mode === "separate" ? ["attic_demising_walls"] : ["garage_roof_line", "attic_gable_walls"];
  const shapes: GarageShape[] = [];
  for (const s of Array.isArray(x.shapes) ? x.shapes.slice(0, 40) : []) {
    const o = (s ?? {}) as Record<string, unknown>;
    const asm = String(o.assembly ?? "");
    if (!allowed.includes(asm)) continue;
    const pts = (Array.isArray(o.points) ? o.points : [])
      .map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [NaN, NaN]) as [number, number])
      .filter(([px, py]) => Number.isFinite(px) && Number.isFinite(py))
      .map(([px, py]) => [Math.max(0, Math.min(w, px)), Math.max(0, Math.min(h, py))] as [number, number]);
    if (asm === "garage_roof_line" ? pts.length < 3 : pts.length < 2) continue;
    const pitch = Number(o.pitch);
    const hgt = Number(o.height_ft);
    shapes.push({ assembly: asm as GarageShape["assembly"], instance: String(o.instance ?? "garage").slice(0, 80), points: pts, pitch: asm !== "attic_demising_walls" && Number.isFinite(pitch) && pitch >= 0.5 && pitch <= 30 ? pitch : null, height_ft: asm === "attic_demising_walls" && Number.isFinite(hgt) && hgt > 0 && hgt <= 40 ? hgt : null, note: String(o.note ?? "").slice(0, 240) });
  }
  const found = x.garage_found === true && (shapes.length > 0 || outline.length >= 3);
  await log(a, t, { sheet_id: input.roof_sheet_id, sheet_name: `${roofName} · garage check`, kind: "garage", model, ok: true, usage, ms, result: raw });
  return {
    ok: true,
    found,
    where: String(x.where ?? "").slice(0, 300),
    outline: found && outline.length >= 3 ? outline : [],
    shapes: found ? shapes : [],
    notes: (Array.isArray(x.notes) ? x.notes : []).map((n) => String(n).slice(0, 300)).slice(0, 10),
    w,
    h,
    cost_cents: a.staff && usage ? costCents(model, usage) : 0,
  };
}
