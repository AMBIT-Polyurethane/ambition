"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Play, RotateCcw, SkipForward, Volume2 } from "lucide-react";
import { NdaSign } from "@/components/ops/nda-sign";
import { betaCreate, betaSign, betaSignIn, type BetaState } from "@/app/beta/actions";

type Section = { h: string; p: string[] };
type Step = "video" | "welcome" | "nda" | "tour" | "login";

const ATOM = (
  <span className="beta-atom" aria-hidden="true">
    <img src="/brand/atom-mark.png" alt="" />
  </span>
);

/**
 * The AMBIT-OPS beta invite: the welcome video (with sound), "Welcome to AMBIT-OPS (Beta)", the NDA to read and sign
 * with a finger, then the login. Phones block sound until the first tap, so if the video can't start with sound it
 * waits for one tap.
 */
export function BetaFlow({
  token,
  company,
  email,
  name,
  phone,
  invitedBy,
  hasAccount,
  signed,
  team,
  nda,
  rule,
}: {
  token: string;
  company: string;
  email: string;
  name: string;
  phone: string;
  invitedBy: string;
  hasAccount: boolean;
  signed: boolean;
  team: boolean;
  nda: { title: string; version: string; sections: Section[] };
  rule: string;
}) {
  const [step, setStep] = useState<Step>(signed ? "login" : "video");
  const [needTap, setNeedTap] = useState(false);
  const [canSkip, setCanSkip] = useState(false);
  const vid = useRef<HTMLVideoElement>(null);

  const start = useCallback(async () => {
    const v = vid.current;
    if (!v) return;
    v.muted = false;
    v.volume = 1;
    try {
      await v.play();
      setNeedTap(false);
    } catch {
      setNeedTap(true);
    }
  }, []);

  useEffect(() => {
    if (step !== "video" && step !== "tour") return;
    setCanSkip(false);
    start();
    const t = setTimeout(() => setCanSkip(true), step === "tour" ? 20000 : 4000);
    return () => clearTimeout(t);
  }, [step, start]);

  const go = (s: Step) => {
    vid.current?.pause();
    setStep(s);
    window.scrollTo({ top: 0 });
  };

  if (step === "video" || step === "tour") {
    // "tour": the walkthrough right after the NDA is signed (owners), then their login.
    const tour = step === "tour";
    const next: Step = tour ? "login" : "welcome";
    return (
      <div className="beta-video">
        <video
          key={step}
          ref={vid}
          src={tour ? "/ops/beta-walkthrough.mp4" : "/ops/beta-intro.mp4"}
          poster={tour ? "/ops/beta-walkthrough.jpg" : "/ops/beta-intro.jpg"}
          playsInline
          preload="auto"
          controls={tour}
          onEnded={() => go(next)}
          onError={() => tour && go(next)}
        />
        {needTap ? (
          <button type="button" className="beta-tap" onClick={start}>
            {ATOM}
            <span className="beta-tap-b"><Play size={22} /> Tap to start</span>
            <span className="beta-tap-s"><Volume2 size={15} /> Sound on</span>
          </button>
        ) : null}
        {canSkip && !needTap ? (
          <button type="button" className="beta-skip" onClick={() => go(next)}>
            {tour ? "Make my login" : "Skip"} <SkipForward size={15} />
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="beta-page">
      <div className="beta-top">
        {ATOM}
        <span className="beta-mark">AMBIT<span>-OPS</span></span>
        <span className="beta-tag">BETA</span>
      </div>

      {step === "welcome" ? (
        <section className="beta-welcome col">
          <div className="beta-kicker">PRIVATE INVITE · {company.toUpperCase()}</div>
          <h1>
            Welcome to AMBIT-OPS <span>(Beta)</span>
          </h1>
          <p>
            {team
              ? `${invitedBy} invited you to ${company}'s AMBIT-OPS workspace. AMBIT-OPS is in a private beta: only a handful of contractors have it, and nobody outside can see it yet.`
              : `${company} is one of a handful of contractors invited to use AMBIT-OPS before anyone else. It runs your whole operation in one place: leads, takeoffs, quotes, scheduling, crews and job costing.`}
          </p>
          <ol className="beta-steps">
            <li><b>Sign the confidentiality agreement.</b> AMBIT-OPS has to stay completely secret while it&apos;s in beta.</li>
            <li><b>Create your login</b> and add AMBIT-OPS to your phone and computer.</li>
            <li><b>Upload your logo</b> and schedule your onboarding with AMBIT.</li>
          </ol>
          <button type="button" className="btn block beta-cta" onClick={() => go("nda")}>Continue</button>
          <button type="button" className="linkbtn small center" onClick={() => setStep("video")}><RotateCcw size={14} /> Watch the video again</button>
        </section>
      ) : null}

      {step === "nda" ? (
        <NdaSign title={nda.title} version={nda.version} company={company} sections={nda.sections} defaultName={name} action={betaSign} token={token} onSigned={() => go(team ? "login" : "tour")} />
      ) : null}

      {step === "login" ? <Login token={token} email={email} name={name} phone={phone} hasAccount={hasAccount} rule={rule} justSigned={!signed} /> : null}
    </div>
  );
}

function Login({ token, email, name, phone, hasAccount, rule, justSigned }: { token: string; email: string; name: string; phone: string; hasAccount: boolean; rule: string; justSigned: boolean }) {
  const [state, run, pending] = useActionState<BetaState, FormData>(hasAccount ? betaSignIn : betaCreate, null);
  return (
    <section className="beta-login col">
      {justSigned ? (
        <div className="alert ok small" role="status"><CircleCheck size={16} style={{ flex: "none", marginTop: 1 }} /><span>Signed. A copy of the agreement is on its way to your email.</span></div>
      ) : (
        <div className="alert ok small" role="status"><CircleCheck size={16} style={{ flex: "none", marginTop: 1 }} /><span>Your agreement is signed.</span></div>
      )}
      <h1>{hasAccount ? "Sign in to join" : "Create your login"}</h1>
      <p className="muted small" style={{ margin: 0 }}>
        {hasAccount ? "You already have an AMBIT login. Sign in with it and AMBIT-OPS is added to it." : "This is what you'll use to sign in to AMBIT-OPS on your phone and computer."}
      </p>
      <div className="card small">
        <div className="faint tiny" style={{ marginBottom: 4 }}>YOUR LOGIN EMAIL</div>
        <b>{email}</b>
      </div>
      {state?.ok ? (
        <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{state.ok}</span></div>
      ) : (
        <form action={run} className="col" style={{ gap: 12 }}>
          <input type="hidden" name="token" value={token} />
          {!hasAccount ? (
            <>
              <label className="field">
                <span className="label">Your name</span>
                <input className="input" name="full_name" defaultValue={name} autoComplete="name" required />
              </label>
              <label className="field">
                <span className="label">Cell phone</span>
                <input className="input" name="phone" defaultValue={phone} inputMode="tel" autoComplete="tel" />
              </label>
            </>
          ) : null}
          <label className="field">
            <span className="label">{hasAccount ? "Password" : "Create a password"}</span>
            <input className="input" name="password" type="password" autoComplete={hasAccount ? "current-password" : "new-password"} required />
          </label>
          {!hasAccount ? (
            <>
              <label className="field">
                <span className="label">Type it again</span>
                <input className="input" name="password2" type="password" autoComplete="new-password" required />
              </label>
              <span className="tiny faint">{rule}</span>
            </>
          ) : null}
          {state?.error ? (
            <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none", marginTop: 1 }} /><span>{state.error}</span></div>
          ) : null}
          <button className="btn block beta-cta" type="submit" disabled={pending}>{pending ? "One moment…" : hasAccount ? "Sign in" : "Create my login"}</button>
        </form>
      )}
    </section>
  );
}
