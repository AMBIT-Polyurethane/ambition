import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Circle, CircleAlert, CircleCheck, Paperclip } from "lucide-react";
import { requireEmployee } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { todayCentral } from "@/lib/sale";
import { dateTime } from "@/lib/format";
import { dueText, type StaffTask } from "@/lib/staff-tasks";
import { TASK_COLS, assignees, staffPeople } from "@/lib/staff-tasks-server";
import { addPeople, cancelTask, editTask, markTask, reassignTask, removeFromTask } from "../actions";

export const metadata = { title: "Task" };
export const dynamic = "force-dynamic";

/** One task: what to do and the files (everyone on it); who's done, reassign, add people, change or cancel (admins). */
export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, profile } = await requireEmployee();
  if (!/^\d+$/.test(id)) notFound();
  const { data: t } = await supabase.from("staff_tasks").select(TASK_COLS).eq("id", Number(id)).maybeSingle<StaffTask>();
  if (!t) notFound();
  const admin = profile.role === "admin";
  const [who, people] = await Promise.all([assignees(supabase, [t.id]), admin ? staffPeople(supabase) : Promise.resolve([])]);
  const list = who.get(t.id) ?? [];
  const mine = list.find((a) => a.user_id === profile.id);
  const files = t.files ?? [];
  const { data: signed } = files.length ? await supabase.storage.from("task-files").createSignedUrls(files.map((f) => f.path), 3600) : { data: [] };
  const url = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const today = todayCentral();
  const d = dueText(t.due_on, today);
  const doneN = list.filter((a) => a.done_at).length;
  const others = people.filter((p) => !list.some((a) => a.user_id === p.id));

  return (
    <main className="shell">
      <TopBar title="Task" back={admin ? "/tasks" : "/chat/todos"} right={t.cancelled_at ? <span className="pill grey">Cancelled</span> : <span className={`pill ${doneN === list.length && list.length ? "ok" : d?.late ? "warn" : ""}`}>{doneN}/{list.length} done</span>} />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}

      <section className="card col" style={{ gap: 10 }}>
        <b style={{ fontSize: 20, lineHeight: 1.25 }}>{t.title}</b>
        <span className="small muted">
          From {t.created_by_name ?? "an admin"} · {dateTime(t.created_at)}
          {d ? <> · <span className={d.late ? "red" : ""}>{d.t}</span></> : null}
          {t.team ? ` · ${t.team}` : ""}
        </span>
        {t.details ? <p className="tk-details" style={{ margin: 0 }}>{t.details}</p> : null}
        {files.length ? (
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {files.map((f) =>
              url.get(f.path) ? (
                <a key={f.path} href={url.get(f.path)!} target="_blank" rel="noopener noreferrer" className="btn sm dark"><Paperclip size={14} /> {f.name}</a>
              ) : (
                <span key={f.path} className="pill grey">{f.name}</span>
              ),
            )}
          </div>
        ) : null}
        {mine && !t.cancelled_at ? (
          <form action={markTask}>
            <input type="hidden" name="id" value={t.id} />
            <input type="hidden" name="todo" value={mine.todo_id} />
            <input type="hidden" name="done" value={mine.done_at ? "0" : "1"} />
            {mine.done_at ? (
              <div className="row between" style={{ gap: 8 }}>
                <span className="spot-done ok"><CheckCircle2 size={18} /> You marked it done {dateTime(mine.done_at)}.</span>
                <Submit className="btn sm dark" pendingText="Saving…">Not done after all</Submit>
              </div>
            ) : (
              <Submit className="btn block" pendingText="Saving…">Mark it done</Submit>
            )}
          </form>
        ) : null}
      </section>

      {admin ? (
        <>
          <section className="card col" style={{ gap: 6 }}>
            <b>Who it&apos;s for · {doneN} of {list.length} done</b>
            {list.map((a) => (
              <div key={a.todo_id} className="tk-row">
                <span className="row" style={{ gap: 8, minWidth: 0 }}>
                  {a.done_at ? <CheckCircle2 size={18} className="ok-t" /> : <Circle size={18} className="faint" />}
                  <span className="col tight" style={{ minWidth: 0 }}>
                    <b className="ellipsis">{a.name}</b>
                    <span className="tiny faint">{a.done_at ? `Done ${dateTime(a.done_at)}` : d?.late ? "Overdue" : "Not done yet"}</span>
                  </span>
                </span>
                {!t.cancelled_at ? (
                  <details className="tk-more">
                    <summary className="linkbtn small">Reassign</summary>
                    <form action={reassignTask} className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="todo" value={a.todo_id} />
                      <select className="input sm" name="to" required defaultValue="">
                        <option value="" disabled>Give it to…</option>
                        {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <Submit className="btn sm" pendingText="…">Reassign</Submit>
                    </form>
                    <form action={removeFromTask} style={{ marginTop: 6 }}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="todo" value={a.todo_id} />
                      <Submit className="linkbtn small" pendingText="…">Take {a.name.split(" ")[0]} off this task</Submit>
                    </form>
                  </details>
                ) : null}
              </div>
            ))}
          </section>

          {!t.cancelled_at ? (
            <>
              <details className="card">
                <summary><b>Add people</b></summary>
                <form action={addPeople} className="col" style={{ gap: 8, marginTop: 10 }}>
                  <input type="hidden" name="id" value={t.id} />
                  <select className="input tk-multi" name="people" multiple size={Math.min(10, Math.max(4, others.length))}>
                    {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <span className="tiny faint">Hold Cmd (Mac) or Ctrl (PC) to pick several.</span>
                  <Submit className="btn sm" pendingText="Adding…">Add them</Submit>
                </form>
              </details>
              <details className="card">
                <summary><b>Change the task</b></summary>
                <form action={editTask} className="col" style={{ gap: 8, marginTop: 10 }}>
                  <input type="hidden" name="id" value={t.id} />
                  <label className="field"><span className="label">What needs to be done?</span><input className="input sm" name="title" defaultValue={t.title} required /></label>
                  <label className="field"><span className="label">Details</span><textarea className="input" name="details" rows={4} defaultValue={t.details ?? ""} /></label>
                  <label className="field"><span className="label">Due</span><input className="input sm" type="date" name="due" defaultValue={t.due_on ?? ""} /></label>
                  {files.length ? (
                    <div className="col" style={{ gap: 4 }}>
                      <span className="label">Files (untick to remove)</span>
                      {files.map((f) => <label key={f.path} className="check small"><input type="checkbox" name="keep" value={f.path} defaultChecked /> {f.name}</label>)}
                    </div>
                  ) : null}
                  <Submit className="btn sm" pendingText="Saving…">Save</Submit>
                </form>
              </details>
              <details className="danger-zone">
                <summary>Cancel this task</summary>
                <form action={cancelTask} className="col" style={{ gap: 8, marginTop: 8 }}>
                  <input type="hidden" name="id" value={t.id} />
                  <p className="tiny faint" style={{ margin: 0 }}>It comes off everyone&apos;s to-do list. Who already finished it stays on record.</p>
                  <Submit className="btn sm danger" pendingText="Cancelling…">Cancel the task</Submit>
                </form>
              </details>
            </>
          ) : null}

          {t.log?.length ? (
            <section className="col" style={{ gap: 4 }}>
              <span className="eyebrow">History</span>
              {[...t.log].reverse().map((l, k) => <span key={k} className="tiny faint">{dateTime(l.at)} · {l.by ?? ""} · {l.text}</span>)}
            </section>
          ) : null}
        </>
      ) : null}
      {!admin ? <Link href="/chat/todos" className="small">All my to-dos</Link> : null}
    </main>
  );
}
