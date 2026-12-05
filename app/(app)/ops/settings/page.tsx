import Link from "next/link";
import { Building2, ChevronRight, ClipboardCheck, Globe, LifeBuoy, MapPinned, Package, Receipt, SlidersHorizontal, SquareKanban, Target, Truck, Users, Wrench } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { TopBar } from "@/components/ui";

export const metadata = { title: "OPS settings" };
export const dynamic = "force-dynamic";

const SECTIONS = [
  { href: "company", icon: Building2, title: "Company and logo", sub: "Name, logo, phone, address and brand color on everything customers see" },
  { href: "team", icon: Users, title: "Team", sub: "Invite people and set what each role can do" },
  { href: "/ops/cost-hub", icon: Package, title: "Cost HUB", sub: "Labor and material costs: foam depths, batts, blown-in, net & blow, air seal, services and item packages" },
  { href: "pricing", icon: SlidersHorizontal, title: "Quote settings", sub: "Target and lowest margin, labor burden, tax, deposit, minimum job, how crews measure foam" },
  { href: "invoices", icon: Receipt, title: "Invoices & QuickBooks", sub: "Payment terms, how customers pay you, and connecting your QuickBooks Online" },
  { href: "pipeline", icon: SquareKanban, title: "Pipeline and lists", sub: "Lead stages, lead sources, lost reasons, work areas, services" },
  { href: "locations", icon: MapPinned, title: "Locations", sub: "Shops or branches, each with its own crews and stock" },
  { href: "/ops/schedule/rigs", icon: Truck, title: "Rigs and crews", sub: "Each rig, what it sprays in a day, and its regular crew" },
  { href: "/ops/equipment", icon: Wrench, title: "Equipment and maintenance", sub: "Rigs, proportioners, generators, compressors, vacs, lifts and forklifts, and what's due" },
  { href: "/ops/goals", icon: Target, title: "Goals", sub: "Sales and production goals by month or year, and whether you're on pace" },
  { href: "work-orders", icon: ClipboardCheck, title: "Work orders", sub: "Send finished spray logs to AMBIT tech support, and how crews enter foam" },
  { href: "lead-form", icon: Globe, title: "Website lead form", sub: "A link or a block for your website; requests go straight to Leads" },
  { href: "support", icon: LifeBuoy, title: "Let AMBIT help", sub: "Let AMBIT open your workspace to help, and see every visit", owner: true },
] as const;

export default async function OpsSettingsPage() {
  const { ws } = await requireOps(opsCan.manage);
  return (
    <main className="shell">
      <TopBar title="Settings" back="/ops" />
      <div className="list">
        {SECTIONS.filter((x) => !("owner" in x) || ws.role === "owner").map((x) => (
          <Link key={x.href} href={x.href.startsWith("/") ? x.href : `/ops/settings/${x.href}`} className="item">
            <div className="ic"><x.icon size={18} /></div>
            <div className="grow">
              <div className="t">{x.title}</div>
              <div className="s">{x.sub}</div>
            </div>
            <ChevronRight size={18} className="chev" />
          </Link>
        ))}
      </div>
    </main>
  );
}
