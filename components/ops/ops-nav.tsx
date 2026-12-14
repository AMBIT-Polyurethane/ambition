"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import { CalendarRange, ClipboardCheck, Contact, DraftingCompass, FileSignature, Gauge, House, MessagesSquare, Receipt, Settings, SquareKanban } from "lucide-react";
import { AiNavButton } from "@/components/ops/ai/ai-button";

// AMBIT-OPS: the work in the order it happens, left to right. Steps still being built show when
// they arrive; nothing to click until then.

const STEPS = [
  { href: "/ops", label: "Home", icon: House, exact: true, also: ["/ops/goals"] },
  { href: "/ops/pipeline", label: "Leads", icon: SquareKanban, also: ["/ops/leads"] },
  { href: "/ops/customers", label: "Customers", icon: Contact },
  { href: "/ops/quotes", label: "Quotes", icon: FileSignature, also: ["/takeoff"] },
  { href: "/ops/schedule", label: "Schedule", icon: CalendarRange, also: ["/ops/jobs", "/ops/stock", "/ops/equipment"] },
  { href: "/ops/work-orders", label: "Work orders", icon: ClipboardCheck, also: ["/ops/field"] },
  { href: "/ops/invoices", label: "Invoices", icon: Receipt, money: true },
  { href: "/ops/costing", label: "Job costing", icon: Gauge, money: true },
] as const;

/** ai: the pulsing AMBIT Intelligence atom, between Schedule and Work orders. */
/** costing: the owner, office and accounting see Job costing. */
/** board: the private beta community board (beta owners and office, and AMBIT). */
/** proServ: Pro Serv (energy and HVAC design ordered from AMBIT), for the office, sales and dispatch. */
export function OpsNav({ crm, manage, costing = false, board = false, ai = true, proServ = false }: { crm: boolean; manage: boolean; costing?: boolean; board?: boolean; ai?: boolean; proServ?: boolean }) {
  const path = usePathname() || "/ops";
  const on = (href: string, exact?: boolean, also?: readonly string[]) =>
    exact ? path === href || !!also?.some((a) => path.startsWith(a)) : path === href || path.startsWith(href + "/") || !!also?.some((a) => path.startsWith(a));
  const steps = STEPS.filter((s) => (crm || s.href === "/ops") && (!("money" in s) || costing));
  return (
    <nav className="ops-nav" aria-label="AMBIT-OPS">
      <div className="ops-nav-in">
        {steps.map((s) => {
          const I = s.icon;
          const active = on(s.href, "exact" in s ? s.exact : false, "also" in s ? s.also : undefined);
          return (
            <Fragment key={s.href}>
              {ai && s.href === "/ops/work-orders" ? <AiNavButton /> : null}
              <Link href={s.href} className={`ops-step${active ? " on" : ""}`} aria-current={active ? "page" : undefined}>
                <I size={16} /> {s.label}
              </Link>
            </Fragment>
          );
        })}
        {ai && !steps.some((s) => s.href === "/ops/work-orders") ? <AiNavButton /> : null}
        {proServ ? (
          <Link href="/ops/pro-serv" className={`ops-step${path.startsWith("/ops/pro-serv") ? " on" : ""}`} aria-current={path.startsWith("/ops/pro-serv") ? "page" : undefined}>
            <DraftingCompass size={16} /> Pro Serv
          </Link>
        ) : null}
        {board ? (
          <Link href="/ops/board" className={`ops-step end${path.startsWith("/ops/board") ? " on" : ""}`}>
            <MessagesSquare size={16} /> Community
          </Link>
        ) : null}
        {manage ? (
          <Link href="/ops/settings" className={`ops-step${board ? "" : " end"}${path.startsWith("/ops/settings") ? " on" : ""}`}>
            <Settings size={16} /> Settings
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
