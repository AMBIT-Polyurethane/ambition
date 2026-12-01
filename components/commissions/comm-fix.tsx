"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Wrench } from "lucide-react";
import { setCommission } from "@/app/(app)/commissions/actions";
import type { CommRow } from "@/lib/commissions";

/**
 * Admins: fix one order's commission. The date the customer really paid (the 30-day rule then decides), pay it no
 * matter what, no commission, or back to automatic.
 */
export function CommFix({ row }: { row: CommRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [paidOn, setPaidOn] = useState(row.manual ? row.paid_on ?? "" : "");
  const [note, setNote] = useState(row.note ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [pending, go] = useTransition();
  const save = (force: "" | "earned" | "forfeited", date = paidOn, n = note) =>
    go(async () => {
      setErr(null);
      const r = await setCommission({ order: row.order_id, paidOn: date, force, note: n });
      if (!r.ok) return setErr(r.error);
      setOpen(false);
      router.refresh();
    });

  if (!open) {
    return (
      <button type="button" className="linkbtn comm-fix-btn" onClick={() => setOpen(true)} aria-label={`Fix the commission on order ${row.order_no}`}>
        <Wrench size={12} /> {row.manual ? "Fixed by an admin: change" : "Fix"}
      </button>
    );
  }
  return (
    <div className="comm-fix col" style={{ gap: 8, marginTop: 8 }}>
      <label className="field">
        <span className="label">Customer paid on</span>
        <input className="input sm" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
      </label>
      <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" maxLength={500} aria-label="Note" />
      <div className="row wrap" style={{ gap: 6 }}>
        <button type="button" className="btn sm" disabled={pending || !paidOn} onClick={() => save("")}>Save paid date</button>
        <button type="button" className="b2 quiet sm" disabled={pending} onClick={() => save("earned")}>Pay it anyway</button>
        <button type="button" className="b2 quiet sm" disabled={pending} onClick={() => save("forfeited")}>No commission</button>
        {row.manual ? <button type="button" className="b2 quiet sm" disabled={pending} onClick={() => save("", "", "")}>Back to automatic</button> : null}
        <button type="button" className="linkbtn sm" onClick={() => setOpen(false)}>Close</button>
      </div>
      {err ? <span className="tiny" style={{ color: "var(--err-text)" }}><CircleAlert size={12} /> {err}</span> : null}
    </div>
  );
}
