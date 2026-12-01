"use client";

import * as React from "react";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, RotateCcw, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DailyActivityFilter,
  DailySortOrder,
  DepositSortOrder,
  MemberBalanceFilter,
  MemberSortOrder,
} from "@/lib/table-filters";

export interface DailyTableFilterBarProps {
  sortOrder: DailySortOrder;
  onSortChange: (order: DailySortOrder) => void;
  activityFilter: DailyActivityFilter;
  onActivityChange: (filter: DailyActivityFilter) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  hasPaymentsFilter?: boolean;
  totalCount: number;
  filteredCount: number;
  onReset?: () => void;
}

/**
 * Shared filter & chronological sort bar for daily meal/running-balance ledger tables.
 * Keeps "Newest First" and "All" selected by default and supports Oldest First + quick filters.
 */
export function DailyTableFilterBar({
  sortOrder,
  onSortChange,
  activityFilter,
  onActivityChange,
  searchQuery,
  onSearchChange,
  hasPaymentsFilter = true,
  totalCount,
  filteredCount,
  onReset,
}: DailyTableFilterBarProps) {
  const isCustom = sortOrder !== "newest" || activityFilter !== "all" || searchQuery.trim() !== "";

  const handleReset = () => {
    if (onReset) {
      onReset();
      return;
    }
    onSortChange("newest");
    onActivityChange("all");
    onSearchChange("");
  };

  const activityOptions: Array<{ key: DailyActivityFilter; label: string }> = [
    { key: "all", label: "All Days" },
    { key: "with_meals", label: "Meals > 0" },
    ...(hasPaymentsFilter ? [{ key: "with_payments" as const, label: "With Payments" }] : []),
    { key: "friday", label: "Friday Only" },
    { key: "regular", label: "Regular Days" },
  ];

  return (
    <div className="flex flex-col gap-2.5 p-2.5 sm:p-3 rounded-xl bg-muted/40 border border-border/80">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        {/* Quick Activity Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {activityOptions.map((opt) => {
            const active = activityFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => onActivityChange(opt.key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground shadow-2xs font-semibold"
                    : "bg-card text-muted-foreground hover:text-foreground border border-border/70"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Date Sort + Extra Sort + Search */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Date Direction Toggle (Newest First [Default] vs Oldest First) */}
          <div
            className="inline-flex items-center p-0.5 rounded-lg bg-muted border border-border text-xs shrink-0"
            role="group"
            aria-label="Sort dates"
          >
            <button
              type="button"
              onClick={() => onSortChange("newest")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                sortOrder === "newest"
                  ? "bg-card text-foreground shadow-2xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              title="সাম্প্রতিক তারিখ আগে দেখান (Newest First)"
            >
              <ArrowDownWideNarrow className="h-3 w-3" />
              <span>Newest First</span>
            </button>
            <button
              type="button"
              onClick={() => onSortChange("oldest")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                sortOrder === "oldest"
                  ? "bg-card text-foreground shadow-2xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              title="আগের তারিখ আগে, তারপর পরের তারিখ দেখান (Oldest First)"
            >
              <ArrowUpNarrowWide className="h-3 w-3" />
              <span>Oldest First</span>
            </button>
          </div>

          {/* More Sorts Dropdown */}
          <select
            value={sortOrder}
            onChange={(e) => onSortChange(e.target.value as DailySortOrder)}
            aria-label="Additional sort options"
            className="h-8 rounded-lg border border-input bg-card px-2 text-[11px] font-medium text-foreground shadow-2xs focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="newest">Sort: Newest Date</option>
            <option value="oldest">Sort: Oldest Date First</option>
            <option value="cost_desc">Sort: Highest Cost</option>
            <option value="meals_desc">Sort: Most Meals</option>
          </select>

          {/* Date / Day Search */}
          <div className="relative flex-1 sm:flex-initial min-w-[155px] sm:w-44">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Search date or day..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="h-8 pl-8 pr-7 text-xs bg-card"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {isCustom && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="h-8 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </Button>
          )}
        </div>
      </div>

      {isCustom && (
        <div className="flex items-center justify-between text-[11px] text-muted-foreground px-0.5">
          <span>
            Showing <strong className="text-foreground">{filteredCount}</strong> of{" "}
            <strong className="text-foreground">{totalCount}</strong> days
            {sortOrder === "oldest" && " • Oldest dates first (আগেরগুলো আগে)"}
            {sortOrder === "cost_desc" && " • Highest meal cost first"}
            {sortOrder === "meals_desc" && " • Most meals first"}
          </span>
        </div>
      )}
    </div>
  );
}

export interface DepositSortControlsProps {
  sortOrder: DepositSortOrder;
  onSortChange: (order: DepositSortOrder) => void;
  allowAmountSort?: boolean;
}

/**
 * Compact chronological + amount sort control for deposit/payment & log tables.
 */
export function DepositSortControls({
  sortOrder,
  onSortChange,
  allowAmountSort = true,
}: DepositSortControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
      <div
        className="inline-flex items-center p-0.5 rounded-lg bg-muted border border-border text-xs"
        role="group"
        aria-label="Sort by date"
      >
        <button
          type="button"
          onClick={() => onSortChange("newest")}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
            sortOrder === "newest"
              ? "bg-card text-foreground shadow-2xs font-semibold"
              : "text-muted-foreground hover:text-foreground"
          }`}
          title="Newest First"
        >
          <ArrowDownWideNarrow className="h-3 w-3" />
          <span>Newest</span>
        </button>
        <button
          type="button"
          onClick={() => onSortChange("oldest")}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
            sortOrder === "oldest"
              ? "bg-card text-foreground shadow-2xs font-semibold"
              : "text-muted-foreground hover:text-foreground"
          }`}
          title="Oldest First (আগেরগুলো আগে)"
        >
          <ArrowUpNarrowWide className="h-3 w-3" />
          <span>Oldest</span>
        </button>
      </div>

      {allowAmountSort && (
        <select
          value={sortOrder}
          onChange={(e) => onSortChange(e.target.value as DepositSortOrder)}
          aria-label="Sort payments"
          className="h-8 rounded-lg border border-input bg-card px-2 text-[11px] font-medium text-foreground shadow-2xs focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="amount_desc">Amount: High → Low</option>
          <option value="amount_asc">Amount: Low → High</option>
        </select>
      )}
    </div>
  );
}

