import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { JoinWait } from "./wait";

export const metadata = { title: "View as contractor" };
export const dynamic = "force-dynamic";

/** 0157: waiting for the contractor to let AMBIT into their AMBIT-OPS (the pop-up on their screen). */
export default async function JoinPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile } = await requireAdmin();
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) notFound();
  const { data } = await supabase.rpc("ops_join_check", { p_id: n });
  if (!data) notFound();
  const d = data as { status: string; company: string; company_id: string };
  return (
    <main className="shell">
      <TopBar title="View as contractor" back="/admin/ops" />
      <JoinWait id={n} company={d.company} companyId={d.company_id} first={d.status} me={(profile.full_name || "AMBIT").split(" ")[0]} />
    </main>
  );
}
