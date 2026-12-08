import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail, wrapEmail } from "@/lib/email";
import { escapeHtml as h } from "@/lib/format";
import { currentOrigin } from "@/lib/origin";
import { sendPush } from "@/lib/push";
import type { Assignee, Person, StaffTask } from "@/lib/staff-tasks";

/** Everyone on staff a task can go to (no demo accounts), A to Z. */
export async function staffPeople(db: SupabaseClient): Promise<Person[]> {
  const { data } = await db.from("profiles").select("*").in("role", ["admin", "employee"]).eq("status", "active").order("full_name");
  return ((data ?? []) as Record<string, unknown>[])
    .filter((p) => !p.demo && !p.partner_id)
    .map((p) => ({
      id: String(p.id),
      name: String(p.full_name || p.email || "Someone"),
      role: String(p.role),
      job_role: (p.job_role as string | null) ?? null,
      branch_id: (p.branch_id as string | null) ?? null,
      manages_branch: (p.manages_branch as string | null) ?? null,
    }));
}

export const TASK_COLS = "id, title, details, due_on, files, team, created_by, created_by_name, created_at, cancelled_at, cancelled_by_name, log";

/** Each person on a task and whether they're done. */
export async function assignees(db: SupabaseClient, taskIds: number[]): Promise<Map<number, Assignee[]>> {
  const out = new Map<number, Assignee[]>();
  if (!taskIds.length) return out;
  const { data } = await db.from("chat_todos").select("id, user_id, task_id, done_at, user:profiles!chat_todos_user_id_fkey(full_name, email)").in("task_id", taskIds).order("id");
  for (const r of (data ?? []) as unknown as { id: number; user_id: string; task_id: number; done_at: string | null; user: { full_name: string | null; email: string } | null }[]) {
    const list = out.get(r.task_id) ?? [];
    list.push({ todo_id: r.id, user_id: r.user_id, name: r.user?.full_name || r.user?.email || "Someone", done_at: r.done_at });
    out.set(r.task_id, list);
  }
  return out;
}

/** Tell the people a task was just given to (phone notification and email). Never throws. */
export async function notifyTask(db: SupabaseClient, task: Pick<StaffTask, "id" | "title" | "details" | "due_on" | "files">, people: string[], from: string) {
  if (!people.length) return;
  try {
    const link = `${await currentOrigin()}/tasks/${task.id}`;
    const due = task.due_on ? new Date(`${task.due_on}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }) : null;
    await sendPush(people, { title: `New task from ${from.split(" ")[0]}`, body: `${task.title}${due ? ` · due ${due}` : ""}`, url: `/tasks/${task.id}`, tag: `task-${task.id}` }).catch(() => 0);
    const { data } = await db.from("profiles").select("email").in("id", people);
    const to = ((data ?? []) as { email: string | null }[]).map((p) => p.email).filter((e): e is string => !!e);
    if (!to.length) return;
    const inner = `
<div style="font-size:12px;font-weight:800;letter-spacing:2px;color:#E33527;">NEW TASK</div>
<div style="font-size:22px;font-weight:800;margin:4px 0 10px;">${h(task.title)}</div>
${due ? `<p style="font-size:15px;margin:0 0 10px;"><b>Due ${h(due)}</b></p>` : ""}
${task.details ? `<p style="font-size:15px;margin:0 0 12px;line-height:1.5;white-space:pre-wrap;">${h(task.details)}</p>` : ""}
${task.files?.length ? `<p style="font-size:13px;color:#52525b;margin:0 0 12px;">${task.files.length} ${task.files.length === 1 ? "file" : "files"} attached: open the task to see ${task.files.length === 1 ? "it" : "them"}.</p>` : ""}
<p style="font-size:14px;margin:0 0 4px;">From ${h(from)}.</p>
<p style="margin:18px 0 0;"><a href="${h(link)}" style="display:inline-block;background:#E33527;color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:1px;padding:13px 20px;border-radius:8px;">OPEN THE TASK</a></p>
<p style="font-size:12px;color:#71717a;margin:14px 0 0;">It's on your to-do list in AMBIT Intelligence. Check it off there when it's done.</p>`;
    // One email each, so nobody sees the others' addresses.
    await Promise.all(to.map((e) => sendEmail({ to: [e], subject: `New task: ${task.title}`, html: wrapEmail("New task", inner), text: [`New task from ${from}: ${task.title}`, due ? `Due ${due}` : "", task.details ?? "", link].filter(Boolean).join("\n\n") }).catch(() => null)));
  } catch {
    // The task is saved either way.
  }
}
