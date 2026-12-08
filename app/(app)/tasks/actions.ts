"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { TASK_COLS, notifyTask } from "@/lib/staff-tasks-server";
import type { StaffTask, TaskFile } from "@/lib/staff-tasks";

// Tasks admins assign to staff (0152).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const NEEDS = "Tasks need the 0152 database update first. Run it in Supabase.";
const missing = (m: string) => /staff_task|function|schema cache|does not exist/i.test(m);

async function admin() {
  const s = await getSession();
  if (!s?.profile || s.profile.role !== "admin" || s.profile.status !== "active") return null;
  return { ...s, profile: s.profile };
}
const cleanFiles = (files: TaskFile[] | undefined) =>
  (files ?? [])
    .filter((f) => /^tasks\/[A-Za-z0-9._-]+$/.test(String(f?.path ?? "")))
    .slice(0, 20)
    .map((f) => ({ path: f.path, name: String(f.name ?? "file").slice(0, 160), size: Number(f.size) || undefined }));
function back(id: number | string, kind: "msg" | "err", text: string): never {
  revalidatePath("/");
  revalidatePath("/tasks");
  redirect(`/tasks/${id}?${kind}=${encodeURIComponent(text)}`);
}

export type NewTask = { title: string; details: string; due: string; files: TaskFile[]; team: string; people: string[] };

/** Home › Assign a task. Everyone picked gets it on their to-do list, a notification and an email. */
export async function createTask(input: NewTask): Promise<{ ok: true; id: number; n: number } | { ok: false; error: string }> {
  const s = await admin();
  if (!s) return { ok: false, error: "Only admins can assign tasks." };
  const people = [...new Set((input.people ?? []).filter((p) => UUID.test(p)))].slice(0, 300);
  if (!input.title.trim()) return { ok: false, error: "Say what the task is." };
  if (!people.length) return { ok: false, error: "Pick who it's for." };
  const files = cleanFiles(input.files);
  const due = DAY.test(input.due) ? input.due : null;
  const { data, error } = await s.supabase.rpc("staff_task_create", {
    p_title: input.title.trim().slice(0, 300),
    p_details: input.details.trim().slice(0, 4000),
    p_due: due,
    p_files: files,
    p_team: input.team.slice(0, 120),
    p_people: people,
  });
  if (error) return { ok: false, error: missing(error.message) ? NEEDS : error.message };
  const id = Number(data);
  const others = people.filter((p) => p !== s.profile.id);
  await notifyTask(s.supabase, { id, title: input.title.trim(), details: input.details.trim() || null, due_on: due, files }, others, s.profile.full_name || s.profile.email);
  revalidatePath("/");
  revalidatePath("/tasks");
  return { ok: true, id, n: people.length };
}

/** Change what the task says, when it's due, or its files. */
export async function updateTask(input: { id: number; title: string; details: string; due: string; files: TaskFile[] }): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await admin();
  if (!s) return { ok: false, error: "Only admins can change tasks." };
  const { error } = await s.supabase.rpc("staff_task_update", {
    p_task: input.id,
    p_title: input.title.trim().slice(0, 300),
    p_details: input.details.trim().slice(0, 4000),
    p_due: DAY.test(input.due) ? input.due : null,
    p_files: cleanFiles(input.files),
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/tasks/${input.id}`);
  revalidatePath("/");
  return { ok: true };
}

/** Add more people to a task. */
export async function addPeople(form: FormData) {
  const s = await admin();
  const id = Number(form.get("id"));
  if (!s || !Number.isFinite(id)) return;
  const people = form.getAll("people").map(String).filter((p) => UUID.test(p));
  if (!people.length) back(id, "err", "Pick who to add.");
  const { data, error } = await s.supabase.rpc("staff_task_add", { p_task: id, p_people: people });
  if (error) back(id, "err", error.message);
  const { data: t } = await s.supabase.from("staff_tasks").select(TASK_COLS).eq("id", id).maybeSingle<StaffTask>();
  if (t) await notifyTask(s.supabase, t, people.filter((p) => p !== s.profile.id), s.profile.full_name || s.profile.email);
  back(id, "msg", Number(data) ? `Added ${Number(data)} ${Number(data) === 1 ? "person" : "people"}. They were notified.` : "They already had it.");
}

/** Give one person's part to someone else. */
export async function reassignTask(form: FormData) {
  const s = await admin();
  const id = Number(form.get("id"));
  const todo = Number(form.get("todo"));
  const to = String(form.get("to") ?? "");
  if (!s || !Number.isFinite(id) || !Number.isFinite(todo)) return;
  if (!UUID.test(to)) back(id, "err", "Pick who to give it to.");
  const { error } = await s.supabase.rpc("staff_task_reassign", { p_todo: todo, p_to: to });
  if (error) back(id, "err", error.message);
  const { data: t } = await s.supabase.from("staff_tasks").select(TASK_COLS).eq("id", id).maybeSingle<StaffTask>();
  if (t && to !== s.profile.id) await notifyTask(s.supabase, t, [to], s.profile.full_name || s.profile.email);
  back(id, "msg", "Reassigned. They were notified.");
}

/** Take someone off the task. */
export async function removeFromTask(form: FormData) {
  const s = await admin();
  const id = Number(form.get("id"));
  const todo = Number(form.get("todo"));
  if (!s || !Number.isFinite(id) || !Number.isFinite(todo)) return;
  const { error } = await s.supabase.rpc("staff_task_remove", { p_todo: todo });
  if (error) back(id, "err", error.message);
  back(id, "msg", "Taken off the task.");
}

/** Cancel the task: it comes off everyone's list. */
export async function cancelTask(form: FormData) {
  const s = await admin();
  const id = Number(form.get("id"));
  if (!s || !Number.isFinite(id)) return;
  const { error } = await s.supabase.rpc("staff_task_cancel", { p_task: id });
  if (error) back(id, "err", error.message);
  back(id, "msg", "Cancelled. It came off everyone's list.");
}

/** The person it's assigned to: done (or not done after all). */
export async function markTask(form: FormData) {
  const s = await getSession();
  const id = Number(form.get("id"));
  const todo = Number(form.get("todo"));
  const done = form.get("done") === "1";
  if (!s?.profile || !Number.isFinite(id) || !Number.isFinite(todo)) return;
  const { error } = await s.supabase.from("chat_todos").update({ done_at: done ? new Date().toISOString() : null }).eq("id", todo).eq("user_id", s.profile.id);
  if (error) back(id, "err", error.message);
  revalidatePath("/chat/todos");
  back(id, "msg", done ? "Marked done. Thanks!" : "Marked not done.");
}

/** The task page's "Change it" form (the files stay as they are). */
export async function editTask(form: FormData) {
  const s = await admin();
  const id = Number(form.get("id"));
  if (!s || !Number.isFinite(id)) return;
  const { data: t } = await s.supabase.from("staff_tasks").select("files").eq("id", id).maybeSingle<{ files: TaskFile[] }>();
  const keep = (t?.files ?? []).filter((f) => form.getAll("keep").map(String).includes(f.path));
  const r = await updateTask({ id, title: String(form.get("title") ?? ""), details: String(form.get("details") ?? ""), due: String(form.get("due") ?? ""), files: keep });
  if (!r.ok) back(id, "err", r.error);
  back(id, "msg", "Saved. Everyone's to-do shows the change.");
}
