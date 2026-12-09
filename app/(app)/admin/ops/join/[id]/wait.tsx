"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CircleAlert, LifeBuoy, LoaderCircle } from "lucide-react";
import { enterJoined, joinCheck, viewAsContractor } from "../../actions";
import { Submit } from "@/components/forms";

type Status = "asked" | "allowed" | "declined" | "ended" | "expired" | "gone";

/** Checks every 2 seconds whether the contractor tapped "Let … in" on their pop-up, then opens their workspace. */
export function JoinWait({ id, company, companyId, first, me }: { id: number; company: string; companyId: string; first: string; me: string }) {
  const [status, setStatus] = useState<Status>((first as Status) ?? "asked");
  const [by, setBy] = useState<string | null>(null);

  useEffect(() => {
    if (status !== "asked") return;
    let stop = false;
    const t = setInterval(async () => {
      const r = await joinCheck(id).catch(() => null);
      if (stop || !r) return;
      setBy(r.by ?? null);
      if (r.status !== "asked") setStatus(r.status);
    }, 2000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [id, status]);

  // Allowed: straight in.
  useEffect(() => {
    if (status === "allowed") enterJoined(companyId);
  }, [status, companyId]);

  return (
    <section className="card col" style={{ gap: 14, alignItems: "flex-start" }}>
      {status === "asked" ? (
        <>
          <span className="row" style={{ gap: 10, alignItems: "center" }}>
            <LoaderCircle size={22} className="spin" />
            <b style={{ fontSize: 18 }}>Waiting for {company} to let you in</b>
          </span>
          <p className="small muted" style={{ margin: 0 }}>
            A pop-up is on their AMBIT-OPS screen now. Ask them to tap <b>Let {me} in</b>. It goes to their owner or office manager, and they need
            AMBIT-OPS open (any AMBIT-OPS page). It waits 10 minutes.
          </p>
          <p className="tiny faint" style={{ margin: 0 }}>When they allow it, this opens their workspace by itself. You both work in it live, and either of you can end the visit.</p>
        </>
      ) : status === "allowed" ? (
        <span className="row" style={{ gap: 10, alignItems: "center" }}>
          <LifeBuoy size={20} />
          <b>{by ? `${by} let you in.` : "You're in."} Opening {company}…</b>
        </span>
      ) : (
        <>
          <div className="alert err small" style={{ margin: 0 }}>
            <CircleAlert size={16} style={{ flex: "none", marginTop: 1 }} />
            <span>
              {status === "declined"
                ? `${by ?? "They"} said not now.`
                : status === "expired"
                  ? "No answer in 10 minutes."
                  : "This visit is over."}
            </span>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <form action={viewAsContractor}>
              <input type="hidden" name="company_id" value={companyId} />
              <Submit className="btn sm" pendingText="Asking…">Ask again</Submit>
            </form>
            <Link href="/admin/ops" className="btn sm ghost">Back to AMBIT-OPS</Link>
          </div>
        </>
      )}
    </section>
  );
}
