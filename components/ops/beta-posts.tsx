"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Gift, Link2, X } from "lucide-react";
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
        {done ? <Check size={15} /> : <Copy size={15} />} {done ? "Copied" : "Copy caption"}
      </button>
    </div>
  );
}

/** Once a day: the December challenge in three steps, with today's idea and a caption to copy. */
export function PostIdeaPopup({ logged = 0 }: { logged?: number }) {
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
  const have = Math.min(logged, CHALLENGE.posts);
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label="December challenge" onClick={close}>
      <div className="ops-modal-card col bp-pop" onClick={(e) => e.stopPropagation()}>
        <div className="row between" style={{ alignItems: "flex-start" }}>
          <span className="col tight">
            <span className="bp-kick"><Gift size={15} /> December challenge</span>
            <b className="bp-h">3 posts = 3¢ a lb off January</b>
          </span>
          <button type="button" className="iconbtn" onClick={close} aria-label="Close"><X size={18} /></button>
        </div>
        <p className="bp-lead">Post about AMBIT-OPS in the SFWW group {CHALLENGE.posts} times this month and we take <b>$0.03 a lb</b> off your first order in January.</p>
        <div className="bp-dots" aria-label={`${have} of ${CHALLENGE.posts} posts logged`}>{Array.from({ length: CHALLENGE.posts }, (_, i) => <i key={i} className={i < have ? "on" : ""} />)}</div>
        <ol className="bp-how">
          <li><b>Post today&apos;s idea:</b> {idea.title}.</li>
          <li><b>Copy this caption</b> or write your own.<CopyLine text={lineFor(n)} /></li>
          <li><b>Log it:</b> copy your post&apos;s link and paste it in the December challenge on your Home screen.</li>
        </ol>
        <span className="bp-rule">Keep it vague: no prices, no customer names, nothing that shows how a screen works.</span>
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
    <section className={`card col bp-card${done ? " done" : ""}`} style={{ gap: 12 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <span className="row" style={{ gap: 8, alignItems: "center" }}><Gift size={18} className="bp-ic" /><b>December challenge</b></span>
        <span className="bp-count">{n} of {CHALLENGE.posts} posts</span>
      </div>
      <span className="small">
        {done ? <>You did it: <b>{CHALLENGE.reward}</b> is yours. Thanks for spreading the word!</> : <>{CHALLENGE.posts} posts about AMBIT-OPS in the SFWW group = <b>$0.03 a lb off</b> your first January order.</>}
      </span>
      <div className="bp-dots" aria-hidden="true">{Array.from({ length: CHALLENGE.posts }, (_, i) => <i key={i} className={i < n ? "on" : ""} />)}</div>
      {!done ? (
        <>
          <div className="small"><span className="muted">Today&apos;s idea:</span> <b>{ideaFor(today).title}</b></div>
          <CopyLine text={lineFor(today)} />
        </>
      ) : null}
      {canLog && !done ? (
        <form
          className="bp-log"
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
          <input className="input sm grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste the link to your post" aria-label="Link to your post" inputMode="url" />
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
