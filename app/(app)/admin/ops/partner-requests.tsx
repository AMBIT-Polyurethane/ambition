"use client";

import { useState, useTransition } from "react";
import { Copy, LoaderCircle, Store } from "lucide-react";
import { approvePartnerOps, declinePartnerOps } from "./actions";

export type PartnerRequest = {
  id: string;
  partner_id: string;
  partner: string;
  partner_logo: string | null;
  partner_color: string | null;
  company: string;
  contact: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  note: string | null;
  status: "requested" | "approved" | "declined";
  requested_at: string | null;
  decided_at: string | null;
  reason: string | null;
  company_id: string | null;
  prices: { sku: string; name: string; basis: string; price: number; special: boolean }[];
};

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const money = (n: number, lb: boolean) => `$${Number(n).toFixed(lb ? 3 : 2)}${lb ? "/lb" : ""}`;

/** Admin › AMBIT-OPS: distributors asking for AMBIT-OPS for their contractors (0139). */
type Said = { ok: boolean; text: string; link?: string; company: string };

export function PartnerRequests({ rows }: { rows: PartnerRequest[] }) {
  // What just happened stays on screen after the page refreshes (the invite link to copy).
  const [said, setSaid] = useState<Record<string, Said>>({});
  const open = rows.filter((r) => r.status === "requested");
  const done = rows.filter((r) => r.status !== "requested").slice(0, 8);
  const decided = Object.entries(said).filter(([id, x]) => x.ok && !open.some((r) => r.id === id));
  return (
    <section className="section" id="requests">
      <div className="eyebrow">Distributor requests{open.length ? ` (${open.length} waiting)` : ""}</div>
      {decided.map(([id, x]) => <Result key={id} x={x} />)}
      {!open.length && !decided.length ? <div className="card muted small">No requests waiting. Distributors ask from the AMBIT-OPS tab on their store desk.</div> : null}
      {open.map((r) => <RequestCard key={r.id} r={r} said={said[r.id] ?? null} onSaid={(x) => setSaid((all) => ({ ...all, [r.id]: { ...x, company: r.company } }))} />)}
      {done.length ? (
        <div className="list">
          {done.map((r) => (
            <div key={r.id} className="item">
              <div className="ic"><Store size={18} /></div>
              <div className="grow">
                <div className="t">{r.company} <span className="tiny faint">via {r.partner}</span></div>
                <div className="s">{r.status === "approved" ? `Approved ${day(r.decided_at)}` : `Declined ${day(r.decided_at)}${r.reason ? `: ${r.reason}` : ""}`}</div>
              </div>
              <span className={`pill ${r.status === "approved" ? "ok" : "grey"}`}>{r.status === "approved" ? "On AMBIT-OPS" : "Declined"}</span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Result({ x }: { x: Said }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={`alert ${x.ok ? "ok" : "err"} small`} role="status">
      <span>{x.text}</span>
      {x.link ? <button type="button" className="btn sm dark" onClick={() => { navigator.clipboard?.writeText(x.link!); setCopied(true); }}><Copy size={14} /> {copied ? "Copied" : "Copy invite link"}</button> : null}
    </div>
  );
}

function RequestCard({ r, said, onSaid }: { r: PartnerRequest; said: Said | null; onSaid: (x: Omit<Said, "company">) => void }) {
  const [pending, start] = useTransition();
  const [no, setNo] = useState(false);
  const [why, setWhy] = useState("");
  const res = said;
  const setRes = onSaid;
  const decided = res?.ok;
  return (
    <div className="card col pr-card" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 12, alignItems: "center" }}>
        <span className="pr-logo" style={{ background: r.partner_color ?? "#1c1c1c" }}>{r.partner_logo ? <img src={r.partner_logo} alt={r.partner} /> : <b>{r.partner}</b>}</span>
        <span className="col tight grow" style={{ minWidth: 0 }}>
          <b>{r.company}</b>
          <span className="small muted">{[r.contact, r.email, r.phone, [r.city, r.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</span>
          <span className="tiny faint">{r.partner} asked {day(r.requested_at)}</span>
        </span>
      </div>
      {r.note ? <div className="small">&ldquo;{r.note}&rdquo;</div> : null}
      <div className="col" style={{ gap: 4 }}>
        <span className="tiny muted">{r.partner}&apos;s price to them (their Cost HUB fills from this)</span>
        {r.prices.length ? (
          <div className="pr-prices">
            {r.prices.map((p) => (
              <span key={p.sku} className="pr-price"><span className="tiny faint">{p.name}</span><b>{money(p.price, p.basis === "lb")}</b>{p.special ? null : <span className="tiny faint">store price</span>}</span>
            ))}
          </div>
        ) : (
          <span className="small muted">No foam prices set for them yet. Their costs will be blank until {r.partner} sets them.</span>
        )}
      </div>
      {res ? <Result x={{ ...res }} /> : null}
      {!decided ? (
        no ? (
          <div className="row wrap" style={{ gap: 8 }}>
            <input className="input sm grow" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why (the distributor sees this, optional)" maxLength={500} />
            <button type="button" className="btn sm" disabled={pending} onClick={() => start(async () => { const x = await declinePartnerOps(r.id, why); setRes(x.ok ? { ok: true, text: x.message } : { ok: false, text: x.error }); })}>Decline</button>
            <button type="button" className="btn sm dark" onClick={() => setNo(false)}>Back</button>
          </div>
        ) : (
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn" disabled={pending} onClick={() => start(async () => { const x = await approvePartnerOps(r.id); setRes(x.ok ? { ok: true, text: x.message, link: x.link } : { ok: false, text: x.error }); })}>
              {pending ? <LoaderCircle size={16} className="spin" /> : null} Approve and send their beta invite
            </button>
            <button type="button" className="btn dark" disabled={pending} onClick={() => setNo(true)}>Decline</button>
          </div>
        )
      ) : null}
    </div>
  );
}
