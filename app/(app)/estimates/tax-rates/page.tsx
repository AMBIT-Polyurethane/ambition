import { redirect } from "next/navigation";
import { requireEmployee } from "@/lib/session";
import { can, canEstimate } from "@/lib/access";
import type { TaxRate } from "@/lib/estimates";
import { TopBar } from "@/components/ui";
import { TaxRates } from "@/components/estimates/tax-rates";
import { TaxImport } from "@/components/estimates/tax-import";
import { dateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sales tax rates" };

/** The sales tax rates estimates use (pickup location, ZIP, state). */
export default async function TaxRatesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const zq = String(sp.zip ?? "").replace(/\D/g, "").slice(0, 5);
  const { supabase, profile } = await requireEmployee();
  const edit = profile.role === "admin" || can(profile, "credit_check");
  if (!edit && !canEstimate(profile)) redirect("/");
  // Locations and states in full; ZIPs (thousands once Avalara's tables are in) only when looked up.
  const [{ data: rates, error }, { data: zips }, { count: zipCount }, { data: branches }, { data: log }] = await Promise.all([
    supabase.from("tax_rates").select("*").neq("kind", "zip").order("kind").order("key"),
    zq.length >= 3 ? supabase.from("tax_rates").select("*").eq("kind", "zip").like("key", `${zq}%`).order("key").limit(60) : Promise.resolve({ data: [] }),
    supabase.from("tax_rates").select("id", { count: "exact", head: true }).eq("kind", "zip"),
    supabase.from("branches").select("id, name, state").eq("active", true).order("sort"),
    supabase.from("app_settings").select("value").eq("key", "tax_import_log").maybeSingle<{ value: { state: string; file: string; rows: number; at: string; by: string }[] }>(),
  ]);
  const order = { branch: 0, zip: 1, state: 2 } as const;
  const list = ([...((rates ?? []) as TaxRate[]), ...((zips ?? []) as TaxRate[])]).sort((a, b) => order[a.kind] - order[b.kind] || a.key.localeCompare(b.key));
  const imports = (log?.value ?? []).slice(0, 8);
  return (
    <main className="shell">
      <TopBar title="Sales tax rates" back="/estimates" />
      <p className="small muted" style={{ marginTop: 0 }}>
        Estimates add sales tax from this table: a <b>pickup</b> uses its AMBIT location&apos;s rate; a <b>delivery</b> uses its ZIP&apos;s rate, or else its state&apos;s. Customers with a current tax exemption certificate pay none.
      </p>
      {error ? <div className="alert warn small">Tax rates need database update 0108 first (Supabase &gt; SQL Editor).</div> : (
        <>
          {edit ? <TaxImport /> : null}
          <section className="card col" style={{ gap: 8 }}>
            <div className="row between wrap" style={{ gap: 8 }}>
              <b>{(zipCount ?? 0).toLocaleString("en-US")} ZIP rates loaded</b>
              <form action="/estimates/tax-rates" className="row" style={{ gap: 6 }}>
                <input className="input sm" name="zip" defaultValue={zq} inputMode="numeric" placeholder="Look up a ZIP (or its first 3 digits)" aria-label="Look up a ZIP" style={{ width: 240 }} />
                <button type="submit" className="b2 quiet sm">Look up</button>
              </form>
            </div>
            {imports.length ? (
              <span className="tiny faint">
                Last loaded: {imports.map((i) => `${i.state || "?"} ${i.rows.toLocaleString("en-US")} ZIPs (${dateTime(i.at)})`).join(" · ")}
              </span>
            ) : <span className="tiny faint">None loaded from Avalara yet.</span>}
            {zq && zq.length < 3 ? <span className="tiny faint">Type at least 3 digits.</span> : null}
            {zq.length >= 3 && !(zips ?? []).length ? <span className="small">No rate for ZIPs starting {zq}. A delivery there uses its state&apos;s rate.</span> : null}
          </section>
          <TaxRates rates={list} branches={(branches ?? []) as { id: string; name: string; state: string }[]} canEdit={edit} />
        </>
      )}
    </main>
  );
}
