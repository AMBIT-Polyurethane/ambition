import { LifeBuoy } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { SettingsShell } from "@/components/ops/settings-shell";
import { Submit } from "@/components/forms";
import { dateShort, dateTime } from "@/lib/format";
import { setSupport } from "../actions";

export const metadata = { title: "Let AMBIT help" };

/** One line of the log, in words (0157 adds the "View as contractor" calls). */
function logText(action: string, who: string | null) {
  const name = who ?? "Someone";
  const [kind, rest] = action.includes(": ") ? [action.slice(0, action.indexOf(": ")), action.slice(action.indexOf(": ") + 2)] : [action, ""];
  if (kind === "opened") return `${who ?? "AMBIT"} opened your workspace`;
  if (kind === "asked to join") return `${who ?? "AMBIT"} asked to join your workspace`;
  if (kind === "allowed call") return `${name} let ${rest} (AMBIT) join for a call`;
  if (kind === "declined call") return `${name} said not now to ${rest} (AMBIT)`;
  if (kind === "ended call") return rest === who ? `${rest} (AMBIT) left` : `${name} ended ${rest}'s visit`;
  if (kind === "turned off") return `${who ?? "You"} turned AMBIT help off`;
  return `${who ?? "You"} let AMBIT help (${action.replace("allowed ", "")})`;
}
export const dynamic = "force-dynamic";

export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps((r) => r === "owner");
  const { data: log } = await supabase.from("ops_support_log").select("id, staff_name, action, at").eq("company_id", ws.company.id).order("at", { ascending: false }).limit(50);
  const until = ws.company.ops_support_until && Date.parse(ws.company.ops_support_until) > Date.now() ? ws.company.ops_support_until : null;
  return (
    <SettingsShell title="Let AMBIT help" sp={sp}>
      <section className="card col" style={{ gap: 12 }}>
        <b><LifeBuoy size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Your workspace is private</b>
        <span className="small muted">
          Your customers, prices and jobs are yours. AMBIT can&apos;t see them unless you turn this on, for example so AMBIT can help you set up or fix something. On a call, AMBIT can also ask to join: a pop-up asks you (or your office manager) first, and the visit lasts until either of you ends it. Every visit shows below.
        </span>
        {until ? (
          <div className="alert ok small"><span>AMBIT can help until <b>{dateShort(until)}</b>.</span></div>
        ) : (
          <div className="alert info small"><span>AMBIT can&apos;t open your workspace right now.</span></div>
        )}
        <form action={setSupport} className="row wrap" style={{ gap: 8 }}>
          {until ? (
            <>
              <input type="hidden" name="days" value="0" />
              <Submit className="btn sm dark" pendingText="…">Turn off now</Submit>
            </>
          ) : (
            <>
              <select className="select sm" name="days" defaultValue="7" aria-label="For how long" style={{ maxWidth: 200 }}>
                <option value="1">For 1 day</option>
                <option value="7">For 7 days</option>
                <option value="30">For 30 days</option>
              </select>
              <Submit className="btn sm" pendingText="…">Let AMBIT help</Submit>
            </>
          )}
        </form>
      </section>
      <section className="col" style={{ gap: 8 }}>
        <div className="eyebrow">Visits and changes</div>
        {(log ?? []).length ? (
          <div className="list">
            {((log ?? []) as { id: number; staff_name: string | null; action: string; at: string }[]).map((l) => (
              <div key={l.id} className="item">
                <div className="grow">
                  <div className="t">{logText(l.action, l.staff_name)}</div>
                  <div className="s">{dateTime(l.at)}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <span className="small muted">No visits yet.</span>
        )}
      </section>
    </SettingsShell>
  );
}
