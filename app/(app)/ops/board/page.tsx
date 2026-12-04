import Link from "next/link";
import { CircleAlert, Heart, MessageCircle, Pin, PinOff, Trash2, Users } from "lucide-react";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { boardMe, loadBoard } from "@/lib/ops/board-server";
import { BOARD_KINDS, boardKind } from "@/lib/ops/board";
import { BoardComposer } from "@/components/ops/board/composer";
import { addBoardComment, pinBoardPost, removeBoardItem, toggleBoardLike } from "./actions";
import { betaPeople } from "../presence-actions";
import { BoardFrame, BoardPeople } from "@/components/ops/board/people";
import { Presence } from "@/components/ops/presence";

export const metadata = { title: "Beta community" };

const when = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} hr ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
};

export default async function BoardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const me = await boardMe();
  const kind = BOARD_KINDS.some((k) => k.key === sp.kind) ? sp.kind! : null;
  const [{ posts, needsUpdate }, people] = await Promise.all([loadBoard(me, kind), betaPeople()]);

  return (
    <BoardFrame companies={people?.companies ?? []}>
    <main className="shell bd">
      <TopBar title="Beta community" back={me.staff && !me.companyId ? "/admin/ops" : "/ops"} />
      <p className="muted small" style={{ margin: 0 }}>
        <Users size={14} style={{ verticalAlign: -2 }} /> The AMBIT-OPS beta contractors and the AMBIT team. Share ideas, wins, KPIs and screenshots, ask questions, and tell us what&apos;s off. Owners and office people only (installers don&apos;t see it), and it&apos;s covered by the beta NDA.
      </p>
      {needsUpdate ? <div className="alert err small" role="alert"><CircleAlert size={16} /><span>The community board needs database update 0134 first.</span></div> : null}
      {me.staff && !me.companyId ? <Presence /> : null}
      <BoardPeople start={people} me={me.name.split(/\s+/)[0]} />

      <BoardComposer userId={me.profile.id} staff={me.staff} />

      <nav className="chips" aria-label="Show">
        <Link href="/ops/board" className={`chip sm${!kind ? " on" : ""}`}>Everything</Link>
        {BOARD_KINDS.map((k) => (
          <Link key={k.key} href={`/ops/board?kind=${k.key}`} className={`chip sm${kind === k.key ? " on" : ""}`}>{k.label}</Link>
        ))}
      </nav>

      {!posts.length && !needsUpdate ? <div className="card small muted">Nothing here yet. Be the first: an idea, a win, a number you&apos;re proud of.</div> : null}

      {posts.map((p) => {
        const k = boardKind(p.kind);
        const mine = p.author_id === me.profile.id;
        const ambit = p.company_id === null;
        return (
          <article key={p.id} className={`card col bd-post${p.pinned ? " pinned" : ""}`} style={{ gap: 10 }}>
            <header className="row" style={{ gap: 10, alignItems: "center" }}>
              <span className={`bd-av${ambit ? " ambit" : ""}`} aria-hidden="true">{ambit ? <img src="/brand/atom-mark.png" alt="" /> : p.author_name.slice(0, 1).toUpperCase()}</span>
              <span className="col tight grow" style={{ minWidth: 0 }}>
                <b className="ellipsis">{p.author_name} <span className={`bd-org${ambit ? " ambit" : ""}`}>{p.author_org ?? ""}</span></b>
                <span className="tiny faint">{when(p.created_at)}{p.pinned ? " · pinned by AMBIT" : ""}</span>
              </span>
              <span className={`bd-tag bd-kind-${k.key}`}>{k.label}</span>
            </header>
            {p.kpi ? (
              <div className="bd-kpi">
                <span className="bd-kpi-v">{p.kpi.value}</span>
                <span className="col tight"><b>{p.kpi.label}</b>{p.kpi.note ? <span className="tiny faint">{p.kpi.note}</span> : null}</span>
              </div>
            ) : null}
            {p.body && !(p.kpi && p.body === `${p.kpi.label}: ${p.kpi.value}`) && p.body !== "(picture)" ? <p className="bd-body">{p.body}</p> : null}
            {p.urls.length ? (
              <div className={`bd-pics n${p.urls.length}`}>
                {p.urls.map((u, i) => (
                  <a key={i} href={u} target="_blank" rel="noopener" className="bd-pic"><img src={u} alt={`Picture ${i + 1}`} loading="lazy" /></a>
                ))}
              </div>
            ) : null}
            <div className="row bd-acts" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <form action={toggleBoardLike}>
                <input type="hidden" name="post" value={p.id} />
                <button type="submit" className={`btn sm ghost bd-like${p.liked ? " on" : ""}`} aria-pressed={p.liked}>
                  <Heart size={15} fill={p.liked ? "currentColor" : "none"} /> {p.likes || ""}
                </button>
              </form>
              <span className="tiny faint"><MessageCircle size={14} style={{ verticalAlign: -2 }} /> {p.comments.length}</span>
              <span className="grow" />
              {me.staff ? (
                <form action={pinBoardPost}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="pin" value={p.pinned ? "0" : "1"} />
                  <button type="submit" className="btn sm ghost" aria-label={p.pinned ? "Unpin" : "Pin to the top"}>{p.pinned ? <PinOff size={15} /> : <Pin size={15} />}</button>
                </form>
              ) : null}
              {mine || me.staff ? (
                <form action={removeBoardItem}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="what" value="post" />
                  <button type="submit" className="btn sm ghost" aria-label="Take this post down"><Trash2 size={15} /></button>
                </form>
              ) : null}
            </div>
            {p.comments.length ? (
              <div className="col bd-comments" style={{ gap: 8 }}>
                {p.comments.map((c) => (
                  <div key={c.id} className="bd-comment">
                    <span className="col tight grow" style={{ minWidth: 0 }}>
                      <span className="small"><b>{c.author_name}</b> <span className={`bd-org${c.staff ? " ambit" : ""}`}>{c.author_org ?? ""}</span> <span className="tiny faint">· {when(c.created_at)}</span></span>
                      <span className="small bd-body">{c.body}</span>
                    </span>
                    {c.author_id === me.profile.id || me.staff ? (
                      <form action={removeBoardItem}>
                        <input type="hidden" name="id" value={c.id} />
                        <input type="hidden" name="what" value="comment" />
                        <button type="submit" className="iconbtn sm" aria-label="Delete comment"><Trash2 size={13} /></button>
                      </form>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            <form action={addBoardComment} className="row bd-reply" style={{ gap: 6 }}>
              <input type="hidden" name="post" value={p.id} />
              <input className="input sm grow" name="body" maxLength={2000} placeholder={me.staff ? "Reply as AMBIT…" : "Reply…"} aria-label="Reply" required />
              <Submit className="btn sm dark" pendingText="…">Reply</Submit>
            </form>
          </article>
        );
      })}
    </main>
    </BoardFrame>
  );
}
