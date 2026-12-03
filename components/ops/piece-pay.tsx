import { HandCoins } from "lucide-react";
import { money } from "@/lib/ops/quote-calc";
import { payLineText, payTypeLabel } from "@/lib/ops/pay";
import type { TripPay } from "@/lib/ops/pay-server";
import { Submit } from "@/components/forms";
import { savePaySplit } from "@/app/(app)/ops/work-orders/pay-actions";

/** Piece-rate pay on a trip (0134): each piece-rate installer's share; the scheduler sets the split. */
export function PiecePayCard({ pay, trip, back, canSplit }: { pay: TripPay; trip: string; back: string; canSplit: boolean }) {
  if (!pay.shares.length) return null;
  return (
    <section className="card col" style={{ gap: 10 }}>
      <div className="row between" style={{ gap: 8 }}>
        <b><HandCoins size={17} style={{ verticalAlign: -3 }} /> Piece-rate pay</b>
        <span className="tiny faint">{pay.basis === "logged" ? "From what the crew logged" : "From what was sold (updates as the crew logs)"}</span>
      </div>
      <form action={savePaySplit} className="col" style={{ gap: 8 }}>
        <input type="hidden" name="trip" value={trip} />
        <input type="hidden" name="back" value={back} />
        {pay.shares.map((s) => (
          <div key={s.crew_id} className="piece-row">
            <span className="grow col tight" style={{ minWidth: 0 }}>
              <b>{s.name} <span className="tiny faint">· {payTypeLabel(s.pay_type)}</span></b>
              <span className="tiny faint">{s.lines.map(payLineText).join(" · ") || "No rates match this work"}{s.unpriced.length ? ` · not on their pay table: ${s.unpriced.join(", ")}` : ""}</span>
            </span>
            {canSplit ? (
              <label className="piece-pct"><input className="input sm" name={`pct_${s.crew_id}`} defaultValue={s.pct} inputMode="decimal" aria-label={`${s.name} split`} /><i>%</i></label>
            ) : <span className="small">{s.pct}%</span>}
            <span className="col tight" style={{ textAlign: "right" }}>
              <b>{money(s.amount)}</b>
              <span className="tiny faint">of {money(s.total)}</span>
            </span>
          </div>
        ))}
        {pay.hourly.length ? <span className="tiny faint">Hourly on this trip (no piece pay): {pay.hourly.join(", ")}</span> : null}
        {canSplit && pay.shares.length > 1 ? (
          <span className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Submit className="btn sm dark" pendingText="Saving…">Save split</Submit>
            <span className="tiny faint">Piece rate isn&apos;t doubled for a second installer: it&apos;s split. Leave a box blank to split evenly.</span>
          </span>
        ) : null}
      </form>
    </section>
  );
}
