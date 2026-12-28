import "server-only";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { msConnection, msReady } from "@/lib/microsoft";
import { todayCentral } from "@/lib/sale";
import { resolveFile, Workbook } from "@/lib/inventory/workbook";
import { holdText, holdsAt, stripHoldTag, withHoldTag } from "@/lib/inventory/holds";
import { GROUPS, LOTS_TAB, countSheetTotal, groupOf, groupTotalCells, lotFormulas, lotRange, newLotsTab, parseLotsSheet, type DbLot, type Group, type LotCol, type LotsSheet, type PendingRef } from "@/lib/inventory/lots";

const GROUP_ORDER = (g: Group) => GROUPS.indexOf(g);
import { at as at_ } from "@/lib/inventory/sheet";
import { RECEIVED_TAB, syncReceivedLots } from "@/lib/inventory/received-lots";
import {
  STATUS,
  STOCK_MARK,
  colLetter,
  fingerprint,
  formulaAt,
  norm,
  parseCountSheet,
  parsePendingSheet,
  runs,
  sheetDate,
  slug,
  statusKind,
  stockMark,
  titleCase,
  unitFromUom,
  lotInNotes,
  lotTag,
  withLotTag,
  type PendingCol,
  type PendingRow,
  type PendingSheet,
  type SheetItem,
  type StatusKind,
  at,
  cellNum,
  cellText,
  formulaText,
  shiftFormula,
  type CountSheet,
  type Grid,
} from "@/lib/inventory/sheet";

// Two-way sync between a branch's inventory workbook and the app.
//
// TOTAL IN STOCK (per item), compared with the value both sides last agreed on:
//   changed only on the sheet  -> the app takes the sheet's number
//   changed only in the app    -> the app writes its number to the sheet
//   changed on both            -> a new count on the sheet (Last Counted changed) wins outright;
//                                 otherwise both changes are kept (sheet number + the app's change)
// PENDING ORDERS:
//   app orders are added as "Pending Pickup" lines the moment they're placed, set to "Cancelled"
//   or "Picked Up / Completed" when that happens in the app; picked up = taken out of TOTAL IN STOCK
//   once (the Notes say "[Stock taken ...]"). Lines marked Picked Up / Completed on the sheet are
//   taken out of stock the same way.
// New SKUs on the COUNT SHEET become products in the app (the app keeps control of names and prices).
// FOAM LOTS (spray foam by brand and lot): the sheet owns each lot's Starting Qty / Shipped In / Adj / dates,
//   the app adds pickups to Shipped Out. A product with lots gets its TOTAL IN STOCK from its lots (a formula
//   on the COUNT SHEET); app order lines name their lot in the PENDING ORDERS Notes ("[Lot PA86002836]").
//   The app adds the tab the first time, from the lots it has.

export type SyncSummary = {
  at: string;
  ms: number;
  items: number;
  new_products: string[];
  from_sheet: number;
  to_sheet: number;
  conflicts: number;
  lines_added: number;
  /** Old closed PENDING ORDERS lines cleared to make room (the table was full). */
  lines_cleared?: number;
  lines_updated: number;
  sheet_closed: number;
  sheet_reserved: number;
  full: boolean;
  duplicates: string[];
  lots?: number;
  lot_issues?: string[];
  /** 0160: something the sync couldn't do this time (everything else still synced), for Admin > Inventory. */
  warnings?: string[];
};

export type SyncResult = { branch: string; ok: boolean; skipped?: string; error?: string; summary?: SyncSummary };

type Cfg = {
  branch_id: string;
  share_url: string;
  file_name: string | null;
  drive_id: string | null;
  item_id: string | null;
  enabled: boolean;
  connected_at: string | null;
  last_sync_at: string | null;
  last_error: string | null;
  row_seen: Record<string, string> | null;
  sync_wanted_at: string | null;
  /** 0120: the spreadsheet was retired; the app is the only record and never touches the file again. */
  retired_at?: string | null;
};

type Inv = {
  branch_id: string;
  product_id: string;
  sku: string;
  on_hand: number | null;
  synced_on_hand: number | null;
  sheet_pending: number;
  reorder_point: number | null;
  /** Set in the app (0064): the app is in charge of the reorder point and writes it to the sheet. */
  rop_app?: boolean;
  max_qty: number | null;
  unit_weight: number | null;
  sell_price: number | null;
  last_counted: string | null;
  counted_by: string | null;
  count_dirty: boolean;
  on_sheet: boolean;
  sheet_row: number | null;
  /** The sheet's Preferred Vendor and Lead Time (update 0101; absent before it). */
  vendor?: string | null;
  lead_days?: number | null;
  /** Set in the app (0116): Max, and Vendor + Lead Time, are written to the sheet instead of read from it. */
  max_app?: boolean;
  supply_app?: boolean;
  /** Added to this location in the app (0116): the sync adds its COUNT SHEET row. */
  add_to_sheet?: boolean;
};

type Ord = {
  id: string;
  order_no: number;
  status: string;
  stage: string | null;
  ambit_po: string | null;
  company_name: string;
  po_number: string | null;
  created_at: string;
  delivery_method: string;
  needed_by: string | null;
};

type Line = {
  id: number;
  order_item_id: number;
  order_id: string;
  product_id: string;
  sku: string;
  qty: number;
  state: "reserved" | "done" | "cancelled";
  done_by: string | null;
  stock_taken: boolean;
  sheet_row: number | null;
  sheet_status: string | null;
  needs_write: boolean;
  lot_id: number | null;
  lot_no: string | null;
  prev_sku: string | null;
  item: { unit_price: number | null; customer_priced: boolean } | null;
  ord: Ord | null;
};

type Log = { branch_id: string; kind: string; sku?: string | null; message: string; qty_before?: number | null; qty_after?: number | null; by_name: string };

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
const same = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.005);
const show = (n: number | null) => (n === null ? "blank" : String(Math.round(n * 100) / 100));
const r2 = (n: number) => Math.round(n * 100) / 100;
const orderLabel = (n: number) => `ORD-${n}`;

/** Runs the sync for one branch. Quick no-op when nothing is set up or another sync is running. */
export async function syncBranch(branch: string, opts: { force?: boolean; why?: string } = {}): Promise<SyncResult> {
  if (!serviceReady()) return { branch, ok: false, skipped: "SUPABASE_SECRET_KEY isn't set" };
  if (!msReady()) return { branch, ok: false, skipped: "Microsoft isn't set up" };
  const db = serviceClient();
  const { data: cfg } = await db.from("inventory_sheets").select("*").eq("branch_id", branch).maybeSingle<Cfg>();
  if (!cfg || !cfg.enabled) return { branch, ok: false, skipped: "no spreadsheet for this branch" };
  if (cfg.retired_at) return { branch, ok: true, skipped: "the spreadsheet is retired" };
  if (!(await msConnection())) return { branch, ok: false, skipped: "Microsoft isn't connected yet" };
  const wanted = cfg.sync_wanted_at && (!cfg.last_sync_at || cfg.sync_wanted_at > cfg.last_sync_at);
  if (!opts.force && !wanted && cfg.last_sync_at && Date.now() - Date.parse(cfg.last_sync_at) < 45_000) {
    return { branch, ok: true, skipped: "synced moments ago" };
  }
  const { data: locked } = await db.rpc("inventory_try_lock", { p_branch: branch, p_secs: 170 });
  if (!locked) return { branch, ok: true, skipped: "another sync is running" };

  let result: SyncResult = { branch, ok: false };
  try {
    for (let round = 0; round < 3; round++) {
      const started = new Date().toISOString();
      await db.from("inventory_sheets").update({ last_sync_at: started }).eq("branch_id", branch);
      const { data: fresh } = await db.from("inventory_sheets").select("*").eq("branch_id", branch).single<Cfg>();
      if (fresh?.retired_at) break;
      const t0 = Date.now();
      try {
        const one = await runOnce(db, fresh!);
        one.ms = Date.now() - t0;
        const summary = result.summary ? mergeSummary(result.summary, one) : one;
        await db
          .from("inventory_sheets")
          // A warning (rows it couldn't add, say) stays on Admin > Inventory until it's sorted out.
          .update({ last_ok_at: new Date().toISOString(), last_error: summary.warnings?.length ? summary.warnings.join(" ").slice(0, 500) : null, last_summary: summary })
          .eq("branch_id", branch);
        result = { branch, ok: true, summary };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await db.from("inventory_sheets").update({ last_error: msg.slice(0, 500) }).eq("branch_id", branch);
        if (msg !== fresh?.last_error) {
          await db.from("inventory_log").insert({ branch_id: branch, kind: "error", message: `Sync didn't finish: ${msg}`.slice(0, 600), by_name: "AMBIT A.I." });
        }
        return { branch, ok: false, error: msg };
      }
      // Something changed in the app while this ran? Go again so the sheet gets it now.
      const { data: later } = await db.from("inventory_sheets").select("sync_wanted_at").eq("branch_id", branch).single<{ sync_wanted_at: string | null }>();
      if (!later?.sync_wanted_at || later.sync_wanted_at <= started) break;
    }
  } finally {
    await db.rpc("inventory_unlock", { p_branch: branch });
  }
  return result;
}

/** Two runs back to back (something changed in the app during the first) count as one sync. */
function mergeSummary(a: SyncSummary, b: SyncSummary): SyncSummary {
  return {
    ...b,
    ms: a.ms + b.ms,
    new_products: [...a.new_products, ...b.new_products],
    from_sheet: a.from_sheet + b.from_sheet,
    to_sheet: a.to_sheet + b.to_sheet,
    conflicts: a.conflicts + b.conflicts,
    lines_added: a.lines_added + b.lines_added,
    lines_cleared: (a.lines_cleared ?? 0) + (b.lines_cleared ?? 0),
    lines_updated: a.lines_updated + b.lines_updated,
    sheet_closed: a.sheet_closed + b.sheet_closed,
    full: a.full || b.full,
    lot_issues: [...new Set([...(a.lot_issues ?? []), ...(b.lot_issues ?? [])])],
    warnings: [...new Set([...(a.warnings ?? []), ...(b.warnings ?? [])])],
  };
}

/** Every branch with a spreadsheet (the 2-minute timer). */
export async function syncAll(opts: { force?: boolean } = {}): Promise<SyncResult[]> {
  if (!serviceReady()) return [];
  const { data } = await serviceClient().from("inventory_sheets").select("*").eq("enabled", true);
  const out: SyncResult[] = [];
  for (const r of (data ?? []) as { branch_id: string; retired_at?: string | null }[]) if (!r.retired_at) out.push(await syncBranch(r.branch_id, opts));
  return out;
}

/** After the page answers: push a change from the app to the sheet right away (the timer catches anything missed). */
export function kickSync(branch: string | null | undefined, why: string) {
  if (!branch || !serviceReady() || !msReady()) return;
  try {
    after(async () => {
      try {
        await syncBranch(branch, { why });
      } catch {
        // recorded on the next run
      }
    });
  } catch {
    // not inside a request
  }
}

/** Every branch, after the page answers (used right after connecting Microsoft). */
export function kickAll() {
  if (!serviceReady() || !msReady()) return;
  try {
    after(async () => {
      try {
        await syncAll({ force: true });
      } catch {
        // recorded on the next run
      }
    });
  } catch {
    // not inside a request
  }
}

