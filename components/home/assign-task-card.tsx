import type { SupabaseClient } from "@supabase/supabase-js";
import { todayCentral } from "@/lib/sale";
import { teamsOf, type StaffTask } from "@/lib/staff-tasks";
import { TASK_COLS, assignees, staffPeople } from "@/lib/staff-tasks-server";
import { AssignTask, type RecentTask } from "@/components/home/assign-task";

/** Home, at the top (admins): assign a task, and the open tasks they assigned. */
export async function AssignTaskCard({ db, uid }: { db: SupabaseClient; uid: string }) {
  const [people, { data: branches }, { data: rows, error }] = await Promise.all([
    staffPeople(db),
    db.from("branches").select("id, name").eq("active", true).order("sort"),
    db.from("staff_tasks").select(TASK_COLS).eq("created_by", uid).is("cancelled_at", null).order("created_at", { ascending: false }).limit(40),
  ]);
  const tasks = error ? [] : ((rows ?? []) as StaffTask[]);
  const who = await assignees(db, tasks.map((t) => t.id));
  const recent: RecentTask[] = tasks
    .map((t) => {
      const list = who.get(t.id) ?? [];
      return { id: t.id, title: t.title, due_on: t.due_on, team: t.team, done: list.filter((a) => a.done_at).length, total: list.length };
    })
    .filter((t) => t.total && t.done < t.total)
    .sort((a, b) => (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"))
    .slice(0, 5);
  return <AssignTask people={people} teams={teamsOf(people, (branches ?? []) as { id: string; name: string }[])} recent={recent} today={todayCentral()} />;
}
