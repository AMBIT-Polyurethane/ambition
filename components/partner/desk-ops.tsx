"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Building2, CircleCheck, Clock, LoaderCircle, Plus, Search, Send, Undo2, XCircle } from "lucide-react";
import { cancelOpsRequest, requestOps, saveCustomer } from "@/app/store/desk-actions";
import { PriceRow, type DeskPriceItem } from "./desk-customers";

// AMBIT-OPS for a distributor's contractors (0139): set their prices, ask AMBIT, see where each one stands.

export type OpsCustomer = {
  id: string;
  company: string;
  contact: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  off_pct: number;
  active: boolean;
  ops_status: "requested" | "approved" | "declined" | null;
  ops_requested_at: string | null;
  ops_decided_at: string | null;
  ops_reason: string | null;
  ops_note: string | null;
};

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

export function DeskOps({ slug, store, customers: start, foam, prices: startPrices, readOnly }: { slug: string; store: string; customers: OpsCustomer[]; foam: DeskPriceItem[]; prices: Record<string, Record<string, number>>; readOnly: boolean }) {
  const [customers, setCustomers] = useState(start);
  const [prices, setPrices] = useState(startPrices);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const set = (id: string, patch: Partial<OpsCustomer>) => setCustomers((all) => all.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const waiting = customers.filter((c) => c.ops_status === "requested");
  const on = customers.filter((c) => c.ops_status === "approved");
  const declined = customers.filter((c) => c.ops_status === "declined");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rest = customers.filter((c) => !c.ops_status && c.active && words.every((w) => `${c.company} ${c.contact ?? ""} ${c.email ?? ""} ${c.city ?? ""}`.toLowerCase().includes(w)));
  const onPrice = (cid: string) => (itemId: string, v: number | null) =>
    setPrices((all) => {
      const mine = { ...(all[cid] ?? {}) };
      if (v === null) delete mine[itemId];
      else mine[itemId] = v;
      return { ...all, [cid]: mine };
    });

  return (
    <div className="adc-stack-s">
      <div className="ptn-desk-h">
        <span>
          <h1 className="adc-h1">AMBIT-OPS</h1>
          <span className="adc-muted">Put your contractors on AMBIT-OPS, AMBIT&apos;s software for running a spray foam business: leads, quotes, takeoffs, scheduling, crews and job costing.</span>
        </span>
        {!readOnly ? <button type="button" className="adc-cta" onClick={() => setAdding(true)}><Plus size={18} aria-hidden="true" /> Add a contractor</button> : null}
      </div>

      <section className="ptn-ops-how" aria-label="How it works">
        <div><b>1</b><span><strong>Add the contractor</strong> and the prices you charge them for AMBIT foam.</span></div>
        <div><b>2</b><span><strong>Ask AMBIT</strong> to turn AMBIT-OPS on for them.</span></div>
        <div><b>3</b><span><strong>AMBIT approves</strong> and emails them their login. Their material costs in AMBIT-OPS come from your prices, and they order from {store} with the same login.</span></div>
      </section>

      {adding ? (
        <AddContractor
          slug={slug}
          onCancel={() => setAdding(false)}
          onSaved={(c) => {
            setCustomers((all) => [...all, c].sort((a, b) => a.company.localeCompare(b.company)));
            setAdding(false);
            setOpen(c.id);
          }}
        />
      ) : null}

      {waiting.length ? (
        <section className="ptn-card" aria-label="Waiting for AMBIT">
          <span className="ptn-card-h"><Clock size={18} aria-hidden="true" /><b>Waiting for AMBIT ({waiting.length})</b></span>
          {waiting.map((c) => (
            <div key={c.id} className="ptn-ops-row">
              <Building2 size={18} aria-hidden="true" />
              <span className="ptn-ops-who"><b>{c.company}</b><span className="adc-muted small">{[c.contact, c.email].filter(Boolean).join(" · ")} · asked {day(c.ops_requested_at)}</span></span>
              {!readOnly ? <CancelButton slug={slug} id={c.id} onDone={() => set(c.id, { ops_status: null, ops_requested_at: null })} /> : null}
            </div>
          ))}
        </section>
      ) : null}

      {on.length ? (
        <section className="ptn-card" aria-label="On AMBIT-OPS">
          <span className="ptn-card-h"><CircleCheck size={18} aria-hidden="true" /><b>On AMBIT-OPS ({on.length})</b></span>
          {on.map((c) => (
            <div key={c.id} className="ptn-ops-row">
              <Building2 size={18} aria-hidden="true" />
              <span className="ptn-ops-who"><b>{c.company}</b><span className="adc-muted small">{[c.contact, c.email].filter(Boolean).join(" · ")} · since {day(c.ops_decided_at)}</span></span>
              <Link href={`/store/${slug}/desk/customers?c=${c.id}`} className="ptn-linkbtn">Their prices</Link>
            </div>
          ))}
        </section>
      ) : null}

      {declined.length ? (
        <section className="ptn-card" aria-label="Not approved">
          <span className="ptn-card-h"><XCircle size={18} aria-hidden="true" /><b>Not approved yet ({declined.length})</b></span>
          {declined.map((c) => (
            <div key={c.id} className="ptn-ops-row">
              <Building2 size={18} aria-hidden="true" />
              <span className="ptn-ops-who"><b>{c.company}</b><span className="adc-muted small">{c.ops_reason ? `AMBIT: ${c.ops_reason}` : "AMBIT didn't turn it on yet."}</span></span>
              {!readOnly ? <button type="button" className="ptn-linkbtn" onClick={() => setOpen(open === c.id ? null : c.id)}>Ask again</button> : null}
              {open === c.id ? <RequestPanel slug={slug} c={c} foam={foam} prices={prices[c.id] ?? {}} readOnly={readOnly} onPrice={onPrice(c.id)} onSent={(p) => { set(c.id, p); setOpen(null); }} /> : null}
            </div>
          ))}
        </section>
      ) : null}

      <section className="ptn-card" aria-label="Your contractors">
        <span className="ptn-card-h"><b>Your contractors</b></span>
        <label className="adc-search light"><Search size={18} aria-hidden="true" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a contractor" aria-label="Find a contractor" /></label>
        {rest.map((c) => (
          <div key={c.id} className={`ptn-ops-row${open === c.id ? " open" : ""}`}>
            <Building2 size={18} aria-hidden="true" />
            <span className="ptn-ops-who"><b>{c.company}</b><span className="adc-muted small">{[c.contact, c.city, c.email].filter(Boolean).join(" · ") || "No contact yet"}</span></span>
            {!readOnly ? <button type="button" className={open === c.id ? "ptn-linkbtn" : "adc-add sm"} onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? "Close" : "Set up AMBIT-OPS"}</button> : null}
            {open === c.id ? <RequestPanel slug={slug} c={c} foam={foam} prices={prices[c.id] ?? {}} readOnly={readOnly} onPrice={onPrice(c.id)} onSent={(p) => { set(c.id, p); setOpen(null); }} /> : null}
          </div>
        ))}
        {!rest.length ? <span className="adc-muted small">{customers.length ? "Everyone here is on AMBIT-OPS or waiting for AMBIT." : "No contractors yet. Add one to get started."}</span> : null}
      </section>
    </div>
  );
}

