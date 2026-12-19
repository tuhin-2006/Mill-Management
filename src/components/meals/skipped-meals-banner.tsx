"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
} from "lucide-react";
import { SkippedMealDateInfo } from "@/types";
import { formatDate, formatDaysAgoLabel } from "@/lib/date";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
  className?: string;
}

/**
 * Displays skipped (unentered) meal dates with one-click navigation or inline selection
 * so the manager can immediately spot missed days and submit their meal entries.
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
  className,
}: SkippedMealsBannerProps) {
  const [showAll, setShowAll] = React.useState(false);

  const hasSkipped = skippedDates.length > 0;
  const shouldShowTodayNotice = showTodayPending && !isTodayEntered && Boolean(todayDate);

  if (!hasSkipped && !shouldShowTodayNotice) {
    return null;
  }

  const initialLimit = compact ? 4 : 6;
  const visibleSkipped = showAll ? skippedDates : skippedDates.slice(0, initialLimit);
  const hiddenCount = Math.max(0, skippedDates.length - visibleSkipped.length);

  if (!hasSkipped && shouldShowTodayNotice && todayDate) {
    return (
      <div
        className={cn(
          "flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-xl border border-amber-500/35 bg-amber-500/5 shadow-xs",
          className
        )}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Clock className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs sm:text-sm font-bold text-foreground">
                Today&apos;s Meal Entry Pending (আজকের এন্ট্রি বাকি)
              </span>
              <Badge
                variant="outline"
                className="text-[10px] border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="h-3 w-3 mr-1" />
                No past skipped days
              </Badge>
            </div>
            <p className="text-[11px] sm:text-xs text-muted-foreground mt-0.5">
              {formatDate(todayDate)} তারিখের মিল এন্ট্রি এখনও দেওয়া হয়নি।
            </p>
          </div>
        </div>

        {onSelectDate ? (
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={() => onSelectDate(todayDate)}
            className="h-8 text-xs gap-1.5 shrink-0 w-full sm:w-auto"
          >
            <span>Enter Today&apos;s Meal</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        ) : (
          <Link href={`/meals?date=${todayDate}`} prefetch={true} className="shrink-0 w-full sm:w-auto">
            <Button type="button" size="sm" variant="primary" className="h-8 text-xs gap-1.5 w-full">
              <span>Enter Today&apos;s Meal</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        )}
      </div>
    );
  }

  return (
    <Card
      className={cn(
        "border-2 border-rose-500/35 bg-gradient-to-br from-card via-amber-500/[0.04] to-rose-500/[0.06] shadow-xs overflow-hidden",
        className
      )}
    >
      <CardContent className={cn("space-y-3.5", compact ? "p-3.5 sm:p-4" : "p-4 sm:p-5")}>
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 mt-0.5">
              <CalendarX2 className="h-5 w-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-foreground">
                  Skipped Meal Entries Detected (বাদ পড়া মিল এন্ট্রি)
                </h3>
                <Badge variant="destructive" className="text-[10px] px-2 py-0.5 font-bold gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  <span>
                    {skippedDates.length} {skippedDates.length === 1 ? "Day" : "Days"} Skipped
                  </span>
                </Badge>
                {shouldShowTodayNotice && todayDate && (
                  <Badge
                    variant="outline"
                    className="text-[10px] px-2 py-0.5 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold"
                  >
                    + Today Pending
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                নিচের {skippedDates.length === 1 ? "তারিখটিতে" : "তারিখগুলোতে"} কোনো মিল এন্ট্রি দেওয়া হয়নি। যেকোনো তারিখে ক্লিক করে সরাসরি মিল এন্ট্রি দিন:
              </p>
            </div>
          </div>

          {totalTrackedDays > 0 && (
            <div className="flex items-center gap-2 self-start shrink-0">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-card border border-border text-muted-foreground">
                <CalendarClock className="h-3.5 w-3.5 text-primary" />
                <span>
                  {totalEnteredPastDays}/{totalTrackedDays} past days entered
                </span>
              </span>
            </div>
          )}
        </div>

        {/* Interactive Skipped Date Chips */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {visibleSkipped.map((item) => {
            const age = formatDaysAgoLabel(item.days_ago);
            const isSelected = selectedDate === item.meal_date;
            const chipBody = (
              <div
                className={cn(
                  "group flex items-center justify-between gap-2.5 p-2.5 rounded-xl border transition-all text-left w-full",
                  isSelected
                    ? "border-primary bg-primary/10 ring-2 ring-primary/30 shadow-xs"
                    : "border-rose-500/30 bg-card/90 hover:border-primary/60 hover:bg-primary/5 shadow-2xs"
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs sm:text-sm font-bold text-foreground">
                      {formatDate(item.meal_date)}
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px] px-1.5 py-0 font-medium",
                        item.is_friday
                          ? "border-amber-500/40 text-amber-700 dark:text-amber-300 bg-amber-500/10"
                          : "text-muted-foreground"
                      )}
                    >
                      {item.day_name}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium mt-0.5 flex items-center gap-1.5">
                    <span>{age.bn}</span>
                    <span className="text-muted-foreground/60">•</span>
                    <span className="text-muted-foreground">
                      {item.is_friday ? "Lunch Only" : age.en}
                    </span>
                  </p>
                </div>

                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors",
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : "bg-rose-500/10 text-rose-700 dark:text-rose-300 group-hover:bg-primary group-hover:text-primary-foreground"
                  )}
                >
                  <span>{isSelected ? "Editing" : "এন্ট্রি দিন"}</span>
                  {!isSelected && <ArrowRight className="h-3 w-3" />}
                </span>
              </div>
            );

            if (onSelectDate) {
              return (
                <button
                  key={item.meal_date}
                  type="button"
                  onClick={() => onSelectDate(item.meal_date)}
                  className="cursor-pointer w-full text-left"
                >
                  {chipBody}
                </button>
              );
            }

            return (
              <Link
                key={item.meal_date}
                href={`/meals?date=${item.meal_date}`}
                prefetch={true}
                className="block w-full"
              >
                {chipBody}
              </Link>
            );
          })}
        </div>

        {/* Footer row: Expand toggle + Off-day helper + Today button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-border/60 text-[11px] text-muted-foreground">
          <div className="flex items-start sm:items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5 sm:mt-0" />
            <span>
              কোনো দিন মেসে মিল না চললে ওই তারিখে গিয়ে ০ মিল (Off Day) সেভ করে রাখলে আর মিস দেখাবে না।
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {skippedDates.length > initialLimit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAll((prev) => !prev)}
                className="h-7 text-[11px] px-2.5 gap-1"
              >
                {showAll ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    <span>Show fewer</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    <span>Show all +{hiddenCount} more</span>
                  </>
                )}
              </Button>
            )}

            {shouldShowTodayNotice && todayDate && selectedDate !== todayDate && (
              onSelectDate ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onSelectDate(todayDate)}
                  className="h-7 text-[11px] px-2.5 gap-1 border-amber-500/40 text-amber-700 dark:text-amber-300"
                >
                  <Clock className="h-3 w-3" />
                  <span>Today ({formatDate(todayDate)})</span>
                </Button>
              ) : (
                <Link href={`/meals?date=${todayDate}`} prefetch={true}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px] px-2.5 gap-1 border-amber-500/40 text-amber-700 dark:text-amber-300"
                  >
                    <Clock className="h-3 w-3" />
                    <span>Today</span>
                  </Button>
                </Link>
              )
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
