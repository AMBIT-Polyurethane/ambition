"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

export type PageLink = { href: string; label: string; sub?: string; group?: string; words?: string };

/**
 * Find any page by typing part of its name (or what it's for): "tax", "estimates", "goals", "commission". Arrow keys
 * and Enter to go. Press / (or Ctrl/Cmd+K) anywhere to jump into the box. Only the pages this person can open.
 */
export function PageSearch({ pages, placeholder = "Find a page…", className = "" }: { pages: PageLink[]; placeholder?: string; className?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) {
        if (!box.current || box.current.offsetParent === null) return; // this copy isn't on screen
        e.preventDefault();
        box.current.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const hits = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const seen = new Set<string>();
    return pages
      .map((p) => {
        const hay = `${p.label} ${p.sub ?? ""} ${p.group ?? ""} ${p.words ?? ""}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return null;
        const lab = p.label.toLowerCase();
        const score = (lab.startsWith(words[0]) ? 0 : lab.includes(words[0]) ? 1 : 2) + (p.group ? 0.1 : 0);
        return { p, score };
      })
      .filter((x): x is { p: PageLink; score: number } => Boolean(x))
      .sort((a, b) => a.score - b.score || a.p.label.localeCompare(b.p.label))
      .map((x) => x.p)
      .filter((p) => (seen.has(p.href) ? false : (seen.add(p.href), true)))
      .slice(0, 8);
  }, [q, pages]);

  const go = (p: PageLink | undefined) => {
    if (!p) return;
    setQ("");
    setOpen(false);
    box.current?.blur();
    router.push(p.href);
  };

  return (
    <div className={`pgs ${className}`}>
      <label className="pgs-box">
        <Search size={15} aria-hidden="true" />
        <input
          ref={box}
          value={q}
          placeholder={placeholder}
          aria-label="Find a page"
          role="combobox"
          aria-expanded={open && hits.length > 0}
          aria-controls="pgs-list"
          autoComplete="off"
          onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(i + 1, hits.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); go(hits[at]); }
            else if (e.key === "Escape") { setQ(""); setOpen(false); box.current?.blur(); }
          }}
        />
        <kbd className="pgs-kbd" aria-hidden="true">/</kbd>
      </label>
      {open && q.trim() ? (
        <div className="pgs-list" id="pgs-list" role="listbox">
          {hits.length ? hits.map((p, i) => (
            <button key={p.href} type="button" role="option" aria-selected={i === at} className={i === at ? "on" : ""}
              onMouseDown={(e) => { e.preventDefault(); go(p); }} onMouseEnter={() => setAt(i)}>
              <b>{p.label}</b>
              <small>{[p.group, p.sub].filter(Boolean).join(" · ")}</small>
            </button>
          )) : <span className="pgs-none">No page matches “{q.trim()}”.</span>}
        </div>
      ) : null}
    </div>
  );
}