function CancelButton({ slug, id, onDone }: { slug: string; id: string; onDone: () => void }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="ptn-linkbtn" disabled={pending} onClick={() => start(async () => { const r = await cancelOpsRequest(slug, id); if (r.ok) onDone(); })}>
      {pending ? <LoaderCircle size={14} className="spin" /> : <Undo2 size={14} />} Take it back
    </button>
  );
}

function RequestPanel({ slug, c, foam, prices, readOnly, onPrice, onSent }: { slug: string; c: OpsCustomer; foam: DeskPriceItem[]; prices: Record<string, number>; readOnly: boolean; onPrice: (itemId: string, v: number | null) => void; onSent: (p: Partial<OpsCustomer>) => void }) {
  const [pending, start] = useTransition();
  const [f, setF] = useState({ contact: c.contact ?? "", email: c.email ?? "", phone: c.phone ?? "", note: "" });
  const [err, setErr] = useState<string | null>(null);
  const priced = foam.filter((i) => prices[i.id] !== undefined || i.price !== null).length;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div className="ptn-ops-panel">
      {foam.length ? (
        <div className="adc-stack-s" style={{ gap: 8 }}>
          <b>Your price to {c.company}, per lb</b>
          <span className="adc-muted small">This is what their foam costs in AMBIT-OPS, and what they see in your store. Empty uses your store price{c.off_pct ? ` less their ${c.off_pct}% off` : ""}.</span>
          {foam.map((i) => <PriceRow key={i.id} slug={slug} customerId={c.id} item={i} value={prices[i.id]} perLb readOnly={readOnly} onSaved={(v) => onPrice(i.id, v)} />)}
        </div>
      ) : null}
      <div className="adc-f2">
        <label className="adc-f">Contact name<input value={f.contact} onChange={set("contact")} maxLength={120} /></label>
        <label className="adc-f">Email for their login<input type="email" value={f.email} onChange={set("email")} maxLength={160} required /></label>
        <label className="adc-f">Cell (for the text invite)<input value={f.phone} onChange={set("phone")} maxLength={40} inputMode="tel" /></label>
        <label className="adc-f">Note to AMBIT (optional)<input value={f.note} onChange={set("note")} maxLength={1000} placeholder="Rigs, crew size, anything AMBIT should know" /></label>
      </div>
      {!priced && foam.length ? <span className="adc-muted small">Tip: set at least one foam price above so their costs fill in on day one.</span> : null}
      {err ? <div className="adc-err" role="alert">{err}</div> : null}
      {!readOnly ? (
        <button
          type="button"
          className="adc-cta"
          disabled={pending || !f.email.includes("@")}
          onClick={() =>
            start(async () => {
              setErr(null);
              const r = await requestOps(slug, c.id, f);
              if (!r.ok) return setErr(r.error);
              onSent({ ops_status: "requested", ops_requested_at: new Date().toISOString(), contact: f.contact || c.contact, email: f.email.toLowerCase(), phone: f.phone || c.phone });
            })
          }
        >
          {pending ? <LoaderCircle size={18} className="spin" /> : <Send size={18} />} Ask AMBIT to turn on AMBIT-OPS
        </button>
      ) : null}
    </div>
  );
}

