import type { Profile } from "@/lib/types";

// Executive reports (Dec 16 2026): the big-picture reports for AMBIT's leadership, in their own section (/exec).
// Every admin can open them. Add the next one here and give it a page under app/(app)/exec/.

export type ExecReport = { key: string; title: string; blurb: string; icon: string; href: string };

export const EXEC_REPORTS: ExecReport[] = [
  {
    key: "sales-location",
    title: "Sales by Warehouse Location",
    blurb: "Each warehouse's sales, share and growth, month by month, with its top customers and products.",
    icon: "pin",
    href: "/exec/sales-location",
  },
];

export const canExec = (p: Pick<Profile, "role">) => p.role === "admin";
