"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Blocks, LoaderCircle, Search } from "lucide-react";
import { searchOpsCustomers, type CustomerHit } from "./actions";

/** Admin › AMBIT-OPS: AMBIT customers show up as you type (no Enter). Picking one opens its turn-on / beta invite form. */
export function CustomerSearch({ initial = "" }: { initial?: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const [searched, setSearched] = useState("");
  const [pending, start] = useTransition();
  const seq = useRef(0);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) {
      setHits([]);
      setSearched("");
      return;
    }
    const n = ++seq.current;
    const timer = setTimeout(() => {
      start(async () => {
        const r = await searchOpsCustomers(t);
        if (n === seq.current) {
          setHits(r);
          setSearched(t);
        }
      });
    }, 180);
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="search" role="search">
        {pending ? <LoaderCircle size={18} className="spin" /> : <Search size={18} />}
        <input
          className="input"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (hits[0]) router.push(`/admin/ops?c=${hits[0].id}`);
            }
          }}
          placeholder="Start typing a customer's name or account #"
          aria-label="Search customers"
          autoComplete="off"
          autoFocus={!!initial}
        />
      </div>
      {hits.length ? (
        <div className="list">
          {hits.map((c) => (
            <button key={c.id} type="button" className="item" onClick={() => router.push(`/admin/ops?c=${c.id}`)} style={{ textAlign: "left" }}>
              <div className="ic"><Blocks size={18} /></div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="t ellipsis">{c.name}</div>
                <div className="s ellipsis">{[c.account_no, [c.city, c.state].filter(Boolean).join(", "), c.contact_name, c.email, c.phone].filter(Boolean).join(" · ") || "Customer"}</div>
              </div>
            </button>
          ))}
        </div>
      ) : searched && !pending ? (
        <span className="small muted">No customer without AMBIT-OPS matches &ldquo;{searched}&rdquo;.</span>
      ) : null}
    </div>
  );
}
