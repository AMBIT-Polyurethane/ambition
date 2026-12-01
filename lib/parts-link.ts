// The customer's gun parts link (0126): a sales rep saves an order and sends the customer a link; the customer picks
// their gun and taps the parts they need (no prices); the parts land on the rep's saved order to finish.
// Shared by the customer's page (/pick/[token]), the rep's saved-order page and the emails and texts.

export type PickLang = "en" | "es";

/** The three guns, in the order the customer sees them (diagram slugs from lib/diagrams). */
export const PICK_GUNS: { slug: string; name: string }[] = [
  { slug: "st1", name: "Carlisle ST1" },
  { slug: "fusion-fx", name: "Graco Fusion FX" },
  { slug: "fusion-pc", name: "Graco Fusion PC" },
];

export const pickPath = (token: string) => `/pick/${token}`;

/** The customer's view of the link (parts_link_view). */
export type PickView = {
  state: "open" | "closed";
  lang: PickLang;
  company: string | null;
  rep: string;
  rep_phone: string | null;
  rep_email: string | null;
  picked_at: string | null;
  picked_n: number;
};

const DEFAULT_REP = "your AMBIT rep";

export const PICK_WORDS = {
  en: {
    title: "Pick your gun parts",
    forCo: (c: string) => `For ${c}`,
    rep: (r: string) => (r === DEFAULT_REP ? "Your AMBIT rep" : r),
    intro: (r: string) => `Tap your gun, then tap each part you need. When your list is ready, tap Add to my order and ${r === DEFAULT_REP ? "your AMBIT rep" : r} will finish your order.`,
    noPrices: "No prices here: your rep confirms prices when they finish your order.",
    already: (n: number, when: string) => `You already added ${n} ${n === 1 ? "part" : "parts"} on ${when}. Anything you add now goes on the same order.`,
    whichGun: "Which gun?",
    tapGun: "Tap to pick parts",
    otherGun: "Pick a different gun",
    yourList: "Your list",
    empty: "Nothing on your list yet. Tap a part on the drawing, then Add.",
    parts: (n: number) => `${n} ${n === 1 ? "part" : "parts"}`,
    seeList: "See my list",
    note: "Anything else your rep should know? (optional)",
    notePh: "Example: I need them by Friday",
    send: "Add to my order",
    sending: "Adding…",
    remove: "Remove",
    less: "One less",
    more: "One more",
    notInCatalog: "Your rep will confirm this part",
    doneTitle: "Done! Your parts are on your order.",
    doneBody: (r: string) => `${r === DEFAULT_REP ? "Your AMBIT rep" : r} will check your list, finish your order and confirm prices with you.`,
    doneMore: "Need something else? Pick more parts and add them too.",
    pickMore: "Pick more parts",
    closed: "This order is already closed.",
    closedBody: (r: string) => `Ask ${r === DEFAULT_REP ? "your AMBIT rep" : r} for a new link, or call AMBIT at (817) 677-1200.`,
    invalid: "This link isn't valid.",
    invalidBody: "Ask your AMBIT rep for a new one, or call AMBIT at (817) 677-1200.",
    questions: "Questions?",
    failed: "That didn't go through. Please try again, or call AMBIT at (817) 677-1200.",
  },
  es: {
    title: "Elija las piezas de su pistola",
    forCo: (c: string) => `Para ${c}`,
    rep: (r: string) => (r === DEFAULT_REP ? "Su representante de AMBIT" : r),
    intro: (r: string) => `Toque su pistola y luego cada pieza que necesite. Cuando su lista esté lista, toque Agregar a mi pedido y ${r === DEFAULT_REP ? "su representante de AMBIT" : r} terminará su pedido.`,
    noPrices: "Aquí no hay precios: su representante le confirma los precios al terminar su pedido.",
    already: (n: number, when: string) => `Ya agregó ${n} ${n === 1 ? "pieza" : "piezas"} el ${when}. Lo que agregue ahora va al mismo pedido.`,
    whichGun: "¿Qué pistola?",
    tapGun: "Toque para elegir piezas",
    otherGun: "Elegir otra pistola",
    yourList: "Su lista",
    empty: "Su lista está vacía. Toque una pieza en el dibujo y luego Agregar.",
    parts: (n: number) => `${n} ${n === 1 ? "pieza" : "piezas"}`,
    seeList: "Ver mi lista",
    note: "¿Algo más que deba saber su representante? (opcional)",
    notePh: "Ejemplo: las necesito para el viernes",
    send: "Agregar a mi pedido",
    sending: "Agregando…",
    remove: "Quitar",
    less: "Una menos",
    more: "Una más",
    notInCatalog: "Su representante confirmará esta pieza",
    doneTitle: "¡Listo! Sus piezas están en su pedido.",
    doneBody: (r: string) => `${r === DEFAULT_REP ? "Su representante de AMBIT" : r} revisará su lista, terminará su pedido y le confirmará los precios.`,
    doneMore: "¿Necesita algo más? Elija más piezas y agréguelas también.",
    pickMore: "Elegir más piezas",
    closed: "Este pedido ya está cerrado.",
    closedBody: (r: string) => `Pida a ${r === DEFAULT_REP ? "su representante de AMBIT" : r} un enlace nuevo, o llame a AMBIT al (817) 677-1200.`,
    invalid: "Este enlace no es válido.",
    invalidBody: "Pida a su representante de AMBIT uno nuevo, o llame a AMBIT al (817) 677-1200.",
    questions: "¿Preguntas?",
    failed: "No se pudo enviar. Inténtelo de nuevo o llame a AMBIT al (817) 677-1200.",
  },
};

/** The text a rep sends with the link. */
export function pickText(lang: PickLang, rep: string, url: string): string {
  return lang === "es"
    ? `AMBIT: ${rep} le envió un enlace para elegir las piezas de su pistola de espuma. Toque su pistola y las piezas que necesita: ${url}`
    : `AMBIT: ${rep} sent you a link to pick your spray foam gun parts. Tap your gun and the parts you need: ${url}`;
}
