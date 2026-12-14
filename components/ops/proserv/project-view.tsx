"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Download, FileText, MessageCircleQuestion, Paperclip, Save, Send, Upload } from "lucide-react";
import { answerIt, finishUploads, morePlanLinks, saveForm, sendNote } from "@/app/(app)/ops/pro-serv/actions";
import { FieldInput, IntakeForm } from "@/components/ops/proserv/fields";
import { PLAN_TYPES, planOk, sendFiles } from "@/components/ops/proserv/upload";
import { STEPS, fileSize, type Answers, type FileRef, type Msg, type Order, type Section } from "@/lib/proserv/types";

const when = (s?: string | null) => (s ? new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** Submitted, Plans checked, In design, Delivered: lit up to the order's step. */
export function StatusSteps({ step, cancelled }: { step: number; cancelled?: boolean }) {
  return (
    <ol className={`pv-steps${cancelled ? " off" : ""}`} aria-label="Progress">
      {STEPS.map((s, i) => (
        <li key={s} className={i < step ? "on" : ""} aria-current={i === step - 1 ? "step" : undefined}>
          <span className="dot" aria-hidden="true">{i + 1}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
}

function Question({ m, projectId, canAct }: { m: Msg; projectId: string; canAct: boolean }) {
  const router = useRouter();
  const [v, setV] = useState<unknown>(m.question?.field?.defaultValue ?? "");
  const [err, setErr] = useState("");
  const [pending, go] = useTransition();
  const f = m.question?.field ?? null;
  return (
    <div className="card col pv-question" style={{ gap: 10 }} id={`q-${m.id}`}>
      <div className="row" style={{ gap: 8, alignItems: "center" }}>
        <MessageCircleQuestion size={18} />
        <b className="grow">{m.author ? `${m.author} asks` : "The designer asks"}</b>
        <span className="tiny faint">{when(m.at)}</span>
      </div>
      <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{m.text}</div>
      {canAct ? (
        <>
          {f ? <FieldInput f={f} value={v} onChange={setV} id={`qa-${m.id}`} /> : <textarea className="input" rows={3} value={String(v ?? "")} onChange={(e) => setV(e.target.value)} placeholder="Your answer" aria-label="Your answer" />}
          {err ? <span className="tiny" style={{ color: "var(--err-text)" }}>{err}</span> : null}
          <button type="button" className="btn sm" style={{ alignSelf: "flex-start" }} disabled={pending}
            onClick={() => go(async () => {
              setErr("");
              const r = await answerIt(projectId, m.id, v);
              if (!r.ok) setErr(r.error);
              else router.refresh();
            })}>
            <Send size={15} /> {pending ? "Sending…" : "Send the answer"}
          </button>
        </>
      ) : null}
    </div>
  );
}

const fileHref = (projectId: string, f: FileRef) => `/ops/pro-serv/${projectId}/files/${encodeURIComponent(f.id)}`;

function Conversation({ messages, projectId, canAct, closed }: { messages: Msg[]; projectId: string; canAct: boolean; closed: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [pending, go] = useTransition();
  return (
    <section className="card col" style={{ gap: 12 }}>
      <b>Conversation</b>
      {messages.length ? (
        <ul className="pv-chat">
          {messages.map((m) =>
            m.kind === "event" || m.from === "system" ? (
              <li key={m.id} className="ev"><span>{m.text}</span><span className="tiny faint"> · {when(m.at)}</span></li>
            ) : (
              <li key={m.id} className={m.from === "customer" ? "me" : "them"}>
                <div className="tiny faint">{m.from === "customer" ? m.author || "You" : m.author ? `${m.author} · Designer` : "Designer"} · {when(m.at)}</div>
                <div className="bubble">
                  {m.kind === "question" ? <b className="tiny" style={{ display: "block", marginBottom: 4 }}>{m.question?.open ? "QUESTION" : "QUESTION · ANSWERED"}</b> : null}
                  <span style={{ whiteSpace: "pre-wrap" }}>{m.text}</span>
                  {m.kind === "question" && m.question && !m.question.open && m.question.answer !== undefined ? (
                    <span className="pv-ans">Answer: {Array.isArray(m.question.answer) ? m.question.answer.join(", ") : String(m.question.answer)}</span>
                  ) : null}
                  {m.file ? <a className="pv-att" href={fileHref(projectId, m.file)} target="_blank" rel="noreferrer"><Paperclip size={14} /> {m.file.name}</a> : null}
                </div>
              </li>
            ),
          )}
        </ul>
      ) : (
        <span className="small muted">No messages yet.</span>
      )}
      {canAct && !closed ? (
        <div className="col" style={{ gap: 8 }}>
          <textarea className="input" rows={2} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="Write to the designer" aria-label="Write to the designer" />
          {err ? <span className="tiny" style={{ color: "var(--err-text)" }}>{err}</span> : null}
          <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} disabled={pending || !text.trim()}
            onClick={() => go(async () => {
              setErr("");
              const r = await sendNote(projectId, text);
              if (!r.ok) setErr(r.error);
              else { setText(""); router.refresh(); }
            })}>
            <Send size={15} /> {pending ? "Sending…" : "Send"}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function Plans({ plans, projectId, canAct }: { plans: FileRef[]; projectId: string; canAct: boolean }) {
  const router = useRouter();
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState(0);
  const [msg, setMsg] = useState("");
  async function add(list: FileList | null) {
    const files = [...(list ?? [])].filter(planOk);
    if (!files.length) return;
    setBusy(true);
    setMsg("");
    const r = await morePlanLinks(projectId, files.map((f) => ({ name: f.name, size: f.size, type: f.type || "application/pdf" })));
    if (!r.ok) { setBusy(false); setMsg(r.error); return; }
    const sent = await sendFiles(files.map((f, i) => r.uploads.find((u) => u.name === f.name) ?? r.uploads[i]), files, setShare);
    if (sent.done.length) await finishUploads(projectId, sent.done);
    setBusy(false);
    setMsg(sent.failed.length ? `${sent.failed.join(", ")} didn't upload. Try again.` : "Added.");
    router.refresh();
  }
  return (
    <section className="card col" style={{ gap: 10 }}>
      <b>The plans you sent</b>
      {plans.length ? (
        <ul className="pv-files">
          {plans.map((f) => (
            <li key={f.id}>
              <FileText size={18} />
              <a className="grow ellipsis" href={fileHref(projectId, f)} target="_blank" rel="noreferrer">{f.name}</a>
              <span className="tiny faint">{fileSize(f.size)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="small muted">No plans yet.</span>
      )}
      {canAct ? (
        <>
          <button type="button" className="btn sm" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => pick.current?.click()}>
            <Upload size={15} /> {busy ? `Uploading… ${Math.round(share * 100)}%` : "Add more plans"}
          </button>
          <input ref={pick} type="file" multiple accept={PLAN_TYPES} hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          {msg ? <span className="tiny faint">{msg}</span> : null}
        </>
      ) : null}
    </section>
  );
}

function FormEditor({ sections, start, projectId, canAct, closed }: { sections: Section[]; start: Answers; projectId: string; canAct: boolean; closed: boolean }) {
  const router = useRouter();
  const [a, setA] = useState<Answers>(start);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [pending, go] = useTransition();
  if (!sections.length) return null;
  const editable = canAct && !closed;
  return (
    <details className="card pv-form-card">
      <summary><b>The house details</b> <span className="tiny faint">{editable ? "· change an answer until the reports are delivered" : ""}</span></summary>
      <div className="col" style={{ gap: 12, marginTop: 12 }}>
        <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0 }}>
          <IntakeForm sections={sections} answers={a} onChange={(x) => { setA(x); setDirty(true); setMsg(""); }} />
        </fieldset>
        {editable ? (
          <div className="row" style={{ gap: 10, alignItems: "center" }}>
            <button type="button" className="btn sm" disabled={!dirty || pending}
              onClick={() => go(async () => {
                const r = await saveForm(projectId, a);
                setMsg(r.ok ? "Saved. The designer sees the new answers." : r.error);
                if (r.ok) { setDirty(false); router.refresh(); }
              })}>
              <Save size={15} /> {pending ? "Saving…" : "Save the answers"}
            </button>
            {msg ? <span className="tiny faint">{msg}</span> : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}

/** The project page: where it is, the designer's questions, the conversation, the form, the plans and the reports. */
export function ProjectView({ projectId, order, sections, canAct }: { projectId: string; order: Order; sections: Section[]; canAct: boolean }) {
  const open = order.messages.filter((m) => m.kind === "question" && m.question?.open);
  const closed = order.status.key === "delivered" || order.status.key === "cancelled";
  const reports = order.files.reports;
  return (
    <div className="col" style={{ gap: 14 }}>
      <StatusSteps step={order.status.step} cancelled={order.status.key === "cancelled"} />
      {open.length ? (
        <a href={`#q-${open[0].id}`} className="pv-banner">
          <CircleAlert size={18} style={{ flex: "none" }} />
          <span className="grow"><b>Needs your answer.</b> The designer has {open.length === 1 ? "a question" : `${open.length} questions`} before they can keep going.</span>
        </a>
      ) : null}
      {reports.length ? (
        <section className="card col pv-reports" style={{ gap: 10 }}>
          <b>Your reports</b>
          <ul className="pv-files">
            {reports.map((f) => (
              <li key={f.id}>
                <FileText size={18} />
                <span className="grow ellipsis">{f.name}</span>
                <span className="tiny faint">{fileSize(f.size)}</span>
                <a className="btn sm" href={fileHref(projectId, f)} target="_blank" rel="noreferrer"><Download size={15} /> Download</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {open.map((m) => <Question key={m.id} m={m} projectId={projectId} canAct={canAct} />)}
      <Conversation messages={order.messages} projectId={projectId} canAct={canAct} closed={closed} />
      <FormEditor sections={sections} start={order.form?.answers ?? {}} projectId={projectId} canAct={canAct} closed={closed} />
      <Plans plans={order.files.plans} projectId={projectId} canAct={canAct && !closed} />
    </div>
  );
}
