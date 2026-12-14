"use client";

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { clock, halfOf, parseClock, stepClock, type Half } from "@/lib/clock-format";

const TOUCH = "(pointer: coarse)";
function subscribe(cb: () => void) {
  const q = window.matchMedia(TOUCH);
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
}
/** Phones and tablets keep their own time picker. */
const useTouch = () => useSyncExternalStore(subscribe, () => window.matchMedia(TOUCH).matches, () => false);

type Props = Omit<React.ComponentProps<"input">, "type" | "value" | "onChange"> & {
  /** "HH:mm", or "" when empty or unreadable. */
  value: string;
  onChange: (hhmm: string) => void;
};

/**
 * A time on the 12-hour clock. A browser's own time field follows the computer's
 * setting, so on a 24-hour computer it would disagree with the rest of the app.
 * Type "5p", "530pm" or "17:30"; the up and down arrows move by a quarter hour.
 */
export function TimeInput({ value, onChange, ...props }: Props) {
  const t = useTranslations("common");
  const touch = useTouch();
  // What's being typed, kept as typed until the field is left. `half` is the AM/PM it started in.
  const [edit, setEdit] = useState<{ text: string; half: Half | null } | null>(null);
  const [left, setLeft] = useState(false);
  if (touch) return <Input {...props} type="time" value={value} onChange={(e) => onChange(e.target.value)} />;

  const read = (e: { text: string; half: Half | null }) => parseClock(e.text, e.half) ?? "";
  // A value set from outside (a suggestion, a template) wins over old typing.
  const typing = edit && read(edit) === value ? edit : null;
  const unreadable = left && !!typing?.text.trim() && !value;
  return (
    <Input
      placeholder={t("timeExample")}
      {...props}
      type="text"
      autoComplete="off"
      value={typing?.text ?? (value ? clock(value) : "")}
      aria-invalid={props["aria-invalid"] ?? (unreadable || undefined)}
      onFocus={(e) => {
        setLeft(false);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const next = { text: e.target.value, half: typing ? typing.half : halfOf(value) };
        setEdit(next);
        onChange(read(next));
      }}
      onBlur={() => {
        setLeft(true);
        // Unreadable text stays, to be corrected.
        if (value || !typing?.text.trim()) setEdit(null);
      }}
      onKeyDown={(e) => {
        if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || !value) return;
        e.preventDefault();
        setEdit(null);
        onChange(stepClock(value, e.key === "ArrowUp" ? 1 : -1));
      }}
    />
  );
}

/** A date and a 12-hour time, as "YYYY-MM-DDTHH:mm"; "" until both are filled in. */
export function DateTimeInput({ id, label, value, onChange, invalid }: { id: string; label: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const t = useTranslations("common");
  const touch = useTouch();
  const [typed, setTyped] = useState({ date: "", time: "" });
  if (touch) return <Input id={id} type="datetime-local" value={value} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)} />;

  const join = (p: { date: string; time: string }) => (p.date && p.time ? `${p.date}T${p.time}` : "");
  const [date = "", time = ""] = value.split("T");
  const shown = join(typed) === value ? typed : { date, time };
  const set = (patch: Partial<typeof typed>) => {
    const next = { ...shown, ...patch };
    setTyped(next);
    onChange(join(next));
  };
  return (
    <div className="flex gap-1">
      <Input id={id} type="date" className="min-w-32" aria-label={t("dateOf", { label })} aria-invalid={invalid || undefined} value={shown.date} onChange={(e) => set({ date: e.target.value })} />
      <TimeInput className="min-w-24" aria-label={t("timeOf", { label })} aria-invalid={invalid || undefined} value={shown.time} onChange={(x) => set({ time: x })} />
    </div>
  );
}
