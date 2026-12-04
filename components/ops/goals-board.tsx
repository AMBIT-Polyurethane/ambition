"use client";

import { useState } from "react";
import { Factory, Pencil, Target, TrendingUp } from "lucide-react";
import { GOAL_METRICS, elapsed, fmtGoal, pace, type Actuals, type GoalMetric, type GoalPeriod } from "@/lib/ops/goals";
import { copyRestOfYear, saveGoals } from "@/app/(app)/ops/goals/actions";
import { Note, useSave } from "@/components/ops/cost-hub/shared";

// Goals: a card per number with how far along it is and whether this pace gets there. Owner and office set them.

export function GoalsBoard({
  tabs,
  period,
  from,
  to,
  month,
  today,
  label,
  targets,
  fromMonths,
  actuals,
  canEdit,
}: {
  tabs: React.ReactNode;
  period: GoalPeriod;
  from: string;
  to: string;
  month: string;
  today: string;
  label: string;
  targets: Partial<Record<GoalMetric, number>>;
  fromMonths: Partial<Record<GoalMetric, number>>;
  actuals: Actuals;
  canEdit: boolean;
}) {
  const none = !Object.keys(targets).length && !Object.keys(fromMonths).length;
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(GOAL_METRICS.map((m) => [m.key, targets[m.key] !== undefined ? String(targets[m.key]) : ""])));
  const save = useSave();
  const copy = useSave();
  const done = elapsed(from, to, today);
  const future = today < from;
  const past = today > to;
  const left = Math.max(0, Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime()) / 86400000) + 1);
  const weeksLeft = Math.max(1, left / 7);

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap between" style={{ gap: 10, alignItems: "center" }}>
        {tabs}
        {canEdit && !edit ? (
          <button type="button" className="btn sm" onClick={() => setEdit(true)}><Pencil size={14} /> {none ? "Set goals" : "Change goals"}</button>
        ) : null}
      </div>

      {!past && !future ? (
        <div className="gl-time">
          <div className="gbar" aria-hidden="true"><div className="fill" style={{ width: `${Math.round(done * 100)}%` }} /></div>
          <span className="tiny muted">{Math.round(done * 100)}% of {period === "year" ? "the year" : "the month"} gone · {left} day{left === 1 ? "" : "s"} left</span>
        </div>
      ) : null}

      {edit ? (
        <section className="card col" style={{ gap: 12 }}>
          <b>Goals for {label}</b>
          <span className="small muted">Leave a box empty for no goal. {period === "month" ? "Production comes from the crews' finished work orders." : "Or set them month by month, and the year adds them up."}</span>
          {(["Sales", "Production"] as const).map((g) => (
            <div key={g} className="col" style={{ gap: 8 }}>
              <span className="eyebrow">{g}</span>
              <div className="gl-form">
                {GOAL_METRICS.filter((m) => m.group === g).map((m) => (
                  <label key={m.key} className="col" style={{ gap: 4 }}>
                    <span className="tiny muted">{m.label}</span>
                    <span className="price-in">
                      {m.money ? <span aria-hidden="true">$</span> : null}
                      <input className="input sm" inputMode="decimal" value={f[m.key]} onChange={(e) => setF((x) => ({ ...x, [m.key]: e.target.value }))} placeholder={fromMonths[m.key] ? fmtGoal(m.key, fromMonths[m.key] ?? 0).replace("$", "") : ""} />
                      {m.unit ? <span aria-hidden="true">{m.unit}</span> : null}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
          <Note msg={save.msg} />
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn" disabled={save.pending} onClick={() => save.run(() => saveGoals(period, from, f), "Goals saved.", (r) => r.ok && setEdit(false))}>{save.pending ? "Saving…" : "Save goals"}</button>
            <button type="button" className="btn dark" onClick={() => setEdit(false)}>Cancel</button>
          </div>
        </section>
      ) : null}

      {!edit && none ? (
        <section className="card col" style={{ gap: 6 }}>
          <b><Target size={16} style={{ verticalAlign: -3 }} /> No goals for {label} yet</b>
          <span className="small muted">{canEdit ? "Set a sales goal and a production goal, and this screen shows every day whether you're on pace." : "The owner or office sets the goals."} Here&apos;s what&apos;s done so far:</span>
        </section>
      ) : null}

      {(["Sales", "Production"] as const).map((g) => (
        <section key={g} className="col" style={{ gap: 10 }}>
          <b className="gl-group">{g === "Sales" ? <TrendingUp size={17} /> : <Factory size={17} />} {g}</b>
          <div className="gl-grid">
            {GOAL_METRICS.filter((m) => m.group === g).map((m) => {
              const target = targets[m.key] ?? fromMonths[m.key] ?? null;
              const actual = actuals[m.key] ?? 0;
              const p = target ? pace(actual, target, done) : null;
              const pct = p ? Math.min(1, p.pct) : 0;
              const hit = p && p.pct >= 1;
              const need = target ? Math.max(0, target - actual) : 0;
              const state = !p ? "" : hit ? "hit" : past ? "miss" : future ? "" : p.onPace ? "on" : "behind";
              return (
                <article key={m.key} className={`card gl-card ${state}`}>
                  <span className="tiny muted" title={m.hint}>{m.label}</span>
                  <span className="gl-num">{fmtGoal(m.key, actual)}</span>
                  {target ? (
                    <>
                      <span className="small muted">
                        of {fmtGoal(m.key, target)}
                        {targets[m.key] === undefined && fromMonths[m.key] ? " (the monthly goals)" : ""}
                        {` · ${Math.round((p?.pct ?? 0) * 100)}%`}
                      </span>
                      <div className="gbar" aria-hidden="true"><div className="fill" style={{ width: `${Math.round(pct * 100)}%` }} /></div>
                      <span className={`tiny gl-pace ${state}`}>
                        {hit
                          ? "Goal hit."
                          : past
                            ? `Missed by ${fmtGoal(m.key, need)}.`
                            : future
                              ? "Hasn't started yet."
                              : p?.onPace
                                ? `On pace for ${fmtGoal(m.key, p.projected)}.`
                                : `Behind: ${fmtGoal(m.key, need)} to go, about ${fmtGoal(m.key, need / weeksLeft)} a week.`}
                      </span>
                    </>
                  ) : (
                    <span className="tiny faint">No goal set</span>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {canEdit && period === "month" && Object.keys(targets).length && month.slice(5) !== "12" ? (
        <div className="col" style={{ gap: 6 }}>
          <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} disabled={copy.pending} onClick={() => copy.run(() => copyRestOfYear(month))}>
            {copy.pending ? "Copying…" : `Use these goals for the rest of ${month.slice(0, 4)}`}
          </button>
          <Note msg={copy.msg} />
        </div>
      ) : null}
    </div>
  );
}
