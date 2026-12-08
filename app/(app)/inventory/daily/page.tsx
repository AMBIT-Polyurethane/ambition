import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";
import { requireActive } from "@/lib/session";
import { can } from "@/lib/access";
import { todayCentral } from "@/lib/sale";
import { addDays } from "@/lib/order-desk";
import { inventoryBranches } from "@/lib/widgets";
import { holidaySettings } from "@/lib/holidays-server";
import { closedDays, closedOn } from "@/lib/holidays";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { HubNav } from "@/components/inventory/hub-nav";
import { DailyWalk } from "@/components/inventory/daily-walk";
import { PHOTO_SLOTS, taskCount, weekdays, type SiteCheck } from "@/lib/warehouse-daily";
import { canWalk, dailyList, dailyListText, photoUrls, siteChecks } from "@/lib/warehouse-daily-server";
import { saveDailyList } from "./actions";

export const metadata = { title: "Daily walk-through" };
export const dynamic = "force-dynamic";

const label = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric", timeZone: "UTC" });

/** Every weekday, each location: 5 photos and the housekeeping list. Admins see every location. */
export default async function DailyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireActive();
  const admin = profile.role === "admin";
  if (!admin && !can(profile, "inventory")) redirect("/");
  const branches = await inventoryBranches(supabase, profile);
  const branch = branches.find((b) => b.id === sp.b) ?? branches[0];
  const today = todayCentral();
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today && sp.day >= addDays(today, -14) ? sp.day : today;
  const from = addDays(today, -14);
  const [groups, listText, checks, hol] = await Promise.all([
    dailyList(supabase),
    admin ? dailyListText(supabase) : Promise.resolve(""),
    siteChecks(supabase, admin ? null : branch?.id ?? null, from, today),
    holidaySettings(supabase),
  ]);
  const y = Number(today.slice(0, 4));
  const closures = [...closedDays(y - 1, hol), ...closedDays(y, hol)];
  const days = weekdays(from, today).filter((d) => !closedOn(d, closures));
  const of = (b: string, d: string) => checks.find((c) => c.branch_id === b && c.day === d) ?? null;
  const mine = branch ? of(branch.id, day) : null;
  const urls = await photoUrls(supabase, checks.filter((c) => c.day === day || (branch && c.branch_id === branch.id)));
  const total = taskCount(groups);
  const doer = branch ? canWalk(profile, branch.id) : false;
  const isWeekday = days.includes(day);
  const status = (c: SiteCheck | null, d: string) =>
    c?.status === "done" ? { t: "Done", tone: "ok" } : c ? { t: "Started", tone: "warn" } : d < today ? { t: "Missed", tone: "err" } : { t: "Not started", tone: "grey" };

  return (
    <main className="shell">
      <TopBar title="Daily walk-through" back={`/inventory${branch ? `?b=${branch.id}` : ""}`} />
      <HubNav profile={profile} active="daily" branch={branch?.id} />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}

      {admin ? (
        <section className="card col" style={{ gap: 8 }}>
          <b>{day === today ? "Today" : label(day)} at every location</b>
          <div className="dw-grid">
            {branches.map((b) => {
              const c = of(b.id, day);
              const st = status(c, day);
              const n = c ? Object.keys(c.photos ?? {}).length : 0;
              const t = c ? Object.keys(c.tasks ?? {}).length : 0;
              return (
                <Link key={b.id} href={`/inventory/daily?b=${b.id}&day=${day}`} className={`dw-loc${branch?.id === b.id ? " on" : ""}`}>
                  <span className="row between" style={{ gap: 6 }}><b>{b.name}</b><span className={`pill ${st.tone}`}>{st.t}</span></span>
                  <span className="tiny faint">{n}/{PHOTO_SLOTS.length} photos · {t}/{total} tasks{c?.submitted_by_name ? ` · ${c.submitted_by_name}` : ""}</span>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      {!admin && branches.length > 1 ? (
        <div className="chips">
          {branches.map((b) => <Link key={b.id} href={`/inventory/daily?b=${b.id}`} className={`chip${b.id === branch?.id ? " on" : ""}`}>{b.name}</Link>)}
        </div>
      ) : null}

      {branch ? (
        <>
          <div className="eyebrow">{branch.name} · {label(day)}</div>
          {!isWeekday && day === today && !mine ? (
            <p className="small muted" style={{ margin: 0 }}>No walk-through today (weekends and holidays are off). You can still do one.</p>
          ) : null}
          {doer && day >= addDays(today, -14) ? (
            <DailyWalk
              key={`${branch.id}-${day}`}
              branch={branch.id}
              branchName={branch.name}
              day={day}
              dayLabel={label(day)}
              slots={PHOTO_SLOTS}
              groups={groups}
              sentBy={mine?.submitted_by_name ?? null}
              initial={{
                photos: Object.fromEntries(Object.entries(mine?.photos ?? {}).map(([k, v]) => [k, { ...v, url: urls[v.path] ?? null }])),
                tasks: mine?.tasks ?? {},
                note: mine?.note ?? "",
                done: mine?.status === "done",
              }}
            />
          ) : mine ? (
            <section className="card col" style={{ gap: 10 }}>
              <div className="dw-shots">
                {PHOTO_SLOTS.map((s) => {
                  const p = mine.photos?.[s.key];
                  return (
                    <a key={s.key} className={`dw-shot${p ? " on" : ""}`} href={p ? urls[p.path] : undefined} target="_blank" rel="noopener noreferrer">
                      {p && urls[p.path] ? <img src={urls[p.path]} alt={s.label} /> : <span className="dw-cam">–</span>}
                      <span className="dw-lab"><b>{s.label}</b></span>
                    </a>
                  );
                })}
              </div>
              <span className="small">{Object.keys(mine.tasks ?? {}).length} of {total} tasks ticked{mine.submitted_by_name ? ` · sent in by ${mine.submitted_by_name}` : ""}</span>
              {mine.note ? <span className="small"><b>Note:</b> {mine.note}</span> : null}
            </section>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>Nothing sent in for this day.</p>
          )}

          <div className="eyebrow">The last two weeks · {branch.name}</div>
          <div className="list">
            {days.map((d) => {
              const c = of(branch.id, d);
              const st = status(c, d);
              return (
                <Link key={d} href={`/inventory/daily?b=${branch.id}&day=${d}`} className="item">
                  <div className="grow">
                    <div className="row between" style={{ gap: 8 }}>
                      <span className="t">{short(d)}{d === today ? " · today" : ""}</span>
                      <span className={`pill ${st.tone}`}>{st.t}</span>
                    </div>
                    <div className="s">{c ? `${Object.keys(c.photos ?? {}).length}/${PHOTO_SLOTS.length} photos · ${Object.keys(c.tasks ?? {}).length}/${total} tasks${c.submitted_by_name ? ` · ${c.submitted_by_name}` : ""}` : "—"}</div>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      ) : null}

      {admin ? (
        <details className="card">
          <summary><b>Change the daily housekeeping list</b> <span className="small muted">· every location</span></summary>
          <form action={saveDailyList} className="col" style={{ gap: 8, marginTop: 10 }}>
            <input type="hidden" name="back" value={`/inventory/daily${branch ? `?b=${branch.id}` : ""}`} />
            <span className="tiny faint">One task per line. A line starting with ## starts a section. Clear it all and save to go back to the starting list.</span>
            <textarea className="input dw-text" name="text" rows={18} defaultValue={listText} />
            <Submit className="btn sm" pendingText="Saving…">Save the list</Submit>
          </form>
        </details>
      ) : null}
    </main>
  );
}
