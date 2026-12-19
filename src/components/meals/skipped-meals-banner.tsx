"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
} from "lucide-react";
import { SkippedMealDateInfo } from "@/types";
import { formatDate, formatShortDate, formatDaysAgoLabel } from "@/lib/date";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface SkippedMealsBannerProps {
  skippedDates: SkippedMealDateInfo[];
  isTodayEntered?: boolean;
  todayDate?: string;
  selectedDate?: string;
  totalTrackedDays?: number;
  totalEnteredPastDays?: number;
  onSelectDate?: (date: string) => void;
  compact?: boolean;
  showTodayPending?: boolean;
  variant?: "card" | "strip";
  className?: string;
}

/**
 * Clean, organized missed-meal-entry bar with one-click date pills that jump directly
 * to the meal entry form for that exact date.
 */
export function SkippedMealsBanner({
  skippedDates,
  isTodayEntered = true,
  todayDate,
  selectedDate,
  totalTrackedDays = 0,
  totalEnteredPastDays = 0,
  onSelectDate,
  compact = false,
  showTodayPending = false,
  variant = "card",
  className,
}: SkippedMealsBannerProps) {
  const [showAll, setShowAll] = React.useState(false);

  const hasSkipped = skippedDates.length > 0;
  const shouldShowTodayNotice = showTodayPending && !isTodayEntered && Boolean(todayDate);

  if (!hasSkipped && !shouldShowTodayNotice) {
    return null;
  }

  const latestSkipped = skippedDates[0] || null;
  const initialLimit = variant === "strip" ? 5 : compact ? 6 : 8;
  const visibleSkipped = showAll ? skippedDates : skippedDates.slice(0, initialLimit);
  const hiddenCount = Math.max(0, skippedDates.length - visibleSkipped.length);

  const buildMealHref = (date: string) => `/meals?date=${date}#entry`;

  const renderPill = (item: SkippedMealDateInfo) => {
    const isSelected = selectedDate === item.meal_date;
    const shortDay = item.day_name.slice(0, 3);
    const pillClasses = cn(
      "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all whitespace-nowrap shrink-0 cursor-pointer",
      isSelected
        ? "bg-primary text-primary-foreground border-primary shadow-2xs"
        : "bg-card text-foreground border-border hover:border-rose-500/60 hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300"
    );

    const content = (
      <>
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full shrink-0",
            isSelected ? "bg-primary-foreground" : "bg-rose-500"
          )}
        />
        <span>{formatShortDate(item.meal_date)}</span>
        <span
          className={cn(
            "text-[10px] font-medium",
            isSelected ? "text-primary-foreground/80" : "text-muted-foreground"
          )}
        >
          {shortDay}
        </span>
      </>
    );

    if (onSelectDate) {
      return (
        <button
          key={item.meal_date}
          type="button"
          onClick={() => onSelectDate(item.meal_date)}
          title={`${formatDate(item.meal_date)} (${item.day_name}) — ${formatDaysAgoLabel(item.days_ago).en}. Click to enter meals.`}
          className={pillClasses}
        >
          {content}
        </button>
      );
    }

    return (
      <Link
        key={item.meal_date}
        href={buildMealHref(item.meal_date)}
        prefetch={true}
        title={`${formatDate(item.meal_date)} (${item.day_name}) — ${formatDaysAgoLabel(item.days_ago).en}. Click to enter meals.`}
        className={pillClasses}
      >
        {content}
      </Link>
    );
  };

  // Ultra-compact inline strip (embedded inside /meals top toolbar)
  if (variant === "strip") {
    return (
      <div
        className={cn(
          "flex flex-wrap items-center gap-2 pt-3 mt-3 border-t border-border/70",
          className
        )}
      >
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">
          <CalendarX2 className="h-3.5 w-3.5" />
          <span>
            {hasSkipped
              ? `${skippedDates.length} Missed:`
              : "Today pending:"}
          </span>
        </span>

        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          {visibleSkipped.map(renderPill)}

          {skippedDates.length > initialLimit && (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
            >
              <span>{showAll ? "Less" : `+${hiddenCount} more`}</span>
              {showAll ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}

          {shouldShowTodayNotice && todayDate && (
            onSelectDate ? (
              <button
                type="button"
                onClick={() => onSelectDate(todayDate)}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all whitespace-nowrap shrink-0 cursor-pointer",
                  selectedDate === todayDate
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/20"
                )}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                <span>Today</span>
              </button>
            ) : (
              <Link
                href={buildMealHref(todayDate)}
                prefetch={true}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/20 whitespace-nowrap shrink-0"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                <span>Today</span>
              </Link>
            )
          )}
        </div>
      </div>
    );
  }

  // Only today pending (0 past skipped dates)
  if (!hasSkipped && shouldShowTodayNotice && todayDate) {
    return (
      <div
        className={cn(
          "flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border border-border border-l-4 border-l-amber-500 bg-card shadow-2xs",
          className
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Clock className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-foreground truncate">
              Today&apos;s meal entry is pending ({formatShortDate(todayDate)})
            </p>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
              <span>No past days skipped</span>
            </p>
          </div>
        </div>

        {onSelectDate ? (
          <Button
            type="button"
            size="sm"
            onClick={() => onSelectDate(todayDate)}
            className="h-8 text-xs gap-1.5 shrink-0 w-full sm:w-auto"
          >
            <span>Enter Today</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        ) : (
          <Link href={buildMealHref(todayDate)} prefetch={true} className="shrink-0 w-full sm:w-auto">
            <Button type="button" size="sm" className="h-8 text-xs gap-1.5 w-full">
              <span>Enter Today</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        )}
      </div>
    );
  }

  // Standalone clean card (Dashboard / Ledger / Reports)
  return (
    <div
      className={cn(
        "rounded-xl border border-border border-l-4 border-l-rose-500 bg-card shadow-2xs overflow-hidden",
        className
      )}
    >
      <div className={cn("space-y-3", compact ? "p-3.5 sm:px-4" : "p-4 sm:px-5 sm:py-4")}>
        {/* Top Row: Clean summary + 1-click primary CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <CalendarX2 className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-foreground">
                  {skippedDates.length} Missed Meal{" "}
                  {skippedDates.length === 1 ? "Day" : "Days"}
                </h3>
                {totalTrackedDays > 0 && (
                  <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                    • {totalEnteredPastDays}/{totalTrackedDays} recorded
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-muted-foreground truncate">
                যেকোনো তারিখে ক্লিক করলেই সরাসরি ওই দিনের মিল এন্ট্রি ওপেন হবে।
              </p>
            </div>
          </div>

          {latestSkipped && (
            onSelectDate ? (
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => onSelectDate(latestSkipped.meal_date)}
                className="h-8 text-xs gap-1.5 shrink-0 w-full sm:w-auto shadow-2xs"
              >
                <span>Enter {formatShortDate(latestSkipped.meal_date)}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Link
                href={buildMealHref(latestSkipped.meal_date)}
                prefetch={true}
                className="shrink-0 w-full sm:w-auto"
              >
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  className="h-8 text-xs gap-1.5 w-full shadow-2xs"
                >
                  <span>Enter {formatShortDate(latestSkipped.meal_date)}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            )
          )}
        </div>

        {/* Organized 1-Click Date Pill Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-border/60">
          {visibleSkipped.map(renderPill)}

          {skippedDates.length > initialLimit && (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
            >
              <span>{showAll ? "Show less" : `+${hiddenCount} more`}</span>
              {showAll ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}

          {shouldShowTodayNotice && todayDate && (
            onSelectDate ? (
              <button
                type="button"
                onClick={() => onSelectDate(todayDate)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/20 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                <span>Today Pending</span>
              </button>
            ) : (
              <Link
                href={buildMealHref(todayDate)}
                prefetch={true}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/20 whitespace-nowrap shrink-0"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                <span>Today Pending</span>
              </Link>
            )
          )}
        </div>
      </div>
    </div>
  );
}
