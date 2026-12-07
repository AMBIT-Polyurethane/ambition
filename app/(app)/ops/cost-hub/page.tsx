import { CircleAlert, CircleCheck } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { loadCostBook, loadServices } from "@/lib/ops/cost-hub-server";
import { TopBar } from "@/components/ui";
import { CostHub, CostHubStart } from "@/components/ops/cost-hub/hub";
import { HUB_TABS as TABS, type HubTab as TabKey } from "@/lib/ops/cost-hub";

export const metadata = { title: "Cost HUB" };
export const dynamic = "force-dynamic";

/** AMBIT-OPS Cost HUB (0136): labor and material costs that every takeoff and quote prices itself from. */
export default async function CostHubPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.costing);
  const [book, services] = await Promise.all([loadCostBook(supabase, ws.company.id), loadServices(supabase, ws.company.id)]);
  // Built-in tabs, plus one per category of their own ("cat:<key>").
  const ownCat = sp.tab?.startsWith("cat:") && (ws.settings.product_categories ?? []).some((c) => `cat:${c.key}` === sp.tab);
  const tab = (TABS.some((t) => t.key === sp.tab) || ownCat ? sp.tab : "foam") as TabKey | `cat:${string}`;
  const canEdit = opsCan.manage(ws.role);
  const own = ((ws.company.ops_settings ?? {}) as { cost_hub_labor?: string }).cost_hub_labor === "own";
  return (
    <main className="shell wide">
      <TopBar title="Cost HUB" back="/ops/settings" />
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}
      <p className="small muted" style={{ margin: 0 }}>
        Your labor and material costs. Every takeoff and quote prices itself from here: what you pay for each product, how you stock it, what your crew costs to install it, waste and your margin. The customer sees the price, never the cost.
      </p>
      {book.ready ? <CostHub book={book} tab={tab} base="/ops/cost-hub" canEdit={canEdit} own={own} services={services} areas={ws.settings.work_areas} supplier={ws.supplier?.short ?? null} categories={ws.settings.product_categories} /> : canEdit ? <CostHubStart /> : <div className="card small muted">The owner or office hasn&apos;t set up the Cost HUB yet.</div>}
    </main>
  );
}
