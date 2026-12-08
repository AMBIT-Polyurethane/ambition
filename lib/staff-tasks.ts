// Tasks admins assign to staff (0152). Shared by the Home widget (client) and the server.

export type TaskFile = { path: string; name: string; size?: number };
export type Person = { id: string; name: string; role: string; job_role: string | null; branch_id: string | null; manages_branch: string | null };
export type Team = { key: string; label: string; ids: string[] };

const JOBS: { key: string; label: string }[] = [
  { key: "warehouse", label: "Warehouse" },
  { key: "crm", label: "CRMs" },
  { key: "sales_rep", label: "Sales reps" },
  { key: "tech", label: "Techs" },
  { key: "accounting", label: "Accounting" },
];

/** The quick picks: everyone, each job, admins, and each location. */
export function teamsOf(people: Person[], branches: { id: string; name: string }[]): Team[] {
  const out: Team[] = [{ key: "all", label: "Everyone", ids: people.map((p) => p.id) }];
  for (const j of JOBS) {
    const ids = people.filter((p) => p.job_role === j.key || (j.key === "warehouse" && p.manages_branch)).map((p) => p.id);
    if (ids.length) out.push({ key: j.key, label: j.label, ids });
  }
  const admins = people.filter((p) => p.role === "admin").map((p) => p.id);
  if (admins.length) out.push({ key: "admin", label: "Admins", ids: admins });
  for (const b of branches) {
    const ids = people.filter((p) => p.branch_id === b.id || p.manages_branch === b.id).map((p) => p.id);
    if (ids.length) out.push({ key: `b:${b.id}`, label: b.name, ids });
  }
  return out;
}

export type Assignee = { todo_id: number; user_id: string; name: string; done_at: string | null };
export type StaffTask = {
  id: number; title: string; details: string | null; due_on: string | null; files: TaskFile[]; team: string | null;
  created_by: string | null; created_by_name: string | null; created_at: string; cancelled_at: string | null; cancelled_by_name: string | null;
  log: { at: string; by: string | null; text: string }[];
};

/** "Overdue · Dec 4", "Today", "Fri, Dec 12" */
export function dueText(d: string | null, today: string): { t: string; late: boolean } | null {
  if (!d) return null;
  const nice = (x: string, opts: Intl.DateTimeFormatOptions) => new Date(`${x}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
  if (d < today) return { t: `Overdue · ${nice(d, { month: "short", day: "numeric" })}`, late: true };
  if (d === today) return { t: "Due today", late: false };
  return { t: `Due ${nice(d, { weekday: "short", month: "short", day: "numeric" })}`, late: false };
}
