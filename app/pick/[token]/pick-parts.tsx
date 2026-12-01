"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Minus, Plus, Trash2 } from "lucide-react";
import { PartsDiagram, type PartInfo } from "@/components/parts-diagram";
import { diagramBySlug, type DiagramPart } from "@/lib/diagrams";
import { PICK_WORDS, type PickLang, type PickView } from "@/lib/parts-link";
import { addPicks, type PickLine } from "../actions";

export type PickGun = { slug: string; name: string; image: string | null; info: Record<string, PartInfo>; images: Record<string, string | null> };

const KEY = (token: string) => `ambit-pick-${token.slice(0, 12)}`;

/**
 * The customer's side of the gun parts link: pick the gun, tap the parts on its drawing, then add the list to the
 * order their rep saved. English or Spanish. No prices: the rep confirms them when they finish the order.
 */
export function PickParts({ token, view, guns, startLang }: { token: string; view: PickView; guns: PickGun[]; startLang: PickLang }) {
  const [lang, setLang] = useState<PickLang>(startLang);
  const t = PICK_WORDS[lang];
  const [gun, setGun] = useState<string | null>(null);
  const [list, setList] = useState<Record<string, PickLine>>({});
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const listRef = useRef<HTMLElement>(null);

  // The list survives a refresh on this phone (it's only theirs until they add it).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY(token)) ?? "{}");
      if (saved && typeof saved === "object") setList(saved);
    } catch {
      // private mode: the list just lives on this page
    }
  }, [token]);
  const keep = (next: Record<string, PickLine>) => {
    setList(next);
    try {
      localStorage.setItem(KEY(token), JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const lines = Object.values(list).filter((l) => l.qty > 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const image = (sku: string) => guns.map((g) => g.images[sku]).find(Boolean) ?? null;
  const add = (p: DiagramPart, i: PartInfo | undefined) => {
    setErr(null);
    keep({ ...list, [p.sku]: { product_id: i?.id ?? list[p.sku]?.product_id ?? null, sku: p.sku, name: p.name, qty: (list[p.sku]?.qty ?? 0) + 1 } });
  };
  const setQty = (sku: string, n: number) => {
    const next = { ...list };
    if (n <= 0) delete next[sku];
    else next[sku] = { ...next[sku], qty: Math.min(999, n) };
    keep(next);
  };
  const toList = () => listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  const submit = () => {
    setErr(null);
    start(async () => {
      const r = await addPicks(token, lines, note, lang);
      if (!r.ok) return setErr(r.error);
      keep({});
      setNote("");
      setDone(true);
      setGun(null);
      window.scrollTo(0, 0);
    });
  };

  const g = guns.find((x) => x.slug === gun) ?? null;
  const d = g ? diagramBySlug(g.slug) : null;
  const when = view.picked_at ? new Date(view.picked_at).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" }) : "";
  const repName = t.rep(view.rep);

  return (
    <div className="col pick" style={{ gap: 16, paddingBottom: count && !done ? 90 : 0 }}>
      <header className="row between" style={{ paddingTop: 6, gap: 10 }}>
        <img src="/brand/logo-dark.png" alt="AMBIT Polyurethane" style={{ height: 34, width: "auto" }} />
        <div className="seg sm pick-lang" role="radiogroup" aria-label="Language / Idioma">
          {([["en", "English"], ["es", "Español"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={lang === k} className={lang === k ? "on" : ""} onClick={() => setLang(k)}>{label}</button>
          ))}
        </div>
      </header>

      {done ? (
        <section className="card col pick-done" style={{ gap: 10 }} role="status">
          <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
            <CircleCheck size={26} style={{ color: "var(--ok)", flex: "none" }} />
            <div className="col" style={{ gap: 6 }}>
              <b style={{ fontSize: 19 }}>{t.doneTitle}</b>
              <span>{t.doneBody(view.rep)}</span>
              <span className="small muted">{t.doneMore}</span>
            </div>
          </div>
          <button type="button" className="btn dark" style={{ alignSelf: "flex-start" }} onClick={() => setDone(false)}>{t.pickMore}</button>
        </section>
      ) : null}

      {!done && !g ? (
        <>
          <div className="col" style={{ gap: 6 }}>
            {view.company ? <span className="eyebrow" style={{ color: "var(--red-text)" }}>{t.forCo(view.company)}</span> : null}
            <h1 className="h1" style={{ margin: 0 }}>{t.title}</h1>
            <p className="muted" style={{ margin: 0, maxWidth: 640 }}>{t.intro(view.rep)}</p>
            <p className="small faint" style={{ margin: 0 }}>{t.noPrices}</p>
          </div>
          {view.picked_n > 0 && when ? <div className="alert info small">{t.already(view.picked_n, when)}</div> : null}
          <section className="col" style={{ gap: 10 }}>
            <div className="eyebrow">{t.whichGun}</div>
            <div className="pick-guns">
              {guns.map((x) => (
                <button key={x.slug} type="button" className="pick-gun" onClick={() => { setGun(x.slug); window.scrollTo(0, 0); }}>
                  <span className="pick-gun-ph">{x.image ? <img src={x.image} alt="" loading="lazy" /> : null}</span>
                  <span className="pick-gun-n">{x.name}</span>
                  <span className="pick-gun-s">{t.tapGun} <ChevronRight size={16} aria-hidden="true" /></span>
                </button>
              ))}
            </div>
          </section>
        </>
      ) : null}

      {!done && g && d ? (
        <section className="col" style={{ gap: 10 }}>
          <button type="button" className="linkbtn pick-back" onClick={() => { setGun(null); window.scrollTo(0, 0); }}>
            <ChevronLeft size={18} /> {t.otherGun}
          </button>
          <h1 className="h1" style={{ margin: 0 }}>{g.name}</h1>
          <PartsDiagram diagram={d} info={g.info} canAddMissing listMode lang={lang} onAdd={add} />
        </section>
      ) : null}

      {!done && (g || lines.length) ? (
        <section className="card col" style={{ gap: 12 }} ref={listRef} aria-label={t.yourList}>
          <div className="row between">
            <b style={{ fontSize: 17 }}>{t.yourList}</b>
            {count ? <span className="pill grey">{t.parts(count)}</span> : null}
          </div>
          {lines.length === 0 ? (
            <span className="small muted">{t.empty}</span>
          ) : (
            <div className="list">
              {lines.map((l) => (
                <div key={l.sku} className="product">
                  {image(l.sku) ? <img src={image(l.sku)!} alt="" className="pick-thumb" loading="lazy" /> : null}
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="name">{l.name}</div>
                    <div className="desc">{l.sku}</div>
                    {l.product_id ? null : <div className="tiny" style={{ color: "var(--warn-text)" }}>{t.notInCatalog}</div>}
                  </div>
                  <div className="stepper">
                    <button type="button" aria-label={`${l.qty <= 1 ? t.remove : t.less}: ${l.name}`} onClick={() => setQty(l.sku, l.qty - 1)}>
                      {l.qty <= 1 ? <Trash2 size={16} /> : <Minus size={16} />}
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={999}
                      value={l.qty}
                      aria-label={l.name}
                      onChange={(e) => setQty(l.sku, Math.floor(Number(e.target.value) || 0))}
                    />
                    <button type="button" aria-label={`${t.more}: ${l.name}`} onClick={() => setQty(l.sku, l.qty + 1)}><Plus size={16} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {lines.length ? (
            <>
              <label className="field">
                <span className="label">{t.note}</span>
                <textarea className="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.notePh} maxLength={500} />
              </label>
              {err ? <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} /><span>{err}</span></div> : null}
              <button type="button" className="btn block" disabled={pending} onClick={submit}>{pending ? t.sending : t.send}</button>
            </>
          ) : null}
        </section>
      ) : null}

      {view.rep_phone || view.rep_email ? (
        <p className="small muted center" style={{ margin: 0 }}>
          {t.questions} {repName}
          {view.rep_phone ? <> · <a href={`tel:${view.rep_phone.replace(/[^\d+]/g, "")}`}>{view.rep_phone}</a></> : null}
          {view.rep_email ? <> · <a href={`mailto:${view.rep_email}`}>{view.rep_email}</a></> : null}
        </p>
      ) : null}

      {count && !done ? (
        <div className="cartbar pick-bar">
          <div className="inner">
            <button type="button" className="btn" onClick={toList}>
              <span className="count">{t.parts(count)}</span>
              <span>{t.seeList}</span>
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
