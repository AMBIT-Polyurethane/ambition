"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, Copy, Link2, Mail, MessageSquareText, Send } from "lucide-react";
import { sendPartsLink } from "@/app/(app)/order/parts-link-actions";
import type { PickLang } from "@/lib/parts-link";

export type PartsLinkInfo = {
  id: string;
  url: string | null;
  lang: PickLang;
  sentAt: string | null;
  sentTo: string | null;
  pickedAt: string | null;
  pickedN: number;
  email: string;
  phone: string;
  /** The customer's mobile is on file as OK to text. */
  phoneOk: boolean;
  smsReady: boolean;
  placed: boolean;
  /** Just saved from the Order screen: open with the send boxes showing. */
  fresh: boolean;
};

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });

/**
 * The saved order's gun parts link (0126): send it to the customer by email or text (or copy it), in English or
 * Spanish, and see when they added parts. The parts they pick come onto this saved order.
 */
export function PartsLinkCard({ info }: { info: PartsLinkInfo }) {
  const router = useRouter();
  const [lang, setLang] = useState<PickLang>(info.lang);
  const [email, setEmail] = useState(info.email);
  const [phone, setPhone] = useState(info.phone);
  const [agreed, setAgreed] = useState(false);
  const [url, setUrl] = useState(info.url);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(info.fresh || !info.sentAt);
  const needsOk = Boolean(phone.trim()) && !(info.phoneOk && phone === info.phone);

  const run = (channels: { email?: boolean; text?: boolean }, then?: (u: string) => void) => {
    setMsg(null);
    start(async () => {
      const r = await sendPartsLink({ id: info.id, lang, email: channels.email ? email : "", phone: channels.text ? phone : "", agreed });
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setUrl(r.url);
      then?.(r.url);
      if (r.sent.length || r.problems.length) {
        setMsg({ ok: !r.problems.length, text: [r.sent.length ? `Sent: ${r.sent.join(" and ")}.` : "", ...r.problems].filter(Boolean).join(" ") });
      }
      router.refresh();
    });
  };
  const copy = () =>
    run({}, async (u) => {
      try {
        await navigator.clipboard.writeText(u);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        setMsg({ ok: true, text: "Copy the link below." });
      }
    });

  if (info.placed) return null;
  return (
    <section className="card col parts-link" style={{ gap: 12 }}>
      <div className="row between" style={{ gap: 10, alignItems: "flex-start" }}>
        <div className="col tight" style={{ minWidth: 0 }}>
          <div className="eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Link2 size={15} /> Gun parts link</div>
          <span className="small muted">
            The customer picks their gun (ST1, Fusion FX or Fusion PC) and taps the parts they need. No prices show. Their parts come onto this saved order.
          </span>
        </div>
        {info.sentAt && !open ? <button type="button" className="b2 quiet sm" onClick={() => setOpen(true)}>Send again</button> : null}
      </div>

      {info.pickedAt ? (
        <div className="alert ok small"><Check size={16} style={{ flex: "none", marginTop: 2 }} />
          <span><b>The customer added {info.pickedN} {info.pickedN === 1 ? "part" : "parts"}</b> (last {when(info.pickedAt)}). They&apos;re in the lines below. Check them, then Open in Order to finish.</span>
        </div>
      ) : info.sentAt ? (
        <div className="alert info small"><Send size={16} style={{ flex: "none", marginTop: 2 }} />
          <span>Sent {when(info.sentAt)}{info.sentTo ? ` by ${info.sentTo}` : ""}. Waiting on the customer. You&apos;ll get an email when they add parts.</span>
        </div>
      ) : null}

      {open ? (
        <>
          <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <span className="small">Their language</span>
            <div className="seg sm" role="radiogroup" aria-label="Customer's language">
              {([["en", "English"], ["es", "Español"]] as const).map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={lang === k} className={lang === k ? "on" : ""} onClick={() => setLang(k)}>{label}</button>
              ))}
            </div>
          </div>
          <div className="grid2">
            <label className="field">
              <span className="label">Customer email</span>
              <input className="input" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="customer@company.com" />
            </label>
            <label className="field">
              <span className="label">Customer mobile</span>
              <input className="input" type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(405) 555-0134" />
            </label>
          </div>
          {needsOk ? (
            <label className="check small">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>The customer agreed to get texts from AMBIT</span>
            </label>
          ) : null}
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn sm" disabled={pending || !email.trim()} onClick={() => run({ email: true })}><Mail size={16} /> Email it</button>
            <button type="button" className="btn sm" disabled={pending || !phone.trim() || !info.smsReady} onClick={() => run({ text: true })} title={info.smsReady ? undefined : "Texting isn't set up yet"}><MessageSquareText size={16} /> Text it</button>
            <button type="button" className="b2 quiet sm" disabled={pending} onClick={copy}>{copied ? <><Check size={16} /> Copied</> : <><Copy size={16} /> Copy link</>}</button>
          </div>
          {!info.smsReady ? <span className="tiny faint">Texting isn&apos;t set up yet: copy the link and text it from your phone.</span> : null}
        </>
      ) : null}

      {msg ? (
        <div className={`alert ${msg.ok ? "ok" : "err"} small`} role={msg.ok ? "status" : "alert"}>
          {msg.ok ? <Check size={16} style={{ flex: "none", marginTop: 2 }} /> : <CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} />}
          <span>{msg.text}</span>
        </div>
      ) : null}
      {url ? <input className="input sm" readOnly value={url} aria-label="The customer's link" onFocus={(e) => e.currentTarget.select()} /> : null}
    </section>
  );
}
