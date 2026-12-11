"use client";

import { useState, useTransition } from "react";
import { Copy, FileSignature, Send } from "lucide-react";
import { resendForSigning } from "@/lib/forms/actions";

/** A form signed on older legal wording: email it back with their answers filled in so they sign the full terms. */
export function ResignBox({ id, email: e0, name: n0, label }: { id: number; email: string; name: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(e0);
  const [name, setName] = useState(n0);
  const [res, setRes] = useState<{ url: string; emailed: boolean } | null>(null);
  const [err, setErr] = useState("");
  const [pending, go] = useTransition();
  return (
    <section className="alert warn col" style={{ gap: 10, alignItems: "stretch" }}>
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        <FileSignature size={18} style={{ flex: "none", marginTop: 2 }} />
        <span className="small grow">
          <b>Signed on the shorter wording.</b> They signed {label}. Send it back so they sign the full terms: their answers
          (and bank numbers) are already filled in, so it takes them about 2 minutes. This copy stays as it was signed and closes
          when the new one comes in.
        </span>
      </div>
      {res ? (
        <>
          <span className="small">{res.emailed ? <>Sent to <b>{email}</b>. The link works for 30 days.</> : <>Email isn&apos;t set up, so copy this link and text or email it to them:</>}</span>
          <div className="row" style={{ gap: 8 }}>
            <input className="input sm grow" readOnly value={res.url} onFocus={(e) => e.target.select()} aria-label="Form link" />
            <button type="button" className="btn sm dark" onClick={() => navigator.clipboard?.writeText(res.url)}><Copy size={14} /> Copy</button>
          </div>
        </>
      ) : open ? (
        <>
          <div className="grid2">
            <label className="field"><span className="label">Their name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field"><span className="label">Their email</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          </div>
          {err ? <span className="small red">{err}</span> : null}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn sm" disabled={pending} onClick={() => go(async () => { setErr(""); const r = await resendForSigning({ id, email, name }); if (r.ok) setRes(r); else setErr(r.error); })}>
              <Send size={14} /> {pending ? "Sending…" : "Send it to sign"}
            </button>
            <button type="button" className="btn sm dark" onClick={() => setOpen(false)}>Not now</button>
          </div>
        </>
      ) : (
        <div><button type="button" className="btn sm" onClick={() => setOpen(true)}><Send size={14} /> Send it back to sign the full terms</button></div>
      )}
    </section>
  );
}
