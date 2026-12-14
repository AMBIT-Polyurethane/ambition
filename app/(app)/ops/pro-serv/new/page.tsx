import { CircleAlert } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { TopBar } from "@/components/ui";
import { getForm, proservReady } from "@/lib/proserv/api";
import { NewProject } from "@/components/ops/proserv/new-project";
import type { ProForm } from "@/lib/proserv/types";

export const metadata = { title: "New Pro Serv project" };
export const dynamic = "force-dynamic";

export default async function NewProServPage() {
  const { supabase } = await requireOps(opsCan.proServOrder);
  let form: ProForm | null = null;
  let problem = "";
  if (!proservReady()) problem = "Pro Serv is being set up by AMBIT. You'll be able to order projects here soon.";
  else {
    try {
      form = await getForm();
    } catch (e) {
      problem = e instanceof Error ? e.message : "Pro Serv couldn't be reached. Try again in a minute.";
    }
  }
  const { data: priceRows } = await supabase.from("proserv_prices").select("offer, price");
  const prices: Record<string, number | null> = {};
  for (const r of (priceRows ?? []) as { offer: string; price: number | null }[]) prices[r.offer] = r.price === null ? null : Number(r.price);
  return (
    <main className="shell">
      <TopBar title="Create New Project" back="/ops/pro-serv" />
      {problem || !form ? (
        <div className="alert warn" role="status"><CircleAlert size={18} style={{ flex: "none" }} /><span>{problem}</span></div>
      ) : (
        <NewProject form={form} prices={prices} />
      )}
    </main>
  );
}
