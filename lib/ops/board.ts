// The private beta community board (0134): beta owners and office people, and the AMBIT team.

export const BOARD_KINDS = [
  { key: "idea", label: "Idea", hint: "Something AMBIT-OPS should do" },
  { key: "win", label: "Win", hint: "A job, a month, a crew that went right" },
  { key: "kpi", label: "KPI", hint: "A number worth sharing" },
  { key: "question", label: "Question", hint: "Ask the other beta contractors or AMBIT" },
  { key: "bug", label: "Something's off", hint: "A screen that didn't work right (a screenshot helps)" },
  { key: "general", label: "General", hint: "Anything else" },
] as const;
export type BoardKind = (typeof BOARD_KINDS)[number]["key"];
export const boardKind = (k: string | null | undefined) => BOARD_KINDS.find((x) => x.key === k) ?? BOARD_KINDS[5];

export const BOARD_IMAGES = 4;

export type BoardKpi = { label: string; value: string; note?: string | null };

export type BoardComment = { id: string; author_id: string | null; author_name: string; author_org: string | null; body: string; created_at: string; staff: boolean };
export type BoardPost = {
  id: string;
  company_id: string | null;
  author_id: string | null;
  author_name: string;
  author_org: string | null;
  kind: string;
  body: string;
  images: string[];
  urls: string[];
  kpi: BoardKpi | null;
  pinned: boolean;
  created_at: string;
  edited_at: string | null;
  likes: number;
  liked: boolean;
  comments: BoardComment[];
};

export const cleanKpi = (v: unknown): BoardKpi | null => {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const label = String(o.label ?? "").trim().slice(0, 80);
  const value = String(o.value ?? "").trim().slice(0, 40);
  const note = String(o.note ?? "").trim().slice(0, 160);
  return label && value ? { label, value, note: note || null } : null;
};
