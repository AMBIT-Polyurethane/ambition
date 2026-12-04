import { ArrowRight, CircleAlert } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { loadSetup } from "@/lib/ops/setup-server";
import { Submit } from "@/components/forms";
import { TopBar } from "@/components/ui";
import { SetupSteps } from "@/components/ops/setup/steps";
import { saveYields } from "../actions";

export const metadata = { title: "Your bidding yields" };
export const dynamic = "force-dynamic";

/** Setup step 3 (0134): the yields quotes are figured at (board feet per set). */
export default async function SetupYieldsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.manage);
  const s = await loadSetup(supabase, ws.company.id, ws.company.ops_settings);
  return (
    <main className="shell">
      <TopBar title="Your bidding yields" back="/ops/setup/installers" />
      <SetupSteps now="yields" done={s.done} />
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}
      <form action={saveYields} className="card col" style={{ gap: 14 }}>
        <div className="grid2">
          <label className="field">
            <span className="label">Open cell: board feet per set</span>
            <input className="input" name="oc" inputMode="numeric" defaultValue={s.yields.oc} required />
          </label>
          <label className="field">
            <span className="label">Closed cell: board feet per set</span>
            <input className="input" name="cc" inputMode="numeric" defaultValue={s.yields.cc} required />
          </label>
        </div>
        <Submit className="btn" pendingText="Saving…">Save and continue <ArrowRight size={17} /></Submit>
      </form>
    </main>
  );
}
