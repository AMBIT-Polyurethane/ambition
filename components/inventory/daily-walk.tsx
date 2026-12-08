"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, CircleAlert, CircleCheck, LoaderCircle, RefreshCw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { shrink } from "@/lib/photo-upload";
import { saveWalk } from "@/app/(app)/inventory/daily/actions";
import type { PhotoSlot, TaskGroup } from "@/lib/warehouse-daily";

type Photo = { path: string; at?: string; url?: string | null };

/**
 * Today's walk-through: 5 photos (front office, bathroom, show room, warehouse x2) and the housekeeping list.
 * Every photo and tick saves straight away, so it can be done through the day; "Send it in" when it's all done.
 */
export function DailyWalk({
  branch, branchName, day, dayLabel, slots, groups, initial, sentBy,
}: {
  branch: string; branchName: string; day: string; dayLabel: string; slots: PhotoSlot[]; groups: TaskGroup[];
  initial: { photos: Record<string, Photo>; tasks: Record<string, boolean>; note: string; done: boolean };
  sentBy: string | null;
}) {
  const router = useRouter();
  const [photos, setPhotos] = useState<Record<string, Photo>>(initial.photos);
  const [tasks, setTasks] = useState<Record<string, boolean>>(initial.tasks);
  const [note, setNote] = useState(initial.note);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(initial.done);
  const pick = useRef<HTMLInputElement>(null);
  const slotFor = useRef<string>("");
  const all = groups.flatMap((g) => g.items);
  const ticked = all.filter((t) => tasks[t.key]).length;
  const shots = slots.filter((s) => photos[s.key]?.path).length;

  const persist = async (p: Record<string, Photo>, t: Record<string, boolean>, submit: boolean) => {
    const res = await saveWalk({
      branch, day, note, submit,
      photos: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { path: v.path, at: v.at }])),
      tasks: t,
    }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    if (!res.ok) setError(res.error);
    return res.ok;
  };

  const take = (key: string) => {
    slotFor.current = key;
    pick.current?.click();
  };
  const upload = async (files: FileList | null) => {
    const f = files?.[0];
    const key = slotFor.current;
    if (!f || !key) return;
    setError(null);
    setBusy(key);
    const body = await shrink(f, 1800, 0.82);
    const path = `${branch}/site-${day}-${key.replace(/_/g, "-")}-${crypto.randomUUID().slice(0, 8)}.jpg`;
    const up = await createClient().storage.from("inventory-files").upload(path, body, { contentType: "image/jpeg", upsert: false });
    if (up.error) {
      setBusy(null);
      return setError(`The photo didn't upload (${up.error.message}). Try again.`);
    }
    const next = { ...photos, [key]: { path, at: new Date().toISOString(), url: URL.createObjectURL(body) } };
    setPhotos(next);
    await persist(next, tasks, false);
    setBusy(null);
  };
  const tick = async (key: string) => {
    const next = { ...tasks, [key]: !tasks[key] };
    if (!next[key]) delete next[key];
    setTasks(next);
    await persist(photos, next, false);
  };
  const send = async () => {
    setError(null);
    if (shots < slots.length) return setError(`Take all ${slots.length} photos first (${slots.length - shots} to go).`);
    const left = all.length - ticked;
    if (left && note.trim().length < 5) return setError(`${left} ${left === 1 ? "task isn't" : "tasks aren't"} ticked. Tick ${left === 1 ? "it" : "them"}, or say why in the note.`);
    setBusy("send");
    const ok = await persist(photos, tasks, true);
    setBusy(null);
    if (ok) {
      setSent(true);
      router.refresh();
    }
  };

  return (
    <div className="col dw" style={{ gap: 12 }}>
      <input ref={pick} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
      {sent ? (
        <div className="alert ok small" role="status"><CircleCheck size={16} style={{ flex: "none", marginTop: 2 }} /><span><b>Sent in{sentBy ? ` by ${sentBy}` : ""}.</b> Thanks! You can still change anything today.</span></div>
      ) : null}

      <section className="card col" style={{ gap: 10 }}>
        <div className="row between" style={{ gap: 8 }}>
          <b>1. Photos · {branchName}</b>
          <span className={`pill ${shots === slots.length ? "ok" : "warn"}`}>{shots} of {slots.length}</span>
        </div>
        <span className="tiny faint">Clean first, then take each photo standing where a customer would. {dayLabel}.</span>
        <div className="dw-shots">
          {slots.map((s) => {
            const p = photos[s.key];
            return (
              <button key={s.key} type="button" className={`dw-shot${p?.path ? " on" : ""}`} onClick={() => take(s.key)} disabled={busy !== null}>
                {p?.url ? <img src={p.url} alt={s.label} /> : <span className="dw-cam">{busy === s.key ? <LoaderCircle size={22} className="spin" /> : <Camera size={22} />}</span>}
                <span className="dw-lab">
                  <b>{p?.path ? <Check size={13} /> : null} {s.label}</b>
                  <span className="tiny">{p?.path ? (busy === s.key ? "Uploading…" : "Tap to retake") : s.hint}</span>
                </span>
                {p?.path && busy !== s.key ? <RefreshCw size={14} className="dw-re" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      </section>

      <section className="card col" style={{ gap: 10 }}>
        <div className="row between" style={{ gap: 8 }}>
          <b>2. Daily housekeeping</b>
          <span className={`pill ${ticked === all.length ? "ok" : "warn"}`}>{ticked} of {all.length}</span>
        </div>
        {groups.map((g) => (
          <div key={g.group} className="col" style={{ gap: 4 }}>
            <span className="eyebrow">{g.group}</span>
            {g.items.map((t) => (
              <label key={t.key} className={`dw-task${tasks[t.key] ? " on" : ""}`}>
                <input type="checkbox" checked={Boolean(tasks[t.key])} onChange={() => void tick(t.key)} />
                <span>{t.text}</span>
              </label>
            ))}
          </div>
        ))}
      </section>

      <label className="field">
        <span className="label">Note (anything wrong, or why something isn&apos;t done)</span>
        <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => void persist(photos, tasks, false)} placeholder="Leak by dock door 2 · ran out of paper towels…" />
      </label>
      {error ? <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} /><span>{error}</span></div> : null}
      <button type="button" className="btn block" onClick={send} disabled={busy !== null}>
        {busy === "send" ? <LoaderCircle size={16} className="spin" /> : null} {sent ? "Send it in again" : "Send it in"}
      </button>
    </div>
  );
}