/** An order changed in the app: get its branch's sheet up to date now. */
export async function kickForOrder(supabase: SupabaseClient, orderId: string, why: string) {
  if (!serviceReady() || !msReady()) return;
  const { data } = await supabase.from("orders").select("branch_id, delivery_method").eq("id", orderId).maybeSingle<{ branch_id: string | null; delivery_method: string }>();
  if (data?.branch_id && data.delivery_method !== "dropship") kickSync(data.branch_id, why);
}

// ======================================================================================

async function runOnce(db: SupabaseClient, cfg: Cfg): Promise<SyncSummary> {
  const branch = cfg.branch_id;
  const today = todayCentral();
  const logs: Log[] = [];
  const sum: SyncSummary = {
    at: new Date().toISOString(),
    ms: 0,
    items: 0,
    new_products: [],
    from_sheet: 0,
    to_sheet: 0,
    conflicts: 0,
    lines_added: 0,
    lines_updated: 0,
    sheet_closed: 0,
    sheet_reserved: 0,
    full: false,
    duplicates: [],
  };
  const log = (kind: string, message: string, sku?: string | null, before?: number | null, afterQty?: number | null, by = "Spreadsheet") =>
    logs.push({ branch_id: branch, kind, sku: sku ?? null, message: message.slice(0, 600), qty_before: before ?? null, qty_after: afterQty ?? null, by_name: by });

  // ---------------------------------------------------------------- the workbook
  const file = await resolveFile(cfg.share_url, cfg);
  if (file.driveId !== cfg.drive_id || file.itemId !== cfg.item_id || file.name !== cfg.file_name) {
    await db.from("inventory_sheets").update({ drive_id: file.driveId, item_id: file.itemId, file_name: file.name }).eq("branch_id", branch);
  }
  const wb = await Workbook.open(file);
  try {
    const names = await wb.sheetNames();
    const countTab = names.find((n) => norm(n) === "count sheet") ?? names.find((n) => norm(n).includes("count"));
    const pendTab = names.find((n) => norm(n) === "pending orders") ?? names.find((n) => norm(n).includes("pending"));
    if (!countTab) throw new Error(`"${file.name}" has no COUNT SHEET tab.`);
    if (!pendTab) throw new Error(`"${file.name}" has no PENDING ORDERS tab.`);
    let countGrid = await wb.used(countTab);
    let count = parseCountSheet(countGrid);
    const pend = parsePendingSheet(await wb.used(pendTab));
    sum.items = count.items.length;
    sum.duplicates = count.duplicates;
    if (count.items.length === 0) throw new Error("COUNT SHEET has no items on it (nothing under the SKU header).");

    // -------------------------------------------------------------- new items -> products
    const productId = await ensureProducts(db, count.items, sum, log);
    let itemByKey = new Map(count.items.map((i) => [i.key, i]));

    // -------------------------------------------------------------- FOAM LOTS (added the first time)
    const lots = await syncLotsIn(db, wb, names, cfg, count, countTab, pend, pendTab, productId, sum, log);

    // -------------------------------------------------------------- COUNT SHEET upkeep
    // Lot products the COUNT SHEET doesn't list (Winter resins) get a row under their Summer row.
    if (await addCountRows(db, wb, countTab, countGrid, count, lots, sum, log)) {
      countGrid = await wb.used(countTab);
      count = parseCountSheet(countGrid);
      itemByKey = new Map(count.items.map((i) => [i.key, i]));
      sum.items = count.items.length;
    }
    // Items added to this location in the app (0116): their rows go onto the COUNT SHEET first.
    if (await addAppItems(db, wb, countTab, countGrid, count, branch, productId, sum, log)) {
      countGrid = await wb.used(countTab);
      count = parseCountSheet(countGrid);
      itemByKey = new Map(count.items.map((i) => [i.key, i]));
      sum.items = count.items.length;
    }
    // PENDING PICKUP and NET AVAILABLE always calculate: a number typed over the formula is replaced.
    await restoreCountFormulas(wb, countTab, countGrid, count, sum, log);

    // -------------------------------------------------------------- stock rows for new items
    const inv = await loadInventory(db, branch);
    const fresh = count.items.filter((i) => productId.has(i.key) && !inv.has(productId.get(i.key)!));
    if (fresh.length) {
      const rows = fresh.map((i) => ({
        branch_id: branch,
        product_id: productId.get(i.key)!,
        sku: i.sku,
        on_hand: i.stock,
        synced_on_hand: i.stock,
        reorder_point: i.rop,
        max_qty: i.max,
        unit_weight: i.weight,
        sell_price: i.price,
        last_counted: i.counted,
        counted_by: i.countedBy || null,
        sheet_row: i.row,
        on_sheet: true,
      }));
      for (let k = 0; k < rows.length; k += 500) {
        const { error } = await db.from("inventory").upsert(rows.slice(k, k + 500), { onConflict: "branch_id,product_id", ignoreDuplicates: true });
        if (error) throw new Error(`Couldn't save stock rows: ${error.message}`);
      }
    }

    // -------------------------------------------------------------- PENDING ORDERS
    const stockedKeys = new Set([...count.items.map((i) => i.key), ...lots.skuKeys]);
    const { reserved: manualPending, lotReserved } = await reconcilePending(db, wb, pendTab, pend, cfg, itemByKey, productId, stockedKeys, lots, today, sum, log);
    await syncLotsOut(db, wb, branch, lots, lotReserved, sum);

    // -------------------------------------------------------------- TOTAL IN STOCK and the rest of each row
    const now = await loadInventory(db, branch);
    const packPer = await loadPacks(db);
    const stockCol = count.cols.stock!;
    const seenProducts = new Set<string>();
    for (const item of count.items) {
      const pid = productId.get(item.key);
      if (!pid) continue;
      seenProducts.add(pid);
      const row = now.get(pid);
      if (!row) continue;
      const isLot = lots.products.has(pid);
      const K = item.stock;
      const A = num(row.on_hand);
      const B = num(row.synced_on_hand);
      const patch: Record<string, unknown> = {};
      const sheetChanged = !same(K, B);
      const appChanged = !same(A, B);
      let writeK: number | null | undefined;
      let writeCount = false;

      if (isLot) {
        // Counted by lot: TOTAL IN STOCK is a formula that adds up the lots on FOAM LOTS.
        if (lots.tab && lots.sheet && count.cols.sku && !formulaAt(countGrid, item.row, stockCol)) {
          const f = countSheetTotal(lots.tab, lots.sheet, `$${colLetter(count.cols.sku)}${item.row}`);
          if (f) {
            await wb.write(countTab, item.row, stockCol, [[f]]);
            sum.to_sheet++;
            // Just started counting by lot (0077: AMBI-JACK, Alpha …): its old lot list in Notes moves to FOAM LOTS.
            const noteNow = count.cols.notes ? String(at_(countGrid, item.row, count.cols.notes) ?? "") : "";
            if (count.cols.notes && !/counted by lot/i.test(noteNow)) {
              await wb.write(countTab, item.row, count.cols.notes, [[`Counted by lot: see the ${lots.tab} tab.`]]);
            }
            log(
              "sheet",
              K !== null && !lots.created
                ? `${show(K)} was typed into TOTAL IN STOCK for ${item.sku}, but it's counted by lot: the lot total is back. Change the lots on the ${lots.tab} tab instead (Adj for a count difference).`
                : `TOTAL IN STOCK for ${item.sku} now adds up its lots on the ${lots.tab} tab.`,
              item.sku,
              null,
              null,
              "AMBIT A.I.",
            );
          }
        }
      } else if (row.count_dirty) {
        // A count made in the app. A newer count typed on the sheet still beats it.
        if (sheetChanged && item.counted && (!row.last_counted || item.counted > row.last_counted)) {
          patch.on_hand = K;
          patch.synced_on_hand = K;
          patch.count_dirty = false;
          sum.conflicts++;
          log("conflict", `Counted on the sheet (${item.counted}) after the app's count: the sheet's ${show(K)} is kept.`, item.sku, A, K);
        } else {
          writeK = A;
          writeCount = true;
          patch.synced_on_hand = A;
          patch.count_dirty = false;
        }
      } else if (sheetChanged && !appChanged) {
        patch.on_hand = K;
        patch.synced_on_hand = K;
        sum.from_sheet++;
        log("sheet", `TOTAL IN STOCK changed on the sheet: ${show(B)} → ${show(K)}.`, item.sku, A, K);
      } else if (!sheetChanged && appChanged) {
        writeK = A;
        patch.synced_on_hand = A;
      } else if (sheetChanged && appChanged) {
        sum.conflicts++;
        if (item.counted && item.counted !== row.last_counted) {
          patch.on_hand = K;
          patch.synced_on_hand = K;
          log("conflict", `Counted on the sheet while stock also changed in the app: the count (${show(K)}) wins.`, item.sku, A, K);
        } else {
          // Keep both: the sheet's change is added to the app's number in one step, and the total goes to the sheet.
          const merged = r2((K ?? 0) + ((A ?? 0) - (B ?? 0)));
          writeK = merged;
          await db.rpc("inventory_bump", {
            p_branch: branch,
            p_product: pid,
            p_delta: r2((K ?? 0) - (B ?? 0)),
            p_kind: "conflict",
            p_message: `Changed on the sheet (${show(B)} → ${show(K)}) and in the app (${show(B)} → ${show(A)}) at once: both kept, ${show(merged)}.`,
          });
          patch.synced_on_hand = merged;
        }
      }

      if (writeK !== undefined) {
        await wb.write(countTab, item.row, stockCol, [[writeK ?? ""]]);
        sum.to_sheet++;
        if (writeCount && count.cols.counted && count.cols.by && count.cols.by === count.cols.counted + 1 && row.last_counted) {
          await wb.write(countTab, item.row, count.cols.counted, [[sheetDate(row.last_counted), row.counted_by ?? ""]]);
        } else if (writeCount && row.last_counted) {
          if (count.cols.counted) await wb.write(countTab, item.row, count.cols.counted, [[sheetDate(row.last_counted)]]);
          if (count.cols.by) await wb.write(countTab, item.row, count.cols.by, [[row.counted_by ?? ""]]);
        }
      }

      // Everything else on the row comes from the sheet.
      if (!writeCount && !row.count_dirty) {
        if ((item.counted ?? null) !== (row.last_counted ?? null)) patch.last_counted = item.counted;
        if ((item.countedBy || null) !== (row.counted_by || null)) patch.counted_by = item.countedBy || null;
      }
      if (row.rop_app) {
        // Set in the app (0064): the sheet's Reorder Point column shows the app's number.
        if (count.cols.rop && !same(item.rop, num(row.reorder_point))) {
          await wb.write(countTab, item.row, count.cols.rop, [[row.reorder_point ?? ""]]);
          sum.to_sheet++;
        }
      } else if (!same(item.rop, num(row.reorder_point))) patch.reorder_point = item.rop;
      if (row.max_app) {
        // Set in the app (0116): the sheet's Max column shows the app's number.
        if (count.cols.max && !same(item.max, num(row.max_qty))) {
          await wb.write(countTab, item.row, count.cols.max, [[row.max_qty ?? ""]]);
          sum.to_sheet++;
        }
      } else if (!same(item.max, num(row.max_qty))) patch.max_qty = item.max;
      // Sold one at a time that also comes in packs (0174, VB22X48): the sheet counts single pieces but keeps its
      // Sell Price and Weight per pack (a $39.60, 9 lb bundle of 50), so the app stores them per piece.
      const per = packPer.get(pid) ?? 1;
      const sheetWeight = item.weight === null || per === 1 ? item.weight : Math.round((item.weight / per) * 1000) / 1000;
      const sheetPrice = item.price === null || per === 1 ? item.price : Math.round((item.price / per) * 10000) / 10000;
      if (!same(sheetWeight, num(row.unit_weight))) patch.unit_weight = sheetWeight;
      if (!same(sheetPrice, num(row.sell_price))) patch.sell_price = sheetPrice;
      if (row.sheet_row !== item.row) patch.sheet_row = item.row;
      if (!row.on_sheet) patch.on_sheet = true;
      if (row.sku !== item.sku) patch.sku = item.sku;
      // Preferred Vendor and Lead Time, only once the database has the columns (update 0101).
      if (row.supply_app) {
        // Set in the app (0116): the sheet shows the app's vendor and lead time.
        if (count.cols.vendor && (item.vendor || null) !== (row.vendor || null)) {
          await wb.write(countTab, item.row, count.cols.vendor, [[row.vendor ?? ""]]);
          sum.to_sheet++;
        }
        if (count.cols.lead && !same(item.lead, num(row.lead_days ?? null))) {
          await wb.write(countTab, item.row, count.cols.lead, [[row.lead_days ?? ""]]);
          sum.to_sheet++;
        }
      } else {
        if ("vendor" in row && count.cols.vendor && (item.vendor || null) !== (row.vendor || null)) patch.vendor = item.vendor || null;
        if ("lead_days" in row && count.cols.lead && !same(item.lead, num(row.lead_days ?? null))) patch.lead_days = item.lead;
      }
      const pendingHere = r2(manualPending.get(item.key) ?? 0);
      if (!same(pendingHere, num(row.sheet_pending))) patch.sheet_pending = pendingHere;

      if (Object.keys(patch).length) {
        const stamp = new Date().toISOString();
        const match = <T extends { eq: (c: string, v: unknown) => T; is: (c: string, v: null) => T }>(q: T) => (A === null ? q.is("on_hand", null) : q.eq("on_hand", A));
        if ("on_hand" in patch) {
          // Taking the sheet's number: never over a change the app made a moment ago (the next run sorts it out).
          const { error } = await match(db.from("inventory").update({ ...patch, updated_at: stamp }).eq("branch_id", branch).eq("product_id", pid));
          if (error) throw new Error(`Couldn't save stock for ${item.sku}: ${error.message}`);
        } else {
          // The sheet now shows what was written, whatever happens next in the app.
          const { count_dirty, ...rest } = patch;
          if (Object.keys(rest).length) {
            const { error } = await db.from("inventory").update({ ...rest, updated_at: stamp }).eq("branch_id", branch).eq("product_id", pid);
            if (error) throw new Error(`Couldn't save stock for ${item.sku}: ${error.message}`);
          }
          // A newer count made in the app while this ran keeps its flag, so its date and name go to the sheet next time.
          if (count_dirty === false) await match(db.from("inventory").update({ count_dirty: false }).eq("branch_id", branch).eq("product_id", pid));
        }
      }
    }

    // Counted by lot but not on the COUNT SHEET (Winter resins, ISO brands): lines typed into PENDING ORDERS still hold stock.
    for (const r of now.values()) {
      if (seenProducts.has(r.product_id) || !lots.products.has(r.product_id)) continue;
      const pendingHere = r2(manualPending.get(r.sku.toUpperCase()) ?? 0);
      if (!same(pendingHere, num(r.sheet_pending))) {
        await db.from("inventory").update({ sheet_pending: pendingHere, updated_at: new Date().toISOString() }).eq("branch_id", branch).eq("product_id", r.product_id);
      }
    }

    // Taken off the sheet: no longer stocked here.
    const gone = [...now.values()].filter((r) => r.on_sheet && !seenProducts.has(r.product_id) && !lots.products.has(r.product_id));
    for (const r of gone) {
      await db.from("inventory").update({ on_sheet: false, updated_at: new Date().toISOString() }).eq("branch_id", branch).eq("product_id", r.product_id);
      log("sheet", `${r.sku} is no longer on the COUNT SHEET, so it no longer shows stock here.`, r.sku);
    }

    // -------------------------------------------------------------- RECEIVED LOTS (lots / batches of everything else)
    try {
      const added = await syncReceivedLots(db, wb, names, branch);
      if (added) {
        sum.to_sheet += added;
        log("sheet", `${added} received ${added === 1 ? "lot" : "lots"} added to the ${RECEIVED_TAB} tab.`, null, null, null, "AMBIT A.I.");
      }
    } catch (e) {
      log("error", `${RECEIVED_TAB}: ${e instanceof Error ? e.message : String(e)}`, null, null, null, "AMBIT A.I.");
    }

    if (logs.length) await db.from("inventory_log").insert(logs);
    if (!cfg.connected_at) await db.from("inventory_sheets").update({ connected_at: new Date().toISOString() }).eq("branch_id", branch);
    return sum;
  } catch (e) {
    if (logs.length) await db.from("inventory_log").insert(logs);
    throw e;
  } finally {
    await wb.close();
  }
}

