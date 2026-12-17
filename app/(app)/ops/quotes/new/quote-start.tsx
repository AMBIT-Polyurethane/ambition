"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { MapPin, Plus, Search, X } from "lucide-react";
import { Submit } from "@/components/forms";
import { AddressFields, NewAddress, emptyAddress, type AddressDraft } from "@/components/ops/job-address";
import { addressLine, phoneText } from "@/lib/ops/crm";
import { getCustomer, quickCustomer, searchCustomers, type CustomerHit } from "../../crm-actions";
import { createQuote } from "../actions";

type Draft = { kind: "person" | "company"; first: string; last: string; company: string; phone: string; email: string; addr: AddressDraft };

/** What they typed in the search, as a start on the new customer: a name, a phone number or an email. */
function draftFrom(q: string): Draft {
  const t = q.trim();
  const d: Draft = { kind: "person", first: "", last: "", company: "", phone: "", email: "", addr: emptyAddress };
  if (/@/.test(t)) return { ...d, email: t };
  if (/^[\d\s()+.-]{7,}$/.test(t)) return { ...d, phone: t };
  if (/\b(llc|inc|co|corp|company|homes|builders?|construction|insulation)\b\.?/i.test(t)) return { ...d, kind: "company", company: t };
  const [first, ...rest] = t.split(/\s+/);
  return { ...d, first: first ?? "", last: rest.join(" ") };
}

/**
 * Find the customer (name, phone, email or street), pick the job address, start. Dec 17 2026: no match? Type the
 * customer in right here; they're saved to the customer list with their job address. A customer picked from the list
 * can get a new job address the same way.
 */
