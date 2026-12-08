"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, CircleAlert, CircleCheck, List, LoaderCircle, RotateCcw, SkipForward } from "lucide-react";
import { walkClear, walkSave } from "@/app/(app)/inventory/count-actions";
import { plural } from "@/lib/format";

export type WalkLine = {
  id: number; sku: string; name: string | null; unit: string | null; lot_no: string | null; group: string; image: string | null;
  counted: number | null; state: string | null;
};
type Mode = { kind: "count" } | { kind: "recount" } | { kind: "third" };

const DONE = new Set(["match", "corrected", "confirmed", "disagree"]);
const isDone = (l: WalkLine) => (l.state ? DONE.has(l.state) : l.counted !== null);
const pending = (l: WalkLine) => l.state === "recount" || l.state === "third";

const RESULT: Record<string, { text: string; tone: "ok" | "warn" | "err" }> = {
  match: { text: "Matches A.I.", tone: "ok" },
  corrected: { text: "Recount matches A.I. (the first count was off)", tone: "ok" },
  confirmed: { text: "Recount matches your first count: the difference goes to an admin", tone: "warn" },
  disagree: { text: "The counts didn't agree: an admin will look at it", tone: "err" },
};

/**
 * Start Inventory Count: one item at a time, in shelf order. The counter never sees what A.I. has. A count that
 * doesn't match asks for a recount right away; if the recount matches neither, one last count.
 */
