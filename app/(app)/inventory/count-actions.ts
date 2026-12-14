"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSession } from "@/lib/session";
import { HUB_LOCKED_MSG, can, canReceive, hubAllows } from "@/lib/access";
import { kickSync } from "@/lib/inventory/sync";

// Spot checks, reconciliations (counts) and expected deliveries. The database checks who may do what.

const BRANCH = /^[a-z]{2,8}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function staff() {
  const s = await getSession();
  if (!s?.profile || (s.profile.role !== "admin" && !can(s.profile, "inventory"))) return null;
  return s;
}

async function receivers() {
  const s = await getSession();
  if (!s?.profile || !canReceive(s.profile)) return null;
  return s;
}

function done(path: string, kind: "msg" | "err", text: string): never {
  revalidatePath("/");
  revalidatePath("/inventory");
  revalidatePath(path.split("?")[0]);
  redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(text)}`);
}

/** One counted number (or null to clear it). Saved straight away; a spot check is sent in when it's complete. */
export async function saveCountLine(lineId: number, qty: number | null, note?: string): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  const s = await staff();
  if (!s) return { ok: false, error: "You don't have access to inventory." };
  if (qty !== null && (!Number.isFinite(qty) || qty < 0 || qty > 1_000_000)) return { ok: false, error: "Type a number (0 or more)." };
  const { data, error } = await s.supabase.rpc("count_line_save", { p_line: lineId, p_qty: qty, p_note: note ?? null });
  if (error) return { ok: false, error: error.message };
  const r = (data ?? {}) as { status?: string; branch?: string };
  const status = String(r.status ?? "open");
  // Matched what the app had: approved automatically, so its LAST COUNTED goes onto the sheet now.
  if (status === "approved" && r.branch) kickSync(r.branch, "count matched");
  if (status !== "open") revalidatePath("/");
  return { ok: true, status };
}

/**
 * 0150: the guided count. Round 1 is the first count; a count that doesn't match A.I. asks for a recount (round 2),
 * and if that matches neither, one last count (round 3). A.I.'s number is never sent back (the count stays blind).
 */
export async function walkSave(lineId: number, qty: number, round: 1 | 2 | 3): Promise<{ ok: true; next: "done" | "recount" | "third"; state: string } | { ok: false; error: string }> {
  const s = await staff();
  if (!s) return { ok: false, error: "You don't have access to inventory." };
  if (!Number.isFinite(qty) || qty < 0 || qty > 1_000_000) return { ok: false, error: "Type how many are there (0 or more)." };
  const { data, error } = await s.supabase.rpc("count_walk_save", { p_line: lineId, p_qty: qty, p_round: round });
  if (error) return { ok: false, error: /count_walk_save|function|schema cache/i.test(error.message) ? "The guided count needs the 0150 database update. Ask Jeremiah to run it." : error.message };
  const r = (data ?? {}) as { next?: string; state?: string };
  return { ok: true, next: r.next === "recount" || r.next === "third" ? r.next : "done", state: String(r.state ?? "") };
}

/** 0150: take a line back to "not counted" (counted the wrong item). */
export async function walkClear(lineId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await staff();
  if (!s) return { ok: false, error: "You don't have access to inventory." };
  const { error } = await s.supabase.rpc("count_walk_clear", { p_line: lineId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** Admin: fix one counted number on a count that's waiting for approval (the "Edit count" button). */
export async function fixCount(form: FormData) {
  const s = await getSession();
  if (!s?.profile || s.profile.role !== "admin") return;
  const id = Number(form.get("id"));
  const line = Number(form.get("line"));
  const raw = String(form.get("qty") ?? "").trim();
  const note = String(form.get("note") ?? "").trim().slice(0, 300);
  const back = `/inventory/counts/${id}`;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) done(back, "err", "Type the right count: a number, 0 or more.");
  const { data, error } = await s.supabase.rpc("count_line_fix", { p_line: line, p_qty: Number(raw), p_note: note || null });
  if (error) done(back, "err", error.message);
  const r = (data ?? {}) as { status?: string; branch?: string; changed?: boolean };
  if (r.status === "approved" && r.branch) kickSync(r.branch, "count fixed");
  done(
    back,
    "msg",
    !r.changed
      ? `It already says ${Number(raw)}, so nothing changed.`
      : r.status === "approved"
        ? `Count fixed to ${Number(raw)}. It now matches the app, so it was approved automatically.`
        : `Count fixed to ${Number(raw)}. It still doesn't match the app: approve it below when it looks right.`,
  );
}

