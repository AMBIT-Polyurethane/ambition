import Link from "next/link";
import { dateShort, money } from "@/lib/format";
import { COMM_STATUS, whatSold, type CommRow } from "@/lib/commissions";
import { CommFix } from "./comm-fix";

/** A list of orders and their commission. Admins also get the Fix button (paid date, pay anyway, no commission). */
export function CommTable({ rows, admin = false, showRep = false, empty }: { rows: CommRow[]; admin?: boolean; showRep?: boolean; empty: string }) {
  if (!rows.length) return <p className="small muted" style={{ margin: 0 }}>{empty}</p>;
  const total = rows.reduce((s, r) => s + r.commission, 0);
  return (
    <div className="cr-wrap">
      <table className="cr-table comm-table">
        <thead>
          <tr>
            <th>Order</th>
            {showRep ? <th>Rep</th> : null}
            <th>Customer</th>
            <th className="hide-sm">Completed</th>
            <th className="hide-sm">Due</th>
            <th className="hide-sm">Paid</th>
            <th>Commission</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.order_id}>
              <td>
                <Link href={`/orders/${r.order_id}`}>#{r.order_no}</Link>
                {r.invoice_no ? <span className="tiny faint"> · inv {r.invoice_no}</span> : null}
              </td>
              {showRep ? <td className="left">{r.rep_name ?? ""}</td> : null}
              <td className="left">
                <span className="comm-co">{r.company_name ?? ""}</span>
                <span className="tiny faint">{whatSold(r, money)}</span>
                <span className="tiny faint show-sm">Completed {dateShort(r.completed_on)}{r.paid_on ? ` · paid ${dateShort(r.paid_on)}` : ""}</span>
              </td>
              <td className="hide-sm">{dateShort(r.completed_on)}</td>
              <td className="hide-sm">{dateShort(r.due_on)}</td>
              <td className="hide-sm">{r.paid_on ? dateShort(r.paid_on) : <span className="faint">Not yet</span>}</td>
              <td className="strong">{money(r.commission)}</td>
              <td className="left">
                <span className={`pill ${COMM_STATUS[r.status].pill}`}>{COMM_STATUS[r.status].label}</span>
                <span className="tiny faint comm-why">{r.reason}{r.manual && r.note ? ` · ${r.note}` : ""}</span>
                {admin ? <CommFix row={r} /> : null}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={showRep ? 3 : 2} className="left strong">{rows.length} {rows.length === 1 ? "order" : "orders"}</td>
            <td className="hide-sm" colSpan={3} />
            <td className="strong">{money(total)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
