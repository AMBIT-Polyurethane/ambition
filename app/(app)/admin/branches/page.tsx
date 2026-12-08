import { CircleAlert, CircleCheck } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { saveBranch, setBranchManager } from "@/app/(app)/admin/actions";
import type { Branch } from "@/lib/types";

export const metadata = { title: "Branches admin" };

type Staff = { id: string; full_name: string | null; email: string; role: string; job_role: string | null; branch_id: string | null; manages_branch?: string | null };

export default async function BranchesAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from("branches").select("*").order("sort");
  // 0151: who each location's warehouse manager is (on the Warehouse role there, or named here).
  const full = await supabase.from("profiles").select("id, full_name, email, role, job_role, branch_id, manages_branch").in("role", ["admin", "employee"]).eq("status", "active").order("full_name");
  const ready = !full.error;
  const staff = (ready
    ? full.data
    : (await supabase.from("profiles").select("id, full_name, email, role, job_role, branch_id").in("role", ["admin", "employee"]).eq("status", "active").order("full_name")).data ?? []) as Staff[];
  const nm = (p: Staff) => p.full_name || p.email;

  return (
    <main className="shell wide">
      <TopBar title="Branches" back="/admin" />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}
      <div className="col">
        {((data ?? []) as Branch[]).map((b) => {
          const onRole = staff.filter((p) => p.job_role === "warehouse" && p.branch_id === b.id);
          const named = staff.find((p) => p.manages_branch === b.id);
          return (
            <div key={b.id} className="card col" style={{ gap: 12 }}>
              <form action={saveBranch} className="col">
                <input type="hidden" name="id" value={b.id} />
                <div className="grid3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                  <label className="field"><span className="label">Name</span><input className="input sm" name="name" defaultValue={b.name} /></label>
                  <label className="field"><span className="label">State</span><input className="input sm" name="state" defaultValue={b.state} maxLength={2} /></label>
                  <label className="field"><span className="label">Phone</span><input className="input sm" name="phone" defaultValue={b.phone ?? ""} /></label>
                  <label className="field"><span className="label">Email</span><input className="input sm" name="email" defaultValue={b.email ?? ""} /></label>
                  <label className="field" style={{ gridColumn: "span 2" }}><span className="label">Address</span><input className="input sm" name="address" defaultValue={b.address ?? ""} /></label>
                  <label className="field"><span className="label">Sort</span><input className="input sm" name="sort" type="number" defaultValue={b.sort} /></label>
                </div>
                <div className="row">
                  <label className="check"><input type="checkbox" name="active" defaultChecked={b.active} /> Active</label>
                  <Submit className="btn sm">Save</Submit>
                </div>
              </form>
              <form action={setBranchManager} className="col" style={{ gap: 6, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <input type="hidden" name="id" value={b.id} />
                <span className="label">Warehouse manager</span>
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <select className="input sm" name="manager" defaultValue={named?.id ?? ""} disabled={!ready} style={{ flex: "1 1 220px" }}>
                    <option value="">{onRole.length ? `${onRole.map(nm).join(", ")} (Warehouse role)` : "Nobody yet"}</option>
                    {staff.filter((p) => !(p.job_role === "warehouse" && p.branch_id === b.id)).map((p) => (
                      <option key={p.id} value={p.id}>{nm(p)}{p.manages_branch && p.manages_branch !== b.id ? ` (manages ${p.manages_branch.toUpperCase()})` : ""}</option>
                    ))}
                  </select>
                  <Submit className="btn sm dark">Save</Submit>
                </div>
                <span className="tiny faint">
                  {ready
                    ? "Gets this location's Daily spot check and Daily walk-through on Home, and its hard count requests. People on the Warehouse role here get them anyway."
                    : "Run the 0151 database update to name a warehouse manager who isn't on the Warehouse role."}
                </span>
              </form>
            </div>
          );
        })}
      </div>
    </main>
  );
}
