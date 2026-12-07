"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { ANY_AREA, builtInAreaText, type AreaTexts } from "@/lib/ops/area-text";
import { saveAreaTexts } from "@/app/(app)/ops/cost-hub/actions";
import type { HubProduct } from "@/lib/ops/cost-hub";
import type { WorkArea } from "@/lib/ops/defaults";
import { Note, useSave } from "./shared";

/**
 * An item's proposal wording (0144): one for any work area, and its own for any work area that needs different words
 * ("Exterior walls: {depth}" Open Cell Spray Foam insulation at all exterior walls."). The quote fills in {depth}, {r},
 * {area} and {product} from the line. Controlled: the parent saves.
 */
export function AreaTextFields({ kind, areas, value, onChange, disabled }: { kind: string; areas: WorkArea[]; value: AreaTexts; onChange: (v: AreaTexts) => void; disabled?: boolean }) {
  const [shown, setShown] = useState<string[]>(() => areas.map((a) => a.code).filter((c) => value[c]));
  const rows = [ANY_AREA, ...shown.filter((c) => c !== ANY_AREA)];
  const left = areas.filter((a) => !rows.includes(a.code));
  const nameOf = (c: string) => (c === ANY_AREA ? "Any work area" : areas.find((a) => a.code === c)?.name ?? c);
  // An empty box shows what a quote will use there (the same order the quote follows).
  const ph = (c: string) =>
    c === ANY_AREA
      ? builtInAreaText(kind, "__") ?? "Example: Caulk and seal all penetrations at the {area}."
      : value[ANY_AREA] || builtInAreaText(kind, c) || `Example: wording just for the ${nameOf(c).toLowerCase()}`;
  const set = (c: string, t: string) => {
    const next = { ...value };
    if (t) next[c] = t;
    else delete next[c];
    onChange(next);
  };
  return (
    <div className="col ch-at" style={{ gap: 8 }}>
      <span className="tiny faint">
        What the customer reads under this item on a quote. <code>{"{depth}"}</code>, <code>{"{r}"}</code> and <code>{"{area}"}</code> fill in from the quote line. Leave a box empty to use the wording above it{kind.startsWith("foam") ? " (spray foam has wording built in)" : ""}.
      </span>
      {rows.map((c) => (
        <label key={c} className="field">
          <span className="label row between" style={{ gap: 8 }}>
            <span>{c === ANY_AREA ? <b>Any work area</b> : <><span className="q-code">{c}</span> {nameOf(c)}</>}</span>
            {c !== ANY_AREA && !disabled ? (
              <button type="button" className="linkbtn tiny" onClick={() => { set(c, ""); setShown((s) => s.filter((x) => x !== c)); }} aria-label={`Remove the wording for ${nameOf(c)}`}><X size={12} style={{ verticalAlign: -2 }} /> Remove</button>
            ) : null}
          </span>
          <textarea className="textarea" rows={2} maxLength={2000} value={value[c] ?? ""} disabled={disabled} onChange={(e) => set(c, e.target.value)} placeholder={ph(c)} />
        </label>
      ))}
      {left.length && !disabled ? (
        <select className="select sm" style={{ maxWidth: 320 }} value="" aria-label="Wording for one work area" onChange={(e) => e.target.value && setShown((s) => [...s, e.target.value])}>
          <option value="">+ Different wording for one work area…</option>
          {left.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
        </select>
      ) : null}
    </div>
  );
}

/** The same, with its own Save button (the Spray foam tab's cards). */
export function AreaTextsCard({ p, areas, canEdit }: { p: HubProduct; areas: WorkArea[]; canEdit: boolean }) {
  const start = p.area_descriptions ?? {};
  const [v, setV] = useState<AreaTexts>(start);
  const { pending, msg, run } = useSave();
  const changed = JSON.stringify(v) !== JSON.stringify(start);
  return (
    <div className="col" style={{ gap: 8 }}>
      <b className="small">Description on proposals</b>
      <AreaTextFields kind={p.kind} areas={areas} value={v} onChange={setV} disabled={!canEdit} />
      <Note msg={msg} />
      {canEdit ? (
        <div className="row">
          <button type="button" className="btn sm" disabled={!changed || pending} onClick={() => run(() => saveAreaTexts(p.id, v), "Wording saved.")}>{pending ? "Saving…" : "Save wording"}</button>
        </div>
      ) : null}
    </div>
  );
}
