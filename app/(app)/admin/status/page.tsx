import { redirect } from "next/navigation";
import { CircleAlert, CircleCheck, CircleDashed, CircleHelp } from "lucide-react";
import { requireEmployee } from "@/lib/session";
import { dateTime } from "@/lib/format";
import { loadHealth, type Check } from "@/lib/health";
import { TopBar } from "@/components/ui";
import { CheckNow } from "./check-now";

export const metadata = { title: "System status" };
export const dynamic = "force-dynamic";

const ICON = { ok: CircleCheck, down: CircleAlert, off: CircleDashed, unknown: CircleHelp };
const WORD = { ok: "Working", down: "DOWN", off: "Not set up", unknown: "Couldn't tell" };

/**
 * Admins: is everything the app runs on working? Checked every hour on its own (and the moment a Claude call is
 * turned away). Anything down emails, texts and notifies every admin, with the fix.
 */
export default async function SystemStatusPage() {
  const { profile } = await requireEmployee();
  if (profile.role !== "admin") redirect("/");
  const h = await loadHealth();
  const order: Check["key"][] = ["claude", "database", "email", "texting", "push"];
  const checks = (h?.checks ?? []).slice().sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return (
    <main className="shell">
      <TopBar title="System status" back="/admin" />
      <section className="card col" style={{ gap: 12 }}>
        <span className="small muted">
          The app checks these every hour, and right away when a Claude call is turned away. If one goes down, every admin gets an email, a text
          (if texts are on in Profile) and a phone notification with the fix, then a reminder every 6 hours until it&apos;s working again.
        </span>
        <CheckNow />
        <span className="tiny faint">{h?.at ? `Last checked ${dateTime(h.at)}` : "Not checked yet. Tap Check everything now."}</span>
      </section>
      {checks.map((c) => {
        const I = ICON[c.state];
        const since = h?.down[c.key]?.since;
        return (
          <section key={c.key} className={`card col health-${c.state}`} style={{ gap: 6 }}>
            <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
              <I size={22} className="health-ic" aria-hidden="true" />
              <div className="col grow" style={{ gap: 4, minWidth: 0 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <b>{c.label}</b>
                  <span className={`pill ${c.state === "ok" ? "ok" : c.state === "down" ? "red" : "grey"}`}>{WORD[c.state]}</span>
                </div>
                <span className="small">{c.detail}{since ? ` Down since ${dateTime(since)}.` : ""}</span>
                {c.state === "down" && c.fix ? <span className="small"><b>How to fix:</b> {c.fix}</span> : null}
              </div>
            </div>
          </section>
        );
      })}
    </main>
  );
}
