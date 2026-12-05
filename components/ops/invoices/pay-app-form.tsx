"use client";

import { useMemo, useState } from "react";
import { aiaSummary, r2, rowsFromInput, type AiaRow, type AiaSummary } from "@/lib/ops/billing";

// A pay application, filled in line by line: how far along each piece of work is (percent done to date, or the dollars
// done this period) and any material stored on site. The math runs as you type; the server does it again on save.

const money = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
type In = Record<string, { pct?: string; amount?: string; stored?: string }>;

export type PayAppBase = { rows: AiaRow[]; retPct: number; prevCerts: number; prev: AiaSummary | null; appNo: number; periodTo: string };

export function PayAppForm({ base, busy, submitLabel, onSubmit, onCancel }: { base: PayAppBase; busy: boolean; submitLabel: string; onSubmit: (v: { period_to: string; retainage_pct: string; rows: In }) => void; onCancel?: () => void }) {
  const start = useMemo(() => {
    const o: In = {};
    for (const r of base.rows) {
      if (r.tax) continue;
      const done = r.prev_done + r.this_period;
      o[r.key] = { pct: r.scheduled ? String(Math.round((done / r.scheduled) * 1000) / 10) : "0", stored: r.stored ? String(r.stored) : "" };
    }
    return o;
  }, [base.rows]);
  const [input, setInput] = useState<In>(start);
  // Only what was changed goes into the math (a line left alone keeps its exact dollars, not a rounded percent).
  const [touched, setTouched] = useState<string[]>([]);
  const [ret, setRet] = useState(String(base.retPct));
  const [period, setPeriod] = useState(base.periodTo);
  const retNum = Math.max(0, Math.min(50, Number(ret.replace(/[%\s]/g, "")) || 0));
  const changed = useMemo(() => {
    const o: In = {};
    for (const [k, v] of Object.entries(input)) {
      const pct = touched.includes(`${k}:pct`) ? v.pct ?? "" : undefined;
      const stored = touched.includes(`${k}:stored`) ? v.stored ?? "" : undefined;
      if (pct !== undefined || stored !== undefined) o[k] = { ...(pct !== undefined ? { pct: pct.trim() === "" ? "0" : pct } : {}), ...(stored !== undefined ? { stored: stored.trim() === "" ? "0" : stored } : {}) };
    }
    return o;
  }, [input, touched]);
  const rows = useMemo(() => rowsFromInput(base.rows, changed), [base.rows, changed]);
  const sum = useMemo(() => aiaSummary(rows, retNum, base.prevCerts, 0, base.prev), [rows, retNum, base.prevCerts, base.prev]);
  const set = (key: string, k: "pct" | "stored", v: string) => {
    setInput((p) => ({ ...p, [key]: { ...p[key], [k]: v } }));
    setTouched((t) => (t.includes(`${key}:${k}`) ? t : [...t, `${key}:${k}`]));
  };
  const prevPct = (r: AiaRow) => (r.scheduled ? Math.round((r.prev_done / r.scheduled) * 1000) / 10 : 0);

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 10 }}>
        <label className="field" style={{ flex: "1 1 160px" }}>
          <span className="label">Work through</span>
          <input className="input sm" type="date" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </label>
        <label className="field" style={{ flex: "1 1 120px" }}>
          <span className="label">Retainage %</span>
          <input className="input sm" inputMode="decimal" value={ret} onChange={(e) => setRet(e.target.value)} aria-describedby="ret-help" />
        </label>
      </div>
      <span id="ret-help" className="tiny faint">Retainage is the part the GC holds back until the end (often 5 or 10%). For the last application, set it to 0 to bill what was held.</span>

      <div className="tbl-wrap card pa-tbl">
        <table className="tbl">
          <thead>
            <tr><th>Work</th><th className="num">Scheduled</th><th className="num">Done before</th><th className="num">% done to date</th><th className="num">Stored on site</th><th className="num">This period</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td><b>{r.name}</b>{r.detail ? <div className="tiny muted">{r.detail}</div> : null}{r.tax ? <div className="tiny faint">Follows the work</div> : null}</td>
                <td className="num">{money(r.scheduled)}</td>
                <td className="num">{money(r.prev_done)}<div className="tiny faint">{prevPct(r)}%</div></td>
                <td className="num">
                  {r.tax ? <span className="faint">{r.scheduled ? Math.round(((r.prev_done + r.this_period) / r.scheduled) * 1000) / 10 : 0}%</span> : (
                    <input className="input sm pa-in" inputMode="decimal" value={input[r.key]?.pct ?? ""} onChange={(e) => set(r.key, "pct", e.target.value)} aria-label={`${r.name}: percent done to date`} />
                  )}
                </td>
                <td className="num">
                  {r.tax ? null : <input className="input sm pa-in" inputMode="decimal" value={input[r.key]?.stored ?? ""} onChange={(e) => set(r.key, "stored", e.target.value)} placeholder="$0" aria-label={`${r.name}: material stored on site`} />}
                </td>
                <td className="num"><b>{money(r2(r.this_period + r.stored))}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Phones: one card per line. */}
      <div className="pa-cards col" style={{ gap: 8 }}>
        {rows.filter((r) => !r.tax).map((r) => (
          <div key={r.key} className="card col" style={{ gap: 8 }}>
            <div className="row between" style={{ gap: 8 }}><b className="ellipsis">{r.name}</b><span className="small">{money(r.scheduled)}</span></div>
            <span className="tiny faint">Done before: {money(r.prev_done)} ({prevPct(r)}%)</span>
            <div className="row" style={{ gap: 8 }}>
              <label className="field" style={{ flex: 1 }}><span className="label">% done to date</span><input className="input sm" inputMode="decimal" value={input[r.key]?.pct ?? ""} onChange={(e) => set(r.key, "pct", e.target.value)} /></label>
              <label className="field" style={{ flex: 1 }}><span className="label">Stored on site $</span><input className="input sm" inputMode="decimal" value={input[r.key]?.stored ?? ""} onChange={(e) => set(r.key, "stored", e.target.value)} placeholder="0" /></label>
            </div>
            <span className="small">This period: <b>{money(r2(r.this_period + r.stored))}</b></span>
          </div>
        ))}
      </div>

      <div className="card pa-sum">
        <span><i>Completed and stored to date</i>{money(sum.completed_to_date)}</span>
        <span><i>Retainage held ({retNum}%)</i>{sum.ret_total ? "−" : ""}{money(sum.ret_total)}</span>
        <span><i>Billed on earlier applications</i>{sum.prev_certs ? "−" : ""}{money(sum.prev_certs)}</span>
        <span className="big"><i>This application asks for</i>{money(sum.due)}</span>
        <span className="tiny faint"><i>Left to finish, with retainage</i>{money(sum.balance_to_finish)}</span>
      </div>
      {sum.due < 0 ? <div className="alert err small"><span>That&apos;s less than what was already billed. Check the percents.</span></div> : sum.due < 0.01 ? <span className="tiny faint">Nothing new to bill yet: type how far along each line is now{sum.ret_total > 0 ? ", or set retainage to 0 to bill what was held" : ""}.</span> : null}
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn" disabled={busy || sum.due < 0.01} onClick={() => onSubmit({ period_to: period, retainage_pct: String(retNum), rows: changed })}>{busy ? "Saving…" : submitLabel}</button>
        {onCancel ? <button type="button" className="btn dark" disabled={busy} onClick={onCancel}>Cancel</button> : null}
      </div>
    </div>
  );
}
