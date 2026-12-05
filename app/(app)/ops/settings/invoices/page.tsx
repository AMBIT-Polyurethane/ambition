import { CircleCheck, Link2, Link2Off, Receipt, RefreshCw, TriangleAlert } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { termsText } from "@/lib/ops/billing";
import { getLink, incomeAccounts, linked, qboEnv, qboReady, qboSettingsOf } from "@/lib/ops/qbo";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { SettingsShell } from "@/components/ops/settings-shell";
import { Submit } from "@/components/forms";
import { disconnectQbo, saveInvoiceDefaults, saveQboSettings, sendEarlierToQbo, syncQboNow } from "../../invoices/qbo-actions";

export const metadata = { title: "Invoices & QuickBooks" };
export const dynamic = "force-dynamic";

const when = (d: string | null | undefined) => (d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) : "never");

export default async function InvoiceSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { ws } = await requireOps(opsCan.billing);
  const s = ws.settings;
  const ready = qboReady() && serviceReady();
  const db = serviceReady() ? serviceClient() : null;
  const link = db ? await getLink(db, ws.company.id).catch(() => null) : null;
  const on = ready && linked(link);
  const qs = qboSettingsOf(link?.settings);
  let accounts: { Id: string; Name: string }[] = [];
  let acctErr: string | null = null;
  if (on && db) {
    try {
      accounts = await incomeAccounts(db, link!);
    } catch (e) {
      acctErr = e instanceof Error ? e.message : String(e);
    }
  }
  const { count: leftOut } = on && db ? await db.from("ops_invoices").select("id", { count: "exact", head: true }).eq("company_id", ws.company.id).is("qbo_id", null).eq("qbo_sync", "off").in("status", ["sent", "partial", "paid"]) : { count: 0 };
  const { data: logRows } = db && link ? await db.from("ops_qbo_log").select("at, kind, ok, message").eq("company_id", ws.company.id).order("at", { ascending: false }).limit(15) : { data: [] };
  const logs = (logRows ?? []) as { at: string; kind: string; ok: boolean; message: string | null }[];
  const terms = [0, 10, 15, 30, 45, 60];

  return (
    <SettingsShell title="Invoices & QuickBooks" sp={sp}>
      <section className="card col" style={{ gap: 12 }}>
        <b><Receipt size={18} style={{ verticalAlign: -3, marginRight: 6 }} />New invoices</b>
        <form action={saveInvoiceDefaults} className="col" style={{ gap: 10 }}>
          <label className="field">
            <span className="label">Payment terms</span>
            <select className="input sm" name="terms" defaultValue={String(s.invoice_terms_days)} style={{ maxWidth: 240 }}>
              {[...new Set([...terms, s.invoice_terms_days])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{termsText(d)}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="label">How to pay (on every invoice)</span>
            <textarea className="textarea" name="note" rows={4} maxLength={1500} defaultValue={s.invoice_note} placeholder={"Checks payable to Your Company LLC, 123 Main St, Austin TX 78701.\nCards: use Pay online, or call the office."} />
          </label>
          <Submit className="btn sm" pendingText="Saving…">Save</Submit>
        </form>
        <span className="tiny faint">Each invoice can still change its own terms while it&apos;s a draft.</span>
      </section>

      <section className="card col" style={{ gap: 12 }}>
        <div className="row between" style={{ gap: 8 }}>
          <b>QuickBooks Online</b>
          {on ? <span className="pill ok"><CircleCheck size={11} /> Connected</span> : <span className="pill grey">Not connected</span>}
        </div>
        {!ready ? (
          <span className="small muted">QuickBooks isn&apos;t switched on in the app yet. AMBIT sets this up once for everyone; then a Connect button shows here.</span>
        ) : !on ? (
          <>
            <span className="small muted">
              Connect your own QuickBooks Online company. Then every invoice goes to QuickBooks when you send it (its customer too), payments you record here go over, and payments received in QuickBooks (checks entered there, or paid online) come back here on their own. You sign in on Intuit&apos;s page; AMBIT never sees your QuickBooks password, and you can disconnect any time.
            </span>
            {link?.last_error ? <div className="alert warn small"><TriangleAlert size={15} style={{ flex: "none", marginTop: 1 }} /><span>{link.last_error}</span></div> : null}
            <a className="btn" href="/api/ops/qbo/connect" style={{ alignSelf: "flex-start" }}><Link2 size={16} /> Connect QuickBooks</a>
            {qboEnv() === "sandbox" ? <span className="tiny warn-text">Test mode: this connects Intuit sandbox (test) companies only.</span> : null}
          </>
        ) : (
          <>
            <div className="inv-qbo-facts small">
              <span><i>Company</i><b>{link!.qbo_company ?? "QuickBooks company"}</b>{link!.env === "sandbox" ? <span className="pill warn" style={{ marginLeft: 6 }}>Test company</span> : null}</span>
              <span><i>Connected</i>{when(link!.connected_at)}{link!.connected_by_name ? ` by ${link!.connected_by_name}` : ""}</span>
              <span><i>Last checked</i>{when(link!.last_sync_at)}</span>
            </div>
            {link!.last_error ? <div className="alert warn small"><TriangleAlert size={15} style={{ flex: "none", marginTop: 1 }} /><span>{link!.last_error}</span></div> : null}
            <form action={saveQboSettings} className="col" style={{ gap: 8 }}>
              <label className="check"><input type="checkbox" name="invoices" defaultChecked={qs.invoices} /> Send invoices to QuickBooks when they&apos;re sent</label>
              <label className="check"><input type="checkbox" name="payments_out" defaultChecked={qs.payments_out} /> Send payments recorded here to QuickBooks</label>
              <label className="check"><input type="checkbox" name="payments_in" defaultChecked={qs.payments_in} /> Bring payments received in QuickBooks back here</label>
              <label className="field">
                <span className="label">Income account for these sales</span>
                {accounts.length ? (
                  <select className="input sm" name="income_account" defaultValue={link!.income_account ?? ""} style={{ maxWidth: 360 }}>
                    {!link!.income_account ? <option value="">Pick it for me (Services, or Sales)</option> : null}
                    {accounts.map((a) => <option key={a.Id} value={a.Id}>{a.Name}</option>)}
                  </select>
                ) : (
                  <span className="small muted">{link!.income_account_name ?? "Picked the first time an invoice goes over (Services, or Sales)."}{acctErr ? ` (Couldn't load the list: ${acctErr})` : ""}</span>
                )}
                <span className="tiny faint">Invoice lines go to QuickBooks as the item &quot;Insulation Services&quot; on this account (the line descriptions keep the details).</span>
              </label>
              <Submit className="btn sm" pendingText="Saving…">Save</Submit>
            </form>
            {leftOut ? (
              <div className="alert info small col" style={{ gap: 8, alignItems: "flex-start" }}>
                <span>{leftOut} invoice{leftOut === 1 ? " was" : "s were"} sent before QuickBooks was connected, so {leftOut === 1 ? "it isn't" : "they aren't"} in QuickBooks from here. If you didn&apos;t type {leftOut === 1 ? "it" : "them"} into QuickBooks yourself, send {leftOut === 1 ? "it" : "them"} now (with {leftOut === 1 ? "its" : "their"} payments).</span>
                <form action={sendEarlierToQbo}><Submit className="btn sm dark" pendingText="Sending…">Send {leftOut === 1 ? "it" : `all ${leftOut}`} to QuickBooks</Submit></form>
              </div>
            ) : null}
            <div className="row wrap" style={{ gap: 8 }}>
              <form action={syncQboNow}><Submit className="btn sm dark" pendingText="Syncing…"><RefreshCw size={14} /> Sync now</Submit></form>
              <form action={disconnectQbo}><Submit className="btn sm ghost danger-text" pendingText="…"><Link2Off size={14} /> Disconnect</Submit></form>
            </div>
          </>
        )}
        {logs.length ? (
          <details className="inv-qbo-log">
            <summary className="small">What happened lately</summary>
            <div className="col" style={{ gap: 4, marginTop: 8 }}>
              {logs.map((l, k) => (
                <div key={k} className={`row small${l.ok ? "" : " warn-text"}`} style={{ gap: 8 }}>
                  <span className="faint nowrap">{when(l.at)}</span>
                  <span>{l.message}</span>
                </div>
              ))}
            </div>
          </details>
        ) : null}
      </section>

      <section className="card col" style={{ gap: 6 }}>
        <b>Coming next to QuickBooks</b>
        <span className="small muted">Crew members as employees, and the hours from work orders as timesheets for payroll.</span>
      </section>
    </SettingsShell>
  );
}
