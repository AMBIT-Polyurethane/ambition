"use client";

import { useEffect, useState } from "react";
import { betaPeople, pingPresence, type BetaCompany, type BetaPeople, type OnlinePerson } from "@/app/(app)/ops/presence-actions";

// The beta crew: every beta contractor's logo running up the edges of the board, and who's in AMBIT-OPS right now.

const PALETTE = ["#e33527", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#475569"];
const tint = (s: string) => PALETTE[[...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % PALETTE.length];
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "now" : `${m} min`;
};

function Logo({ c }: { c: BetaCompany }) {
  return (
    <span className="bp-logo" title={[c.name, [c.city, c.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}>
      {c.logo ? <img src={c.logo} alt={c.name} loading="lazy" /> : <b style={{ background: c.color ?? tint(c.name) }}>{initials(c.name)}</b>}
    </span>
  );
}

/** A column of logos that drifts slowly (twice over, so it loops without a seam). */
export function Rail({ list, side }: { list: BetaCompany[]; side: "left" | "right" }) {
  if (!list.length) return null;
  const many = list.length < 6 ? [...list, ...list, ...list] : list;
  return (
    <div className={`bp-rail ${side}`} aria-hidden="true">
      <div className="bp-rail-track" style={{ animationDuration: `${Math.max(30, many.length * 6)}s` }}>
        {[...many, ...many].map((c, i) => <Logo key={`${c.id}-${i}`} c={c} />)}
      </div>
    </div>
  );
}

function Person({ p }: { p: OnlinePerson }) {
  return (
    <li className="bp-person">
      <span className={`bp-av${p.ambit ? " ambit" : ""}`}>
        {p.ambit ? <img src="/brand/atom-mark.png" alt="" /> : p.logo ? <img src={p.logo} alt="" /> : initials(p.org || p.name)}
        <i className="bp-dot" aria-hidden="true" />
      </span>
      <span className="col tight" style={{ minWidth: 0 }}>
        <b className="ellipsis">{p.name.split(/\s+/)[0]}</b>
        <span className={`tiny ellipsis${p.ambit ? " bp-ambit" : " faint"}`}>{p.org}</span>
      </span>
      <span className="tiny faint" style={{ marginLeft: "auto" }}>{ago(p.seen)}</span>
    </li>
  );
}

export function BoardPeople({ start, me }: { start: BetaPeople | null; me: string }) {
  const [d, setD] = useState(start);
  useEffect(() => {
    // Count me in right away, then keep the list fresh.
    pingPresence("/ops/board").then(() => betaPeople()).then((x) => x && setD(x)).catch(() => null);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") betaPeople().then((x) => x && setD(x)).catch(() => null);
    }, 45_000);
    return () => clearInterval(t);
  }, []);
  if (!d) return null;
  const online = d.online;
  const week = Date.now() - 7 * 86400000;
  const fresh = d.companies.filter((c) => c.joined && Date.parse(c.joined) > week);
  return (
    <>
      <section className="bp-crew card">
        <div className="bp-crew-top">
          <span className="bp-stat"><b>{d.companies.length}</b><span>contractors in the beta</span></span>
          <span className="bp-stat live"><b><i className="bp-dot" aria-hidden="true" />{online.length}</b><span>online now</span></span>
          {fresh.length ? <span className="bp-stat"><b>{fresh.length}</b><span>new this week</span></span> : null}
        </div>
        <div className="bp-strip" aria-label="Beta contractors">
          {d.companies.map((c) => <Logo key={c.id} c={c} />)}
        </div>
        <div className="col" style={{ gap: 6 }}>
          <span className="eyebrow">Who&apos;s online</span>
          {online.length ? (
            <ul className="bp-online">
              {online.map((p) => <Person key={p.id} p={p} />)}
            </ul>
          ) : (
            <span className="small muted">Nobody else right now{me ? `, ${me}` : ""}. Post something and they&apos;ll see it when they log in.</span>
          )}
        </div>
        {fresh.length ? (
          <div className="bp-welcome">
            {fresh.map((c) => (
              <span key={c.id} className="bp-new"><Logo c={c} /> Welcome <b>{c.name}</b>{c.city ? ` from ${c.city}${c.state ? `, ${c.state}` : ""}` : ""}!</span>
            ))}
          </div>
        ) : null}
      </section>
    </>
  );
}

/** The board between two columns of beta contractors' logos (wide screens). */
export function BoardFrame({ companies, children }: { companies: BetaCompany[]; children: React.ReactNode }) {
  const left = companies.filter((_, i) => i % 2 === 0);
  const right = companies.filter((_, i) => i % 2 === 1);
  return (
    <div className="bp-wrap">
      <Rail list={left.length ? left : companies} side="left" />
      <div className="bp-mid">{children}</div>
      <Rail list={right.length ? right : companies} side="right" />
    </div>
  );
}
