import * as CFB from "cfb";

// Reads an old-style Excel file (.xls, "Excel 97-2003", the BIFF8 format): what QuickBooks Desktop and many other
// programs still export. Gives back every worksheet as rows of text, the way a .csv would read. Values only: no
// formatting, formulas give their last result, dates come back as Excel day numbers (2026-12-07 = 46363).

export type XlsSheet = { name: string; rows: string[][] };

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const f64 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true);

/** An RK number: a compact double or integer, maybe divided by 100. */
function rk(v: number): number {
  const div = v & 1;
  let n: number;
  if (v & 2) n = v >> 2;
  else {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setUint32(4, v & 0xfffffffc, true);
    n = buf.getFloat64(0, true);
  }
  return div ? n / 100 : n;
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1e10) / 1e10));

/** Is this an old-style .xls (an OLE compound file)? */
export function isXls(data: ArrayBuffer | Uint8Array): boolean {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  return b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 && b[4] === 0xa1 && b[5] === 0xb1 && b[6] === 0x1a && b[7] === 0xe1;
}

export function readXls(data: ArrayBuffer | Uint8Array): XlsSheet[] {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const cfb = CFB.read(bytes, { type: "array" });
  const entry = CFB.find(cfb, "Workbook") ?? CFB.find(cfb, "Book");
  if (!entry?.content) throw new Error("This .xls has no workbook in it.");
  const wb = entry.content instanceof Uint8Array ? entry.content : Uint8Array.from(entry.content as number[]);

  // Records: [type u16][length u16][data].
  type Rec = { type: number; at: number; len: number };
  const recs: Rec[] = [];
  for (let o = 0; o + 4 <= wb.length; ) {
    const type = u16(wb, o);
    const len = u16(wb, o + 2);
    recs.push({ type, at: o + 4, len });
    o += 4 + len;
  }

  // ---- the shared strings (SST, carried on in CONTINUE records)
  const sst: string[] = [];
  const sstAt = recs.findIndex((r) => r.type === 0x00fc);
  if (sstAt >= 0) {
    // The SST and its CONTINUEs as one list of pieces; a string's characters can carry over into the next piece,
    // which then starts with a fresh flag byte saying 8-bit or 16-bit.
    const parts: Uint8Array[] = [wb.subarray(recs[sstAt].at, recs[sstAt].at + recs[sstAt].len)];
    for (let i = sstAt + 1; i < recs.length && recs[i].type === 0x003c; i++) parts.push(wb.subarray(recs[i].at, recs[i].at + recs[i].len));
    let pi = 0;
    let p = parts[0];
    let o = 8; // total count, unique count
    const unique = u32(p, 4);
    const need = (n: number) => {
      // Move to the next piece when this one is used up (between whole fields).
      while (o + n > p.length && pi < parts.length - 1 && o >= p.length) {
        pi++;
        p = parts[pi];
        o = 0;
      }
    };
    const skip = (n: number) => {
      // Rich-text runs and extra data can also run over into the next piece.
      while (n > 0) {
        const here = Math.min(n, p.length - o);
        o += here;
        n -= here;
        if (n > 0) {
          if (pi >= parts.length - 1) return;
          pi++;
          p = parts[pi];
          o = 0;
        }
      }
    };
    for (let s = 0; s < unique && pi < parts.length; s++) {
      need(3);
      if (o + 3 > p.length) break;
      const cch = u16(p, o);
      let flags = p[o + 2];
      o += 3;
      let runs = 0;
      let ext = 0;
      if (flags & 0x08) {
        need(2);
        runs = u16(p, o);
        o += 2;
      }
      if (flags & 0x04) {
        need(4);
        ext = u32(p, o);
        o += 4;
      }
      let out = "";
      let left = cch;
      while (left > 0) {
        const wide = (flags & 0x01) === 1;
        const fit = Math.min(left, Math.floor((p.length - o) / (wide ? 2 : 1)));
        for (let k = 0; k < fit; k++) out += String.fromCharCode(wide ? u16(p, o + k * 2) : p[o + k]);
        o += fit * (wide ? 2 : 1);
        left -= fit;
        if (left > 0) {
          if (pi >= parts.length - 1) break;
          pi++;
          p = parts[pi];
          flags = p[0];
          o = 1;
        }
      }
      sst.push(out);
      skip(runs * 4 + ext);
    }
  }

  /** A string stored in the cell itself (LABEL, or a formula's STRING result). */
  const inline = (at: number) => {
    const cch = u16(wb, at);
    const wide = wb[at + 2] & 0x01;
    let s = "";
    for (let k = 0; k < cch; k++) s += String.fromCharCode(wide ? u16(wb, at + 3 + k * 2) : wb[at + 3 + k]);
    return s;
  };

  // ---- the worksheets
  const sheets: { name: string; pos: number }[] = [];
  for (const r of recs) {
    if (r.type !== 0x0085) continue;
    const pos = u32(wb, r.at);
    const kind = wb[r.at + 5]; // 0 = worksheet
    const cch = wb[r.at + 6];
    const wide = wb[r.at + 7] & 0x01;
    let name = "";
    for (let k = 0; k < cch; k++) name += String.fromCharCode(wide ? u16(wb, r.at + 8 + k * 2) : wb[r.at + 8 + k]);
    if (kind === 0) sheets.push({ name, pos });
  }

  return sheets.map(({ name, pos }) => {
    const grid: string[][] = [];
    const put = (row: number, col: number, v: string) => {
      if (row > 65535 || col > 255) return;
      (grid[row] ??= [])[col] = v;
    };
    let i = recs.findIndex((r) => r.at - 4 === pos);
    if (i < 0) return { name, rows: [] };
    let pendingFormula: { row: number; col: number } | null = null;
    for (i = i + 1; i < recs.length; i++) {
      const { type, at, len } = recs[i];
      if (type === 0x000a) break; // EOF: end of this sheet
      if (type === 0x00fd) put(u16(wb, at), u16(wb, at + 2), sst[u32(wb, at + 6)] ?? "");
      else if (type === 0x0203) put(u16(wb, at), u16(wb, at + 2), num(f64(wb, at + 6)));
      else if (type === 0x027e) put(u16(wb, at), u16(wb, at + 2), num(rk(u32(wb, at + 6))));
      else if (type === 0x00bd) {
        const row = u16(wb, at);
        const first = u16(wb, at + 2);
        const n = (len - 6) / 6;
        for (let k = 0; k < n; k++) put(row, first + k, num(rk(u32(wb, at + 4 + k * 6 + 2))));
      } else if (type === 0x0204) put(u16(wb, at), u16(wb, at + 2), inline(at + 6));
      else if (type === 0x0205) {
        const v = wb[at + 6];
        put(u16(wb, at), u16(wb, at + 2), wb[at + 7] ? "" : v ? "TRUE" : "FALSE");
      } else if (type === 0x0006) {
        const row = u16(wb, at);
        const col = u16(wb, at + 2);
        // A text result is marked 0xFFFF at the end of the result and comes in the next STRING record.
        if (u16(wb, at + 12) === 0xffff) {
          const kind = wb[at + 6];
          if (kind === 0) pendingFormula = { row, col };
          else if (kind === 1) put(row, col, wb[at + 8] ? "TRUE" : "FALSE");
        } else put(row, col, num(f64(wb, at + 6)));
      } else if (type === 0x0207 && pendingFormula) {
        put(pendingFormula.row, pendingFormula.col, inline(at));
        pendingFormula = null;
      }
    }
    const width = grid.reduce((m, r) => Math.max(m, r ? r.length : 0), 0);
    const rows = Array.from({ length: grid.length }, (_, r) => Array.from({ length: width }, (_, c) => (grid[r]?.[c] ?? "").trim()));
    return { name, rows };
  });
}
