import { CircleAlert } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { loadSetup } from "@/lib/ops/setup-server";
import { TopBar } from "@/components/ui";
import { SetupSteps } from "@/components/ops/setup/steps";
import { RigSetup } from "@/components/ops/setup/rig-setup";
import { RigEquipment } from "@/components/ops/equipment/rig-equipment";
import { loadRigEquipment } from "@/lib/ops/equipment-server";

export const metadata = { title: "Set up your rigs" };
export const dynamic = "force-dynamic";

/** Setup step 1 (0134): every truck, its machines and its daily output. */
export default async function SetupRigsPage() {
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  const [s, eq] = await Promise.all([loadSetup(supabase, ws.company.id, ws.company.ops_settings), loadRigEquipment(supabase, ws.company.id)]);
  return (
    <main className="shell">
      <TopBar title="Set up your rigs" back="/ops" />
      <SetupSteps now="rigs" done={s.done} />
      {s.needsUpdate ? <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none" }} /><span>Rig setup needs database update 0134 first.</span></div> : null}
      <p className="small muted" style={{ margin: 0 }}>
        Add each truck you send out: what it is, the machines on it and how much it does in a day. The schedule uses this to recommend which rig and crew to send to each job.
      </p>
      <RigSetup rigs={s.rigs} next="/ops/setup/installers" />
      {eq && s.rigs.length ? <RigEquipment rigs={s.rigs.map((r) => ({ id: r.id, name: r.name }))} equipment={eq.equipment} custom={eq.custom} /> : null}
    </main>
  );
}
