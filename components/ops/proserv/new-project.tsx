"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, FileText, ImageIcon, LoaderCircle, Send, Trash2, Upload } from "lucide-react";
import { finishUploads, startProject } from "@/app/(app)/ops/pro-serv/actions";
import { IntakeForm } from "@/components/ops/proserv/fields";
import { PLAN_TYPES, planOk, sendFiles, type UploadLink } from "@/components/ops/proserv/upload";
import { fileSize, formProgress, money, needsEquipment, needsForm, sectionsFor, startAnswers, toggleOffer, type Answers, type ProForm } from "@/lib/proserv/types";

type Missing = { key: string; label: string; section?: string };

/** Create New Project: services, the project, the plans, the house details (for Manual J), then send it. */
export function NewProject({ form, prices }: { form: ProForm; prices: Record<string, number | null> }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [p, setP] = useState({ planName: "", address: "", city: "", handing: "" as "" | "FDL" | "FDR", neededBy: "", builder: "", notes: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [answers, setAnswers] = useState<Answers>(() => startAnswers(form));
  const [missing, setMissing] = useState<Missing[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "sending" | "uploading">("");
  const [share, setShare] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);

  const sections = useMemo(() => sectionsFor(form, picked), [form, picked]);
  const withForm = needsForm(form, picked);
  const total = picked.length && picked.every((k) => prices[k] !== null && prices[k] !== undefined) ? picked.reduce((a, k) => a + (prices[k] ?? 0), 0) : null;
  const flagged = new Set(missing.map((m) => m.key));

  function addFiles(list: FileList | File[] | null) {
    const add = [...(list ?? [])].filter(planOk);
    if (!add.length) return;
    setFiles((f) => [...f, ...add.filter((a) => !f.some((x) => x.name === a.name && x.size === a.size))].slice(0, 40));
    setMissing((m) => m.filter((x) => x.key !== "files"));
  }

  function check(): Missing[] {
    const out: Missing[] = [];
    if (!picked.length) out.push({ key: "offers", label: "Pick at least one service" });
    if (!p.planName.trim() && !p.address.trim()) out.push({ key: "planName", label: "Plan name or street address" });
    if (!files.length) out.push({ key: "files", label: "The plans (a PDF plan set or photos of the pages)" });
    if (withForm) out.push(...formProgress(sections, answers).missing);
    return out;
  }

  const jump = (key: string) => document.getElementById(`pv-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });

  async function send() {
    setError("");
    const m = check();
    setMissing(m);
    if (m.length) {
      jump(m[0].key);
      return;
    }
    setBusy("sending");
    const r = await startProject({ projectId: draft, offers: picked, ...p, intake: answers, files: files.map((f) => ({ name: f.name, size: f.size, type: f.type || (/\.pdf$/i.test(f.name) ? "application/pdf" : "image/jpeg") })) });
    if (!r.ok) {
      setBusy("");
      if (r.projectId) setDraft(r.projectId);
      setError(r.error);
      if (r.missing?.length) {
        setMissing(r.missing);
        jump(r.missing[0].key);
      }
      return;
    }
    setBusy("uploading");
    // Each file to its own link (by name, else in order).
    const links: UploadLink[] = files.map((f, i) => r.uploads.find((u) => u.name === f.name) ?? r.uploads[i]);
    const sent = await sendFiles(links, files, setShare);
    if (sent.done.length) await finishUploads(r.projectId, sent.done);
    const msg = sent.failed.length
      ? `Sent. ${sent.failed.length} ${sent.failed.length === 1 ? "file" : "files"} didn't upload (${sent.failed.join(", ")}): add ${sent.failed.length === 1 ? "it" : "them"} under Plans.`
      : "Sent. The plans get checked next.";
    router.push(`/ops/pro-serv/${r.projectId}?msg=${encodeURIComponent(msg)}`);
  }

  const set = (k: keyof typeof p) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setP({ ...p, [k]: e.target.value });

  return (
    <div className="col" style={{ gap: 16 }}>
      <section className={`card col${flagged.has("offers") ? " pv-flag" : ""}`} style={{ gap: 12 }} id="pv-offers">
        <div className="eyebrow">1 · The services</div>
        <div className="pv-offers">
          {form.offers.map((o) => {
            const on = picked.includes(o.key);
            return (
              <button key={o.key} type="button" className={`pv-offer${on ? " on" : ""}`} aria-pressed={on}
                onClick={() => { setPicked((x) => toggleOffer(form, x, o.key)); setMissing((m) => m.filter((y) => y.key !== "offers")); }}>
                <span className="pv-tick" aria-hidden="true" />
                <span className="col tight" style={{ textAlign: "left", minWidth: 0 }}>
                  <b>{o.name}</b>
                  {o.description ? <span className="tiny faint">{o.description}</span> : null}
                </span>
                {prices[o.key] !== null && prices[o.key] !== undefined ? <span className="pv-price">{money(prices[o.key])}</span> : null}
              </button>
            );
          })}
        </div>
        <span className="tiny faint">Manual J or Manual J, S &amp; D (one or the other). REScheck and IECC can go with either.</span>
      </section>

      <section className={`card col${flagged.has("planName") ? " pv-flag" : ""}`} style={{ gap: 12 }} id="pv-planName">
        <div className="eyebrow">2 · The project</div>
        <div className="grid2">
          <label className="field"><span className="label">Plan name</span><input className="input" value={p.planName} maxLength={120} onChange={set("planName")} placeholder="Russell" /></label>
          <label className="field"><span className="label">Street address</span><input className="input" value={p.address} maxLength={200} onChange={set("address")} placeholder="123 Red Bird Lane" /></label>
          <label className="field"><span className="label">City</span><input className="input" value={p.city} maxLength={120} onChange={set("city")} placeholder="Pottsboro, TX" /></label>
          <label className="field"><span className="label">Needed by</span><input className="input" type="date" value={p.neededBy} onChange={set("neededBy")} /></label>
          <label className="field"><span className="label">Builder</span><input className="input" value={p.builder} maxLength={120} onChange={set("builder")} placeholder="Optional" /></label>
          <div className="field">
            <span className="label">Handing (optional)</span>
            <div className="seg" role="group" aria-label="Handing">
              {([["", "Not set"], ["FDL", "Front door left"], ["FDR", "Front door right"]] as const).map(([k, l]) => (
                <button key={k} type="button" className={p.handing === k ? "on" : ""} aria-pressed={p.handing === k} onClick={() => setP({ ...p, handing: k })}>{l}</button>
              ))}
            </div>
          </div>
        </div>
        <label className="field"><span className="label">Notes for the designer</span><textarea className="input" rows={3} value={p.notes} maxLength={4000} onChange={set("notes")} placeholder="Equipment you're planning, anything unusual about the house" /></label>
        <span className="tiny faint">A plan name or a street address (either one).</span>
      </section>

      <section className={`card col${flagged.has("files") ? " pv-flag" : ""}`} style={{ gap: 12 }} id="pv-files">
        <div className="eyebrow">3 · The plans</div>
        <div className={`pv-drop${over ? " over" : ""}`} role="button" tabIndex={0}
          onClick={() => pick.current?.click()}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}>
          <Upload size={26} />
          <b>Drop the plans here, or tap to pick them</b>
          <span className="tiny faint">A PDF plan set, or photos of the pages. Several files are fine (up to 300 MB each).</span>
        </div>
        <input ref={pick} type="file" multiple accept={PLAN_TYPES} hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        {files.length ? (
          <ul className="pv-files">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`}>
                {/pdf/i.test(f.type) || /\.pdf$/i.test(f.name) ? <FileText size={18} /> : <ImageIcon size={18} />}
                <span className="grow ellipsis">{f.name}</span>
                <span className="tiny faint">{fileSize(f.size)}</span>
                <button type="button" className="iconbtn" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {withForm ? (
        <section className="col" style={{ gap: 10 }}>
          <div className="eyebrow">4 · The house{needsEquipment(form, picked) ? " and the equipment" : ""}</div>
          <span className="small muted">What the designer needs for the {needsEquipment(form, picked) ? "Manual J, S & D" : "Manual J"}. Starred answers are needed; the rest help it come out right.</span>
          <IntakeForm sections={sections} answers={answers} onChange={(a) => { setAnswers(a); if (missing.length) setMissing((m) => m.filter((x) => !(x.key in a) || x.key === "offers" || x.key === "planName" || x.key === "files")); }} flagged={flagged} />
        </section>
      ) : null}

      <section className="card col pv-send" style={{ gap: 12 }}>
        <div className="row between" style={{ gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
          <b>{picked.length ? form.offers.filter((o) => picked.includes(o.key)).map((o) => o.name).join(" + ") : "No services picked yet"}</b>
          {total !== null ? <b className="pv-total">{money(total)}</b> : null}
        </div>
        {missing.length ? (
          <div className="alert warn small" role="alert">
            <CircleAlert size={16} style={{ flex: "none", marginTop: 1 }} />
            <div className="col" style={{ gap: 4 }}>
              <b>Still needed before it can go:</b>
              <ul className="pv-missing">
                {missing.map((m) => (
                  <li key={m.key}><button type="button" className="linkbtn small" onClick={() => jump(m.key)}>{m.label}{m.section ? ` (${m.section})` : ""}</button></li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
        {error && !missing.length ? <div className="alert err small" role="alert">{error}</div> : null}
        {busy === "uploading" ? (
          <div className="col" style={{ gap: 6 }}>
            <div className="pv-progress"><span style={{ width: `${Math.round(share * 100)}%` }} /></div>
            <span className="tiny faint">Uploading the plans… {Math.round(share * 100)}%</span>
          </div>
        ) : null}
        <button type="button" className="btn" disabled={!!busy} onClick={send}>
          {busy ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />}
          {busy === "sending" ? "Sending…" : busy === "uploading" ? "Uploading the plans…" : "Send the project"}
        </button>
        <span className="tiny faint">You&apos;ll see each step here in Pro Serv, and get a note when the designer has a question or the reports are ready.</span>
      </section>
    </div>
  );
}