/** Items sold one at a time that also come in packs (0174): product id -> pieces per pack. Empty before that update. */
async function loadPacks(db: SupabaseClient): Promise<Map<string, number>> {
  const { data, error } = await db.from("products").select("id, pack_qty").not("pack_qty", "is", null);
  if (error) return new Map();
  return new Map(((data ?? []) as { id: string; pack_qty: number }[]).filter((p) => Number(p.pack_qty) > 1).map((p) => [p.id, Number(p.pack_qty)]));
}

async function loadInventory(db: SupabaseClient, branch: string): Promise<Map<string, Inv>> {
  const { data, error } = await db.from("inventory").select("*").eq("branch_id", branch).range(0, 9999);
  if (error) throw new Error(`Couldn't read stock: ${error.message}`);
  return new Map(((data ?? []) as Inv[]).map((r) => [r.product_id, r]));
}

/** SKU on the sheet -> product id. Adds products for SKUs the app doesn't have yet. */
// ======================================================================================
// COUNT SHEET upkeep

/**
 * Items added to a location in the app (Stock > Add an item, 0116): each gets a row on the COUNT SHEET under the last
 * item of its product group (else at the bottom), with its SKU, description, group, unit, stock, reorder point, Max,
 * vendor and lead time. The formula columns are filled in right after. Gives back how many rows went in.
 */
async function addAppItems(
  db: SupabaseClient,
  wb: Workbook,
  tab: string,
  g: Grid,
  count: CountSheet,
  branch: string,
  productId: Map<string, string>,
  sum: SyncSummary,
  log: (kind: string, message: string, sku?: string | null, before?: number | null, after?: number | null, by?: string) => void,
): Promise<number> {
  const { data, error } = await db
    .from("inventory")
    .select("product_id, sku, on_hand, reorder_point, max_qty, vendor, lead_days, last_counted, counted_by, added_by_name, product:products(name, unit, category_id)")
    .eq("branch_id", branch)
    .eq("add_to_sheet", true);
  if (error || !data?.length) return 0; // before 0116 there's no add_to_sheet column
  type Add = { product_id: string; sku: string; on_hand: number | null; reorder_point: number | null; max_qty: number | null; vendor: string | null; lead_days: number | null;
    last_counted: string | null; counted_by: string | null; added_by_name: string | null; product: { name: string; unit: string; category_id: string | null } | null };
  const adds = data as unknown as Add[];
  const c = count.cols;
  // Typed onto the sheet meanwhile: nothing to add, the row is there.
  const onSheet = new Set(count.items.map((i) => productId.get(i.key)).filter(Boolean) as string[]);
  for (const a of adds.filter((x) => onSheet.has(x.product_id))) {
    await db.from("inventory").update({ add_to_sheet: false, updated_at: new Date().toISOString() }).eq("branch_id", branch).eq("product_id", a.product_id);
  }
  const todo = adds.filter((x) => !onSheet.has(x.product_id));
  if (!todo.length) return 0;
  // Each sheet item's product group, to put the new row with its kind.
  const ids = [...new Set(count.items.map((i) => productId.get(i.key)).filter(Boolean) as string[])];
  const catOf = new Map<string, string | null>();
  for (let k = 0; k < ids.length; k += 300) {
    const { data: ps } = await db.from("products").select("id, category_id").in("id", ids.slice(k, k + 300));
    for (const p of (ps ?? []) as { id: string; category_id: string | null }[]) catOf.set(p.id, p.category_id);
  }
  const lastItemRow = Math.max(...count.items.map((i) => i.row), count.headerRow);
  const width = Math.max(...Object.values(c).filter((v): v is number => typeof v === "number"), g.left + (g.values[0]?.length ?? 1) - 1);
  const plan = todo.map((a) => {
    const kin = count.items.filter((i) => { const pid = productId.get(i.key); return pid && a.product?.category_id && catOf.get(pid) === a.product.category_id; });
    const after = kin.length ? kin.reduce((m, i) => (i.row > m.row ? i : m)) : null;
    return { a, at: (after ? after.row : lastItemRow) + 1, group: after?.group ?? "" };
  });
  // From the bottom up, so the rows found above keep their numbers.
  plan.sort((x, y) => y.at - x.at);
  let added = 0;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  for (const { a, at, group } of plan) {
    const cells: unknown[] = Array(width).fill("");
    const put = (col: number | undefined, v: unknown) => { if (col && col <= width) cells[col - 1] = v; };
    put(c.sku, a.sku);
    put(c.desc, a.product?.name ?? a.sku);
    put(c.group, group);
    put(c.uom, a.product?.unit ?? "");
    put(c.stock, a.on_hand ?? "");
    put(c.rop, a.reorder_point ?? "");
    put(c.max, a.max_qty ?? "");
    put(c.vendor, a.vendor ?? "");
    put(c.lead, a.lead_days ?? "");
    if (a.on_hand !== null) {
      put(c.counted, sheetDate(a.last_counted ?? today));
      put(c.by, a.counted_by ?? a.added_by_name ?? "");
    }
    // The formula columns (Pending Pickup, Net Available …): copied from the row above, moved down one.
    for (let col = 1; col <= width; col++) {
      const f = formulaText(g, at - 1, col);
      if (f && cells[col - 1] === "") cells[col - 1] = shiftFormula(f, 1);
    }
    // 0160: a row Microsoft won't insert (the list is filtered, say) never stops the rest of the sync. The item
    // stays waiting (it's already on the location's list in the app) and goes on once the sheet allows it.
    try {
      await wb.insertDown(tab, `A${at}:${colLetter(width)}${at}`);
    } catch (e) {
      const waiting = plan.slice(plan.findIndex((x) => x.a === a)).map((x) => x.a.sku);
      await countSheetWarning(db, wb, tab, count, lastItemRow, waiting, e, sum, log);
      return added;
    }
    await wb.write(tab, at, 1, [cells]);
    await db.from("inventory").update({ add_to_sheet: false, on_sheet: true, sheet_row: at, synced_on_hand: a.on_hand, updated_at: new Date().toISOString() })
      .eq("branch_id", branch).eq("product_id", a.product_id);
    log("new_item", `${a.sku} added to the COUNT SHEET (row ${at}${group ? `, with ${group}` : ""}) from the app.`, a.sku, null, a.on_hand, a.added_by_name ?? "AMBIT A.I.");
    added++;
  }
  return added;
}

/**
 * 0160: new rows couldn't go onto the COUNT SHEET. Says why (most often a filter left on: Microsoft can't insert
 * rows into a filtered list) on Admin > Inventory, and in the log once a day, not every 2 minutes.
 */