export interface MemberTableFilterBarProps {
  statusFilter: MemberBalanceFilter;
  onStatusChange: (status: MemberBalanceFilter) => void;
  sortOrder: MemberSortOrder;
  onSortChange: (sort: MemberSortOrder) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  totalCount: number;
  filteredCount: number;
}

/**
 * Shared filter & sort bar for member financial balance summary tables.
 */
export function MemberTableFilterBar({
  statusFilter,
  onStatusChange,
  sortOrder,
  onSortChange,
  searchQuery,
  onSearchChange,
  totalCount,
  filteredCount,
}: MemberTableFilterBarProps) {
  const isCustom = statusFilter !== "all" || sortOrder !== "name_asc" || searchQuery.trim() !== "";

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 sm:p-3 rounded-xl bg-muted/40 border border-border/80">
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: "all", label: "All Members" },
            { key: "advance", label: "Advance / Surplus" },
            { key: "due", label: "Due / Unpaid" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => onStatusChange(opt.key)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all cursor-pointer ${
              statusFilter === opt.key
                ? "bg-primary text-primary-foreground shadow-2xs font-semibold"
                : "bg-card text-muted-foreground hover:text-foreground border border-border/70"
            }`}
          >
            {opt.label}
          </button>
        ))}
        {isCustom && (
          <span className="text-[11px] text-muted-foreground ml-1">
            ({filteredCount}/{totalCount})
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={sortOrder}
          onChange={(e) => onSortChange(e.target.value as MemberSortOrder)}
          aria-label="Sort members"
          className="h-8 rounded-lg border border-input bg-card px-2 text-[11px] font-medium text-foreground shadow-2xs focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="name_asc">Sort: Name (A–Z)</option>
          <option value="balance_asc">Sort: Highest Due First</option>
          <option value="balance_desc">Sort: Highest Advance First</option>
          <option value="cost_desc">Sort: Highest Cost</option>
          <option value="meals_desc">Sort: Most Meals</option>
        </select>

        <div className="relative flex-1 sm:flex-initial min-w-[140px] sm:w-44">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="text"
            placeholder="Search member..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="h-8 pl-8 pr-7 text-xs bg-card"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {isCustom && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onStatusChange("all");
              onSortChange("name_asc");
              onSearchChange("");
            }}
            className="h-8 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </Button>
        )}
      </div>
    </div>
  );
}
