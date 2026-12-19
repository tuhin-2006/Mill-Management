"use client";

import * as React from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { MealEntryCoverage } from "@/types";
import {
  formatBDT,
  formatDate,
  formatDaysAgoLabel,
  formatShortDate,
  getMonthCalendarGrid,
  getMonthTitle,
  shiftYearMonth,
} from "@/lib/date";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const WEEKDAY_HEADERS = ["S", "M", "T", "W", "T", "F", "S"] as const;

export interface MealEntryCalendarProps {
  coverage: MealEntryCoverage;
  selectedDate: string;
  viewedMonth: string; // YYYY-MM
  onMonthChange: (nextMonth: string) => void;
  onSelectDate: (date: string) => void;
  className?: string;
}

/**
 * Minimalist, high-clarity monthly attendance calendar with a subtle progress bar
 * and a compact one-click queue of missed dates directly below.
 */
export function MealEntryCalendar({
  coverage,
  selectedDate,
  viewedMonth,
  onMonthChange,
  onSelectDate,
  className,
}: MealEntryCalendarProps) {
  const [showAllMissed, setShowAllMissed] = React.useState(false);

  const { leadingBlanks, dates } = React.useMemo(
    () => getMonthCalendarGrid(viewedMonth),
    [viewedMonth]
  );

  const monthStats = React.useMemo(() => {
    let enteredCount = 0;
    let trackedInMonth = 0;
    const skippedInMonth: string[] = [];

    for (const dateStr of dates) {
      const entry = coverage.entered_dates[dateStr];
      const isPast = dateStr < coverage.today_date;
      const isTrackedPast =
        isPast &&
        coverage.first_meal_date !== null &&
        dateStr >= coverage.first_meal_date;

      if (isTrackedPast) {
        trackedInMonth += 1;
      }

      if (entry) {
        enteredCount += 1;
      } else if (isTrackedPast) {
        skippedInMonth.push(dateStr);
      }
    }

    skippedInMonth.sort((a, b) => b.localeCompare(a));
    const enteredPastInMonth = Math.max(0, trackedInMonth - skippedInMonth.length);
    const completionPct =
      trackedInMonth > 0 ? Math.round((enteredPastInMonth / trackedInMonth) * 100) : 100;

    return {
      enteredCount,
      trackedInMonth,
      enteredPastInMonth,
      skippedInMonth,
      completionPct,
    };
  }, [dates, coverage]);

  const todayMonth = coverage.today_date.slice(0, 7);
  const isViewingTodayMonth = viewedMonth === todayMonth;

  const queueItems = showAllMissed
    ? coverage.skipped_dates
    : coverage.skipped_dates.slice(0, 5);
  const hiddenQueueCount = Math.max(0, coverage.skipped_dates.length - queueItems.length);

  return (
    <Card className={cn("border-border/80 shadow-2xs overflow-hidden", className)}>
      <CardContent className="p-4 space-y-4">
        {/* Month Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-foreground truncate">
              {getMonthTitle(viewedMonth)}
            </h3>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {monthStats.trackedInMonth > 0
                ? `${monthStats.enteredPastInMonth}/${monthStats.trackedInMonth} past days • ${monthStats.completionPct}%`
                : `${monthStats.enteredCount} day${monthStats.enteredCount === 1 ? "" : "s"} recorded`}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!isViewingTodayMonth && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  onMonthChange(todayMonth);
                  onSelectDate(coverage.today_date);
                }}
                className="h-7 px-2 text-[11px] text-primary"
              >
                Today
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => onMonthChange(shiftYearMonth(viewedMonth, -1))}
              aria-label="Previous month"
              className="h-7 w-7"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => onMonthChange(shiftYearMonth(viewedMonth, 1))}
              aria-label="Next month"
              className="h-7 w-7"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Clean Coverage Progress Bar */}
        {monthStats.trackedInMonth > 0 && (
          <div className="h-1.5 w-full rounded-full bg-rose-500/20 overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-300",
                monthStats.skippedInMonth.length === 0
                  ? "bg-emerald-500"
                  : "bg-emerald-500/85"
              )}
              style={{ width: `${monthStats.completionPct}%` }}
            />
          </div>
        )}

        {/* Weekday Headers */}
        <div className="space-y-1">
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_HEADERS.map((wd, idx) => (
              <div
                key={`${wd}-${idx}`}
                className={cn(
                  "py-1 text-[10px] font-semibold uppercase tracking-wider",
                  idx === 5 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
                )}
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Minimalist Date Grid */}
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: leadingBlanks }).map((_, idx) => (
              <div key={`blank-${idx}`} className="h-9" />
            ))}

            {dates.map((dateStr) => {
              const dayNum = Number(dateStr.slice(8, 10));
              const entry = coverage.entered_dates[dateStr];
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === coverage.today_date;
              const isFuture = dateStr > coverage.today_date;
              const isPast = dateStr < coverage.today_date;
              const isSkipped =
                isPast &&
                !entry &&
                coverage.first_meal_date !== null &&
                dateStr >= coverage.first_meal_date;
              const isOffDay = Boolean(entry && entry.total_meals === 0);
              const isEnteredPositive = Boolean(entry && entry.total_meals > 0);
              const isTodayPending = isToday && !entry;

              const tooltip = isEnteredPositive
                ? `${formatDate(dateStr)} — ${entry.total_meals} meals (${formatBDT(entry.total_cost)})`
                : isOffDay
                ? `${formatDate(dateStr)} — Off Day (0 meals saved)`
                : isSkipped
                ? `${formatDate(dateStr)} — Missed! Click to enter meals`
                : isTodayPending
                ? `${formatDate(dateStr)} — Today pending`
                : isFuture
                ? `${formatDate(dateStr)} — Upcoming`
                : `${formatDate(dateStr)} — No entry`;

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => onSelectDate(dateStr)}
                  title={tooltip}
                  aria-label={tooltip}
                  className={cn(
                    "relative h-9 w-full rounded-lg flex flex-col items-center justify-center gap-0.5 text-xs tabular-nums transition-all cursor-pointer select-none",
                    isSelected
                      ? "bg-primary text-primary-foreground font-bold shadow-xs"
                      : isSkipped
                      ? "bg-rose-500/12 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-500/22"
                      : isTodayPending
                      ? "bg-amber-500/12 text-amber-800 dark:text-amber-300 font-semibold border border-amber-500/45 hover:bg-amber-500/22"
                      : isEnteredPositive
                      ? "text-foreground font-medium hover:bg-emerald-500/12"
                      : isOffDay
                      ? "text-muted-foreground font-medium hover:bg-muted"
                      : isFuture
                      ? "text-muted-foreground/45 hover:bg-muted/40"
                      : "text-muted-foreground/80 hover:bg-muted/60",
                    isToday && !isSelected && !isTodayPending && "ring-1 ring-primary/50"
                  )}
                >
                  <span className="leading-none">{dayNum}</span>
                  <span
                    className={cn(
                      "h-1 w-1 rounded-full transition-colors",
                      isSelected
                        ? "bg-primary-foreground/90"
                        : isSkipped
                        ? "bg-rose-500"
                        : isTodayPending
                        ? "bg-amber-500"
                        : isEnteredPositive
                        ? "bg-emerald-500"
                        : isOffDay
                        ? "bg-emerald-500/40 ring-1 ring-emerald-500/60"
                        : "bg-transparent"
                    )}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean Minimal Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-border/60 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Entered
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/40 ring-1 ring-emerald-500/60" />
            Off (0)
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            Missed
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Pending
          </span>
        </div>

        {/* Compact One-Click Missed Dates Queue */}
        <div className="pt-3 border-t border-border/60 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Missed Queue
            </span>
            {coverage.skipped_dates.length === 0 ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3 w-3" />
                All caught up
              </span>
            ) : (
              <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                {coverage.skipped_dates.length} remaining
              </span>
            )}
          </div>

          {queueItems.length > 0 && (
            <div className="space-y-1 max-h-52 overflow-y-auto pr-0.5">
              {queueItems.map((item) => {
                const isSelected = selectedDate === item.meal_date;
                const age = formatDaysAgoLabel(item.days_ago);
                return (
                  <button
                    key={item.meal_date}
                    type="button"
                    onClick={() => onSelectDate(item.meal_date)}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-all cursor-pointer border",
                      isSelected
                        ? "bg-primary/10 border-primary/40 text-primary font-semibold"
                        : "bg-muted/30 border-transparent hover:bg-muted/70 hover:border-border text-foreground"
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full shrink-0",
                          isSelected ? "bg-primary" : "bg-rose-500"
                        )}
                      />
                      <span className="font-semibold truncate">
                        {formatShortDate(item.meal_date)}
                      </span>
                      <span className="text-[11px] text-muted-foreground truncate">
                        {item.day_name.slice(0, 3)} • {age.en}
                      </span>
                    </div>
                    <ArrowRight
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 transition-transform",
                        isSelected
                          ? "text-primary"
                          : "text-muted-foreground/70 group-hover:translate-x-0.5"
                      )}
                    />
                  </button>
                );
              })}

              {coverage.skipped_dates.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllMissed((prev) => !prev)}
                  className="w-full py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer text-center"
                >
                  {showAllMissed
                    ? "Show fewer"
                    : `Show all +${hiddenQueueCount} missed days`}
                </button>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