async function countSheetWarning(
  db: SupabaseClient,
  wb: Workbook,
  tab: string,
  count: CountSheet,
  lastRow: number,
  skus: string[],
  e: unknown,
  sum: SyncSummary,
  log: (kind: string, message: string, sku?: string | null, before?: number | null, after?: number | null, by?: string) => void,
) {
  const hidden = await wb.someRowsHidden(tab, `A${count.headerRow + 1}:A${Math.max(lastRow, count.headerRow + 1)}`);
  const list = skus.join(", ");
  const msg = hidden
    ? `The ${tab} is filtered (some rows are hidden), so new items can't be added to it yet: ${list}. Clear the filter (Data > Clear, or Select All in the column's filter) and they go on within 2 minutes. Everything else keeps syncing.`
    : `Couldn't add ${list} to the ${tab} (${e instanceof Error ? e.message : String(e)}). Everything else keeps syncing; the app tries again every 2 minutes.`;
  sum.warnings = [...(sum.warnings ?? []), msg];
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count: said } = await db.from("inventory_log").select("id", { count: "exact", head: true }).eq("kind", "error").eq("message", msg).gte("at", since);
  if (!said) log("error", msg, null, null, null, "AMBIT A.I.");
}

/** Header text of each COUNT SHEET column, lower case. */
const countHeaders = (g: Grid, count: CountSheet) => {
  const out = new Map<number, string>();
  const width = g.values[count.headerRow - g.top]?.length ?? 0;
  for (let c = g.left; c < g.left + width; c++) out.set(c, norm(at(g, count.headerRow, c)));
  return out;
};

/**
 * Spray foam counted by lot but missing from the COUNT SHEET (the Winter resins): a row goes in right under the
 * row it's a version of (AMB-SEAL-50-W under AMB-SEAL-50), with that row's formulas and details, so its stock,
 * PENDING PICKUP and NET AVAILABLE show there like everything else. Only the table's own columns move down
 * (lists kept to the right of it stay put). Gives back how many rows went in.
 */
async function addCountRows(
  db: SupabaseClient,
  wb: Workbook,
  tab: string,
  g: Grid,
  count: CountSheet,
  lots: Lots,
  sum: SyncSummary,
  log: (kind: string, message: string, sku?: string | null, before?: number | null, after?: number | null, by?: string) => void,
): Promise<number> {
  if (!lots.sheet || !count.cols.sku || !count.cols.desc) return 0;
  const listed = new Set(count.items.map((i) => i.key));
  const want = [...lots.skuKeys]
    .filter((k) => !listed.has(k))
    .map((k) => ({ key: k, sib: count.items.filter((i) => k.startsWith(`${i.key}-`)).sort((a, b) => b.key.length - a.key.length)[0] }))
    .filter((w): w is { key: string; sib: SheetItem } => Boolean(w.sib));
  if (!want.length) return 0;

  // The table's columns: from the first column to the last header before a gap.
  const heads = countHeaders(g, count);
  const first = g.left;
  let last = count.cols.sku;
  for (let c = count.cols.sku; heads.has(c) && heads.get(c); c++) last = c;
  const copyValue = (h: string) =>
    h === "group" || h === "uom" || h.startsWith("pack") || h.startsWith("unit weight") || h === "sell price" || h.startsWith("preferred vendor") || h.startsWith("vendor") || h.startsWith("lead time");

  const { data: prods } = await db.from("products").select("sku, name").in("sku", want.map((w) => lots.sheet!.rows.find((r) => r.key === w.key)?.sku ?? w.key));
  const nameOf = new Map(((prods ?? []) as { sku: string; name: string }[]).map((p) => [p.sku.toUpperCase(), p.name]));

  // Bottom first, so the rows above keep their numbers.
  want.sort((a, b) => b.sib.row - a.sib.row || b.key.localeCompare(a.key));
  const bands = new Map<number, { col: number; text: string; added: number }>();
  for (const w of want) {
    const r0 = w.sib.row;
    const r = r0 + 1;
    const sku = lots.sheet.rows.find((x) => x.key === w.key)?.sku ?? w.key;
    const desc = nameOf.get(w.key) ?? lots.sheet.rows.find((x) => x.key === w.key)?.label ?? sku;
    const cells: unknown[] = [];
    for (let c = first; c <= last; c++) {
      const f = formulaText(g, r0, c);
      if (c === count.cols.sku) cells.push(sku);
      else if (c === count.cols.desc) cells.push(desc);
      else if (f) cells.push(shiftFormula(f, 1));
      else if (copyValue(heads.get(c) ?? "")) cells.push(at(g, r0, c) ?? "");
      else cells.push("");
    }
    try {
      await wb.insertDown(tab, `${colLetter(first)}${r}:${colLetter(last)}${r}`);
    } catch (e) {
      // Never stops the sync. Said once a day, not every run. A filtered list (0160) says so.
      const lastRow = Math.max(count.headerRow + 1, ...count.items.map((i) => i.row));
      if (await wb.someRowsHidden(tab, `A${count.headerRow + 1}:A${lastRow}`)) {
        await countSheetWarning(db, wb, tab, count, lastRow, [sku], e, sum, log);
        return 0;
      }
      const msg = `Couldn't add a COUNT SHEET row for ${sku} (${e instanceof Error ? e.message : String(e)}). Insert a row under ${w.sib.sku} and fill it in like that row, with SKU ${sku} and its Description; the app adds the formulas.`;
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { count: said } = await db.from("inventory_log").select("id", { count: "exact", head: true }).eq("sku", sku).like("message", "Couldn't add a COUNT SHEET row%").gte("at", since);
      if (!said) log("error", msg, sku, null, null, "AMBIT A.I.");
      return 0;
    }
    await wb.write(tab, r, first, [cells]);
    sum.to_sheet++;
    log("sheet", `${sku} added to the COUNT SHEET under ${w.sib.sku}, so its stock, PENDING PICKUP and NET AVAILABLE show there too.`, sku, null, null, "AMBIT A.I.");
    // The group's band above it ("AMBIT FOAM · 6 items") counts one more.
    for (let b = r0 - 1; b > count.headerRow; b--) {
      if (cellText(at(g, b, count.cols.sku))) continue;
      let hit = false;
      for (let c = first; c <= last; c++) {
        const t = at(g, b, c);
        if (typeof t === "string" && /\d+\s+items?\b/i.test(t) && !formulaText(g, b, c)) {
          const prev = bands.get(b);
          bands.set(b, { col: c, text: t, added: (prev?.added ?? 0) + 1 });
          hit = true;
          break;
        }
      }
      if (hit) break;
    }
  }
  for (const [b, x] of bands) {
    const text = x.text.replace(/(\d+)(\s+items?\b)/i, (_m, n: string) => `${Number(n) + x.added} items`);
    await wb.write(tab, b, x.col, [[text]]);
  }
  return want.length;
}

/**
 * PENDING PICKUP and NET AVAILABLE are formulas (they add up PENDING ORDERS). A number typed over one, or a
 * row that never got it, gets the formula back, copied from the nearest row that has it.
 */
async function restoreCountFormulas(
  wb: Workbook,
  tab: string,
  g: Grid,
  count: CountSheet,
  sum: SyncSummary,
  log: (kind: string, message: string, sku?: string | null, before?: number | null, after?: number | null, by?: string) => void,
) {
  const heads = countHeaders(g, count);
  for (const col of [count.cols.pending, count.cols.net]) {
    if (!col) continue;
    const withF = count.items.filter((i) => formulaText(g, i.row, col));
    if (!withF.length) continue; // this sheet doesn't use formulas there
    const label = String(at(g, count.headerRow, col) ?? heads.get(col) ?? "").toUpperCase();
    for (const i of count.items) {
      if (formulaText(g, i.row, col)) continue;
      const near = withF.reduce((a, b) => (Math.abs(b.row - i.row) < Math.abs(a.row - i.row) ? b : a));
      const f = formulaText(g, near.row, col)!;
      await wb.write(tab, i.row, col, [[shiftFormula(f, i.row - near.row)]]);
      sum.to_sheet++;
      const typed = cellNum(at(g, i.row, col));
      log(
        "sheet",
        typed !== null
          ? `${label} for ${i.sku} had ${show(typed)} typed over its formula. The formula is back, so it adds up the Pending Pickup lines on PENDING ORDERS again${col === count.cols.pending ? " (anything really waiting needs a line there)" : ""}.`
          : `${label} for ${i.sku} had no formula, so it was filled in.`,
        i.sku,
        null,
        null,
        "AMBIT A.I.",
      );
    }
  }
}

async function ensureProducts(
  db: SupabaseClient,
  items: SheetItem[],
  sum: SyncSummary,
  log: (kind: string, message: string, sku?: string | null, before?: number | null, after?: number | null, by?: string) => void,
): Promise<Map<string, string>> {
  const { data: prods, error } = await db.from("products").select("id, sku").range(0, 19999);
  if (error) throw new Error(`Couldn't read products: ${error.message}`);
  const map = new Map(((prods ?? []) as { id: string; sku: string }[]).map((p) => [p.sku.trim().toUpperCase(), p.id]));
  const missing = items.filter((i) => !map.has(i.key));
  if (!missing.length) return map;

  const { data: cats } = await db.from("categories").select("id, name, sort");
  const catList = (cats ?? []) as { id: string; name: string; sort: number }[];
  let nextSort = catList.reduce((m, c) => Math.max(m, c.sort ?? 0), 0) + 1;
  const catFor = async (group: string): Promise<string | null> => {
    if (!group.trim()) return null;
    const s = slug(group);
    const hit = catList.find((c) => c.id === s || slug(c.name) === s);
    if (hit) return hit.id;
    const { error: ce } = await db.from("categories").insert({ id: s, name: titleCase(group), customer_priced: false, sort: nextSort++ });
    if (ce && !/duplicate/i.test(ce.message)) return null;
    catList.push({ id: s, name: titleCase(group), sort: nextSort });
    log("new_item", `New category "${titleCase(group)}" from the sheet.`, null, null, null, "Spreadsheet");
    return s;
  };

  for (const i of missing) {
    const category_id = await catFor(i.group);
    const { data: made, error: pe } = await db
      .from("products")
      .insert({
        sku: i.sku,
        name: i.desc,
        category_id,
        unit: unitFromUom(i.uom),
        list_price: i.price !== null && i.price > 0 ? r2(i.price) : null,
        active: true,
      })
      .select("id")
      .single<{ id: string }>();
    if (pe || !made) {
      log("error", `Couldn't add ${i.sku} as a product: ${pe?.message ?? "unknown"}`, i.sku, null, null, "AMBIT A.I.");
      continue;
    }
    map.set(i.key, made.id);
    sum.new_products.push(i.sku);
    log("new_item", `New item on the sheet added to the app: ${i.sku} · ${i.desc}${i.price ? ` · ${i.price.toFixed(2)}` : ""}.`, i.sku, null, i.stock, "Spreadsheet");
  }
  return map;
}

// ======================================================================================
// FOAM LOTS

type Lots = {
  tab: string | null;
  sheet: LotsSheet | null;
  /** "SKU|LOT" (upper case) -> lot id */
  ids: Map<string, number>;
  /** Products counted by lot at this branch. */
  products: Set<string>;
  /** Their SKUs (upper case). */
  skuKeys: Set<string>;
  /** Shipped Out on the sheet right now, per lot id. */
  sheetOut: Map<number, number>;
  /** Adj and Shipped In on the sheet right now, per lot id (for changes made in the app). */
  sheetAdj: Map<number, number>;
  sheetIn: Map<number, number>;
  pendRef: PendingRef;
  /** The tab was added on this run. */
  created: boolean;
};

