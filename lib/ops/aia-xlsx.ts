import "server-only";
import { writeXlsx, type XCell } from "@/lib/xlsx-write";
import { docAddress, type InvoiceDoc } from "@/lib/ops/invoice-doc";

// A pay application as an Excel workbook: the summary (lines 1 to 9) and the continuation sheet (columns A to I),
// with the formulas in place so the GC or owner can check the math, and the numbers filled in already.

const day = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "");

export function payAppXlsx(d: InvoiceDoc): Uint8Array {
  const i = d.invoice;
  const a = i.aia;
  const b = d.billing;
  const ret = (i.retainage_pct ?? 0) / 100;

  // ---- continuation sheet
  const first = 6;
  const cont: XCell[][] = [
    [{ v: "Continuation Sheet", s: "title" }],
    [{ v: `${d.company.name} · Application #${i.app_no ?? 1} · Invoice #${i.number}`, s: "bold" }],
    [`Period to ${day(i.period_to ?? i.issue_date)}`, null, null, null, null, null, null, null, null, `Retainage ${i.retainage_pct ?? 0}%`],
    [b?.project_name || d.job?.title || d.customer?.name || "", null, null, null, null, null, null, null, null, { v: ret, s: "pct" }],
    ["A", "B", "C", "D", "E", "F", "G", "", "H", "I"].map((v) => ({ v, s: "head" as const })),
  ];
  cont.push(
    ["Item", "Description of work", "Scheduled value", "From previous application (D + E)", "This period", "Materials presently stored (not in D or E)", "Total completed and stored to date (D + E + F)", "% (G ÷ C)", "Balance to finish (C − G)", "Retainage"].map((v) => ({ v, s: "head" as const })),
  );
  d.lines.forEach((l, k) => {
    const r = first + 1 + k;
    const c = l.scheduled ?? 0;
    const dd = l.prev_done ?? 0;
    const e = l.this_period ?? 0;
    const f = l.stored ?? 0;
    cont.push([
      { v: k + 1, s: "wrap" },
      { v: l.detail ? `${l.name} (${l.detail})` : l.name, s: "wrap" },
      { v: c, s: "money" },
      { v: dd, s: "money" },
      { v: e, s: "money" },
      { v: f, s: "money" },
      { f: `D${r}+E${r}+F${r}`, v: dd + e + f, s: "money" },
      { f: `IF(C${r}=0,0,G${r}/C${r})`, v: c ? (dd + e + f) / c : 0, s: "pct" },
      { f: `C${r}-G${r}`, v: c - (dd + e + f), s: "money" },
      { f: `ROUND(G${r}*$J$4,2)`, v: Math.round((dd + e + f) * ret * 100) / 100, s: "money" },
    ]);
  });
  const last = first + d.lines.length;
  const tr = last + 1;
  const sum = (col: string) => ({ f: `SUM(${col}${first + 1}:${col}${last})`, s: "moneyBold" as const });
  const tc = d.lines.reduce((t, l) => t + (l.scheduled ?? 0), 0);
  const tg = d.lines.reduce((t, l) => t + (l.prev_done ?? 0) + (l.this_period ?? 0) + (l.stored ?? 0), 0);
  cont.push([
    null,
    { v: "Totals", s: "head" },
    { ...sum("C"), v: tc },
    { ...sum("D"), v: d.lines.reduce((t, l) => t + (l.prev_done ?? 0), 0) },
    { ...sum("E"), v: d.lines.reduce((t, l) => t + (l.this_period ?? 0), 0) },
    { ...sum("F"), v: d.lines.reduce((t, l) => t + (l.stored ?? 0), 0) },
    { ...sum("G"), v: tg },
    { f: `IF(C${tr}=0,0,G${tr}/C${tr})`, v: tc ? tg / tc : 0, s: "pct" },
    { ...sum("I"), v: tc - tg },
    { ...sum("J"), v: a?.ret_total ?? 0 },
  ]);

  // ---- summary (lines 1 to 9), tied to the continuation sheet
  const C = "'Continuation Sheet'!";
  const sumRows: XCell[][] = [
    [{ v: "Application and Certificate for Payment", s: "title" }],
    [{ v: d.company.name, s: "bold" }, null, `Application no. ${i.app_no ?? 1}`],
    [d.company.address ?? "", null, `Invoice #${i.number}`],
    [[d.company.phone, d.company.email].filter(Boolean).join(" · "), null, `Period to ${day(i.period_to ?? i.issue_date)}`],
    [null, null, `Application date ${day(i.issue_date)}`],
    [{ v: "To (owner)", s: "bold" }, b?.owner_name || d.customer?.name || ""],
    [null, b?.owner_address ?? ""],
    [{ v: "Project", s: "bold" }, b?.project_name || d.job?.title || ""],
    [null, docAddress(d.property)],
    [{ v: "Architect", s: "bold" }, b?.architect ?? ""],
    [{ v: "Contract for", s: "bold" }, b?.contract_for ?? ""],
    [{ v: "Contract date", s: "bold" }, day(b?.contract_date)],
    [{ v: "Project no.", s: "bold" }, b?.project_no ?? ""],
    [],
    [{ v: "Line", s: "head" }, { v: "Contractor's application for payment", s: "head" }, { v: "Amount", s: "head" }],
  ];
  const L = sumRows.length; // the row before line 1
  const at = (k: number) => L + 1 + k; // row of the k-th line below
  const prev = a?.prev_certs ?? 0;
  sumRows.push(
    ["1", "Original contract sum", { f: `${C}C${tr}-C${at(1)}`, v: a?.contract ?? 0, s: "money" }],
    ["2", "Net change by change orders", { v: a?.changes ?? 0, s: "money" }],
    ["3", "Contract sum to date (line 1 + 2)", { f: `C${at(0)}+C${at(1)}`, v: a?.contract_to_date ?? 0, s: "money" }],
    ["4", "Total completed and stored to date (column G)", { f: `${C}G${tr}`, v: a?.completed_to_date ?? 0, s: "money" }],
    ["5a", `Retainage: ${i.retainage_pct ?? 0}% of completed work (D + E)`, { f: `ROUND((${C}D${tr}+${C}E${tr})*${C}J4,2)`, v: a?.ret_work ?? 0, s: "money" }],
    ["5b", `Retainage: ${i.retainage_pct ?? 0}% of stored material (F)`, { f: `ROUND(${C}F${tr}*${C}J4,2)`, v: a?.ret_stored ?? 0, s: "money" }],
    ["5", "Total retainage (line 5a + 5b)", { f: `C${at(4)}+C${at(5)}`, v: a?.ret_total ?? 0, s: "money" }],
    ["6", "Total earned less retainage (line 4 − line 5)", { f: `C${at(3)}-C${at(6)}`, v: a?.earned_less_ret ?? 0, s: "money" }],
    ["7", "Less previous certificates for payment", { v: prev, s: "money" }],
    [{ v: "8", s: "bold" }, { v: "Current payment due", s: "bold" }, { f: `C${at(7)}-C${at(8)}`, v: a?.due ?? 0, s: "moneyBold" }],
    ["9", "Balance to finish, including retainage (line 3 − line 6)", { f: `C${at(2)}-C${at(7)}`, v: a?.balance_to_finish ?? 0, s: "money" }],
    [],
    [{ v: "Contractor's certification", s: "bold" }],
    [{ v: "To the best of our knowledge, the work covered by this application has been completed as described in the contract documents, the amounts shown are correct, and all amounts from earlier certificates for payment have been paid by us to those we owe for work and materials on this project.", s: "small" }],
    [],
    [`${d.company.name}, by: ______________________________`, null, "Date: ____________"],
    [],
    [{ v: "Certificate for payment", s: "bold" }],
    ["Amount certified: $______________", null, "Date: ____________"],
    ["Architect / owner's representative, by: ______________________________"],
  );
  const certRow = L + 14; // the certification text: 11 lines, a blank row, its heading, then it

  return writeXlsx(
    [
      { name: "Application", rows: sumRows, widths: [12, 60, 22], merges: [`A${certRow}:C${certRow}`] },
      { name: "Continuation Sheet", rows: cont, widths: [6, 44, 15, 17, 15, 17, 18, 9, 15, 14], landscape: true },
    ],
    { title: `Pay application ${i.app_no ?? 1}`, author: d.company.name },
  );
}
