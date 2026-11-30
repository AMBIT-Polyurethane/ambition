// The texts a contractor's customer gets about a trip (booked, and the reminder the day before).
// The contractor's name leads, the customer replies YES to confirm (api/twilio/inbound), and the STOP line is
// added when it's sent (lib/sms). Shared by the booking screen's preview and the server that sends it.

import { addDays, dayParts, timeText } from "@/lib/ops/schedule";

const day = (d: string) => { const p = dayParts(d); return `${p.dow} ${p.mon} ${p.num}`; };

/** "Wed Dec 2", "Wed Dec 2 and Thu Dec 3", "Mon Dec 7 to Wed Dec 9" */
export function tripDates(start: string, days: number): string {
  if (days <= 1) return day(start);
  if (days === 2) return `${day(start)} and ${day(addDays(start, 1))}`;
  return `${day(start)} to ${day(addDays(start, days - 1))}`;
}

/** "between 7:30 and 8:00 AM" / "at 7:30 AM" / "" */
export function arrivalText(time: string | null | undefined, minutes: number): string {
  if (!time) return "";
  const t = time.slice(0, 5);
  if (!minutes) return `at ${timeText(t)}`;
  const [h, m] = t.split(":").map(Number);
  const end = h * 60 + m + minutes;
  const e = `${String(Math.floor(end / 60) % 24).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
  const a = timeText(t)!;
  const b = timeText(e)!;
  return a.slice(-2) === b.slice(-2) ? `between ${a.slice(0, -3)} and ${b}` : `between ${a} and ${b}`;
}

export function firstName(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (!n || /\b(llc|inc|homes|builders|construction|company|co\.|corp)\b/i.test(n)) return "";
  return n.split(/\s+/)[0];
}

export function bookedText(o: { company: string; customer: string | null; what: string | null; start: string; days: number; time: string | null; minutes: number; phone: string | null }): string {
  const hi = firstName(o.customer);
  const when = arrivalText(o.time, o.minutes);
  return (
    `${o.company}: ${hi ? `Hi ${hi}, your` : "Your"} ${o.what?.trim() || "insulation work"} is booked for ${tripDates(o.start, o.days)}.` +
    `${when ? ` Our crew arrives ${when}.` : ""}` +
    ` Reply YES to confirm${o.phone ? `, or call ${o.phone} to change it` : ""}.`
  );
}

export function reminderText(o: { company: string; customer: string | null; start: string; days: number; time: string | null; minutes: number; phone: string | null; confirmed: boolean }): string {
  const hi = firstName(o.customer);
  const when = arrivalText(o.time, o.minutes);
  return (
    `${o.company}: ${hi ? `Hi ${hi}, a` : "A"} reminder that we're coming tomorrow${o.days > 1 ? ` (${tripDates(o.start, o.days)})` : ""}.` +
    `${when ? ` Our crew arrives ${when}.` : ""}` +
    `${o.confirmed ? "" : " Reply YES to confirm."}${o.phone ? ` Questions: ${o.phone}.` : ""}`
  );
}
