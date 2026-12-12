"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { draftKey, draftTime, readDraft } from "@/lib/takeoff/quick-draft";

/** On the takeoff list: a Quick-Bid that was started on this device and never saved, so it's one tap to pick it back up. */
export function QuickDraftNotice({ href }: { href: string }) {
  const [d, setD] = useState<{ name: string; at: number } | null>(null);
  useEffect(() => {
    const x = readDraft(draftKey());
    if (x) setD({ name: x.job?.name || "", at: x.at });
  }, []);
  if (!d) return null;
  return (
    <Link href={href} className="alert info small" style={{ textDecoration: "none", alignItems: "center" }}>
      <History size={16} style={{ flex: "none" }} />
      <span className="grow">A Quick-Bid{d.name ? ` (${d.name})` : ""} from {draftTime(d.at)} wasn&apos;t saved. It&apos;s kept on this device.</span>
      <b style={{ whiteSpace: "nowrap" }}>Pick it up →</b>
    </Link>
  );
}
