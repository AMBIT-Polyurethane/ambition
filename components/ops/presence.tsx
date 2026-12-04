"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { pingPresence } from "@/app/(app)/ops/presence-actions";

/** Tells the beta community board this person is in AMBIT-OPS right now (every minute while the tab is open). */
export function Presence() {
  const path = usePathname();
  useEffect(() => {
    let stop = false;
    const beat = () => {
      if (!stop && document.visibilityState === "visible") pingPresence(path).catch(() => null);
    };
    beat();
    const t = setInterval(beat, 60_000);
    const vis = () => document.visibilityState === "visible" && beat();
    document.addEventListener("visibilitychange", vis);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [path]);
  return null;
}
