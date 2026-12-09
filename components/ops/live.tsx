"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LifeBuoy, RefreshCw, UsersRound } from "lucide-react";
import { opsJoinAnswer, opsJoinEnd, opsLive, type LiveAsk, type LivePerson, type LiveVisit } from "@/app/(app)/ops/live-actions";

// AMBIT-OPS live (0157). Every few seconds: who else is in this workspace (and on which page), whether someone else
// changed something (then the screen updates itself, unless you're typing), AMBIT's "View as contractor" pop-up for
// the owner or office manager, and the bar while AMBIT is working in the workspace with them.

const PAGES: [string, string][] = [
  ["/ops/pipeline", "Leads"], ["/ops/leads", "Leads"], ["/ops/customers", "Customers"], ["/ops/quotes", "Quotes"],
  ["/ops/schedule", "Schedule"], ["/ops/jobs", "Jobs"], ["/ops/work-orders", "Work orders"], ["/ops/field", "Work orders"],
  ["/ops/invoices", "Invoices"], ["/ops/costing", "Job costing"], ["/ops/cost-hub", "Cost hub"], ["/ops/materials", "Materials"],
  ["/ops/stock", "Stock"], ["/ops/equipment", "Equipment"], ["/ops/goals", "Goals"], ["/ops/settings", "Settings"],
  ["/ops/setup", "Setup"], ["/ops/board", "Community board"], ["/ops/alerts", "Alerts"],
];
export const pageName = (path: string | null | undefined) => {
  if (!path) return null;
  if (path === "/ops" || path === "/ops/") return "Home";
  return PAGES.find(([p]) => path === p || path.startsWith(p + "/"))?.[1] ?? null;
};
const first = (name: string) => name.split(" ")[0] || name;

/** Typing in a box: don't pull the page out from under them. */
const busy = () => {
  const el = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName === "INPUT") return !["button", "submit", "checkbox", "radio", "reset", "file"].includes((el as HTMLInputElement).type);
  return false;
};