/** Start (or carry on with) the quarterly inventory reconciliation for a location. */
export async function startReconcile(form: FormData) {
  const s = await staff();
  if (!s) return;
  const branch = String(form.get("branch") ?? "");
  if (!BRANCH.test(branch)) return;
  if (!hubAllows(s.profile, branch)) done(`/inventory/counts`, "err", HUB_LOCKED_MSG);
  const { data, error } = await s.supabase.rpc("count_start_reconcile", { p_branch: branch });
  if (error) done(`/inventory/counts?b=${branch}`, "err", error.message);
  // 0150: straight into the guided count (item by item, with recounts).
  redirect(`/inventory/counts/${data}/walk`);
}

/** 0165: "Take it back": a full count waiting for approval goes back to counting, every number kept (no starting over). */
export async function takeBackCount(form: FormData) {
  const s = await staff();
  if (!s) return;
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  const { data: c } = await s.supabase.from("inventory_counts").select("branch_id").eq("id", id).maybeSingle<{ branch_id: string }>();
  if (!c) done(`/inventory/counts`, "err", "Count not found.");
  if (!hubAllows(s.profile, c.branch_id)) done(`/inventory/counts/${id}`, "err", HUB_LOCKED_MSG);
  const { error } = await s.supabase.rpc("count_reopen", { p_count: id });
  if (error) done(`/inventory/counts/${id}`, "err", /count_reopen|function|schema cache/i.test(error.message) ? "Taking a count back needs database update 0165. Ask Jeremiah to run it." : error.message);
  done(`/inventory/counts/${id}`, "msg", "Taken back. Every number is still here: fix what's wrong, then tap Send for approval again.");
}

/** Send a reconciliation in for an admin to approve. */
export async function submitCount(form: FormData) {
  const s = await staff();
  if (!s) return;
  const id = Number(form.get("id"));
  // 0150: an item waiting on its recount has to be recounted first.
  const { data: pending, error: pe } = await s.supabase.from("inventory_count_lines").select("sku, lot_no").eq("count_id", id).in("verify_state", ["recount", "third"]).limit(20);
  if (!pe && pending?.length) {
    done(`/inventory/counts/${id}/walk`, "err", `${pending.length} ${pending.length === 1 ? "item still needs its" : "items still need their"} recount first: ${pending.map((p) => p.sku + (p.lot_no ? ` (lot ${p.lot_no})` : "")).join(", ")}.`);
  }
  const { data, error } = await s.supabase.rpc("count_submit", { p_count: id });
  if (error) done(`/inventory/counts/${id}`, "err", error.message);
  const matched = data === "matched" || data === "approved";
  if (data === "approved") {
    const { data: c } = await s.supabase.from("inventory_counts").select("branch_id").eq("id", id).maybeSingle<{ branch_id: string }>();
    if (c) kickSync(c.branch_id, "count matched");
  }
  const archived = data === "approved" ? await archivedBy(s.supabase, id) : "";
  done(
    `/inventory/counts/${id}`,
    "msg",
    matched ? `Sent in. Everything matched what the app had, so it was approved automatically.${archived}` : "Sent in. An admin will check the differences and approve them.",
  );
}

/** 0159: the waiting spot checks a full count's approval archived (one time per location), for the message. */
async function archivedBy(db: SupabaseClient, countId: number) {
  const { count } = await db.from("inventory_counts").select("id", { count: "exact", head: true }).eq("archived_by_count", countId);
  const n = Number(count ?? 0);
  return n ? ` ${n} spot ${n === 1 ? "check that was" : "checks that were"} still waiting ${n === 1 ? "was" : "were"} archived: the full count replaced ${n === 1 ? "it" : "them"}.` : "";
}

