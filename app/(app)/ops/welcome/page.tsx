import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CircleCheck } from "lucide-react";
import { requireActive } from "@/lib/session";
import { loadWorkspace } from "@/lib/ops/server";
import { currentOrigin } from "@/lib/origin";
import { InstallSteps } from "@/components/ops/install-steps";

export const metadata = { title: "Add AMBIT-OPS to your devices" };
export const dynamic = "force-dynamic";

/** Right after a beta login is made (0131): put AMBIT-OPS on their phone and computer, then go in. */
export default async function OpsWelcomePage() {
  const { supabase, profile } = await requireActive();
  const ws = await loadWorkspace(supabase, profile);
  if (!ws) redirect("/");
  const origin = await currentOrigin();
  const host = origin.replace(/^https?:\/\//, "");
  return (
    <main className="shell">
      <section className="beta-done col">
        <span className="beta-done-ic"><CircleCheck size={30} /></span>
        <div className="beta-kicker">YOU&apos;RE IN · {ws.brand.toUpperCase()}</div>
        <h1>Add AMBIT-OPS to your devices</h1>
        <p className="muted">
          Put AMBIT-OPS on your phone and your computer so it&apos;s one tap away. Do this on each device you&apos;ll use: open <b>{host}/ops</b> there, sign in, and
          follow the steps for that device.
        </p>
      </section>
      <InstallSteps />
      <Link href="/ops" className="btn block" style={{ marginTop: 18 }}>
        Open AMBIT-OPS <ArrowRight size={18} />
      </Link>
    </main>
  );
}