type DbLotRow = DbLot & { branch_id: string; on_sheet: boolean; sheet_row: number | null; sheet_pending: number; remaining: number; add_to_sheet?: boolean; starting: number; label: string | null; notes: string | null; exp_set?: string | null; mfg_set?: string | null };

/** Reads FOAM LOTS into the app (adding the tab first if the branch has lots but no tab yet). */
async function syncLotsIn(
  db: SupabaseClient,
  wb: Workbook,
  names: string[],
  cfg: Cfg,
  count: ReturnType<typeof parseCountSheet>,
  countTab: string,
  pend: PendingSheet,
  pendTab: string,
  productId: Map<string, string>,
  sum: SyncSummary,
  log: (kind: string, message: string, sku?: string | null, before?: number | null, after?: number | null, by?: string) => void,
): Promise<Lots> {
  const branch = cfg.branch_id;
  const pc = pend.cols;
  const pendRef: PendingRef =
    pc.qty && pc.sku && pc.notes && pc.status ? { tab: pendTab, first: pend.headerRow + 1, last: Math.max(pend.end, pend.headerRow + 1), qty: pc.qty, sku: pc.sku, notes: pc.notes, status: pc.status } : null;
  const out: Lots = { tab: null, sheet: null, ids: new Map(), products: new Set(), skuKeys: new Set(), sheetOut: new Map(), sheetAdj: new Map(), sheetIn: new Map(), pendRef, created: false };

  const { data: lotData, error } = await db.from("inventory_lots").select("*").eq("branch_id", branch).order("sort").order("id").range(0, 4999);
  if (error) throw new Error(`Couldn't read foam lots: ${error.message}`);
  const dbLots = ((lotData ?? []) as DbLotRow[]).map((l) => ({ ...l, lot_no: l.lot_no ?? "" }));
  let tab = names.find((n) => norm(n) === norm(LOTS_TAB)) ?? null;
  if (!tab && !dbLots.length) return out; // nothing counted by lot here

  const { data: prodData } = await db.from("products").select("id, sku, name, pick_rank").in("id", [...new Set(dbLots.map((l) => l.product_id))]);
  const prod = new Map(((prodData ?? []) as { id: string; sku: string; name: string; pick_rank: number }[]).map((p) => [p.id, p]));

  if (!tab) {
    // First time: the tab, laid out like the old inventory sheet, from the lots the app has.
    const { data: b } = await db.from("branches").select("name, state").eq("id", branch).maybeSingle<{ name: string; state: string }>();
    const rank = (l: DbLot) => prod.get(l.product_id)?.pick_rank ?? 100;
    const live = dbLots
      .filter((l) => l.on_sheet)
      .sort((a, z) => a.sort - z.sort || rank(a) - rank(z) || (a.use_by ?? "9999").localeCompare(z.use_by ?? "9999") || a.id - z.id);
    const t = newLotsTab(b ? `${b.name} ${b.state}` : branch.toUpperCase(), live, (l) => prod.get(l.product_id)?.name ?? l.sku, pendRef);
    await wb.addSheet(LOTS_TAB);
    await wb.write(LOTS_TAB, 1, 1, t.values);
    for (const [address, part, body] of t.looks) await wb.format(LOTS_TAB, address, part, body);
    await wb.freezeRows(LOTS_TAB, 4);
    for (const l of live) {
      if (Number(l.out_unsynced)) await db.rpc("inventory_lot_written", { p_lot: l.id, p_sheet_out: Number(l.shipped_out), p_written: Number(l.out_unsynced) });
    }
    tab = LOTS_TAB;
    out.created = true;
    log("sheet", `Added the ${LOTS_TAB} tab: spray foam by brand and lot (${live.length} lots). Keep each lot's quantities up to date there.`, null, null, null, "AMBIT A.I.");

    // The COUNT SHEET rows for these products now add up their lots (the formulas go in below); say so in their Notes.
    const lotSkus = new Set(dbLots.map((l) => l.sku.toUpperCase()));
    for (const item of count.items) {
      if (!lotSkus.has(item.key)) continue;
      if (count.cols.notes) await wb.write(countTab, item.row, count.cols.notes, [[`Counted by lot: see the ${LOTS_TAB} tab.`]]);
      if (count.cols.desc && lotSkus.has(`${item.key}-W`) && !/summer|winter/i.test(item.desc)) {
        await wb.write(countTab, item.row, count.cols.desc, [[`${item.desc} (Summer)`]]);
      }
    }
  }

  let lotsGrid = await wb.used(tab);
  let sheet = parseLotsSheet(lotsGrid);
  if (!sheet) throw new Error(`The ${tab} tab has no header row with SKU, Lot #, Starting Qty and Shipped Out.`);
  // Lots received in the app (Expected deliveries → Received) get their row on the tab first.
  if (await addReceivedLots(db, wb, tab, lotsGrid, sheet, dbLots.filter((l) => l.add_to_sheet), prod, pendRef, log)) {
    lotsGrid = await wb.used(tab);
    sheet = parseLotsSheet(lotsGrid)!;
  }
  out.tab = tab;
  out.sheet = sheet;
  // The how-to line above the table: HFO has a 6-month shelf life, everything else 12 (Nov 2026).
  for (let r = lotsGrid.top; r < sheet.headerRow; r++) {
    for (let c = lotsGrid.left; c < lotsGrid.left + 3; c++) {
      const v = lotsGrid.values[r - lotsGrid.top]?.[c - lotsGrid.left];
      if (typeof v === "string" && v.includes("no Exp date = 12 months after Mfg")) {
        await wb.write(tab, r, c, [[v.replace("no Exp date = 12 months after Mfg", "no Exp date: HFO 6 months after Mfg, open cell and ISO 12")]]);
      }
    }
  }
  const issues: string[] = sheet.dupes.map((d) => `${d} is on ${tab} twice (only the first row counts)`);

  // ---- the sheet's lots into the app
  const byKey = new Map(dbLots.map((l) => [`${l.product_id}|${l.lot_no.toUpperCase()}`, l]));
  const matched = new Set<number>();
  const show = (n: number) => String(r2(n));
  for (const r of sheet.rows) {
    const pid = productId.get(r.key);
    if (!pid) {
      issues.push(`${r.sku} on ${tab} row ${r.row} isn't a product in the app (check the SKU)`);
      continue;
    }
    const fields = {
      sku: r.sku,
      label: r.label || null,
      mfg: r.mfg,
      exp: r.exp,
      starting: r2(r.starting),
      shipped_out: r2(r.out),
      shipped_in: r2(r.in),
      adj: r2(r.adj),
      notes: stripHoldTag(r.notes) || null,
      sheet_row: r.row,
      on_sheet: true,
      sort: r.row,
    };
    const ex = byKey.get(`${pid}|${r.lotKey}`);
    let id: number;
    if (ex) {
      id = ex.id;
      matched.add(ex.id);
      // Our own write that landed without being confirmed (the last run stopped between writing the cell and saving
      // that it did): the sheet already holds the app's number plus what it was writing. Confirm it, never count it
      // twice (Dec 17, 2026: OKC lot LW8040 went from 2 left to -1 this way). The same if someone typed the pickup in too.
      const ext = ex as DbLotRow & { adj_unsynced?: number; in_unsynced?: number };
      const pend = { out: Number(ext.out_unsynced ?? 0), adj: Number(ext.adj_unsynced ?? 0), in: Number(ext.in_unsynced ?? 0) };
      if (pend.out && same(r2(r.out), r2(Number(ex.shipped_out) + pend.out))) {
        await db.rpc("inventory_lot_written", { p_lot: ex.id, p_sheet_out: Number(ex.shipped_out), p_written: pend.out });
        ex.shipped_out = r2(r.out);
        ex.out_unsynced = 0;
      }
      if (pend.adj && same(r2(r.adj), r2(Number(ex.adj) + pend.adj))) {
        await db.rpc("inventory_lot_fold", { p_lot: ex.id, p_col: "adj", p_sheet: Number(ex.adj), p_written: pend.adj });
        ex.adj = r2(r.adj);
      }
      if (pend.in && same(r2(r.in), r2(Number(ex.shipped_in) + pend.in))) {
        await db.rpc("inventory_lot_fold", { p_lot: ex.id, p_col: "in", p_sheet: Number(ex.shipped_in), p_written: pend.in });
        ex.shipped_in = r2(r.in);
      }
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fields)) {
        // A date fixed in the app (Change lots) and not written onto the sheet yet: the app's date stands.
        if ((k === "exp" && ex.exp_set) || (k === "mfg" && ex.mfg_set)) continue;
        const cur = (ex as unknown as Record<string, unknown>)[k];
        const differs = typeof v === "number" ? !same(v, num(cur)) : (v ?? null) !== (cur ?? null);
        if (differs) patch[k] = v;
      }
      if (Object.keys(patch).length) {
        const { error: ue } = await db.from("inventory_lots").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", ex.id);
        if (ue) throw new Error(`Couldn't save lot ${r.lot || r.sku}: ${ue.message}`);
        const before = Number(ex.starting) - Number(ex.shipped_out) + Number(ex.shipped_in) + Number(ex.adj);
        const after = r.starting - r.out + r.in + r.adj;
        if (!same(before, after)) {
          sum.from_sheet++;
          log("sheet", `Lot ${r.lot || "(no lot #)"} changed on ${tab}: ${show(before)} → ${show(after)} left.`, r.sku, before, after);
        }
      }
    } else {
      const { data: made, error: ie } = await db
        .from("inventory_lots")
        .insert({ branch_id: branch, product_id: pid, lot_no: r.lot, ...fields })
        .select("id")
        .single<{ id: number }>();
      if (ie || !made) throw new Error(`Couldn't add lot ${r.lot || r.sku}: ${ie?.message ?? "unknown"}`);
      id = made.id;
      sum.from_sheet++;
      log("sheet", `New lot on ${tab}: ${r.lot || "(no lot #)"}, ${show(r.starting - r.out + r.in + r.adj)} on hand.`, r.sku, null, r.starting - r.out + r.in + r.adj);
    }
    out.ids.set(`${r.key}|${r.lotKey}`, id);
    out.sheetOut.set(id, r.out);
    out.sheetAdj.set(id, r.adj);
    out.sheetIn.set(id, r.in);
  }

  // ---- drums held for a customer (0071): "[HELD: ProSeal 6 until 12/16]" at the end of the lot's Notes
  if (sheet.cols.notes) {
    const holdList = await holdsAt(db, branch);
    for (const r of sheet.rows) {
      const id = out.ids.get(`${r.key}|${r.lotKey}`);
      if (!id) continue;
      const want = withHoldTag(r.notes, holdText(holdList.filter((h) => h.lot_id === id)));
      if (want !== (r.notes ?? "").trim()) await wb.write(tab, r.row, sheet.cols.notes, [[want]]);
    }
  }

  // ---- lots taken off the sheet
  const { data: openPicks } = await db.from("inventory_lines").select("lot_id, qty").eq("branch_id", branch).eq("state", "reserved").not("lot_id", "is", null);
  const pickedFrom = new Map<number, number>();
  for (const p of (openPicks ?? []) as { lot_id: number; qty: number }[]) pickedFrom.set(p.lot_id, (pickedFrom.get(p.lot_id) ?? 0) + Number(p.qty));
  for (const l of dbLots) {
    if (matched.has(l.id) || !l.on_sheet || l.add_to_sheet) continue;
    await db.from("inventory_lots").update({ on_sheet: false, sheet_row: null, updated_at: new Date().toISOString() }).eq("id", l.id);
    const held = pickedFrom.get(l.id);
    log(
      "sheet",
      `Lot ${l.lot_no || "(no lot #)"} is no longer on ${tab}, so it's out of stock.${held ? ` ${show(held)} on open orders still point at it: change their lot on the order page.` : ""}`,
      l.sku,
    );
  }

  // ---- formula columns on rows that don't have them yet (new lots typed in by hand)
  const range = lotRange(sheet);
  for (const r of sheet.rows) {
    if (!r.missing.length) continue;
    const f = lotFormulas(sheet.cols, r.row, range, pendRef);
    const cols = r.missing.filter((k) => f[k]).map((k) => sheet.cols[k]!);
    const byCol = new Map((Object.keys(sheet.cols) as LotCol[]).map((k) => [sheet.cols[k]!, k]));
    for (const run of runs(cols)) await wb.write(tab, r.row, run[0], [run.map((c) => f[byCol.get(c)!] ?? "")]);
  }

  const { data: all } = await db.from("inventory_lots").select("product_id, sku").eq("branch_id", branch).range(0, 4999);
  for (const l of (all ?? []) as { product_id: string; sku: string }[]) {
    out.products.add(l.product_id);
    out.skuKeys.add(l.sku.toUpperCase());
  }
  sum.lots = sheet.rows.length;
  sum.lot_issues = issues;
  return out;
}

