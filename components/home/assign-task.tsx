"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, CircleAlert, CircleCheck, ClipboardList, LoaderCircle, Paperclip, Plus, Search, Users, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { createTask } from "@/app/(app)/tasks/actions";
import { dueText, type Person, type TaskFile, type Team } from "@/lib/staff-tasks";

export type RecentTask = { id: number; title: string; due_on: string | null; team: string | null; done: number; total: number };

const plus = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const nextDow = (day: string, dow: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  const add = (dow - d.getUTCDay() + 7) % 7 || 7;
  return plus(day, add);
};

/** Home (admins): assign a task to anyone, several people or a whole team, with a due date and files. */
export function AssignTask({ people, teams, recent, today }: { people: Person[]; teams: Team[]; recent: RecentTask[]; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [due, setDue] = useState("");
  const [files, setFiles] = useState<TaskFile[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [teamsOn, setTeamsOn] = useState<string[]>([]);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState<null | "file" | "save">(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const quick = [
    { label: "Today", day: today },
    { label: "Tomorrow", day: plus(today, 1) },
    { label: "Friday", day: new Date(`${today}T12:00:00Z`).getUTCDay() === 5 ? today : nextDow(today, 5) },
    { label: "Next Monday", day: nextDow(today, 1) },
    { label: "In 2 weeks", day: plus(today, 14) },
  ];
  const matches = find.trim() ? people.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase()) && !picked.includes(p.id)).slice(0, 8) : [];

  const toggleTeam = (t: Team) => {
    if (teamsOn.includes(t.key)) {
      const keep = new Set(teams.filter((x) => x.key !== t.key && teamsOn.includes(x.key)).flatMap((x) => x.ids));
      setPicked((p) => p.filter((id) => !t.ids.includes(id) || keep.has(id)));
      setTeamsOn((k) => k.filter((x) => x !== t.key));
    } else {
      setPicked((p) => [...new Set([...p, ...t.ids])]);
      setTeamsOn((k) => [...k, t.key]);
    }
  };
  const addPerson = (id: string) => {
    setPicked((p) => [...new Set([...p, id])]);
    setFind("");
  };
  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setError(null);
    setBusy("file");
    const sb = createClient();
    const added: TaskFile[] = [];
    for (const f of Array.from(list).slice(0, 10)) {
      if (f.size > 50 * 1024 * 1024) {
        setError(`${f.name} is over 50 MB.`);
        continue;
      }
      const safe = f.name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+/, "").slice(-80) || "file";
      const path = `tasks/${crypto.randomUUID().slice(0, 8)}-${safe}`;
      const up = await sb.storage.from("task-files").upload(path, f, { contentType: f.type || "application/octet-stream", upsert: false });
      if (up.error) {
        setError(`${f.name} didn't upload (${up.error.message}).`);
        continue;
      }
      added.push({ path, name: f.name.slice(0, 160), size: f.size });
    }
    setFiles((x) => [...x, ...added]);
    setBusy(null);
  };
  const reset = () => {
    setTitle(""); setDetails(""); setDue(""); setFiles([]); setPicked([]); setTeamsOn([]); setFind(""); setError(null);
  };
  const save = async () => {
    setError(null);
    if (!title.trim()) return setError("Say what needs to be done.");
    if (!picked.length) return setError("Pick who it's for: a team or people.");
    setBusy("save");
    const team = teamsOn.map((k) => teams.find((t) => t.key === k)?.label).filter(Boolean).join(", ");
    const r = await createTask({ title, details, due, files, team, people: picked }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setDone(`Assigned to ${r.n} ${r.n === 1 ? "person" : "people"}. They were notified.`);
    reset();
    setOpen(false);
    router.refresh();
    setTimeout(() => setDone(null), 5000);
  };

  return (
    <section className="card col at" style={{ gap: 10 }}>
      <div className="row between" style={{ gap: 8 }}>
        <b className="row" style={{ gap: 8 }}><ClipboardList size={18} /> Tasks</b>
        <Link href="/tasks" className="sec-link">All tasks</Link>
      </div>
      {done ? <div className="alert ok small" role="status"><CircleCheck size={16} /> {done}</div> : null}

      {!open ? (
        <button type="button" className="btn at-go" onClick={() => setOpen(true)}><Plus size={18} /> Assign a task</button>
      ) : (
        <div className="col at-form" style={{ gap: 10 }}>
          <label className="field">
            <span className="label">What needs to be done?</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Restack the R-19 batts by the dock" autoFocus />
          </label>
          <label className="field">
            <span className="label">Details (optional)</span>
            <textarea className="input at-ta" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="How you want it done, who to call, what done looks like…" />
          </label>
          <div className="field">
            <span className="label">Due</span>
            <div className="chips at-chips">
              {quick.map((q) => (
                <button key={q.label} type="button" className={`chip sm${due === q.day ? " on" : ""}`} onClick={() => setDue(due === q.day ? "" : q.day)}>{q.label}</button>
              ))}
              <input className="input sm at-date" type="date" value={due} min={today} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
            </div>
          </div>
          <div className="field">
            <span className="label">Files (optional)</span>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {files.map((f) => (
                <span key={f.path} className="pill grey at-file"><Paperclip size={12} /> {f.name} <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.path !== f.path))}><X size={12} /></button></span>
              ))}
              <button type="button" className="btn sm dark" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
                {busy === "file" ? <LoaderCircle size={15} className="spin" /> : <Paperclip size={15} />} Attach docs or photos
              </button>
            </div>
          </div>
          <div className="field">
            <span className="label">Who&apos;s it for?</span>
            <div className="chips at-chips">
              {teams.map((t) => (
                <button key={t.key} type="button" className={`chip sm${teamsOn.includes(t.key) ? " on" : ""}`} onClick={() => toggleTeam(t)}>
                  {t.key === "all" ? <Users size={13} /> : null} {t.label} · {t.ids.length}
                </button>
              ))}
            </div>
            <label className="at-find">
              <Search size={15} aria-hidden="true" />
              <input className="input sm" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Or add someone by name" />
            </label>
            {matches.length ? (
              <div className="at-matches">
                {matches.map((p) => (
                  <button key={p.id} type="button" onClick={() => addPerson(p.id)}>{p.name}</button>
                ))}
              </div>
            ) : null}
            {picked.length ? (
              <div className="row at-picked" style={{ gap: 6, flexWrap: "wrap" }}>
                {picked.map((id) => (
                  <span key={id} className="pill grey at-who">{byId.get(id)?.name ?? "?"} <button type="button" aria-label="Remove" onClick={() => setPicked((p) => p.filter((x) => x !== id))}><X size={12} /></button></span>
                ))}
              </div>
            ) : null}
            <span className="tiny faint">{picked.length ? `${picked.length} ${picked.length === 1 ? "person" : "people"}: each one gets it on their to-do list, a phone notification and an email, and checks off their own.` : "Tap a team, or add people by name."}</span>
          </div>
          {error ? <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} /><span>{error}</span></div> : null}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn" onClick={save} disabled={busy !== null}>{busy === "save" ? <LoaderCircle size={16} className="spin" /> : null} Assign it</button>
            <button type="button" className="btn dark" onClick={() => { reset(); setOpen(false); }} disabled={busy === "save"}>Cancel</button>
          </div>
        </div>
      )}

      {recent.length ? (
        <div className="list at-list">
          {recent.map((t) => {
            const d = dueText(t.due_on, today);
            const all = t.done === t.total;
            return (
              <Link key={t.id} href={`/tasks/${t.id}`} className="item">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <span className="t ellipsis">{t.title}</span>
                    <span className={`pill ${all ? "ok" : d?.late ? "warn" : "grey"}`}>{t.done}/{t.total} done</span>
                  </div>
                  <div className="s ellipsis">{[t.team, d ? d.t : null].filter(Boolean).join(" · ") || "No due date"}</div>
                </div>
                <ChevronRight size={18} className="chev" />
              </Link>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
