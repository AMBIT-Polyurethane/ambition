"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Keeps a page current: refreshes its numbers every minute while it's on screen. */
export function LiveRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, Math.max(15, seconds) * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
