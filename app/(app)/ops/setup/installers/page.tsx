import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { loadSetup } from "@/lib/ops/setup-server";
import { TopBar } from "@/components/ui";
import { SetupSteps } from "@/components/ops/setup/steps";
import { InstallerSetup } from "@/components/ops/setup/installer-setup";

export const metadata = { title: "Set up your installers" };
export const dynamic = "force-dynamic";

/** Setup step 2 (0134): installers, what they do in a day, how they're paid, and their own logins. */
export default async function SetupInstallersPage() {
  const { supabase, ws } = await requireOps(opsCan.manage);
  await supabase.rpc("ops_crew_sync");
  const [s, { data: bco }] = await Promise.all([
    loadSetup(supabase, ws.company.id, ws.company.ops_settings),
    supabase.from("companies").select("ops_beta").eq("id", ws.company.id).maybeSingle<{ ops_beta: boolean }>(),
  ]);
  return (
    <main className="shell">
      <TopBar title="Set up your installers" back="/ops/setup/rigs" />
      <SetupSteps now="installers" done={s.done} />
      <p className="small muted" style={{ margin: 0 }}>
        Add everyone who goes out on jobs: what they do in a day and how they&apos;re paid. Each one can get their own login to clock in and out and fill in their work orders every day.
      </p>
      <InstallerSetup installers={s.installers} beta={!!bco?.ops_beta} next="/ops/setup/yields" />
    </main>
  );
}
