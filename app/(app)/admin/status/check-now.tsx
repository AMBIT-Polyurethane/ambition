"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { checkNow } from "./actions";

export function CheckNow() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, go] = useTransition();
  return (
    <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
      <button type="button" className="btn" disabled={pending} onClick={() => go(async () => {
        setMsg(null);
        const r = await checkNow();
        setMsg(r.ok ? (r.down ? `${r.down} still down. The fix is under each one.` : "Everything checked out.") : r.error);
        router.refresh();
      })}>
        {pending ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />} Check everything now
      </button>
      {msg ? <span className="small">{msg}</span> : null}
    </div>
  );
}
