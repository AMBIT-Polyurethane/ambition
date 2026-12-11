"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, FlaskConical, Power } from "lucide-react";
import { setFormLive } from "@/lib/forms/actions";

/** A form that's still being tested (lib/forms/hold.ts): who can use it, and (admins) the switch to turn it on. */
export function LiveSwitch({ formKey, title, on, admin, by, at }: { formKey: string; title: string; on: boolean; admin: boolean; by: string | null; at: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const flip = (to: boolean) =>
    start(async () => {
      setErr("");
      const r = await setFormLive(formKey, to);
      if (!r.ok) return setErr(r.error);
      router.refresh();
    });
  if (on && !admin) return null;
  return (
    <div className={`alert ${on ? "ok" : "warn"} small fx-live`}>
      {on ? <Power size={16} style={{ flex: "none", marginTop: 1 }} /> : <FlaskConical size={16} style={{ flex: "none", marginTop: 1 }} />}
      <span className="grow">
        {on ? (
          <>The {title} is on for customers{by ? ` (turned on by ${by}${at ? `, ${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""})` : ""}.</>
        ) : admin ? (
          <><b>Testing.</b> Only admins can send the {title} or send one in. Sales reps are told to use the Jotform for now. Turn it on once Accounting has checked it.</>
        ) : (
          <>The app&apos;s {title} is being tested by Accounting before customers use it. For now, send the customer the Jotform credit application.</>
        )}
        {err ? <><br /><CircleAlert size={13} /> {err}</> : null}
      </span>
      {admin ? (
        <button type="button" className="btn sm dark" style={{ flex: "none" }} disabled={pending} onClick={() => flip(!on)}>
          {pending ? "Saving…" : on ? "Back to testing" : "Turn on for customers"}
        </button>
      ) : null}
    </div>
  );
}