/**
 * Lots received in the app (Expected deliveries → Received): each gets a row on FOAM LOTS inside its product's
 * block (just above that block's last row, so the group's totals take it in), with its SKU, lot #, dates and
 * Starting Qty. Only the tab's own columns move down. Gives back how many rows went in.
 */
export async function addReceivedLots(
  db: SupabaseClient,
  wb: Workbook,
  tab: string,
  g: Grid,
  sheet: LotsSheet,
  fresh: DbLotRow[],
  prod: Map<string, { id: string; sku: string; name: string; pick_rank: number }>,
  pendRef: PendingRef,
  log: (kind: string, message: string, sku?: string | null, before?: number | null, after?: number | null, by?: string) => void,
): Promise<number> {
  if (!fresh.length) return 0;
  const c = sheet.cols;
  const width = Math.max(...(Object.values(c).filter(Boolean) as number[]));
  let added = 0;
  // A lot row: SKU, lot #, dates, Starting Qty and the formulas, for sheet row `r`.
  const lotCells = (l: DbLotRow, r: number, category: unknown, label: string) => {
    const range = lotRange(sheet);
    const f = lotFormulas(c, r, { first: range.first, last: range.last + 1 }, pendRef);
    const cells: unknown[] = [];
    for (let col = 1; col <= width; col++) {
      const k = (Object.keys(c) as LotCol[]).find((x) => c[x] === col);
      const val =
        k === "category" ? category ?? ""
        : k === "label" ? label
        : k === "sku" ? l.sku
        : k === "lot" ? l.lot_no
        : k === "mfg" ? (l.mfg ? sheetDate(l.mfg) : "")
        : k === "exp" ? (l.exp ? sheetDate(l.exp) : "")
        : k === "starting" ? r2(Number(l.starting))
        : k === "out" ? 0
        : k === "notes" ? l.notes ?? ""
        : k && f[k] ? f[k]
        : "";
      cells.push(val);
    }
    return cells;
  };
  // Where each lot goes: under its own SKU, else with the other SKUs of its group (ISO, Open Cell, Other AMBIT foam,
  // Alpha …). A group the tab doesn't have yet becomes a new block just above DAMAGED DRUMS.
  const plan = fresh.map((l) => {
    const key = l.sku.toUpperCase();
    const grp = groupOf(key);
    const same = sheet.rows.filter((r) => r.key === key);
    const kin = same.length ? same : sheet.rows.filter((r) => groupOf(r.key) === grp);
    return { l, grp, at: kin.length ? kin[kin.length - 1].row : null, sameSku: same.length > 0 };
  });

  // ---- new groups first: they go at the bottom, so nothing above them moves
  const newGroups = new Map<Group, DbLotRow[]>();
  for (const p of plan) if (!p.at) newGroups.set(p.grp, [...(newGroups.get(p.grp) ?? []), p.l]);
  if (newGroups.size) {
    // The DAMAGED DRUMS band (or just under the last lot when there isn't one).
    let dmg: number | null = null;
    for (let r = sheet.headerRow + 1; r < g.top + g.values.length; r++) {
      if (String(at_(g, r, g.left) ?? "").trim().toLowerCase().startsWith("damaged")) {
        dmg = r;
        break;
      }
    }
    const lastCol = colLetter(width);
    let at = dmg ?? sheet.last + 2;
    const blocks: { grp: Group; rows: unknown[][]; band: number }[] = [];
    for (const grp of [...newGroups.keys()].sort((a, b) => GROUP_ORDER(a) - GROUP_ORDER(b))) {
      const lots = newGroups.get(grp)!.sort((a, b) => a.sku.localeCompare(b.sku) || (a.lot_no ?? "").localeCompare(b.lot_no ?? ""));
      const rows: unknown[][] = [[grp.band, ...Array(width - 1).fill("")]];
      lots.forEach((l, i) => rows.push(lotCells(l, at + 1 + i, grp.cat, l.label || prod.get(l.product_id)?.name || l.sku)));
      const total = groupTotalCells(c, lotRange(sheet), grp, width);
      if (total) rows.push(total);
      rows.push(Array(width).fill(""));
      blocks.push({ grp, rows, band: at });
      if (dmg) await wb.insertDown(tab, `A${at}:${lastCol}${at + rows.length - 1}`);
      await wb.write(tab, at, 1, rows);
      await wb.format(tab, `A${at + 1}:${lastCol}${at + rows.length - 1}`, "/fill", { color: "#FFFFFF" });
      await wb.format(tab, `A${at + 1}:${lastCol}${at + rows.length - 1}`, "/font", { bold: false, color: "#000000" });
      await wb.format(tab, `A${at}:${lastCol}${at}`, "/fill", { color: grp.fill });
      await wb.format(tab, `A${at}:${lastCol}${at}`, "/font", { bold: true, color: grp.font });
      if (total) {
        const tr = at + lots.length + 1;
        await wb.format(tab, `A${tr}:${lastCol}${tr}`, "/fill", { color: "#F4D6D6" });
        await wb.format(tab, `A${tr}:${lastCol}${tr}`, "/font", { bold: true });
      }
      for (const [i, l] of lots.entries()) {
        await db.from("inventory_lots").update({ add_to_sheet: false, on_sheet: true, sheet_row: at + 1 + i, updated_at: new Date().toISOString() }).eq("id", l.id);
        log("sheet", `Lot ${l.lot_no} of ${l.sku} (${String(r2(Number(l.starting)))}) added to ${tab} under ${grp.cat}.`, l.sku, null, r2(Number(l.starting)), "AMBIT A.I.");
        added++;
      }
      at += rows.length;
    }
  }

  // ---- lots joining a group that's already there: bottom of the tab first, so the rows above keep their numbers
  const rest = plan.filter((p) => p.at).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  for (const { l, at: atRow, sameSku } of rest) {
    const at = atRow!;
    const cells = lotCells(l, at, at_(g, at, c.category ?? 1), (sameSku ? String(at_(g, at, c.label ?? 2) ?? "").trim() : "") || l.label || prod.get(l.product_id)?.name || l.sku);
    await wb.insertDown(tab, `A${at}:${colLetter(width)}${at}`);
    await wb.write(tab, at, 1, [cells]);
    await db.from("inventory_lots").update({ add_to_sheet: false, on_sheet: true, sheet_row: at, updated_at: new Date().toISOString() }).eq("id", l.id);
    log("sheet", `Lot ${l.lot_no} of ${l.sku} (received in the app, ${String(r2(Number(l.starting)))}) added to ${tab}.`, l.sku, null, r2(Number(l.starting)), "AMBIT A.I.");
    added++;
  }
  return added;
}

/** Pickups made in the app onto Shipped Out, what lines typed into PENDING ORDERS hold per lot, and the totals. */
async function syncLotsOut(db: SupabaseClient, wb: Workbook, branch: string, lots: Lots, lotReserved: Map<number, number>, sum: SyncSummary) {
  if (!lots.products.size) return;
  const { data } = await db
    .from("inventory_lots")
    .select("id, shipped_out, out_unsynced, adj, adj_unsynced, shipped_in, in_unsynced, sheet_row, sheet_pending, on_sheet, exp_set, mfg_set")
    .eq("branch_id", branch)
    .range(0, 4999);
  const outCol = lots.sheet?.cols.out;
  type Row = { id: number; shipped_out: number; out_unsynced: number; adj: number; adj_unsynced: number; shipped_in: number; in_unsynced: number; sheet_row: number | null; sheet_pending: number; on_sheet: boolean; exp_set?: string | null; mfg_set?: string | null };
  for (const l of (data ?? []) as Row[]) {
    // Dates fixed in the app (Inventory > Change lots) onto FOAM LOTS.
    if (l.on_sheet && l.sheet_row && lots.tab && (l.exp_set || l.mfg_set)) {
      const clear: Record<string, null> = {};
      for (const [col, key] of [[lots.sheet?.cols.exp, "exp_set"], [lots.sheet?.cols.mfg, "mfg_set"]] as [number | undefined, "exp_set" | "mfg_set"][]) {
        const v = l[key];
        if (!v || !col) continue;
        await wb.write(lots.tab, l.sheet_row, col, [[sheetDate(v)]]);
        clear[key] = null;
        sum.to_sheet++;
      }
      if (Object.keys(clear).length) await db.from("inventory_lots").update({ ...clear, updated_at: new Date().toISOString() }).eq("id", l.id);
    }
    const held = r2(lotReserved.get(l.id) ?? 0);
    if (!same(held, num(l.sheet_pending))) await db.from("inventory_lots").update({ sheet_pending: held }).eq("id", l.id);
    // Approved count differences into Adj, and stock received in the app into Shipped In.
    if (l.on_sheet && l.sheet_row && lots.tab) {
      for (const [col, key, unsynced, sheetNow] of [
        [lots.sheet?.cols.adj, "adj", l.adj_unsynced, lots.sheetAdj.get(l.id) ?? Number(l.adj)],
        [lots.sheet?.cols.in, "in", l.in_unsynced, lots.sheetIn.get(l.id) ?? Number(l.shipped_in)],
      ] as [number | undefined, string, number, number][]) {
        const w = r2(Number(unsynced ?? 0));
        if (!w || !col) continue;
        await wb.write(lots.tab, l.sheet_row, col, [[r2(sheetNow + w)]]);
        await db.rpc("inventory_lot_fold", { p_lot: l.id, p_col: key, p_sheet: sheetNow, p_written: w });
        sum.to_sheet++;
      }
    }
    const add = r2(Number(l.out_unsynced));
    if (!add || !l.on_sheet || !l.sheet_row || !lots.tab || !outCol) continue;
    const now = lots.sheetOut.get(l.id) ?? Number(l.shipped_out);
    await wb.write(lots.tab, l.sheet_row, outCol, [[r2(now + add)]]);
    await db.rpc("inventory_lot_written", { p_lot: l.id, p_sheet_out: now, p_written: add });
    sum.to_sheet++;
  }
  await db.rpc("inventory_lots_rollup_all", { p_branch: branch });
}

