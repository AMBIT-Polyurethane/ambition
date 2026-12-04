import Link from "next/link";
import { CircleCheck } from "lucide-react";

// The setup steps (0134, 0136): rigs, installers, bidding yields, the Cost HUB, then the onboarding call.
const STEPS = [
  { key: "rigs", label: "Rigs", href: "/ops/setup/rigs" },
  { key: "installers", label: "Installers", href: "/ops/setup/installers" },
  { key: "yields", label: "Bidding yields", href: "/ops/setup/yields" },
  { key: "cost", label: "Cost HUB", href: "/ops/setup/cost" },
] as const;

export function SetupSteps({ now, done }: { now: (typeof STEPS)[number]["key"]; done: Partial<Record<(typeof STEPS)[number]["key"], boolean>> }) {
  return (
    <nav className="setup-steps" aria-label="Setup steps">
      {STEPS.map((s, i) => (
        <Link key={s.key} href={s.href} className={`setup-step${s.key === now ? " now" : ""}${done[s.key] ? " done" : ""}`} aria-current={s.key === now ? "step" : undefined}>
          <span className="n">{done[s.key] && s.key !== now ? <CircleCheck size={16} /> : i + 1}</span>
          <span className="t">{s.label}</span>
        </Link>
      ))}
      <span className="setup-step tail"><span className="n">5</span><span className="t">Onboarding call</span></span>
    </nav>
  );
}
