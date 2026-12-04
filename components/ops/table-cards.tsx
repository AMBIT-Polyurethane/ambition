"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Phones: tables marked "tbl-cards" turn into a stack of cards (globals.css). This puts each column's heading on
 * its cells so every value keeps its name once the header row is hidden.
 */
export function TableCards() {
  const path = usePathname();
  useEffect(() => {
    let raf = 0;
    const label = () => {
      raf = 0;
      document.querySelectorAll<HTMLTableElement>("table.tbl-cards").forEach((t) => {
        const heads = [...t.querySelectorAll("thead th")].map((th) => (th.textContent ?? "").trim());
        t.querySelectorAll("tbody tr").forEach((tr) =>
          [...tr.children].forEach((td, i) => {
            const el = td as HTMLElement;
            if (heads[i] && el.dataset.l !== heads[i]) el.dataset.l = heads[i];
          }),
        );
      });
    };
    label();
    const mo = new MutationObserver(() => {
      if (!raf) raf = requestAnimationFrame(label);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [path]);
  return null;
}
