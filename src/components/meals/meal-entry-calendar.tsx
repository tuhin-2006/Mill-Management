"use client";

import * as React from "react";
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import { MealEntryCoverage } from "@/types";
import {
  formatDate,
  getMonthCalendarGrid,
  getMonthTitle,
  isFridayDate,
  shiftYearMonth,
} from "@/lib/date";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const WEEKDAY_HEADERS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export interface MealEntryCalendarProps {
  coverage: MealEntryCoverage;
  selectedDate: string;
  viewedMonth: string; // YYYY-MM
  onMonthChange: (nextMonth: string) => void;
  onSelectDate: (date: string) => void;
}

/**
 * Interactive monthly meal attendance calendar showing entered days, zero-meal off-days,
 * skipped/missing past days, and today's pending status at a glance.
 */
export function MealEntryCalendar({
  coverage,
  selectedDate,
  viewedMonth,
  onMonthChange,
  onSelectDate,
}: MealEntryCalendarProps) {
  const { leadingBlanks, dates } = React.useMemo(
    () => getMonthCalendarGrid(viewedMonth),
    [viewedMonth]
  );

  const monthStats = React.useMemo(() => {
    let enteredCount = 0;
    let offDayCount = 0;
    const skippedInMonth: string[] = [];

    for (const dateStr of dates) {
      const entry = coverage.entered_dates[dateStr];
      if (entry) {
        enteredCount += 1;
        if (entry.total_meals === 0) {
          offDayCount += 1;
        }
      } else if (
        dateStr < coverage.today_date &&
        coverage.first_meal_date !== null &&
        dateStr >= coverage.first_meal_date
      ) {
        skippedInMonth.push(dateStr);
      }
    }

    // Most recent skipped date first inside this month
    skippedInMonth.sort((a, b) => b.localeCompare(a));

    return { enteredCount, offDayCount, skippedInMonth };
  }, [dates, coverage]);

  const todayMonth = coverage.today_date.slice(0, 7);
  const isViewingTodayMonth = viewedMonth === todayMonth;

  return (
    <Card className="border-border/80 shadow-xs">
      <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60">
        <div className="space-y-1">
          <CardTitle className="text-sm sm:text-base font-bold flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-primary" />
            <span>Meal Entry Status Calendar (মাসিক এন্ট্রি স্ট্যাটাস)</span>
          </CardTitle>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <Badge variant="success" className="text-[10px] px-2 py-0 font-semibold">
              {monthStats.enteredCount} Entered
              {monthStats.offDayCount > 0 ? ` (${monthStats.offDayCount} Off)` : ""}
            </Badge>

            {monthStats.skippedInMonth.length > 0 ? (
              <button
                type="button"
                onClick={() => onSelectDate(monthStats.skippedInMonth[0])}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/35 hover:bg-rose-500/25 transition-colors cursor-pointer"
                title={`Jump to most recent skipped date (${formatDate(monthStats.skippedInMonth[0])})`}
              >
                <AlertCircle className="h-3 w-3" />
                <span>{monthStats.skippedInMonth.length} Skipped (Click to enter)</span>
              </button>
            ) : coverage.first_meal_date ? (
              <Badge variant="outline" className="text-[10px] px-2 py-0 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                0 Skipped in {getMonthTitle(viewedMonth).split(" ")[0]}
              </Badge>
            ) : null}

            {isViewingTodayMonth && !coverage.is_today_entered && (
              <button
                type="button"
                onClick={() => onSelectDate(coverage.today_date)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35 hover:bg-amber-500/25 transition-colors cursor-pointer"
              >
                <Clock className="h-3 w-3" />
                <span>Today Pending</span>
              </button>
            )}
          </div>
        </div>

        {/* Month Navigation Controls */}
        <div className="flex items-center gap-1.5 self-start sm:self-center">
          {(!isViewingTodayMonth || selectedDate !== coverage.today_date) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onMonthChange(todayMonth);
                onSelectDate(coverage.today_date);
              }}
              className="h-8 text-xs px-2.5 mr-1"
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
            className="h-8 w-8"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[120px] text-center text-xs sm:text-sm font-bold text-foreground px-1">
            {getMonthTitle(viewedMonth)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => onMonthChange(shiftYearMonth(viewedMonth, 1))}
            aria-label="Next month"
            className="h-8 w-8"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-3 sm:p-5 space-y-3">
        {/* Weekday Header Row */}
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
          {WEEKDAY_HEADERS.map((wd) => (
            <div
              key={wd}
              className={cn(
                "py-1 text-[10px] sm:text-xs font-bold uppercase tracking-wider",
                wd === "Fri"
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-muted-foreground"
              )}
            >
              {wd}
            </div>
          ))}
        </div>

        {/* Calendar Days Grid */}
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {Array.from({ length: leadingBlanks }).map((_, idx) => (
            <div key={`blank-${idx}`} className="h-12 sm:h-14 rounded-lg bg-muted/15" />
          ))}

          {dates.map((dateStr) => {
            const dayNum = Number(dateStr.slice(8, 10));
            const entry = coverage.entered_dates[dateStr];
            const isSelected = dateStr === selectedDate;
            const isToday = dateStr === coverage.today_date;
            const isFuture = dateStr > coverage.today_date;
            const isPast = dateStr < coverage.today_date;
            const isFriday = isFridayDate(dateStr);

            const isSkipped =
              isPast &&
              !entry &&
              coverage.first_meal_date !== null &&
              dateStr >= coverage.first_meal_date;
            const isOffDay = Boolean(entry && entry.total_meals === 0);
            const isEnteredPositive = Boolean(entry && entry.total_meals > 0);
            const isTodayPending = isToday && !entry;

            const statusLabel = isEnteredPositive
              ? `${entry.total_meals} meals recorded`
              : isOffDay
              ? "Off day (0 meals saved)"
              : isSkipped
              ? "Skipped! No meal entry"
              : isTodayPending
              ? "Today's entry pending"
              : isFuture
              ? "Upcoming date"
              : "Before first recorded meal";

            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => onSelectDate(dateStr)}
                title={`${formatDate(dateStr)} — ${statusLabel}`}
                aria-label={`${formatDate(dateStr)}: ${statusLabel}`}
                className={cn(
                  "relative h-12 sm:h-14 rounded-lg border p-1 sm:p-1.5 flex flex-col justify-between text-left transition-all cursor-pointer select-none",
                  isSkipped &&
                    "border-dashed border-rose-500/60 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300",
                  isTodayPending &&
                    "border-amber-500/60 bg-amber-500/12 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300",
                  isEnteredPositive &&
                    "border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-900 dark:text-emerald-200",
                  isOffDay &&
                    "border-emerald-500/25 bg-muted/70 hover:bg-muted text-foreground/85",
                  !entry &&
                    !isSkipped &&
                    !isTodayPending &&
                    (isFuture
                      ? "border-border/40 bg-muted/20 text-muted-foreground/50 hover:bg-muted/40"
                      : "border-border/60 bg-card hover:bg-muted/50 text-muted-foreground"),
                  isSelected &&
                    "ring-2 ring-primary ring-offset-1 ring-offset-card border-primary z-10 shadow-xs"
                )}
              >
                <div className="flex items-center justify-between w-full leading-none">
                  <span
                    className={cn(
                      "text-xs sm:text-sm font-bold",
                      isToday && "underline decoration-primary decoration-2 underline-offset-2"
                    )}
                  >
                    {dayNum}
                  </span>

                  {entry ? (
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : isSkipped ? (
                    <AlertCircle className="h-3 w-3 text-rose-600 dark:text-rose-400 shrink-0" />
                  ) : isTodayPending ? (
                    <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                  ) : isFriday ? (
                    <span className="text-[9px] font-semibold text-amber-600/80 dark:text-amber-400/80">
                      F
                    </span>
                  ) : null}
                </div>

                <div className="w-full flex items-center justify-between leading-none">
                  {isEnteredPositive ? (
                    <span className="text-[10px] font-semibold truncate">
                      {entry.total_meals}m
                    </span>
                  ) : isOffDay ? (
                    <span className="text-[9px] sm:text-[10px] font-medium text-muted-foreground truncate">
                      Off (0)
                    </span>
                  ) : isSkipped ? (
                    <span className="text-[9px] sm:text-[10px] font-bold truncate">
                      Skip!
                    </span>
                  ) : isTodayPending ? (
                    <span className="text-[9px] sm:text-[10px] font-bold truncate">
                      Due
                    </span>
                  ) : isToday ? (
                    <span className="text-[9px] font-medium truncate">Today</span>
                  ) : (
                    <span className="text-[9px] opacity-0">-</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-border/60 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500/25 border border-emerald-500/60" />
            <span>Entered (&gt;0)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-muted border border-emerald-500/40" />
            <span>Off Day (0)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-rose-500/20 border border-dashed border-rose-500/80" />
            <span className="font-semibold text-rose-600 dark:text-rose-400">Skipped / Missing</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-amber-500/20 border border-amber-500/70" />
            <span>Today Pending</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border-2 border-primary" />
            <span>Selected Date</span>
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
