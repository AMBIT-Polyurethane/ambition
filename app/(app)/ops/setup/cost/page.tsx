import { ArrowRight, CircleAlert } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { loadSetup } from "@/lib/ops/setup-server";
import { loadCostBook, loadServices } from "@/lib/ops/cost-hub-server";
import { Submit } from "@/components/forms";
import { TopBar } from "@/components/ui";
import { SetupSteps } from "@/components/ops/setup/steps";
import { CostHub, CostHubStart } from "@/components/ops/cost-hub/hub";
import { HUB_TABS as TABS, type HubTab as TabKey } from "@/lib/ops/cost-hub";
import { finishCostSetup } from "../../cost-hub/actions";

export const metadata = { title: "Your Cost HUB" };
export const dynamic = "force-dynamic";

/** Setup step 4 (0136): labor and material costs, before the onboarding call. */
export default async function SetupCostPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.manage);
  const [s, book, services] = await Promise.all([loadSetup(supabase, ws.company.id, ws.company.ops_settings), loadCostBook(supabase, ws.company.id), loadServices(supabase, ws.company.id)]);
  // Built-in tabs, plus one per category of their own ("cat:<key>").
  const ownCat = sp.tab?.startsWith("cat:") && (ws.settings.product_categories ?? []).some((c) => `cat:${c.key}` === sp.tab);
  const tab = (TABS.some((t) => t.key === sp.tab) || ownCat ? sp.tab : "foam") as TabKey | `cat:${string}`;
  const own = ((ws.company.ops_settings ?? {}) as { cost_hub_labor?: string }).cost_hub_labor === "own";
  return (
    <main className="shell wide">
      <TopBar title="Your labor and material costs" back="/ops/setup/yields" />
      <SetupSteps now="cost" done={s.done} />
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}
      {book.ready ? (
        <>
          <CostHub book={book} tab={tab} base="/ops/setup/cost" canEdit own={own} services={services} areas={ws.settings.work_areas} supplier={ws.supplier?.short ?? null} categories={ws.settings.product_categories} />
          <form action={finishCostSetup} className="col setup-finish" style={{ gap: 6, alignItems: "flex-start" }}>
            <Submit className="btn" pendingText="Saving…">Save and continue <ArrowRight size={17} /></Submit>
          </form>
        </>
      ) : (
        <CostHubStart />
      )}
    </main>
  );
}
