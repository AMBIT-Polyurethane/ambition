"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Send, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { shrink } from "@/lib/photo-upload";
import { BOARD_IMAGES, BOARD_KINDS, type BoardKpi } from "@/lib/ops/board";
import { addBoardPost, myBoardKpis } from "@/app/(app)/ops/board/actions";

type Pic = { id: string; file: File; preview: string };

/** Write a post: what kind, the words, up to 4 pictures or screenshots (paste works too), or a KPI. */
export function BoardComposer({ userId, staff }: { userId: string; staff: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<string>("idea");
  const [body, setBody] = useState("");
  const [pics, setPics] = useState<Pic[]>([]);
  const [kpi, setKpi] = useState<BoardKpi>({ label: "", value: "", note: "" });
  const [picks, setPicks] = useState<BoardKpi[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const addFiles = (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    setPics((p) => [...p, ...imgs.map((file) => ({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) }))].slice(0, BOARD_IMAGES));
  };

  const pickKind = (k: string) => {
    setKind(k);
    if (k === "kpi" && picks === null && !staff) myBoardKpis().then(setPicks).catch(() => setPicks([]));
  };

  const post = async () => {
    setErr(null);
    setBusy(true);
    try {
      const supabase = createClient();
      const paths: string[] = [];
      for (const p of pics) {
        const blob = await shrink(p.file, 1800, 0.85).catch(() => p.file);
        const path = `${userId}/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from("ops-board").upload(path, blob, { contentType: "image/jpeg" });
        if (up.error) throw new Error(/bucket|not found/i.test(up.error.message) ? "Pictures on the board need database update 0134 first." : up.error.message);
        paths.push(path);
      }
      const r = await addBoardPost({ kind, body, images: paths, kpi: kind === "kpi" ? kpi : null });
      if (!r.ok) throw new Error(r.error);
      setBody("");
      setPics([]);
      setKpi({ label: "", value: "", note: "" });
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't post. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const hint = BOARD_KINDS.find((k) => k.key === kind)?.hint;
  return (
    <section className="card col bd-compose" style={{ gap: 10 }}>
      <div className="chips" role="radiogroup" aria-label="What kind of post">
        {BOARD_KINDS.map((k) => (
          <button key={k.key} type="button" role="radio" aria-checked={kind === k.key} className={`chip sm bd-kind-${k.key}${kind === k.key ? " on" : ""}`} onClick={() => pickKind(k.key)}>
            {k.label}
          </button>
        ))}
      </div>
      {kind === "kpi" ? (
        <div className="col" style={{ gap: 8 }}>
          {picks?.length ? (
            <div className="col" style={{ gap: 4 }}>
              <span className="tiny faint">Your numbers in AMBIT-OPS (tap one to share it):</span>
              <div className="chips">
                {picks.map((p) => (
                  <button key={p.label} type="button" className="chip sm" onClick={() => setKpi({ label: p.label, value: p.value, note: p.note ?? "" })}>
                    {p.label}: <b>{p.value}</b>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="bd-kpi-fields">
            <label className="field"><span className="fld-l">KPI</span><input className="input" value={kpi.label} maxLength={80} onChange={(e) => setKpi({ ...kpi, label: e.target.value })} placeholder="Open cell yield" /></label>
            <label className="field"><span className="fld-l">Number</span><input className="input" value={kpi.value} maxLength={40} onChange={(e) => setKpi({ ...kpi, value: e.target.value })} placeholder="17,200 bd ft/set" /></label>
          </div>
          <label className="field"><span className="fld-l">Context (optional)</span><input className="input" value={kpi.note ?? ""} maxLength={160} onChange={(e) => setKpi({ ...kpi, note: e.target.value })} placeholder="Last 90 days, 2 rigs, mostly new construction" /></label>
        </div>
      ) : null}
      <textarea
        className="input"
        rows={3}
        maxLength={4000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData?.files ?? []);
          if (files.some((f) => f.type.startsWith("image/"))) {
            e.preventDefault();
            addFiles(files);
          }
        }}
        placeholder={kind === "kpi" ? "What's behind the number? (optional)" : hint ? `${hint}…` : "Write something…"}
        aria-label="Post"
      />
      {pics.length ? (
        <div className="bd-pics edit">
          {pics.map((p) => (
            <span key={p.id} className="bd-pic">
              <img src={p.preview} alt="" />
              <button type="button" className="bd-pic-x" aria-label="Remove picture" onClick={() => setPics((x) => x.filter((y) => y.id !== p.id))}><X size={14} /></button>
            </span>
          ))}
        </div>
      ) : null}
      {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <span className="row" style={{ gap: 6, alignItems: "center" }}>
          <button type="button" className="btn sm dark" disabled={pics.length >= BOARD_IMAGES} onClick={() => fileRef.current?.click()}>
            <ImagePlus size={15} /> Picture or screenshot
          </button>
          <span className="tiny faint">{pics.length}/{BOARD_IMAGES} · paste a screenshot right into the box</span>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </span>
        <button type="button" className="btn sm" disabled={busy} onClick={post}>
          <Send size={15} /> {busy ? "Posting…" : staff ? "Post as AMBIT" : "Post"}
        </button>
      </div>
    </section>
  );
}