/** Admin: approve (differences go into stock and onto the spreadsheet) or reject. */
/** Approve a count (the "Approve" button). */
export async function approveCount(form: FormData) {
  return review(form, true);
}

/** Don't approve it: stock stays as it is ("Don't approve"). */
export async function rejectCount(form: FormData) {
  return review(form, false);
}

async function review(form: FormData, approve: boolean) {
  const s = await getSession();
  if (!s?.profile || s.profile.role !== "admin") return;
  const id = Number(form.get("id"));
  const note = String(form.get("note") ?? "").trim().slice(0, 500);
  const { data: count } = await s.supabase.from("inventory_counts").select("branch_id, kind").eq("id", id).maybeSingle<{ branch_id: string; kind: string }>();
  const { data, error } = await s.supabase.rpc("count_review", { p_count: id, p_approve: approve, p_note: note || null });
  if (error) done(`/inventory/counts/${id}`, "err", error.message);
  if (approve && count) kickSync(count.branch_id, "count approved");
  const archived = approve && count?.kind === "reconcile" ? await archivedBy(s.supabase, id) : "";
  done(
    `/inventory/counts/${id}`,
    "msg",
    approve ? `Approved. ${Number(data)} ${Number(data) === 1 ? "difference is" : "differences are"} now in stock.${archived}` : "Not approved. Stock wasn't changed.",
  );
}

// ------------------------------------------------------------------ expected deliveries
export type IncomingInput = {
  id: number | null;
  branch: string;
  vendor: string;
  expected: string;
  ref: string;
  note: string;
  lines: { product_id: string; qty: number }[];
};

export async function saveIncoming(input: IncomingInput): Promise<{ ok: false; error: string } | never> {
  const s = await receivers();
  if (!s) return { ok: false, error: "You don't have access to receiving." };
  if (!BRANCH.test(input.branch)) return { ok: false, error: "Pick the location." };
  if (!hubAllows(s.profile, input.branch)) return { ok: false, error: HUB_LOCKED_MSG };
  if (!DAY.test(input.expected)) return { ok: false, error: "Pick the day it's expected." };
  const { data, error } = await s.supabase.rpc("inbound_save", {
    p_id: input.id,
    p_branch: input.branch,
    p_vendor: input.vendor,
    p_expected: input.expected,
    p_ref: input.ref,
    p_note: input.note,
    p_lines: input.lines.filter((l) => l.product_id && l.qty > 0),
  });
  if (error) return { ok: false, error: error.message };
  done(`/inventory/incoming/${data}`, "msg", input.id ? "Saved." : "Added. It's on the warehouse calendar.");
}

export type ReceiveLine = { id: number; received_qty: number; lot_no?: string; mfg?: string; exp?: string };

export async function receiveIncoming(id: number, lines: ReceiveLine[]): Promise<{ ok: false; error: string } | never> {
  const s = await receivers();
  if (!s) return { ok: false, error: "You don't have access to receiving." };
  const { data: d } = await s.supabase.from("inbound_deliveries").select("branch_id").eq("id", id).maybeSingle<{ branch_id: string }>();
  const { error } = await s.supabase.rpc("inbound_receive", { p_id: id, p_lines: lines });
  if (error) return { ok: false, error: error.message };
  if (d) kickSync(d.branch_id, "delivery received");
  done(`/inventory/incoming/${id}`, "msg", "Received. Stock is updated.");
}

export async function cancelIncoming(form: FormData) {
  const s = await receivers();
  if (!s) return;
  const id = Number(form.get("id"));
  const { data: d } = await s.supabase.from("inbound_deliveries").select("branch_id, status").eq("id", id).maybeSingle<{ branch_id: string; status: string }>();
  const { error } = await s.supabase.rpc("inbound_cancel", { p_id: id });
  if (error) done(`/inventory/incoming/${id}`, "err", error.message);
  // Back to that location's Receiving list (not the first location).
  done(d ? `/inventory/incoming?b=${d.branch_id}` : `/inventory/incoming`, "msg", d?.status === "expected" ? "Delivery cancelled." : "Report cancelled. Nothing changed in stock.");
}
