import Link from "next/link";
import { CircleAlert, CircleCheck, PlugZap } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { dateShort } from "@/lib/format";
import { siteUrl } from "@/lib/env";
import { getForm, proservReady, type ProjectRow } from "@/lib/proserv/api";
import { OFFER_NAMES, STATUSES, money } from "@/lib/proserv/types";
import { markBilled, savePrices } from "./actions";
import { isDesk } from "@/lib/proserv/desk";

export const metadata = { title: "Pro Serv" };
export const dynamic = "force-dynamic";

// Admin > Pro Serv: the connection to the design partner, AMBIT's price for each service, and what to bill.
export default async function AdminProServPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const ready = proservReady();
  const hooked = Boolean(process.env.PRORATE_WEBHOOK_SECRET?.trim());
  let offers: { key: string; name: string }[] = Object.entries(OFFER_NAMES).map(([key, name]) => ({ key, name }));
  let conn = "";
  if (ready) {
    try {
      const f = await getForm();
      if (f.offers.length) offers = f.offers.map((o) => ({ key: o.key, name: o.name }));
      conn = `Connected: ${f.offers.length} services, ${f.intake.reduce((a, s) => a + s.fields.length, 0)} questions on the data collection form.`;
    } catch (e) {
      conn = `Not working: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  const [{ data: priceRows, error: pe }, { data: projRows }, { data: costRows, error: ce }, desk] = await Promise.all([
    supabase.from("proserv_prices").select("offer, name, price, updated_at, updated_by"),
    supabase.from("proserv_projects").select("*, company:companies(name)").neq("status", "draft").order("updated_at", { ascending: false }).limit(300),
    supabase.from("proserv_costs").select("offer, cost"),
    isDesk(supabase),
  ]);
  // The design partner's price to AMBIT (0168): admins only, never contractors.
  const costs = new Map(((costRows ?? []) as { offer: string; cost: number | null }[]).map((r) => [r.offer, r.cost]));
  const costsReady = !ce;
  const needsDb = !!pe && /proserv_prices|relation|schema cache/i.test(pe.message);
  const prices = new Map(((priceRows ?? []) as { offer: string; price: number | null; updated_at: string; updated_by: string | null }[]).map((r) => [r.offer, r]));
  type P = ProjectRow & { company: { name: string } | null };
  const projects = (projRows ?? []) as P[];
  const toBill = projects.filter((p) => p.status === "delivered" && !p.billed_at);
  const owed = toBill.reduce((a, p) => a + (p.price === null ? 0 : Number(p.price)), 0);
  const hook = `${siteUrl()}/api/prorate/webhook`;
  const names = (p: P) => p.offers.map((k) => p.price_detail.find((d) => d.offer === k)?.name ?? OFFER_NAMES[k] ?? k).join(" + ");

  return (
    <main className="shell">
      <TopBar title="Pro Serv" back="/admin" right={desk ? <Link href="/ops/pro-services" className="btn sm dark">Pro Services desk</Link> : undefined} />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}
      {needsDb ? <div className="alert err small" role="alert"><span>Pro Serv needs database update 0166 (supabase/migrations/0166_pro_serv.sql). Run it in Supabase, then refresh.</span></div> : null}

      <section className="card col" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 8, alignItems: "center" }}><PlugZap size={18} /><b>Connection</b></div>
        <span className="small">
          {ready ? conn : "Not connected yet. Add PRORATE_API_KEY in Vercel (Settings > Environment Variables), then Redeploy."}
        </span>
        <span className="small">
          Instant updates: {hooked ? "on (PRORATE_WEBHOOK_SECRET is set)." : "off. Give this address to the designers' Partner API panel, then add the webhook secret they give you as PRORATE_WEBHOOK_SECRET in Vercel:"}
        </span>
        {!hooked ? <code className="small" style={{ userSelect: "all", wordBreak: "break-all" }}>{hook}</code> : null}
        <span className="tiny faint">Statuses are also checked every 5 minutes, so nothing is missed without it. Contractors never see the designers&apos; name or prices.</span>
      </section>

      <section className="card col" style={{ gap: 10 }}>
        <b>AMBIT&apos;s price for each service</b>
        <span className="small muted">
          Contractor pays: what contractors are charged. They see it when they pick services, and each project keeps the price it was ordered at. Leave one blank to not show a price.
          {costsReady ? " Pro-Rate charges AMBIT: what AMBIT owes the designers for each one (never shown to contractors). Each project keeps the cost it was ordered at." : ""}
        </span>
        {!costsReady ? <span className="tiny faint">Pro-Rate&apos;s cost to AMBIT can be added here after database update 0168.</span> : null}
        <form action={savePrices} className="col" style={{ gap: 10 }}>
          {offers.map((o) => {
            const r = prices.get(o.key);
            return (
              <label key={o.key} className="row between" style={{ gap: 12, alignItems: "center" }}>
                <span className="col tight"><b className="small">{o.name}</b>{r?.updated_by ? <span className="tiny faint">Set by {r.updated_by}, {dateShort(r.updated_at)}</span> : null}</span>
                <input type="hidden" name={`name:${o.key}`} value={o.name} />
                <span className="row" style={{ gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                  <span className="col tight">
                    <span className="tiny faint">Contractor pays</span>
                    <span className="fx-affix" style={{ width: 140 }}><span>$</span><input className="input" name={`price:${o.key}`} inputMode="decimal" defaultValue={r?.price === null || r?.price === undefined ? "" : String(Number(r.price))} placeholder="Not set" aria-label={`${o.name} price`} /></span>
                  </span>
                  {costsReady ? (
                    <span className="col tight">
                      <span className="tiny faint">Pro-Rate charges AMBIT</span>
                      <span className="fx-affix" style={{ width: 140 }}><span>$</span><input className="input" name={`cost:${o.key}`} inputMode="decimal" defaultValue={costs.get(o.key) === null || costs.get(o.key) === undefined ? "" : String(Number(costs.get(o.key)))} placeholder="Not set" aria-label={`${o.name} cost to AMBIT`} /></span>
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
          <Submit className="btn sm" pendingText="Saving…">Save prices</Submit>
        </form>
      </section>

      <div className="eyebrow">To bill · {toBill.length}{owed ? ` · ${money(owed)}` : ""}</div>
      {toBill.length ? (
        <div className="list">
          {toBill.map((p) => (
            <div key={p.id} className="item">
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row between" style={{ gap: 8 }}><span className="t ellipsis">{p.company?.name ?? "Contractor"} · {p.plan_name || p.address}</span><b>{p.price === null ? "No price" : money(Number(p.price))}</b></div>
                <div className="s ellipsis">{names(p)} · delivered {dateShort(p.delivered_at ?? p.updated_at)}{p.created_by_name ? ` · ordered by ${p.created_by_name}` : ""}</div>
              </div>
              <form action={markBilled} className="row" style={{ gap: 6 }}>
                <input type="hidden" name="id" value={p.id} />
                <input className="input sm" name="note" placeholder="Invoice #" aria-label="Invoice number" style={{ width: 110 }} />
                <Submit className="btn sm" pendingText="…">Billed</Submit>
              </form>
            </div>
          ))}
        </div>
      ) : (
        <div className="card small muted">Nothing delivered is waiting to be billed.</div>
      )}

      <div className="eyebrow">All projects</div>
      {projects.length ? (
        <div className="list">
          {projects.map((p) => (
            <div key={p.id} className="item">
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row between" style={{ gap: 8 }}>
                  <span className="t ellipsis">{p.company?.name ?? "Contractor"} · {p.plan_name || p.address}</span>
                  <span className={p.open_questions ? "pill pv-pill-ask" : p.status === "delivered" ? "pill ok" : "pill warn"}>{p.open_questions ? "Waiting on contractor" : STATUSES[p.status]?.label ?? p.status}</span>
                </div>
                <div className="s ellipsis">{names(p)}{p.price !== null ? ` · ${money(Number(p.price))}` : ""} · started {dateShort(p.created_at)}</div>
                {p.billed_at ? (
                  <form action={markBilled} className="tiny faint row" style={{ gap: 6, alignItems: "center" }}>
                    <span>Billed {dateShort(p.billed_at)}{p.bill_note ? ` · ${p.bill_note}` : ""}{p.billed_by_name ? ` · ${p.billed_by_name}` : ""}</span>
                    <input type="hidden" name="id" value={p.id} /><input type="hidden" name="undo" value="1" />
                    <button type="submit" className="linkbtn tiny">Undo</button>
                  </form>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card small muted">No projects yet. Contractors order them from AMBIT-OPS › Pro Serv. <Link href="/admin/ops">AMBIT-OPS workspaces</Link></div>
      )}
    </main>
  );
}
