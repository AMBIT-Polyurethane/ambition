"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CheckCheck, ChevronDown, ChevronRight, ClipboardList, Hash, ListTodo, Lock, Plus, Search, Users } from "lucide-react";
import type { ChannelRow } from "@/lib/chat";
import { chatMarkRead } from "@/app/(app)/chat/actions";

// The list of conversations: channels, direct messages and order boards, unread ones in bold with counts.

const title = (c: ChannelRow) => (c.kind === "dm" ? c.people || "Just you" : c.name);
const ago = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  return d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) === today
    ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
};

export function ChatList({ rows, isAdmin, todos }: { rows: ChannelRow[]; isAdmin: boolean; todos: number }) {
  const path = usePathname() || "";
  const router = useRouter();
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  // 0127: Mark as read (one conversation) / Mark all as read. Read ones drop their counts right away.
  const [readNow, setReadNow] = useState<Set<string>>(() => new Set());
  const markRead = (id: string | null) => {
    setErr(null);
    setReadNow((s) => new Set([...s, ...(id ? [id] : rows.map((r) => r.id))]));
    start(async () => {
      const r = await chatMarkRead(id);
      if (!r.ok) {
        setReadNow(new Set());
        return setErr(r.error);
      }
      router.refresh();
    });
  };
  const unreadOf = (r: ChannelRow) => (readNow.has(r.id) ? 0 : r.unread);
  const mentionsOf = (r: ChannelRow) => (readNow.has(r.id) ? 0 : r.mentions);
  const anyUnread = rows.some((r) => r.member && (unreadOf(r) > 0 || mentionsOf(r) > 0));
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rows.filter((r) => `${title(r)} ${r.about ?? ""} ${r.preview ?? ""}`.toLowerCase().includes(t)) : rows;
  }, [rows, q]);
  const channels = shown.filter((r) => r.kind === "channel" && (r.member || r.private) && !r.archived);
  const browse = shown.filter((r) => r.kind === "channel" && !r.member && !r.private && !r.archived);
  const dms = shown.filter((r) => r.kind === "dm");
  // A completed order's chat is archived (0127): it moves from Order boards to Archived.
  const orders = shown.filter((r) => r.kind === "order" && !r.archived);
  const archived = shown.filter((r) => (r.kind === "channel" || r.kind === "order") && r.archived);

  const Row = ({ r }: { r: ChannelRow }) => {
    const on = path === `/chat/${r.id}`;
    const unread = unreadOf(r);
    const mentions = mentionsOf(r);
    const hot = unread > 0 || mentions > 0;
    const I = r.kind === "dm" ? Users : r.kind === "order" ? ClipboardList : r.private ? Lock : Hash;
    return (
      <div className="chat-li-row">
      <Link href={`/chat/${r.id}`} className={`chat-li${on ? " on" : ""}${hot ? " hot" : ""}${r.notify === "none" ? " muted" : ""}`}>
        <span className="chat-li-ic"><I size={16} /></span>
        <span className="grow col" style={{ gap: 1, minWidth: 0 }}>
          <span className="row between" style={{ gap: 8 }}>
            <span className="chat-li-t ellipsis">{title(r)}</span>
            <span className="tiny faint nowrap">{ago(r.last_message_at)}</span>
          </span>
          <span className="tiny muted ellipsis">{r.preview ? `${r.preview_by ? `${r.preview_by.split(" ")[0]}: ` : ""}${r.preview}` : r.about ?? ""}</span>
        </span>
        {mentions > 0 ? <span className="chat-badge at">@{mentions}</span> : unread > 0 ? <span className={`chat-badge${r.kind === "channel" && r.notify !== "all" ? " soft" : ""}`}>{unread}</span> : null}
      </Link>
      {hot && r.member ? (
        <button type="button" className="chat-li-read" onClick={() => markRead(r.id)} disabled={pending} aria-label={`Mark ${title(r)} as read`} title="Mark as read">
          <CheckCheck size={16} />
        </button>
      ) : null}
      </div>
    );
  };
  const Sec = ({ label, list, empty }: { label: string; list: ChannelRow[]; empty?: string }) =>
    list.length || empty ? (
      <div className="chat-sec">
        <div className="eyebrow">{label}</div>
        {list.length ? list.map((r) => <Row key={r.id} r={r} />) : <span className="tiny muted" style={{ padding: "4px 10px" }}>{empty}</span>}
      </div>
    ) : null;

  return (
    <nav className="chat-list" aria-label="Conversations">
      <div className="chat-list-top">
        <b className="chat-list-h">Chat</b>
        <Link href="/chat/new" className="btn sm"><Plus size={15} /> New</Link>
      </div>
      {err ? <div className="alert err small" role="alert" style={{ margin: "0 10px" }}>{err}</div> : null}
      <div className="xr-search chat-list-search">
        <Search size={15} />
        <input className="input sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a conversation" aria-label="Find a conversation" />
      </div>
      {anyUnread ? (
        <button type="button" className="linkbtn small chat-readall" onClick={() => markRead(null)} disabled={pending} title="Mark every conversation as read">
          <CheckCheck size={15} /> Mark all as read
        </button>
      ) : null}
      <Link href="/chat/todos" className={`chat-li todo${path === "/chat/todos" ? " on" : ""}`}>
        <span className="chat-li-ic"><ListTodo size={16} /></span>
        <span className="grow chat-li-t">My to-dos</span>
        {todos ? <span className="chat-badge">{todos}</span> : null}
      </Link>
      <Sec label="Channels" list={channels} empty={isAdmin ? "Make the first one with New." : "No channels yet."} />
      <Sec label="Direct messages" list={dms} empty="Start one with New." />
      <Sec label="Order boards" list={orders} />
      <Sec label="More channels you can join" list={browse} />
      {archived.length ? (
        <div className="chat-sec">
          <button type="button" className="chat-arch-t" onClick={() => setShowArchived((v) => !v)} aria-expanded={showArchived || Boolean(q.trim())}>
            {showArchived || q.trim() ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span className="eyebrow">Archived · {archived.length}</span>
          </button>
          {showArchived || q.trim() ? archived.slice(0, q.trim() ? 60 : 30).map((r) => <Row key={r.id} r={r} />) : null}
          {(showArchived || q.trim()) && archived.length > (q.trim() ? 60 : 30) ? <span className="tiny muted" style={{ padding: "4px 10px" }}>Search to find older ones.</span> : null}
        </div>
      ) : null}
    </nav>
  );
}
