"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useFormStatus } from "react-dom";
import { deleteAdcOrder } from "./actions";

function Yes() {
  const { pending } = useFormStatus();
  return <button type="submit" className="b2 sm danger" disabled={pending}><Trash2 size={15} /> {pending ? "Deleting…" : "Yes, delete it"}</button>;
}

/** Admins: delete a web order for good, after a second tap to confirm (no pop-up). */
export function DeleteWebOrder({ id, label, paid }: { id: number; label: string; paid: boolean }) {
  const [sure, setSure] = useState(false);
  if (!sure) {
    return (
      <button type="button" className="b2 quiet sm danger" onClick={() => setSure(true)}>
        <Trash2 size={15} /> Delete order
      </button>
    );
  }
  return (
    <form action={deleteAdcOrder} className="webo-del">
      <input type="hidden" name="id" value={id} />
      <span className="small">
        <b>Delete {label} for good?</b> It can&apos;t be brought back.{paid ? " It was marked paid: the AM-BUCKS it earned or used come off the customer's account too." : ""}
      </span>
      <Yes />
      <button type="button" className="b2 quiet sm" onClick={() => setSure(false)}>Keep it</button>
    </form>
  );
}