export function CountWalk({ countId, branchName, lines: start, submit }: { countId: number; branchName: string; lines: WalkLine[]; submit: (f: FormData) => Promise<void> }) {
  const router = useRouter();
  const [lines, setLines] = useState(start);
  const firstOpen = () => {
    const p = lines.findIndex(pending);
    if (p >= 0) return p;
    const n = lines.findIndex((l) => !isDone(l));
    return n >= 0 ? n : lines.length;
  };
  const [i, setI] = useState(firstOpen);
  const [mode, setMode] = useState<Mode>(() => {
    const l = start[firstOpen()];
    return l?.state === "recount" ? { kind: "recount" } : l?.state === "third" ? { kind: "third" } : { kind: "count" };
  });
  const [val, setVal] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ text: string; tone: "ok" | "warn" | "err" } | null>(null);
  const [list, setList] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const done = lines.filter(isDone).length;
  const total = lines.length;
  const l = lines[i];
  const summary = useMemo(() => {
    const c = { match: 0, corrected: 0, confirmed: 0, disagree: 0, list: 0 };
    for (const x of lines) {
      if (x.state && x.state in c) c[x.state as keyof typeof c]++;
      else if (x.counted !== null && !x.state) c.list++;
    }
    return c;
  }, [lines]);
  const skipped = lines.filter((x) => !isDone(x) && !pending(x));
  const waiting = lines.filter(pending);

  useEffect(() => {
    input.current?.focus();
  }, [i, mode.kind]);

  const go = (to: number) => {
    setError(null);
    setVal("");
    setI(Math.max(0, Math.min(to, lines.length)));
    const t = lines[to];
    setMode(t?.state === "recount" ? { kind: "recount" } : t?.state === "third" ? { kind: "third" } : { kind: "count" });
  };
  const nextOpen = (from: number, ls: WalkLine[]) => {
    for (let k = from + 1; k < ls.length; k++) if (!isDone(ls[k])) return k;
    for (let k = 0; k <= from && k < ls.length; k++) if (!isDone(ls[k])) return k;
    return ls.length;
  };

  const save = async () => {
    if (!l) return;
    setError(null);
    const t = val.trim().replace(/,/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return setError("Type how many are there (0 if there are none).");
    setBusy(true);
    const round = mode.kind === "count" ? 1 : mode.kind === "recount" ? 2 : 3;
    const r = await walkSave(l.id, Number(t), round).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    const ls = lines.map((x) => (x.id === l.id ? { ...x, counted: Number(t), state: r.state } : x));
    setLines(ls);
    setVal("");
    if (r.next === "recount") return setMode({ kind: "recount" });
    if (r.next === "third") return setMode({ kind: "third" });
    setFlash(RESULT[r.state] ?? { text: "Saved", tone: "ok" });
    setTimeout(() => setFlash(null), 2200);
    const n = nextOpen(i, ls);
    setI(n);
    const t2 = ls[n];
    setMode(t2?.state === "recount" ? { kind: "recount" } : t2?.state === "third" ? { kind: "third" } : { kind: "count" });
  };

  const redo = async () => {
    if (!l) return;
    setBusy(true);
    const r = await walkClear(l.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setLines((ls) => ls.map((x) => (x.id === l.id ? { ...x, counted: null, state: null } : x)));
    setMode({ kind: "count" });
    setVal("");
  };

  const pct = total ? Math.round((done / total) * 100) : 0;

  if (list) {
    return (
      <div className="col cw" style={{ gap: 10 }}>
        <button type="button" className="btn dark sm" style={{ alignSelf: "flex-start" }} onClick={() => setList(false)}><ArrowLeft size={15} /> Back to counting</button>
        <div className="list">
          {lines.map((x, k) => (
            <button key={x.id} type="button" className="item cw-li" onClick={() => { setList(false); go(k); }}>
              <span className={`cw-dot ${isDone(x) ? (x.state === "confirmed" ? "warn" : x.state === "disagree" ? "err" : "ok") : pending(x) ? "warn" : ""}`} />
              <span className="grow" style={{ minWidth: 0, textAlign: "left" }}>
                <span className="t ellipsis">{x.sku}{x.lot_no ? ` · lot ${x.lot_no}` : ""}</span>
                <span className="s ellipsis">{x.group} · {x.name}</span>
              </span>
              <span className="tiny faint">{pending(x) ? "Recount" : isDone(x) ? "Counted" : ""}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="col cw" style={{ gap: 12 }}>
      <div className="cw-top">
        <div className="cw-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
        <div className="row between small" style={{ gap: 8 }}>
          <span><b>{done}</b> of {total} counted · {branchName}</span>
          <button type="button" className="linkbtn small" onClick={() => setList(true)}><List size={14} /> All items</button>
        </div>
      </div>

      {flash ? (
        <div className={`alert ${flash.tone} small cw-flash`} role="status">
          {flash.tone === "ok" ? <CircleCheck size={16} /> : <CircleAlert size={16} />} {flash.text}
        </div>
      ) : null}

      {l ? (
        <section className={`card col cw-card${mode.kind === "recount" ? " re" : mode.kind === "third" ? " third" : ""}`}>
          <span className="eyebrow">{l.group} · item {i + 1} of {total}</span>
          <div className="cw-item">
            {l.image ? <img src={l.image} alt="" className="cw-img" /> : null}
            <div className="col tight" style={{ minWidth: 0 }}>
              <b className="cw-sku">{l.sku}</b>
              <span className="cw-name">{l.name}</span>
              {l.lot_no ? <span className="cw-lot">Lot {l.lot_no}</span> : null}
            </div>
          </div>
          {mode.kind === "count" ? (
            <p className="small muted" style={{ margin: 0 }}>
              Count every {l.unit ? plural(l.unit, 1) : "one"} on the shelf{l.lot_no ? " from this lot" : ""}, including anything set aside for orders that haven&apos;t left yet.
            </p>
          ) : mode.kind === "recount" ? (
            <div className="alert warn small"><RotateCcw size={16} style={{ flex: "none", marginTop: 2 }} /><span><b>That doesn&apos;t match A.I. Count it again.</b> Start over and count slowly, every row and every stack, including anything set aside for orders.</span></div>
          ) : (
            <div className="alert err small"><RotateCcw size={16} style={{ flex: "none", marginTop: 2 }} /><span><b>Your two counts didn&apos;t match each other. One last count.</b> Get a second person if you can.</span></div>
          )}
          <label className="cw-in">
            <span className="label">{mode.kind === "count" ? "How many are there?" : mode.kind === "recount" ? "Recount" : "Last count"}</span>
            <span className="row" style={{ gap: 8, alignItems: "center" }}>
              <input
                ref={input}
                className="input cw-num"
                inputMode="decimal"
                value={val}
                onChange={(e) => setVal(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
                placeholder="0"
                aria-label={`How many ${l.sku}`}
              />
              <span className="muted">{l.unit ? plural(l.unit, 2) : ""}</span>
            </span>
          </label>
          {error ? <div className="alert err small" role="alert">{error}</div> : null}
          <button type="button" className="btn block" onClick={save} disabled={busy}>
            {busy ? <LoaderCircle size={17} className="spin" /> : <Check size={17} />} {mode.kind === "count" ? "Save and next" : mode.kind === "recount" ? "Save the recount" : "Save the last count"}
          </button>
          <div className="row between" style={{ gap: 8 }}>
            <button type="button" className="btn dark sm" onClick={() => go(i - 1)} disabled={i === 0 || busy}><ArrowLeft size={15} /> Back</button>
            {isDone(l) || pending(l) ? (
              <button type="button" className="btn dark sm" onClick={redo} disabled={busy}><RotateCcw size={15} /> Count it fresh</button>
            ) : null}
            {mode.kind === "count" ? (
              <button type="button" className="btn dark sm" onClick={() => go(nextOpen(i, lines) === lines.length ? i + 1 : nextOpen(i, lines))} disabled={busy}>Skip for now <SkipForward size={15} /></button>
            ) : <span />}
          </div>
          {isDone(l) && l.state ? <span className="tiny faint center">Counted {l.counted}. {RESULT[l.state]?.text ?? ""}</span> : null}
        </section>
      ) : (
        <section className="card col" style={{ gap: 10 }}>
          <b style={{ fontSize: 18 }}>{skipped.length || waiting.length ? "Almost done" : "Every item is counted"}</b>
          <div className="cw-sum">
            <span><b>{summary.match}</b> matched A.I.</span>
            <span><b>{summary.corrected}</b> fixed on the recount</span>
            <span className={summary.confirmed ? "warn-t" : ""}><b>{summary.confirmed}</b> {summary.confirmed === 1 ? "real difference" : "real differences"}</span>
            <span className={summary.disagree ? "red" : ""}><b>{summary.disagree}</b> counts didn&apos;t agree</span>
          </div>
          {waiting.length ? (
            <div className="alert warn small"><CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} /><span>{waiting.length} {waiting.length === 1 ? "item needs its" : "items need their"} recount. <button type="button" className="linkbtn small" onClick={() => go(lines.findIndex(pending))}>Recount now <ArrowRight size={13} /></button></span></div>
          ) : null}
          {skipped.length ? (
            <div className="alert info small"><span>{skipped.length} {skipped.length === 1 ? "item was" : "items were"} skipped. Skipped items aren&apos;t changed. <button type="button" className="linkbtn small" onClick={() => go(lines.findIndex((x) => !isDone(x)))}>Count them <ArrowRight size={13} /></button></span></div>
          ) : null}
          <form action={submit} className="col" style={{ gap: 6 }}>
            <input type="hidden" name="id" value={countId} />
            <button type="submit" className="btn block" disabled={waiting.length > 0}>Send for approval</button>
            <span className="tiny faint center">An admin checks the differences. Once approved, they go into stock.</span>
          </form>
          <button type="button" className="linkbtn small" onClick={() => router.push(`/inventory/counts/${countId}`)}>See the whole count as a list</button>
        </section>
      )}
    </div>
  );
}
