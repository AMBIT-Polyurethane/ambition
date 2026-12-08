import { ArrowLeft, ArrowRight, CircleCheck, Download, Link2, Link2Off, Receipt, RefreshCw, TriangleAlert, Upload } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { termsText } from "@/lib/ops/billing";
import { getLink, incomeAccounts, linked, qboEnv, qboReady, qboSettingsOf } from "@/lib/ops/qbo";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { SettingsShell } from "@/components/ops/settings-shell";
import { Submit } from "@/components/forms";
import { disconnectQbo, importQboCustomers, importQboInvoices, importQboItems, saveInvoiceDefaults, saveQboSettings, sendCustomersToQbo, sendEarlierToQbo, sendItemsToQbo, syncQboNow } from "../../invoices/qbo-actions";

export const metadata = { title: "Invoices & QuickBooks" };
export const dynamic = "force-dynamic";
// The one-time "bring everything over" buttons can take a minute or two for a big QuickBooks company.
export const maxDuration = 300;

/** What syncs with QuickBooks: each item, each way (the boxes' names are the QboSettings keys). */
const ROWS: { label: string; hint: string; out: { key: string; text: string } | null; in: { key: string; text: string } | null }[] = [
  { label: "Customers", hint: "Matched by email or name, so nobody is doubled.", out: { key: "customers_out", text: "New and changed customers go to QuickBooks" }, in: { key: "customers_in", text: "New and changed QuickBooks customers come here" } },
  { label: "Invoices", hint: "Invoices made here stay yours; ones made in QuickBooks stay QuickBooks'.", out: { key: "invoices", text: "Invoices go to QuickBooks when you send them (with their customer)" }, in: { key: "invoices_in", text: "Invoices made in QuickBooks come here, with their payments" } },
  { label: "Payments", hint: "Checks, cards, ACH: recorded once, shown in both.", out: { key: "payments_out", text: "Payments you record here go to QuickBooks" }, in: { key: "payments_in", text: "Payments received in QuickBooks come here" } },
  { label: "Products and services", hint: "Your Cost HUB items, with your cost and your price.", out: { key: "items_out", text: "Cost HUB products and services go to QuickBooks" }, in: { key: "items_in", text: "New QuickBooks products and services come into your Cost HUB" } },
];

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
              Connect your own QuickBooks Online company, then tick what syncs, each way: customers, invoices, payments, and products and services. You can bring in your QuickBooks customers, open invoices and items in one click. You sign in on Intuit&apos;s page; AMBIT never sees your QuickBooks password, and you can disconnect any time.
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
            <form action={saveQboSettings} className="col" style={{ gap: 10 }}>
              <span className="small muted">Tick what you want to sync, each way. Changes move on their own every hour (payments right away), or press Sync now.</span>
              <div className="qbo-grid" role="table" aria-label="What syncs with QuickBooks">
                <div className="qbo-row head" role="row">
                  <span role="columnheader" />
                  <span role="columnheader"><ArrowRight size={13} style={{ verticalAlign: -2 }} /> To QuickBooks</span>
                  <span role="columnheader"><ArrowLeft size={13} style={{ verticalAlign: -2 }} /> From QuickBooks</span>
                </div>
                {ROWS.map((r) => (
                  <div key={r.label} className="qbo-row" role="row">
                    <span className="col tight" role="rowheader"><b>{r.label}</b><span className="tiny faint">{r.hint}</span></span>
                    {[r.out, r.in].map((c, i) =>
                      c ? (
                        <label key={c.key} className="check qbo-cell" role="cell">
                          <input type="checkbox" name={c.key} defaultChecked={qs[c.key as keyof typeof qs]} />
                          <span className="small">{c.text}</span>
                        </label>
                      ) : (
                        <span key={i} className="tiny faint" role="cell">–</span>
                      ),
                    )}
                  </div>
                ))}
                <div className="qbo-row soon" role="row">
                  <span className="col tight" role="rowheader"><b>Crew time</b><span className="tiny faint">Coming next</span></span>
                  <span className="tiny faint" role="cell">Crew members as employees, and work order hours as timesheets for payroll</span>
                  <span role="cell" />
                </div>
              </div>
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
            <div className="col qbo-once" style={{ gap: 8 }}>
              <b className="small">Bring everything over now (first time)</b>
              <span className="tiny faint">The boxes above move what&apos;s new or changed. These move what you already have, once, and tick the box so it keeps flowing.</span>
              <div className="row wrap" style={{ gap: 8 }}>
                <form action={importQboCustomers}><Submit className="btn sm dark" pendingText="Bringing them in…"><Download size={14} /> Bring in my QuickBooks customers</Submit></form>
                <form action={sendCustomersToQbo}><Submit className="btn sm dark" pendingText="Sending…"><Upload size={14} /> Send my customers to QuickBooks</Submit></form>
                <form action={importQboInvoices}><Submit className="btn sm dark" pendingText="Bringing them in…"><Download size={14} /> Bring in open QuickBooks invoices</Submit></form>
                <form action={importQboItems}><Submit className="btn sm dark" pendingText="Bringing them in…"><Download size={14} /> Bring in QuickBooks products and services</Submit></form>
                <form action={sendItemsToQbo}><Submit className="btn sm dark" pendingText="Sending…"><Upload size={14} /> Send my Cost HUB items to QuickBooks</Submit></form>
              </div>
            </div>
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

    </SettingsShell>
  );
}