/** PENDING ORDERS: closed lines this many days old can be cleared when the table is full, plus this many spare rows. */
const RECYCLE_AFTER_DAYS = 7;
const RECYCLE_SPARE = 25;
const editableAll: PendingCol[] = ["order", "date", "customer", "sku", "desc", "uom", "qty", "price", "weight", "status", "po", "closed", "notes"];

/**
 * PENDING ORDERS: app order lines in and out of the sheet, STATUS changes made on the sheet back into the app,
 * and stock for lines typed straight into the sheet. Returns what those typed lines hold back, per SKU.
 */
async function reconcilePending(
  db: SupabaseClient,
  wb: Workbook,
  tab: string,
  pend: PendingSheet,
  cfg: Cfg,
  itemByKey: Map<string, SheetItem>,
  productId: Map<string, string>,
  stockedKeys: Set<string>,
  lots: Lots,
  today: string,
  sum: SyncSummary,
  log: (kind: string, message: string, sku?: string | null, before?: number | null, after?: number | null, by?: string) => void,
): Promise<{ reserved: Map<string, number>; lotReserved: Map<number, number> }> {
  const branch = cfg.branch_id;
  const c = pend.cols;
  const canWrite = (k: PendingCol) => Boolean(c[k]) && pend.writable.includes(k);

  const { data: lineData, error } = await db
    .from("inventory_lines")
    .select(
      "id, order_item_id, order_id, product_id, sku, qty, state, done_by, stock_taken, sheet_row, sheet_status, needs_write, lot_id, lot_no, prev_sku, item:order_items(unit_price, customer_priced), ord:orders(id, order_no, status, stage, ambit_po, company_name, po_number, created_at, delivery_method, needed_by)",
    )
    .eq("branch_id", branch)
    .order("id")
    .range(0, 9999);
  if (error) throw new Error(`Couldn't read order lines: ${error.message}`);
  const lines = ((lineData ?? []) as unknown as Line[]).map((l) => ({ ...l, qty: Number(l.qty) }));

  // Names for SKUs that aren't on the COUNT SHEET (Winter resins, ISO brands).
  const notListed = [...new Set(lines.filter((l) => !itemByKey.has(l.sku.toUpperCase())).map((l) => l.product_id))];
  const { data: prodData } = notListed.length ? await db.from("products").select("id, name, unit").in("id", notListed) : { data: [] };
  const prodInfo = new Map(((prodData ?? []) as { id: string; name: string; unit: string }[]).map((p) => [p.id, p]));

  const byOrder = new Map<string, PendingRow[]>();
  for (const r of pend.rows) {
    const k = r.order.toUpperCase();
    byOrder.set(k, [...(byOrder.get(k) ?? []), r]);
  }
  // Spray foam lines carry their lot in the Notes; a line with no lot yet says so.
  const lotLine = (l: Line) => l.lot_id !== null || lots.products.has(l.product_id);
  const lotOk = (r: PendingRow, l: Line) => (l.lot_id !== null ? r.lot !== null && r.lot.toUpperCase() === (l.lot_no ?? "").toUpperCase() : r.lot === null);
  const claimed = new Set<number>();
  const free = [...pend.free];

  // Cell changes on existing rows: row -> column -> value
  const edits = new Map<number, Partial<Record<PendingCol, unknown>>>();
  const edit = (row: PendingRow, k: PendingCol, v: unknown) => {
    if (!canWrite(k)) return;
    edits.set(row.row, { ...(edits.get(row.row) ?? {}), [k]: v });
  };
  const withMark = (notes: string) => (STOCK_MARK.test(notes) ? notes : `${notes ? `${notes} ` : ""}${stockMark(today)}`);
  const notesNow = (row: PendingRow) => String(edits.get(row.row)?.notes ?? row.notes);
  const withoutMark = (notes: string) => notes.replace(/\s*\[stock taken[^\]]*\]/gi, "").trim();
  const setStatus = (row: PendingRow, kind: Exclude<StatusKind, "other" | "">, l?: Line) => {
    edit(row, "status", STATUS[kind]);
    if (kind === "pending") {
      if (row.closed) edit(row, "closed", "");
      if (STOCK_MARK.test(notesNow(row))) edit(row, "notes", withoutMark(notesNow(row)));
    } else {
      if (!row.closed) edit(row, "closed", sheetDate(today));
      if (kind === "done" && (!l || l.stock_taken)) edit(row, "notes", withMark(notesNow(row)));
    }
  };

  const appends: { line: Line; kind: "pending" | "done" }[] = [];
  const lineUpdates: { id: number; patch: Record<string, unknown>; ifState?: string }[] = [];
  const reserved = new Map<string, number>();
  const lotReserved = new Map<number, number>();
  const ordersToCheck = new Set<string>();
  const isOpen = (o: Ord) => o.status !== "cancelled" && o.status !== "completed";

  // What an app line looks like on PENDING ORDERS.
  // Unit weight: the item's own COUNT SHEET row, else the row it's a version of (AMB-SEAL-50 for AMB-SEAL-50-W).
  const unitWeight = (sku: string): number | null => {
    const k = sku.toUpperCase();
    const own = itemByKey.get(k)?.weight;
    if (own) return own;
    const base = [...itemByKey.values()].filter((i) => i.weight && k.startsWith(`${i.key}-`)).sort((a, b) => b.key.length - a.key.length)[0];
    return base?.weight ?? null;
  };
  const lineWeight = (l: Line) => {
    const w = unitWeight(l.sku);
    return w ? r2(w * l.qty) : "";
  };
  const rowValues = (l: Line, kind: "pending" | "done"): Partial<Record<PendingCol, unknown>> => {
    const o = l.ord!;
    const item = itemByKey.get(l.sku.toUpperCase());
    const price = l.item?.customer_priced ? "" : l.item?.unit_price ?? "";
    const wt = lineWeight(l);
    const how = o.delivery_method === "jobsite" ? "Deliver to contractor" : "Branch pickup";
    const notes = [
      `AMBIT A.I. app · ${how}`,
      o.needed_by ? `needed ${sheetDate(o.needed_by)}` : "",
      lotLine(l) ? lotTag(l.lot_id !== null ? l.lot_no ?? "" : null) : "",
      kind === "done" ? stockMark(today) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const skuCell = typeof item?.skuRaw === "string" && /^0\d+$/.test(item.skuRaw) ? `'${item.skuRaw}` : item?.skuRaw ?? l.sku;
    const info = prodInfo.get(l.product_id);
    return {
      order: orderLabel(o.order_no),
      date: sheetDate(todayCentral(new Date(o.created_at))),
      customer: [o.company_name, o.po_number ? `PO ${o.po_number}` : ""].filter(Boolean).join(" · "),
      sku: skuCell,
      desc: item?.desc ?? info?.name ?? l.sku,
      uom: item?.uom ?? (info?.unit ? info.unit.toUpperCase() : ""),
      qty: l.qty,
      price,
      weight: wt,
      status: STATUS[kind],
      po: o.ambit_po ?? "",
      closed: kind === "done" ? sheetDate(today) : "",
      notes,
    };
  };
  for (const l of lines) {
    const o = l.ord;
    if (!o) continue;
    const want: "pending" | "done" | "cancelled" = l.state === "reserved" ? "pending" : l.state;
    const sku = l.sku.toUpperCase();
    const prev = l.prev_sku ? l.prev_sku.toUpperCase() : null;
    const cands = (byOrder.get(orderLabel(o.order_no).toUpperCase()) ?? []).filter((r) => !claimed.has(r.row) && (r.key === sku || r.key === prev));
    const row =
      cands.find((r) => r.row === l.sheet_row) ??
      (lotLine(l) ? cands.find((r) => r.key === sku && lotOk(r, l)) : undefined) ??
      cands.find((r) => r.key === sku) ??
      cands[0];

    if (!row) {
      if (l.state === "reserved") {
        appends.push({ line: l, kind: "pending" });
        if (l.sheet_row) log("sheet", `${orderLabel(o.order_no)} ${l.sku} was missing from PENDING ORDERS (still open in the app), so it was added back.`, l.sku, null, null, "AMBIT A.I.");
      } else if (l.state === "done" && !l.sheet_row && l.needs_write) {
        appends.push({ line: l, kind: "done" }); // picked up before it ever reached the sheet: keep the record
      } else if (l.needs_write) {
        lineUpdates.push({ id: l.id, patch: { needs_write: false } });
      }
      continue;
    }
    claimed.add(row.row);

    const last = l.sheet_status ? statusKind(l.sheet_status) : null;
    let final: string = row.status;
    if (last !== null && row.kind !== last) {
      // Someone changed STATUS on the sheet.
      if (row.kind === "done" && l.state === "reserved") {
        const { data: took } = await db.rpc("inventory_line_done_on_sheet", { p_line: l.id, p_status: row.status });
        if (took) {
          sum.sheet_closed++;
          l.stock_taken = true;
          if (!row.closed) edit(row, "closed", sheetDate(today));
          edit(row, "notes", withMark(notesNow(row)));
          ordersToCheck.add(o.id);
        }
      } else if (row.kind === "cancelled" && l.state === "reserved") {
        lineUpdates.push({ id: l.id, patch: { state: "cancelled", done_by: "sheet" }, ifState: "reserved" });
        if (!row.closed) edit(row, "closed", sheetDate(today));
        log("sheet", `${orderLabel(o.order_no)} ${l.sku} set to Cancelled on the sheet: its stock is released (the order itself is still open in the app).`, l.sku);
      } else if (row.kind === "pending" && l.state !== "reserved" && l.done_by === "sheet" && isOpen(o)) {
        if (l.stock_taken) {
          await db.rpc("inventory_line_stock", {
            p_line: l.id,
            p_sign: 1,
            p_kind: "sheet",
            p_what: `${orderLabel(o.order_no)} set back to Pending Pickup on the sheet: `,
            p_who: "Spreadsheet",
          });
        }
        lineUpdates.push({ id: l.id, patch: { state: "reserved", done_by: null, stock_taken: false }, ifState: l.state });
        if (row.closed) edit(row, "closed", "");
        if (STOCK_MARK.test(notesNow(row))) edit(row, "notes", withoutMark(notesNow(row)));
      } else if (row.kind !== want && (want === "pending" || row.kind !== "other")) {
        // The app's state stands (for example a line on a cancelled order can't be picked up).
        setStatus(row, want, l);
        final = STATUS[want];
        log("sheet", `${orderLabel(o.order_no)} ${l.sku}: STATUS set back to ${STATUS[want]} (that's where the order is in the app).`, l.sku, null, null, "AMBIT A.I.");
      }
    } else if (row.kind !== want) {
      setStatus(row, want, l);
      final = STATUS[want];
    }
    // Picked up and taken out of stock: the Notes say so (once).
    if (statusKind(final) === "done" && l.stock_taken && !STOCK_MARK.test(notesNow(row))) {
      edit(row, "notes", withMark(notesNow(row)));
    }
    // Moved to another brand on the order page: the row gets the new SKU.
    if (row.key !== sku) {
      const v = rowValues(l, "pending");
      for (const k of ["sku", "desc", "uom", "weight"] as PendingCol[]) edit(row, k, v[k] ?? "");
    }
    // Line Wt left blank (an item that wasn't on the COUNT SHEET yet): fill it in.
    if (row.weight === null && row.key === sku) {
      const wt = lineWeight(l);
      if (wt !== "") edit(row, "weight", wt);
    }
    // Spray foam: the lot it comes from, in the Notes.
    if (lotLine(l)) {
      const cur = notesNow(row);
      if (!lotOk({ ...row, lot: lotInNotes(cur) }, l)) edit(row, "notes", withLotTag(cur, l.lot_id !== null ? l.lot_no ?? "" : null));
    }

    const po = (o.ambit_po ?? "").trim();
    if (po && row.po !== po) edit(row, "po", po);
    if (edits.has(row.row)) sum.lines_updated++;
    // Only a line whose row, status or flags changed is saved. Re-saving every open line every 2 minutes
    // (about 280 writes a run, 10 million so far) was a big, steady load on the database.
    const clearSku = !!l.prev_sku && canWrite("sku");
    if (l.sheet_row !== row.row || l.sheet_status !== final || l.needs_write || edits.has(row.row) || clearSku) {
      lineUpdates.push({
        id: l.id,
        patch: { sheet_row: row.row, sheet_status: final, needs_write: false, written_at: new Date().toISOString(), ...(clearSku ? { prev_sku: null } : {}) },
      });
    }
  }

  // ------------------------------------------------ write changed cells (one call per row)
  const editable: PendingCol[] = ["sku", "desc", "uom", "weight", "status", "po", "closed", "notes"];
  for (const [rowNo, cells] of edits) {
    const row = pend.rows.find((r) => r.row === rowNo)!;
    const current: Partial<Record<PendingCol, unknown>> = { sku: row.sku, status: row.status, po: row.po, closed: row.closed ? sheetDate(row.closed) : "", notes: row.notes };
    const cols = editable.filter((k) => canWrite(k) && k in cells).map((k) => c[k]!);
    for (const run of runs(cols)) {
      // Fill the gaps in a run with what's there now, so nothing else changes.
      const values = run.map((col) => {
        const k = (Object.keys(c) as PendingCol[]).find((x) => c[x] === col)!;
        return k in cells ? cells[k] : current[k] ?? "";
      });
      await wb.write(tab, rowNo, run[0], [values]);
    }
  }

  // ------------------------------------------------ make room when the table is full
  // Closed lines (Picked Up / Completed or Cancelled, closed a week or more ago) aren't counted by any formula on the
  // sheet (PENDING PICKUP and the lot columns only add up "Pending Pickup" lines) and the app keeps every order's
  // history, so the oldest ones are cleared to make room for new lines. Formula columns are left alone.
  if (appends.length > free.length) {
    const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - RECYCLE_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10);
    const old = pend.rows
      .filter((r) => (r.kind === "done" || r.kind === "cancelled") && r.closed && r.closed <= cutoff && !edits.has(r.row))
      .sort((a, b) => (a.closed! < b.closed! ? -1 : a.closed! > b.closed! ? 1 : a.row - b.row));
    const take = old.slice(0, appends.length - free.length + RECYCLE_SPARE).sort((a, b) => a.row - b.row);
    if (take.length) {
      const blankCols = editableAll.filter((k) => canWrite(k)).map((k) => c[k]!);
      for (let i = 0; i < take.length; ) {
        let j = i + 1;
        while (j < take.length && take[j].row === take[j - 1].row + 1) j++;
        for (const run of runs(blankCols)) await wb.write(tab, take[i].row, run[0], take.slice(i, j).map(() => run.map(() => "")));
        i = j;
      }
      free.push(...take.map((r) => r.row));
      free.sort((a, b) => a - b);
      sum.lines_cleared = (sum.lines_cleared ?? 0) + take.length;
      const last = take.reduce((m, r) => (r.closed! > m ? r.closed! : m), "");
      log("sheet", `PENDING ORDERS was full, so ${take.length} old closed lines (picked up or cancelled, closed ${sheetDate(last)} or earlier) were cleared to make room. Every order is still in the app.`, null, null, null, "AMBIT A.I.");
    }
  }

  // ------------------------------------------------ add new lines
  const placed: { line: Line; row: number; kind: "pending" | "done" }[] = [];
  for (const a of appends) {
    const r = free.shift();
    if (r === undefined) {
      sum.full = true;
      log("error", `PENDING ORDERS is full, so ${orderLabel(a.line.ord!.order_no)} ${a.line.sku} couldn't be added. Clear out closed lines (or add rows inside the table) and it goes in on the next sync.`, a.line.sku, null, null, "AMBIT A.I.");
      continue;
    }
    placed.push({ line: a.line, row: r, kind: a.kind });
  }
  const cols = pend.writable.filter((k) => c[k]).map((k) => c[k]!);
  const colKey = new Map((Object.keys(c) as PendingCol[]).map((k) => [c[k]!, k]));
  // Consecutive rows go in one call per column run.
  for (let i = 0; i < placed.length; ) {
    let j = i + 1;
    while (j < placed.length && placed[j].row === placed[j - 1].row + 1) j++;
    const block = placed.slice(i, j);
    for (const run of runs(cols)) {
      const values = block.map((p) => {
        const v = rowValues(p.line, p.kind);
        return run.map((col) => v[colKey.get(col)!] ?? "");
      });
      await wb.write(tab, block[0].row, run[0], values);
    }
    for (const p of block) {
      sum.lines_added++;
      lineUpdates.push({
        id: p.line.id,
        patch: { sheet_row: p.row, sheet_status: STATUS[p.kind], needs_write: false, written_at: new Date().toISOString() },
      });
    }
    i = j;
  }

  for (const u of lineUpdates) {
    let q = db.from("inventory_lines").update({ ...u.patch, updated_at: new Date().toISOString() }).eq("id", u.id);
    if (u.ifState) q = q.eq("state", u.ifState);
    await q;
  }

  // Every line picked up on the sheet, and the order was ready for pickup / delivery: close it in the app too.
  for (const id of ordersToCheck) {
    const [{ count: items }, { data: picks }, { data: o }, { count: bols }] = await Promise.all([
      db.from("order_items").select("id", { count: "exact", head: true }).eq("order_id", id),
      db.from("inventory_lines").select("order_item_id, state, done_by").eq("order_id", id),
      db.from("orders").select("order_no, status, stage").eq("id", id).single<{ order_no: number; status: string; stage: string | null }>(),
      db.from("order_files").select("id", { count: "exact", head: true }).eq("order_id", id).eq("kind", "bol"),
    ]);
    // Every item has its stock lines (one per lot), and all of them are picked up. Lines let go when a
    // different type was loaded instead (item variance) don't count.
    const ps = ((picks ?? []) as { order_item_id: number; state: string; done_by: string | null }[]).filter((p) => p.done_by !== "swap" && p.done_by !== "edit" && p.order_item_id !== null);
    const allDone = ps.length > 0 && ps.every((p) => p.state === "done") && new Set(ps.map((p) => p.order_item_id)).size === items;
    if (!o || o.status === "completed" || o.status === "cancelled" || !items || !allDone) continue;
    if (o.stage === "scheduled" && !bols) {
      log("order", `${orderLabel(o.order_no)}: every line was marked Picked Up / Completed on the sheet. Finish the order in the app: tap Mark shipped out (or Mark picked up) and attach the signed BOL.`, null, null, null, "Spreadsheet");
    } else if (o.stage === "scheduled") {
      const { error: closeErr } = await db.from("orders").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", id).neq("status", "completed");
      if (closeErr) {
        // For example a change an admin hasn't approved yet (0075).
        log("order", `${orderLabel(o.order_no)}: every line was marked Picked Up / Completed on the sheet, but the order couldn't be closed in the app: ${closeErr.message}`, null, null, null, "Spreadsheet");
        continue;
      }
      log("order", `${orderLabel(o.order_no)}: every line was marked Picked Up / Completed on the sheet, so the order is complete in the app too.`, null, null, null, "Spreadsheet");
    } else {
      log("order", `${orderLabel(o.order_no)}: every line was marked Picked Up / Completed on the sheet. Finish the order in the app (it isn't scheduled yet).`, null, null, null, "Spreadsheet");
    }
  }

  // ------------------------------------------------ lines typed straight into the sheet
  const seen = cfg.row_seen; // null the first time: just remember what's there
  const connectedDay = cfg.connected_at ? todayCentral(new Date(cfg.connected_at)) : today;
  const nextSeen: Record<string, string> = {};
  const occurrences = new Map<string, number>();
  const lotOf = (r: PendingRow) => (r.lot !== null ? lots.ids.get(`${r.key}|${r.lot.toUpperCase()}`) : undefined);
  for (const r of pend.rows) {
    if (claimed.has(r.row)) continue;
    let fp = fingerprint(r);
    const n = (occurrences.get(fp) ?? 0) + 1;
    occurrences.set(fp, n);
    fp += `#${n}`;
    if (r.kind === "pending" && r.qty && stockedKeys.has(r.key)) {
      reserved.set(r.key, (reserved.get(r.key) ?? 0) + r.qty);
      const lot = lotOf(r);
      if (lot !== undefined) lotReserved.set(lot, (lotReserved.get(lot) ?? 0) + r.qty);
      sum.sheet_reserved++;
    }
    if (seen && r.kind === "done" && !STOCK_MARK.test(r.notes) && r.qty && r.qty > 0) {
      const prev = seen[fp];
      const eligible = prev === "pending" || (prev === undefined && (!r.closed || r.closed >= connectedDay));
      const pid = productId.get(r.key);
      const lot = lotOf(r);
      if (eligible && pid && lots.products.has(pid) && lot === undefined) {
        // Counted by lot, but the line doesn't say which lot: nothing to take it out of.
        log(
          "sheet",
          `${r.order || "A line"}${r.customer ? ` (${r.customer})` : ""}: ${r.qty} ${r.sku} marked Picked Up / Completed with no "[Lot ...]" in its Notes, so ${lots.tab ?? "FOAM LOTS"} wasn't changed. Add them to Shipped Out on the right lot.`,
          r.sku,
        );
      } else if (eligible && pid && stockedKeys.has(r.key)) {
        // The note goes on first, so a hiccup can never take the same line out of stock twice.
        const note = withMark(r.notes);
        const cells: Partial<Record<PendingCol, unknown>> = { notes: note };
        if (!r.closed && canWrite("closed")) cells.closed = sheetDate(today);
        const current: Partial<Record<PendingCol, unknown>> = { status: r.status, po: r.po, closed: r.closed ? sheetDate(r.closed) : "", notes: r.notes };
        const wcols = (["closed", "notes"] as PendingCol[]).filter((k) => canWrite(k) && k in cells).map((k) => c[k]!);
        for (const run of runs(wcols)) {
          await wb.write(tab, r.row, run[0], [run.map((col) => {
            const k = colKey.get(col)!;
            return k in cells ? cells[k] : current[k] ?? "";
          })]);
        }
        const what = `${r.order || "A line"}${r.customer ? ` (${r.customer})` : ""} marked Picked Up / Completed on the sheet: ${r.qty}`;
        if (lot !== undefined) {
          await db.rpc("inventory_lot_out", { p_lot: lot, p_qty: r.qty, p_message: `${what} taken out of lot ${r.lot || "(no lot #)"} (Shipped Out on ${lots.tab}).` });
        } else {
          await db.rpc("inventory_bump", { p_branch: branch, p_product: pid, p_delta: -r.qty, p_kind: "sheet", p_message: `${what} taken out of stock.` });
        }
        sum.sheet_closed++;
      }
    }
    nextSeen[fp] = r.kind || "blank";
  }
  await db.from("inventory_sheets").update({ row_seen: nextSeen }).eq("branch_id", branch);
  return { reserved, lotReserved };
}
