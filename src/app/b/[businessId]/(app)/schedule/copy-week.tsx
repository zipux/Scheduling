"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Copy, Eraser } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { useAction } from "@/components/app/use-action";
import { addDaysKey, weekStartKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import { clearWeekAction, copyWeekAction, undoScheduleAction } from "./actions";
import type { BoardData } from "./types";

/** A toast with Undo, for changes that touch the whole week. */
function useUndoToast() {
  const t = useTranslations("schedule.bulk");
  const router = useRouter();
  return (message: string, undo: { restoreIds: string[]; removeIds: string[] }, businessId: string) => {
    toast.success(message, {
      duration: 15_000,
      action: {
        label: t("undo"),
        onClick: async () => {
          const res = await undoScheduleAction(businessId, undo);
          if (res.ok) {
            toast.success(t("undone"));
            router.refresh();
          } else toast.error(res.error);
        },
      },
    });
  };
}

const monthOf = (key: string) => key.slice(0, 7) + "-01";
function addMonths(first: string, n: number) {
  const d = new Date(`${first}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
/** Mondays of every week that shows a day of the month. */
function weeksOfMonth(first: string) {
  const out: string[] = [];
  const nextMonth = addMonths(first, 1);
  for (let w = weekStartKey(first); w < nextMonth; w = addDaysKey(w, 7)) out.push(w);
  return out;
}

export function CopyWeek({ data }: { data: BoardData }) {
  const t = useTranslations("schedule.bulk");
  const locale = useLocale();
  const router = useRouter();
  const undoToast = useUndoToast();
  const { pending, run } = useAction();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(addDaysKey(data.weekStart, -7));
  const [mode, setMode] = useState<"fill" | "replace">("fill");
  const [month, setMonth] = useState(monthOf(addDaysKey(data.weekStart, -7)));
  const [counted, setCounted] = useState<{ key: string; created: number; cleared: number } | null>(null);
  const locationIds = data.locations.map((l) => l.id);
  const fmt = (key: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`));

  // How many shifts the copy would add (and remove), before committing.
  const countKey = `${data.weekStart}|${from}|${mode}|${data.shifts.length}`;
  const count = counted?.key === countKey ? counted : null;
  useEffect(() => {
    if (!open) return;
    let live = true;
    copyWeekAction(data.businessId, { weekStart: data.weekStart, fromWeekStart: from, locationIds, mode, dryRun: true }).then((res) => {
      if (live && res.ok) setCounted({ key: countKey, created: res.data.created, cleared: res.data.cleared });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- countKey covers the inputs; locationIds is derived from data
  }, [open, countKey, data.businessId]);

  const quick = [1, 2, 4].map((n) => ({ n, week: addDaysKey(data.weekStart, -7 * n) }));
  const choose = (week: string) => {
    setFrom(week);
    setMonth(monthOf(week));
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setMonth(monthOf(from));
      }}
    >
      <PopoverTrigger render={<Button variant="outline" />}>
        <Copy aria-hidden />
        {t("copyWeek")}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80" data-testid="copy-week">
        <PopoverTitle>{t("copyTitle", { date: fmt(data.weekStart, { day: "numeric", month: "long" }) })}</PopoverTitle>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("copyHint")}</p>

        <div className="mt-3 flex flex-wrap gap-1" role="group" aria-label={t("quickPicks")}>
          {quick.map(({ n, week }) => (
            <button
              key={n}
              type="button"
              aria-pressed={from === week}
              onClick={() => choose(week)}
              className={cn("min-h-9 rounded-full border px-3 text-xs", from === week ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              {t("weeksAgo", { count: n })}
            </button>
          ))}
        </div>

        <div className="mt-3 rounded-lg border p-2">
          <div className="mb-1 flex items-center justify-between">
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t("prevMonth")} onClick={() => setMonth((m) => addMonths(m, -1))}>
              <ChevronLeft aria-hidden />
            </Button>
            <span className="text-sm font-medium" aria-live="polite">
              {fmt(month, { month: "long", year: "numeric" })}
            </span>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t("nextMonth")} onClick={() => setMonth((m) => addMonths(m, 1))}>
              <ChevronRight aria-hidden />
            </Button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] text-muted-foreground" aria-hidden>
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i}>{fmt(addDaysKey("2026-01-05", i), { weekday: "narrow" })}</span>
            ))}
          </div>
          <div className="space-y-0.5" role="listbox" aria-label={t("pickWeek")}>
            {weeksOfMonth(month).map((w) => {
              const isTarget = w === data.weekStart;
              const selected = w === from;
              return (
                <button
                  key={w}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={isTarget}
                  aria-label={isTarget ? t("thisIsTarget", { date: fmt(w, { day: "numeric", month: "long" }) }) : t("weekOf", { date: fmt(w, { day: "numeric", month: "long" }) })}
                  onClick={() => setFrom(w)}
                  className={cn(
                    "grid w-full grid-cols-7 rounded-md py-1 text-center text-xs tabular-nums",
                    selected ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                    isTarget && "cursor-not-allowed bg-sky-100 text-sky-900 hover:bg-sky-100 dark:bg-sky-950 dark:text-sky-100",
                  )}
                >
                  {Array.from({ length: 7 }, (_, i) => {
                    const d = addDaysKey(w, i);
                    return (
                      <span key={d} className={cn(d.slice(0, 7) !== month.slice(0, 7) && !selected && !isTarget && "text-muted-foreground", d === data.today && "font-bold underline")}>
                        {Number(d.slice(8))}
                      </span>
                    );
                  })}
                </button>
              );
            })}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="inline-block size-2.5 rounded-sm bg-sky-200 dark:bg-sky-800" aria-hidden />
            {t("targetLegend")}
          </p>
        </div>

        <fieldset className="mt-3 space-y-1 text-sm">
          <legend className="sr-only">{t("modeLabel")}</legend>
          {(["fill", "replace"] as const).map((m) => (
            <label key={m} className="flex min-h-9 cursor-pointer items-start gap-2">
              <input type="radio" name="copy-mode" className="mt-1" checked={mode === m} onChange={() => setMode(m)} />
              <span>
                {t(m === "fill" ? "modeFill" : "modeReplace")}
                <span className="block text-xs text-muted-foreground">{t(m === "fill" ? "modeFillHint" : "modeReplaceHint")}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <p className="mt-2 min-h-5 text-xs text-muted-foreground" aria-live="polite" data-testid="copy-count">
          {count === null
            ? t("counting")
            : mode === "replace"
              ? t("replaceCount", { added: count.created, removed: count.cleared, date: fmt(from, { day: "numeric", month: "short" }) })
              : t("fillCount", { count: count.created, date: fmt(from, { day: "numeric", month: "short" }) })}
        </p>
        <Button
          className="mt-2 w-full"
          disabled={pending || count === null || (count.created === 0 && (mode === "fill" || count.cleared === 0))}
          onClick={() =>
            run(
              () => copyWeekAction(data.businessId, { weekStart: data.weekStart, fromWeekStart: from, locationIds, mode, dryRun: false }),
              (r) => {
                setOpen(false);
                router.refresh();
                undoToast(t("copied", { count: r.created }), { restoreIds: r.clearedIds, removeIds: r.createdIds }, data.businessId);
              },
            )
          }
        >
          {mode === "replace" ? t("replaceWith", { count: count?.created ?? 0 }) : t("add", { count: count?.created ?? 0 })}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function ClearWeek({ data }: { data: BoardData }) {
  const t = useTranslations("schedule.bulk");
  const ts = useTranslations("schedule");
  const locale = useLocale();
  const router = useRouter();
  const undoToast = useUndoToast();
  const { pending, run } = useAction();
  const [open, setOpen] = useState(false);
  const clearable = data.shifts.filter((s) => !s.started);
  const published = clearable.filter((s) => s.status === "published" && s.membershipId).length;
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${data.weekStart}T12:00:00Z`));
  return (
    <>
      <Button variant="outline" disabled={clearable.length === 0} onClick={() => setOpen(true)}>
        <Eraser aria-hidden />
        {t("clearWeek")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("clearTitle", { date })}</DialogTitle>
            <DialogDescription>{t("clearBody", { count: clearable.length })}</DialogDescription>
          </DialogHeader>
          {published > 0 && <p className="text-sm">{t("clearPublished", { count: published })}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {ts("cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                run(
                  () => clearWeekAction(data.businessId, { weekStart: data.weekStart, locationIds: data.locations.map((l) => l.id) }),
                  (r) => {
                    setOpen(false);
                    router.refresh();
                    undoToast(t("cleared", { count: r.cleared }), { restoreIds: r.ids, removeIds: [] }, data.businessId);
                  },
                )
              }
            >
              {t("clearConfirm", { count: clearable.length })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
