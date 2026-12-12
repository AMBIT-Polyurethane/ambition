import Link from "next/link";
import { requireTakeoff } from "@/lib/takeoff/access";
import { TopBar } from "@/components/ui";
import { QuickBidForm } from "@/components/takeoff/quick-bid";

export const metadata = { title: "Quick-Bid" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

/** Quick-Bid a metal building: square or rectangle, or a Quonset, from a handful of dimensions. */
export default async function QuickBidPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws, staff } = await requireTakeoff();
  // Same rule as the takeoff list: in a contractor's workspace unless AMBIT staff picked AMBIT's own (?ops=0).
  const inWs = Boolean(ws) && (!staff || sp.ops !== "0");
  const ops = staff && ws ? (inWs ? "1" : "0") : null;
  const lead = sp.lead && UUID.test(sp.lead) ? sp.lead : null;
  const [{ data: cos }, { data: L }] = await Promise.all([
    inWs
      ? supabase.from("ops_customers").select("name").eq("company_id", ws!.company.id).order("name").limit(2000)
      : supabase.from("companies").select("name").eq("active", true).order("name").limit(2000),
    lead && inWs ? supabase.from("ops_leads").select("title, customer:ops_customers(name), property:ops_properties(street, city, state, zip)").eq("id", lead).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const ld = L as unknown as { title: string | null; customer: { name: string } | null; property: { street: string | null; city: string | null; state: string | null; zip: string | null } | null } | null;
  const addr = ld?.property ? [ld.property.street, [ld.property.city, ld.property.state].filter(Boolean).join(", "), ld.property.zip].filter(Boolean).join(" ") : "";
  return (
    <main className="shell wide">
      <TopBar title="Quick-Bid" back={lead ? `/ops/leads/${lead}` : `/takeoff${ops ? `?ops=${ops}` : ""}`} />
      <p className="muted small" style={{ margin: 0 }}>
        A metal building from a handful of numbers: pick the shape, type the sizes, set the foam at the walls, roof and floor. The takeoff fills in as you type.
        Building from plans instead? <Link href={`/takeoff${ops ? `?ops=${ops}` : ""}#new`}>Start a plan takeoff</Link>.
      </p>
      <QuickBidForm
        info={{ name: ld?.title || ld?.customer?.name || "", customer: ld?.customer?.name ?? "", address: addr, due: "" }}
        customers={((cos ?? []) as { name: string }[]).map((c) => c.name)}
        ops={ops}
        lead={lead}
        then={sp.then === "quote" ? "quote" : null}
        canQuote={inWs}
      />
    </main>
  );
}
