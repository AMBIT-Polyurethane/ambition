import { CircleAlert, CircleCheck, Lock, Plug, RefreshCw } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { qboEnv, qboReady } from "@/lib/ops/qbo";
import { ambitLinked, getAmbitLink, latestCheck } from "@/lib/qbo-ambit";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { QboReport } from "@/components/admin/qbo-report";
import { disconnect, runCheck, saveLocations } from "./actions";

export const metadata = { title: "QuickBooks" };
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const when = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const day = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" }) : "");

/** Admins: AMBIT's own QuickBooks (0148). Read-only for now: connect, then see where A.I. and QuickBooks disagree. */
export default async function AdminQuickBooks({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const ready = qboReady() && serviceReady();
  const db = serviceReady() ? serviceClient() : null;
  const [link, check, branchRes] = await Promise.all([
    db ? getAmbitLink(db).catch(() => null) : null,
    db ? latestCheck(db).catch(() => null) : null,
    supabase.from("branches").select("id, name").order("sort"),
  ]);
  const branches = (branchRes.data ?? []) as { id: string; name: string }[];
  const on = ambitLinked(link);
  const practice = (on ? link.env : qboEnv()) === "sandbox";

  return (
    <main className="shell wide">
      <TopBar title="QuickBooks" back="/admin" />
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}

      <section className="card col qb-a-card">
        <div className="qb-a-head">
          <span className="qb-a-ic" aria-hidden="true"><Plug size={20} /></span>
          <div className="grow">
            <b>{on ? link.qbo_company || "AMBIT's QuickBooks" : "AMBIT's QuickBooks"}</b>
            <div className="small muted">
              {on ? `Connected by ${link.connected_by_name || "an admin"} · ${when(link.connected_at)}` : "Not connected"}
            </div>
          </div>
          {on ? <span className={`pill ${practice ? "info" : "ok"}`}>{practice ? "Practice company" : "Live"}</span> : null}
          <span className="pill grey"><Lock size={12} /> Read-only</span>
        </div>

        <ul className="qb-a-rules small">
          <li><b>A.I. only reads QuickBooks.</b> It never changes a price, a stock count, a customer or an invoice in QuickBooks.</li>
          <li><b>QuickBooks never changes A.I.</b> Differences show up below for a person to fix.</li>
          <li>
            <b>Old invoices never go over.</b>{" "}
            {on && link.start_at
              ? <>Start date: <b>{day(link.start_at)}</b>. When sending invoices is switched on later, only orders created after this date can go to QuickBooks.</>
              : "Connecting sets a start date. When sending invoices is switched on later, only orders created after it can go to QuickBooks."}
          </li>
        </ul>

        {!ready ? (
          <div className="alert warn small">
            <CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} />
            <span>
              The QuickBooks keys aren&apos;t in Vercel yet. Add <b>QBO_CLIENT_ID</b>, <b>QBO_CLIENT_SECRET</b> and <b>QBO_ENVIRONMENT</b> (Vercel › Settings ›
              Environment Variables), then push the app again.
            </span>
          </div>
        ) : !on ? (
          <div className="col" style={{ gap: 8 }}>
            <p className="small muted" style={{ margin: 0 }}>
              {practice
                ? "Practice mode: this connects Intuit's free practice company. Sign in on Intuit's page with the Intuit developer login."
                : "Whoever clicks Connect signs in on Intuit's page as an admin of AMBIT's QuickBooks (Al), then clicks Connect there."}
            </p>
            <a href="/api/ops/qbo/ambit" className="btn qb-a-go"><Plug size={16} /> Connect QuickBooks</a>
          </div>
        ) : (
          <div className="qb-a-acts">
            <form action={runCheck}>
              <Submit className="btn" pendingText="Checking… (up to a minute)"><RefreshCw size={15} /> Run the check</Submit>
            </form>
            <details className="qb-a-off">
              <summary className="btn dark sm">Disconnect</summary>
              <div className="small col" style={{ gap: 8, marginTop: 8 }}>
                <span className="muted">A.I. stops reading QuickBooks. Nothing in QuickBooks changes. You can connect again any time.</span>
                <form action={disconnect}><Submit className="btn sm dark" pendingText="Disconnecting…">Yes, disconnect</Submit></form>
              </div>
            </details>
          </div>
        )}
        {on && link.last_error ? (
          <div className="alert err small"><CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} /><span>{link.last_error} <span className="faint">({when(link.last_error_at)})</span></span></div>
        ) : null}
      </section>

      {check && on ? (
        <QboReport check={check} branches={branches} ranAt={when(check.ran_at)} saveLocations={saveLocations} />
      ) : on ? (
        <p className="small muted center" style={{ margin: 0 }}>Click <b>Run the check</b> to compare A.I. and QuickBooks.</p>
      ) : null}
    </main>
  );
}
