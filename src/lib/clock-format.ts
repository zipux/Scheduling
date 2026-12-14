/**
 * The 12-hour clock. People see "5 PM" or "5:02 PM"; "HH:mm" is only how times are
 * stored and passed around. Pure, so client components can use it.
 */

/** date-fns pattern for a recorded time, always with minutes: "5:02 PM". */
export const CLOCK = "h:mm a";

export type Half = "AM" | "PM";

function parts(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return { hour: h % 12 || 12, minute: m, half: (h % 24 < 12 ? "AM" : "PM") as Half };
}

/** "17:00" → "5:00 PM". "24:00" is midnight. */
export function clock(hhmm: string): string {
  const { hour, minute, half } = parts(hhmm);
  return `${hour}:${String(minute).padStart(2, "0")} ${half}`;
}

/** A planned time, without ":00": "17:00" → "5 PM", "17:30" → "5:30 PM". */
export function shortClock(hhmm: string): string {
  const { hour, minute, half } = parts(hhmm);
  return minute ? clock(hhmm) : `${hour} ${half}`;
}

/** "5 PM–11 PM" */
export const clockRange = (start: string, end: string) => `${shortClock(start)}–${shortClock(end)}`;

export const halfOf = (hhmm: string): Half | null => (hhmm ? parts(hhmm).half : null);

/**
 * Reads a typed time: "5", "5p", "530pm", "5:30 PM", "17:30". Returns "HH:mm", or null
 * when it isn't a time. Without AM or PM, 1–12 stays in the half the field was in
 * (`half`), as the AM/PM part of a browser's time field does; an empty field assumes
 * 6–11 is morning and 12–5 afternoon. A leading zero means the 24-hour clock ("09:00").
 */
export function parseClock(text: string, half: Half | null = null): string | null {
  const m = /^(\d{1,2})(?:[:.]?(\d{2}))?\s*(?:([ap])\.?\s*(?:m\.?)?)?$/i.exec(text.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (minute > 59) return null;
  const said = m[3] ? (m[3].toLowerCase() === "a" ? "AM" : "PM") : null;
  if (said && (h < 1 || h > 12)) return null;
  if (h > 23) return null;
  if (said || (h >= 1 && h <= 12 && !m[1].startsWith("0"))) {
    const use = said ?? half ?? (h >= 6 && h <= 11 ? "AM" : "PM");
    h = (h % 12) + (use === "PM" ? 12 : 0);
  }
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** The previous or next quarter hour, wrapping at midnight. */
export function stepClock(hhmm: string, direction: 1 | -1): string {
  const [h, m] = hhmm.split(":").map(Number);
  const now = h * 60 + m;
  const next = direction === 1 ? Math.floor(now / 15) * 15 + 15 : Math.ceil(now / 15) * 15 - 15;
  const wrapped = (next + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}
