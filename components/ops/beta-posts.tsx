"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Gift, Link2, Megaphone, X } from "lucide-react";
import { CHALLENGE, dayNumber, ideaFor, lineFor, postsThisMonth, type BetaPost } from "@/lib/ops/beta-posts";
import { logBetaPost } from "@/app/(app)/ops/beta-actions";

function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="bp-line">
      <p>{text}</p>
      <button
        type="button"
        className="btn sm"
        onClick={() => {
          void navigator.clipboard?.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        }}
      >
        {done ? <Check size={15} /> : <Copy size={15} />} {done ? "Copied" : "Copy the words"}
      </button>
    </div>
  );
}

/** Once a day: an idea for a post on SFWW, and words to copy (beta contractors' owner and office). */
export function PostIdeaPopup() {
  const [open, setOpen] = useState(false);
  const n = dayNumber();
  const key = `ops-post-idea-${n}`;
  useEffect(() => {
    try {
      if (!window.localStorage.getItem(key)) setOpen(true);
    } catch {
      // no storage: don't nag
    }
  }, [key]);
  const close = () => {
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      // fine
    }
    setOpen(false);
  };
  if (!open) return null;
  const idea = ideaFor(n);
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label="Today's post idea" onClick={close}>
      <div className="ops-modal-card col bp-pop" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <span className="row" style={{ gap: 8, alignItems: "center" }}><Megaphone size={18} className="bp-ic" /><b>Today&apos;s post idea for SFWW</b></span>
          <button type="button" className="iconbtn" onClick={close} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="col tight">
          <b style={{ fontSize: 18 }}>{idea.title}</b>
          <span className="small muted">{idea.how}</span>
        </div>
        <CopyLine text={lineFor(n)} />
        <span className="tiny faint">Keep it fun and keep it vague: no prices, no customer names or addresses, nothing about how a screen works inside.</span>
        <div className="bp-reward"><Gift size={16} /> <span>Post about AMBIT-OPS {CHALLENGE.posts} times in December and get <b>{CHALLENGE.reward}</b>. Log each post on your Home screen.</span></div>
        <button type="button" className="btn" onClick={close}>Got it</button>
      </div>
    </div>
  );
}

/** Home: the December challenge, with each post logged by its link. */
export function PostChallenge({ posts, canLog }: { posts: BetaPost[]; canLog: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const mine = postsThisMonth(posts);
  const n = Math.min(mine.length, CHALLENGE.posts);
  const done = mine.length >= CHALLENGE.posts;
  const today = dayNumber();
  return (
    <section className={`card col bp-card${done ? " done" : ""}`} style={{ gap: 10 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <span className="row" style={{ gap: 8, alignItems: "center" }}><Gift size={18} className="bp-ic" /><b>December challenge</b></span>
        <span className="bp-count">{n} of {CHALLENGE.posts} posts</span>
      </div>
      <span className="small">
        {done ? <>You did it: <b>{CHALLENGE.reward}</b> is yours. Thanks for spreading the word!</> : <>Make at least {CHALLENGE.posts} posts about AMBIT-OPS on SFWW in December and get <b>{CHALLENGE.reward}</b>.</>}
      </span>
      <div className="bp-dots" aria-hidden="true">{Array.from({ length: CHALLENGE.posts }, (_, i) => <i key={i} className={i < n ? "on" : ""} />)}</div>
      <div className="small muted">Today&apos;s idea: <b>{ideaFor(today).title}.</b> {ideaFor(today).how}</div>
      <CopyLine text={lineFor(today)} />
      {canLog ? (
        <form
          className="row wrap"
          style={{ gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await logBetaPost(url);
              setMsg(r.ok ? { ok: true, text: `Logged. That's ${r.count} this month.` } : { ok: false, text: r.error ?? "That didn't save." });
              if (r.ok) {
                setUrl("");
                router.refresh();
              }
            });
          }}
        >
          <input className="input sm grow" style={{ minWidth: 220 }} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste the link to your post" aria-label="Link to your post" inputMode="url" />
          <button type="submit" className="btn sm" disabled={pending || !url.trim()}><Link2 size={15} /> {pending ? "Saving…" : "Log my post"}</button>
        </form>
      ) : null}
      {msg ? <span className={`tiny ${msg.ok ? "" : "warn-text"}`}>{msg.text}</span> : null}
      {mine.length ? (
        <div className="col tight">
          {mine.map((p) => (
            <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" className="tiny ellipsis">
              {new Date(p.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · {p.url}
            </a>
          ))}
        </div>
      ) : null}
    </section>
  );
}
