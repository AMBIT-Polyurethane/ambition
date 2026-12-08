import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireEmployee } from "@/lib/session";
import { TopBar, Empty } from "@/components/ui";
import { todayCentral } from "@/lib/sale";
import { dateShort } from "@/lib/format";
import { dueText, type StaffTask } from "@/lib/staff-tasks";
import { TASK_COLS, assignees } from "@/lib/staff-tasks-server";

export const metadata = { title: "Tasks" };
export const dynamic = "force-dynamic";

/** Admins: every task assigned (open first). Everyone else: the tasks given to them. */
export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireEmployee();
  const admin = profile.role === "admin";
  const show = sp.show === "done" ? "done" : sp.show === "mine" ? "mine" : "open";
  const { data, error } = await supabase.from("staff_tasks").select(TASK_COLS).is("cancelled_at", null).order("created_at", { ascending: false }).limit(300);
  const tasks = (data ?? []) as StaffTask[];
  const who = await assignees(supabase, tasks.map((t) => t.id));
  const today = todayCentral();
  const rows = tasks.map((t) => {
    const list = who.get(t.id) ?? [];
    const me = list.find((a) => a.user_id === profile.id);
    return { ...t, list, me, doneN: list.filter((a) => a.done_at).length };
  });
  const openRows = rows.filter((r) => (admin ? r.doneN < r.list.length : r.me && !r.me.done_at));
  const list = show === "done" ? rows.filter((r) => !openRows.includes(r)) : show === "mine" ? rows.filter((r) => r.created_by === profile.id) : openRows;
  const sorted = show === "open" ? [...list].sort((a, b) => (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999")) : list;

  return (
    <main className="shell">
      <TopBar title="Tasks" back="/" />
      {error && /staff_tasks|relation|schema cache/i.test(error.message) ? <div className="alert warn small">Tasks need the 0152 database update. Run it in Supabase, then reload.</div> : null}
      {admin ? <p className="small muted" style={{ margin: 0 }}>Assign a new one from the Tasks card at the top of Home.</p> : null}
      <div className="chips">
        <Link href="/tasks" className={`chip${show === "open" ? " on" : ""}`}>Open · {openRows.length}</Link>
        {admin ? <Link href="/tasks?show=mine" className={`chip${show === "mine" ? " on" : ""}`}>I assigned</Link> : null}
        <Link href="/tasks?show=done" className={`chip${show === "done" ? " on" : ""}`}>Done</Link>
      </div>
      {sorted.length ? (
        <div className="list">
          {sorted.map((t) => {
            const d = dueText(t.due_on, today);
            const mineDone = t.me?.done_at;
            return (
              <Link key={t.id} href={`/tasks/${t.id}`} className="item">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <span className="t ellipsis">{t.title}</span>
                    {admin ? (
                      <span className={`pill ${t.doneN === t.list.length ? "ok" : d?.late ? "warn" : "grey"}`}>{t.doneN}/{t.list.length} done</span>
                    ) : (
                      <span className={`pill ${mineDone ? "ok" : d?.late ? "warn" : "grey"}`}>{mineDone ? "Done" : d?.late ? "Overdue" : "To do"}</span>
                    )}
                  </div>
                  <div className="s ellipsis">
                    {[d?.t, admin ? (t.team || t.list.map((a) => a.name.split(" ")[0]).slice(0, 4).join(", ")) : `from ${t.created_by_name ?? "an admin"}`, `${dateShort(t.created_at)}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <ChevronRight size={18} className="chev" />
              </Link>
            );
          })}
        </div>
      ) : (
        <Empty icon="clipboard" title={show === "open" ? "Nothing open" : "Nothing here yet"}>{admin ? "Assign one from the top of Home." : "Tasks an admin gives you show up here and on your to-do list."}</Empty>
      )}
    </main>
  );
}