function AddContractor({ slug, onCancel, onSaved }: { slug: string; onCancel: () => void; onSaved: (c: OpsCustomer) => void }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="ptn-card"
      action={(fd) => {
        const s = (k: string) => String(fd.get(k) ?? "").trim();
        start(async () => {
          setErr(null);
          const input = { id: null, company: s("company"), contact: s("contact"), email: s("email"), phone: s("phone"), street: "", city: s("city"), state: s("state"), zip: "", terms: "", off_pct: "0", notes: "", active: true };
          const r = await saveCustomer(slug, input);
          if (!r.ok || !r.id) return setErr(r.ok ? "That didn't save." : r.error);
          onSaved({ id: r.id, company: input.company, contact: input.contact || null, email: input.email.toLowerCase() || null, phone: input.phone || null, city: input.city || null, state: input.state.toUpperCase() || null, off_pct: 0, active: true, ops_status: null, ops_requested_at: null, ops_decided_at: null, ops_reason: null, ops_note: null });
        });
      }}
    >
      <span className="ptn-card-h"><Plus size={18} aria-hidden="true" /><b>Add a contractor</b></span>
      <div className="adc-f2">
        <label className="adc-f">Company<input name="company" required maxLength={160} autoFocus /></label>
        <label className="adc-f">Contact name<input name="contact" maxLength={120} /></label>
        <label className="adc-f">Email<input name="email" type="email" maxLength={160} /></label>
        <label className="adc-f">Cell<input name="phone" maxLength={40} inputMode="tel" /></label>
        <label className="adc-f">City<input name="city" maxLength={80} /></label>
        <label className="adc-f">State<input name="state" maxLength={2} placeholder="MI" /></label>
      </div>
      {err ? <div className="adc-err" role="alert">{err}</div> : null}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="submit" className="adc-cta" disabled={pending}>{pending ? <LoaderCircle size={18} className="spin" /> : <Plus size={18} />} Add them</button>
        <button type="button" className="ptn-linkbtn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