export function OpsLive({ support, brand, canAnswer }: { support: boolean; brand: string; canAnswer: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const [people, setPeople] = useState<LivePerson[]>([]);
  const [visits, setVisits] = useState<LiveVisit[]>([]);
  const [asking, setAsking] = useState<LiveAsk[]>([]);
  const [waiting, setWaiting] = useState<string | null>(null); // someone else's change, held while typing
  const [answering, setAnswering] = useState(false);
  const [err, setErr] = useState("");
  const last = useRef<string | null | undefined>(undefined);
  const live = useRef(false);
  const pathRef = useRef(path);
  pathRef.current = path;

  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === "visible" && !inFlight) {
        inFlight = true;
        const s = await opsLive(pathRef.current).catch(() => null);
        inFlight = false;
        if (s && "gone" in s && s.gone) {
          // AMBIT's visit was ended (by them or the contractor): back to AMBIT's own screens.
          if (support) {
            window.location.assign(`/admin/ops?msg=${encodeURIComponent("The visit ended. You're back in AMBIT.")}`);
            return;
          }
        } else if (s && !s.gone) {
          setPeople(s.people ?? []);
          setVisits(s.visits ?? []);
          setAsking(s.asking ?? []);
          const changed = s.changed_at ?? null;
          if (last.current === undefined) {
            last.current = changed;
          } else if (changed && changed !== last.current) {
            last.current = changed;
            if (s.changed_by && s.changed_by !== s.me) {
              if (busy()) setWaiting(s.changed_by_name || "Someone");
              else router.refresh();
            }
          }
          live.current = (s.people ?? []).length > 0 || (s.visits ?? []).length > 0;
        }
      }
      // Faster while someone else is in here with you.
      t = setTimeout(tick, live.current || support ? 3000 : 6000);
    };
    tick();
    const vis = () => {
      if (document.visibilityState === "visible") {
        if (t) clearTimeout(t);
        tick();
      }
    };
    document.addEventListener("visibilitychange", vis);
    return () => {
      stop = true;
      if (t) clearTimeout(t);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [router, support]);

  // A change waiting while they typed: show it once they've stopped (left the box).
  useEffect(() => {
    if (!waiting) return;
    const done = () => setTimeout(() => {
      if (!busy()) {
        setWaiting(null);
        router.refresh();
      }
    }, 800);
    document.addEventListener("focusout", done);
    return () => document.removeEventListener("focusout", done);
  }, [waiting, router]);

  const ask = canAnswer && !support ? asking[0] : undefined;
  const answer = async (allow: boolean) => {
    if (!ask) return;
    setAnswering(true);
    setErr("");
    const r = await opsJoinAnswer(ask.id, allow);
    setAnswering(false);
    if (!r.ok) setErr(r.error ?? "That didn't work. Try again.");
    else setAsking((a) => a.filter((x) => x.id !== ask.id));
  };
  const end = async (id: number) => {
    const r = await opsJoinEnd(id);
    if (!r.ok) setErr(r.error ?? "That didn't work. Try again.");
    else if (support) window.location.assign(`/admin/ops?msg=${encodeURIComponent("The visit ended. You're back in AMBIT.")}`);
    else setVisits((v) => v.filter((x) => x.id !== id));
  };

  const ambitHere = !support ? people.filter((p) => p.ambit) : [];
  const others = people.filter((p) => !ambitHere.includes(p));
  const go = (p: LivePerson) => p.path && p.path !== path && router.push(p.path);

  return (
    <>
      {ask ? (
        <div className="ol-back" role="dialog" aria-modal="true" aria-labelledby="ol-ask-t">
          <div className="ol-ask">
            <span className="ol-ask-ic"><LifeBuoy size={22} /></span>
            <b id="ol-ask-t" className="ol-ask-t">{ask.name} from AMBIT wants to join {brand}</b>
            <p className="small muted" style={{ margin: 0 }}>
              To work in your AMBIT-OPS with you, for example on your call. They see and can change everything you can, until you or they end it (12 hours at most). Every visit shows in Settings › Let AMBIT help.
            </p>
            {err ? <div className="alert err small" style={{ margin: 0 }}><span>{err}</span></div> : null}
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn" onClick={() => answer(true)} disabled={answering}>{answering ? "…" : `Let ${first(ask.name)} in`}</button>
              <button type="button" className="btn ghost" onClick={() => answer(false)} disabled={answering}>Not now</button>
            </div>
          </div>
        </div>
      ) : null}

      {waiting ? (
        <button type="button" className="ol-chip" onClick={() => { setWaiting(null); router.refresh(); }}>
          <RefreshCw size={14} /> {first(waiting)} changed something · Show it
        </button>
      ) : null}

      {visits.length && !support ? (
        <div className="ol-bar ambit" role="status">
          <LifeBuoy size={16} style={{ flex: "none" }} />
          <span className="grow">
            <b>{visits.map((v) => v.name).join(", ")}</b> from AMBIT {visits.length > 1 ? "are" : "is"} working in your workspace with you
            {ambitHere[0] && pageName(ambitHere[0].path) ? <> · on <b>{pageName(ambitHere[0].path)}</b></> : null}
          </span>
          {ambitHere[0]?.path && ambitHere[0].path !== path ? (
            <button type="button" className="btn sm ghost" onClick={() => go(ambitHere[0])}>Go to {first(ambitHere[0].name)}&apos;s page</button>
          ) : null}
          {canAnswer ? visits.map((v) => (
            <button key={v.id} type="button" className="btn sm dark" onClick={() => end(v.id)}>End {visits.length > 1 ? `${first(v.name)}'s ` : ""}visit</button>
          )) : null}
        </div>
      ) : null}

      {others.length ? (
        <div className={`ol-here${visits.length && !support ? " up" : ""}`} aria-label="Here now">
          <span className="ol-here-h"><UsersRound size={14} /> Here now</span>
          {others.map((p) => (
            <span key={p.id} className="ol-p">
              <span className={`ol-dot${p.ambit ? " ambit" : ""}`} aria-hidden="true" />
              <span className="ellipsis"><b>{first(p.name)}</b>{p.ambit ? " (AMBIT)" : ""}{pageName(p.path) ? ` · ${pageName(p.path)}` : ""}</span>
              {p.path && p.path !== path ? <button type="button" className="linkbtn tiny" onClick={() => go(p)}>Go there</button> : null}
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}
