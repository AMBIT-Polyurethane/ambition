"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowDown, CircleAlert, FileSignature, ShieldCheck } from "lucide-react";
import { SignaturePad } from "@/components/slip-sign-form";
import type { BetaState } from "@/app/beta/actions";

type Section = { h: string; p: string[] };

/**
 * The beta NDA: read it all (the box has to be scrolled to the end), tick to agree, type your name and sign with your
 * finger. Used on the invite page and in the app for people already on a team.
 */
export function NdaSign({
  title,
  version,
  company,
  sections,
  defaultName,
  action,
  token,
  onSigned,
}: {
  title: string;
  version: string;
  company: string;
  sections: Section[];
  defaultName: string;
  action: (prev: BetaState, form: FormData) => Promise<BetaState>;
  token?: string;
  onSigned?: () => void;
}) {
  const [state, run, pending] = useActionState<BetaState, FormData>(action, null);
  const box = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState(0);
  const [agree, setAgree] = useState(false);
  const [png, setPng] = useState<string | null>(null);
  const [name, setName] = useState(defaultName);
  const done = read >= 0.985;

  useEffect(() => {
    if (state?.done) onSigned?.();
  }, [state, onSigned]);

  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    setRead((r) => Math.max(r, max <= 0 ? 1 : el.scrollTop / max));
  };
  useEffect(onScroll, []);

  return (
    <form action={run} className="nda col">
      {token ? <input type="hidden" name="token" value={token} /> : null}
      <input type="hidden" name="signature" value={png ?? ""} />
      <input type="hidden" name="agree" value={agree ? "1" : ""} />
      <div className="nda-head">
        <ShieldCheck size={22} />
        <div className="grow">
          <b>Confidentiality agreement</b>
          <span>Read it all the way to the end, then sign below.</span>
        </div>
      </div>
      <div className="nda-progress" aria-hidden="true"><i style={{ width: `${Math.round(read * 100)}%` }} /></div>
      <div className="nda-box" ref={box} onScroll={onScroll} tabIndex={0} aria-label="Confidentiality agreement">
        <h2>{title}</h2>
        <div className="nda-ver">Version {version} · {company}</div>
        {sections.map((s) => (
          <section key={s.h}>
            <h3>{s.h}</h3>
            {s.p.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>
        ))}
        <div className="nda-end">End of agreement</div>
      </div>
      {!done ? (
        <button type="button" className="nda-more" onClick={() => box.current?.scrollBy({ top: box.current.clientHeight * 0.85, behavior: "smooth" })}>
          <ArrowDown size={16} /> Keep reading ({Math.round(read * 100)}%)
        </button>
      ) : null}

      <fieldset className="nda-sign col" disabled={!done || pending}>
        <label className="check nda-agree">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>I have read the entire agreement and I agree to it, for myself and for <b>{company}</b>.</span>
        </label>
        <div className="grid2">
          <label className="field">
            <span className="label">Your full name</span>
            <input className="input" name="full_name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
          </label>
          <label className="field">
            <span className="label">Your title</span>
            <input className="input" name="title" placeholder="Owner, office manager…" autoComplete="organization-title" />
          </label>
        </div>
        <SignaturePad label="Sign with your finger" onChange={setPng} />
        {state?.error ? (
          <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none", marginTop: 1 }} /><span>{state.error}</span></div>
        ) : null}
        <button className="btn block nda-go" type="submit" disabled={!done || !agree || !png || name.trim().length < 3 || pending}>
          <FileSignature size={18} /> {pending ? "Saving your signature…" : "Sign the agreement"}
        </button>
        {!done ? <span className="tiny faint center">Signing opens up once you&apos;ve scrolled to the end.</span> : null}
      </fieldset>
    </form>
  );
}
