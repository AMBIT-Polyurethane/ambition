"use client";

import { useActionState, useState } from "react";
import { CircleAlert, CircleCheck, MessageSquareText } from "lucide-react";
import { Submit } from "@/components/forms";
import { InviteShare } from "@/components/invite-form";
import type { InviteResult } from "@/lib/invites";
import { sendBeta, turnOn } from "./actions";

type Login = { id: string; full_name: string | null; email: string; phone: string | null };

/**
 * Admin → AMBIT-OPS: pick the owner (one of the customer's logins, or invite someone) and turn it on. With "Private beta"
 * (or mode "beta" for a workspace that's already on) the invite is the beta link: welcome video, NDA, then the login (0131).
 */
export function TurnOnForm({ companyId, logins, mode = "on", contact }: { companyId: string; logins: Login[]; mode?: "on" | "beta"; contact?: { name: string | null; email: string | null; phone: string | null } }) {
  const [state, action] = useActionState<InviteResult, FormData>(mode === "beta" ? sendBeta : turnOn, null);
  const [who, setWho] = useState<string>(logins[0]?.id ?? "new");
  const [beta, setBeta] = useState(true);
  const picked = logins.find((l) => l.id === who);
  if (state?.ok) {
    const isBeta = state.link.includes("/beta/");
    const smsLine =
      state.smsStatus === "sent" ? `Texted to ${state.phone}.`
      : state.smsStatus === "no_phone" ? "No cell number, so it wasn't texted: copy the message below into a text."
      : state.smsStatus ? `The text didn't go out (${state.smsError ?? state.smsStatus}). Copy the message below into a text.`
      : null;
    return (
      <div className="col" style={{ gap: 12 }}>
        <div className="alert ok" role="status">
          <CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} />
          <span>
            {isBeta ? (
              <>Beta invite sent to <b>{state.name || state.email}</b>. Their link opens on the welcome video, then the NDA, then their login. It works for 30 days.</>
            ) : (
              <>AMBIT-OPS is on. <b>{state.name || state.email}</b> is the owner{state.existing ? " and can sign in now" : " as soon as they set their password"}.</>
            )}
          </span>
        </div>
        {smsLine ? (
          <div className={`alert ${state.smsStatus === "sent" ? "ok" : "warn"} small`} role="status">
            {state.smsStatus === "sent" ? <MessageSquareText size={16} style={{ flex: "none", marginTop: 1 }} /> : <CircleAlert size={16} style={{ flex: "none", marginTop: 1 }} />}
            <span>{smsLine}</span>
          </div>
        ) : null}
        <InviteShare r={state} compact />
        <a href="/admin/ops" className="btn sm ghost" style={{ alignSelf: "flex-start" }}>Done</a>
      </div>
    );
  }
  return (
    <form action={action} className="col" style={{ gap: 12 }}>
      <input type="hidden" name="company_id" value={companyId} />
      <fieldset className="col" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
        <legend className="label" style={{ marginBottom: 6 }}>Who is the owner?</legend>
        {logins.map((l) => (
          <label key={l.id} className="check">
            <input type="radio" name="pick" checked={who === l.id} onChange={() => setWho(l.id)} />
            <span>{l.full_name || l.email} <span className="tiny faint">{l.email}</span></span>
          </label>
        ))}
        <label className="check">
          <input type="radio" name="pick" checked={who === "new"} onChange={() => setWho("new")} />
          <span>{logins.length ? "Someone else: send them an invite" : "Send the invite to"}{contact?.email ? <span className="tiny faint"> (their AMBIT account contact is filled in: change it if needed)</span> : null}</span>
        </label>
      </fieldset>
      {mode === "on" ? (
        <label className="check">
          <input type="checkbox" name="beta" value="1" checked={beta} onChange={(e) => setBeta(e.target.checked)} />
          <span>
            <b>Private beta invite</b> <span className="tiny faint">Text and email a private link: the welcome video, the NDA to sign with their finger, then their login.</span>
          </span>
        </label>
      ) : null}
      {who === "new" ? (
        <div className="grid2">
          <label className="field">
            <span className="label">Owner&apos;s email</span>
            <input className="input" name="owner_email" type="email" required placeholder="owner@company.com" autoComplete="off" defaultValue={contact?.email ?? ""} />
          </label>
          <label className="field">
            <span className="label">Name</span>
            <input className="input" name="owner_name" placeholder="Their name" autoComplete="off" defaultValue={contact?.name ?? ""} />
          </label>
          <label className="field">
            <span className="label">Cell</span>
            <input className="input" name="owner_phone" inputMode="tel" placeholder="For texting the link" autoComplete="off" defaultValue={contact?.phone ?? ""} />
          </label>
        </div>
      ) : (
        <>
          <input type="hidden" name="owner_id" value={who} />
          {mode === "beta" || beta ? (
            <label className="field" style={{ maxWidth: 260 }}>
              <span className="label">Cell for the text</span>
              <input className="input" name="owner_phone" inputMode="tel" defaultValue={picked?.phone ?? contact?.phone ?? ""} placeholder="(405) 555-0100" autoComplete="off" key={who} />
            </label>
          ) : null}
        </>
      )}
      {mode === "beta" || beta ? <span className="tiny faint">Only text people who&apos;ve said it&apos;s OK to text them. The text ends with &quot;Reply STOP to opt out.&quot;</span> : null}
      {state && !state.ok ? <div className="alert err small" role="alert">{state.error}</div> : null}
      <Submit className="btn" pendingText={mode === "beta" ? "Sending…" : "Turning on…"}>{mode === "beta" ? "Send beta invite" : beta ? "Turn on and send beta invite" : "Turn on AMBIT-OPS"}</Submit>
    </form>
  );
}