export function QuoteStart({ takeoffs, takeoffId, takeoffName }: { takeoffs: { id: string; name: string; customer: string | null }[]; takeoffId: string | null; takeoffName: string | null }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const [cust, setCust] = useState<CustomerHit | null>(null);
  const [prop, setProp] = useState("");
  const [addingAddr, setAddingAddr] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dup, setDup] = useState<{ id: string; name: string } | null>(null);
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    timer.current = setTimeout(() => start(async () => setHits(await searchCustomers(q))), 220);
  }, [q]);

  const pick = (c: CustomerHit, propId?: string | null) => {
    setCust(c);
    setProp(propId ?? c.properties[0]?.id ?? "");
    setAddingAddr(false);
    setDraft(null);
    setErr(null);
    setDup(null);
  };

  const saveNew = async (confirmDup = false) => {
    if (!draft) return;
    setBusy(true);
    setErr(null);
    const f = new FormData();
    f.set("kind", draft.kind);
    f.set("first_name", draft.first);
    f.set("last_name", draft.last);
    f.set("company_name", draft.company);
    f.set("phone", draft.phone);
    f.set("email", draft.email);
    f.set("street", draft.addr.street);
    f.set("city", draft.addr.city);
    f.set("state", draft.addr.state);
    f.set("zip", draft.addr.zip);
    if (confirmDup) f.set("confirm_dup", "1");
    const r = await quickCustomer(f);
    setBusy(false);
    if (!r.ok) {
      setErr(r.error);
      setDup(r.dup ?? null);
      return;
    }
    pick(r.customer, r.propertyId);
  };

  const takeDup = async () => {
    if (!dup) return;
    setBusy(true);
    const c = await getCustomer(dup.id);
    setBusy(false);
    if (c) pick(c);
  };

  return (
    <form action={createQuote} className="card col" style={{ gap: 12 }}>
      {cust ? (
        <>
          <input type="hidden" name="customer_id" value={cust.id} />
          <div className="ops-picked">
            <span className="grow col tight" style={{ minWidth: 0 }}>
              <b className="ellipsis">{cust.name}</b>
              <span className="tiny faint ellipsis">{[phoneText(cust.phone), cust.email].filter(Boolean).join(" · ")}</span>
            </span>
            <button type="button" className="iconbtn" aria-label="Pick someone else" onClick={() => setCust(null)}><X size={16} /></button>
          </div>
          <input type="hidden" name="property_id" value={prop} />
          {addingAddr ? (
            <NewAddress
              customerId={cust.id}
              onSaved={(p) => {
                setCust({ ...cust, properties: [...cust.properties, p] });
                setProp(p.id);
                setAddingAddr(false);
              }}
              onCancel={() => setAddingAddr(false)}
            />
          ) : cust.properties.length ? (
            <label className="field">
              <span className="label">Job address</span>
              <select className="select" value={prop} onChange={(e) => (e.target.value === "__new" ? setAddingAddr(true) : setProp(e.target.value))}>
                {cust.properties.map((p) => <option key={p.id} value={p.id}>{addressLine(p) || p.label || "Address"}</option>)}
                <option value="">None yet</option>
                <option value="__new">+ New address…</option>
              </select>
            </label>
          ) : (
            <div className="field">
              <span className="label">Job address</span>
              <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} onClick={() => setAddingAddr(true)}><Plus size={15} /> Add the job address</button>
            </div>
          )}
          <label className="field">
            <span className="label">Job name (optional)</span>
            <input className="input" name="title" maxLength={140} placeholder="Attic and walls, new build lot 12…" />
          </label>
          {takeoffs.length ? (
            <label className="field">
              <span className="label">Fill it from a takeoff (optional)</span>
              <select className="select" name="takeoff_id" defaultValue={takeoffId ?? ""}>
                <option value="">No, I&apos;ll add the work myself</option>
                {takeoffs.map((t) => <option key={t.id} value={t.id}>{t.name}{t.customer ? ` · ${t.customer}` : ""}</option>)}
              </select>
            </label>
          ) : takeoffId ? <input type="hidden" name="takeoff_id" value={takeoffId} /> : null}
          {takeoffName ? <span className="tiny faint">From takeoff: {takeoffName}</span> : null}
          {addingAddr ? null : <Submit className="btn" pendingText="Starting…">Start the quote</Submit>}
        </>
      ) : draft ? (
        <>
          <div className="row between">
            <b>New customer</b>
            <button type="button" className="iconbtn" aria-label="Back to search" onClick={() => { setDraft(null); setErr(null); setDup(null); }}><X size={16} /></button>
          </div>
          <div className="seg sm" role="radiogroup" aria-label="Person or company">
            <button type="button" role="radio" aria-checked={draft.kind === "person"} className={draft.kind === "person" ? "on" : ""} onClick={() => setDraft({ ...draft, kind: "person" })}>Person</button>
            <button type="button" role="radio" aria-checked={draft.kind === "company"} className={draft.kind === "company" ? "on" : ""} onClick={() => setDraft({ ...draft, kind: "company" })}>Company</button>
          </div>
          {draft.kind === "person" ? (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <label className="field" style={{ flex: "1 1 140px" }}><span className="label">First name</span><input className="input sm" value={draft.first} onChange={(e) => setDraft({ ...draft, first: e.target.value })} maxLength={60} autoFocus autoComplete="off" /></label>
              <label className="field" style={{ flex: "1 1 140px" }}><span className="label">Last name</span><input className="input sm" value={draft.last} onChange={(e) => setDraft({ ...draft, last: e.target.value })} maxLength={60} autoComplete="off" /></label>
            </div>
          ) : (
            <label className="field"><span className="label">Company name</span><input className="input sm" value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} maxLength={120} autoFocus autoComplete="off" /></label>
          )}
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <label className="field" style={{ flex: "1 1 140px" }}><span className="label">Phone (optional)</span><input className="input sm" type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} maxLength={40} autoComplete="off" /></label>
            <label className="field" style={{ flex: "1 1 180px" }}><span className="label">Email (optional)</span><input className="input sm" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} maxLength={160} autoComplete="off" /></label>
          </div>
          <b className="small" style={{ marginTop: 4 }}>Job address</b>
          <AddressFields value={draft.addr} onChange={(addr) => setDraft({ ...draft, addr })} />
          {err ? (
            <div className="alert warn small" role="alert">
              <span className="grow">{err}</span>
              {dup ? (
                <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <button type="button" className="btn sm" disabled={busy} onClick={takeDup}>Use {dup.name}</button>
                  <button type="button" className="btn sm ghost" disabled={busy} onClick={() => saveNew(true)}>Save as new anyway</button>
                </span>
              ) : null}
            </div>
          ) : null}
          <button type="button" className="btn" disabled={busy || !(draft.kind === "person" ? draft.first.trim() || draft.last.trim() : draft.company.trim())} onClick={() => saveNew()}>
            {busy ? "Saving…" : "Save the customer"}
          </button>
          <span className="tiny faint">They&apos;re added to your customer list. Then pick the job name and start the quote.</span>
        </>
      ) : (
        <>
          <div className="search">
            <Search size={18} />
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone, email or street" aria-label="Find the customer" autoFocus />
          </div>
          {hits.length ? (
            <div className="list">
              {hits.map((c) => (
                <button key={c.id} type="button" className="item" onClick={() => pick(c)}>
                  <div className="grow" style={{ minWidth: 0, textAlign: "left" }}>
                    <div className="t ellipsis">{c.name}</div>
                    <div className="s ellipsis">{[phoneText(c.phone), c.properties[0] ? addressLine(c.properties[0]) : null].filter(Boolean).join(" · ")}</div>
                  </div>
                  {c.properties.length ? <MapPin size={15} className="faint" /> : null}
                </button>
              ))}
            </div>
          ) : q.trim().length >= 2 ? (
            <span className="small muted">No match in your customers.</span>
          ) : (
            <span className="tiny faint">Type at least 2 letters.</span>
          )}
          <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} onClick={() => setDraft(draftFrom(q))}>
            <Plus size={15} /> {q.trim().length >= 2 && !hits.length ? `New customer: ${q.trim()}` : "New customer"}
          </button>
        </>
      )}
    </form>
  );
}
