import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { branchStock } from "@/lib/inventory/view";
import { soldByProduct } from "@/lib/inventory/reorder";
import { inventoryBranches } from "@/lib/widgets";
import { DEFAULT_LEAD, SAFETY_DAYS, SOLD_DAYS, suggestRopLead } from "@/lib/purchasing";
import { fillReorderPoints } from "../actions";

export const metadata = { title: "Reorder points" };
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Reorder points for every item at every location: suggested from sales and lead time, filled in with one click. */
export default async function ReorderPointsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireAdmin();
  const branches = await inventoryBranches(supabase, profile, { all: true });
  const data = await Promise.all(
    branches.map(async (b) => {
      const [rows, sold] = await Promise.all([branchStock(supabase, b.id), soldByProduct(supabase, b.id, SOLD_DAYS)]);
      const list = rows.map((r) => ({ ...r, sold: sold.get(r.product_id) ?? 0, sug: suggestRopLead(sold.get(r.product_id) ?? 0, r.lead_days) }));
      return { b, list, set: list.filter((r) => r.reorder_point !== null).length, blank: list.filter((r) => r.reorder_point === null) };
    }),
  );
  const pick = data.find((d) => d.b.id === sp.b) ?? data[0];
  const all = data.reduce((t, d) => t + d.list.length, 0);
  const set = data.reduce((t, d) => t + d.set, 0);
  const preview = pick ? [...pick.blank].sort((a, z) => z.sug - a.sug || a.sku.localeCompare(z.sku)) : [];

  return (
    <main className="shell wide">
      <TopBar title="Reorder points" back="/inventory/purchasing" />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}

      <section className="card col" style={{ gap: 8 }}>
        <b style={{ fontSize: 18 }}>{set.toLocaleString()} of {all.toLocaleString()} items have a reorder point</b>
        <p className="small muted" style={{ margin: 0 }}>
          When an item&apos;s available stock (plus what&apos;s on order) drops to its reorder point, it shows as <b>Low</b> and gets ticked on the next PO to its vendor.
          The suggestion covers what sold during the vendor&apos;s lead time plus {SAFETY_DAYS} days, from the last {SOLD_DAYS} days of orders in A.I. (lead time {DEFAULT_LEAD} days when it isn&apos;t set). Items that didn&apos;t sell get 0: reorder when it runs out.
        </p>
        <form action={fillReorderPoints} className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <input type="hidden" name="branch" value="all" />
          <Submit className="btn" pendingText="Filling in…">Fill in every blank reorder point ({(all - set).toLocaleString()})</Submit>
          <label className="check small"><input type="checkbox" name="replace" value="1" /><span>Also replace the ones already set</span></label>
        </form>
        <span className="tiny faint">You can change any of them later on Inventory › Stock › Set reorder points.</span>
      </section>

      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Location</th><th className="num">Items</th><th className="num">Set</th><th className="num">Blank</th><th /></tr></thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.b.id} className={d.blank.length ? "hl" : ""}>
                <td><Link href={`/inventory/purchasing/reorder-points?b=${d.b.id}`}>{d.b.name}</Link></td>
                <td className="num">{d.list.length}</td>
                <td className="num">{d.set}</td>
                <td className="num">{d.blank.length}</td>
                <td className="num">
                  {d.blank.length ? (
                    <form action={fillReorderPoints}>
                      <input type="hidden" name="branch" value={d.b.id} />
                      <Submit className="btn sm dark" pendingText="Filling in…">Fill in {d.b.name}</Submit>
                    </form>
                  ) : <span className="pill ok">All set</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pick && preview.length ? (
        <section className="card col" style={{ gap: 8 }}>
          <b>What {pick.b.name} would get · {preview.length} blank</b>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>SKU</th><th>Item</th><th>Vendor</th><th className="num">Lead days</th><th className="num">Sold {SOLD_DAYS}d</th><th className="num">On hand</th><th className="num">Suggested</th></tr></thead>
              <tbody>
                {preview.slice(0, 300).map((r) => (
                  <tr key={r.product_id}>
                    <td><b>{r.sku}</b></td>
                    <td>{r.name}</td>
                    <td>{r.vendor ?? <span className="faint">–</span>}</td>
                    <td className="num">{r.lead_days ?? <span className="faint">{DEFAULT_LEAD}*</span>}</td>
                    <td className="num">{Math.round(r.sold * 100) / 100}</td>
                    <td className="num">{r.on_hand ?? "–"}</td>
                    <td className="num"><b>{r.sug}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.length > 300 ? <span className="tiny faint">Showing 300 of {preview.length}.</span> : null}
        </section>
      ) : null}
    </main>
  );
}
