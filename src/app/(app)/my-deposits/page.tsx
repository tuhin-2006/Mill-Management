"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Wallet, Calendar, Filter, RotateCcw, Download, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getCurrentUserProfile, getMemberPersonalStatement, getCachedItem } from "@/lib/services";
import { useRealtimeSync } from "@/hooks/use-realtime-sync";
import { useRealtime } from "@/lib/realtime/realtime-provider";
import { DepositSortControls } from "@/components/shared/table-filter-bar";
import { DepositSortOrder, filterAndSortDeposits } from "@/lib/table-filters";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate, formatBDT, getPresetDateRange, DatePreset } from "@/lib/date";
import { downloadCSV } from "@/lib/csv";
import { MemberPersonalStatement } from "@/types";
import { toast } from "sonner";

export default function MyDepositsPage() {
  const router = useRouter();
  const { memberId: contextMemberId, userRole: contextRole } = useRealtime();
  const [fallbackMemberId, setFallbackMemberId] = React.useState<string | null>(null);
  const memberId = contextMemberId || fallbackMemberId;

  const [activePreset, setActivePreset] = React.useState<DatePreset | "custom">("all");
  const [startDate, setStartDate] = React.useState("");
  const [endDate, setEndDate] = React.useState("");
  const [sortOrder, setSortOrder] = React.useState<DepositSortOrder>("newest");
  const [depositSearch, setDepositSearch] = React.useState("");

  const [statement, setStatement] = React.useState<MemberPersonalStatement | null>(() => {
    if (!memberId) return null;
    return getCachedItem<MemberPersonalStatement>(`member_statement_${memberId}_all_all`);
  });
  const [isLoading, setIsLoading] = React.useState(!statement);

  // Instant member resolution from context, with profile fallback
  React.useEffect(() => {
    if (contextRole && contextRole !== "member") {
      router.replace("/");
      return;
    }
    if (contextMemberId) {
      return;
    }
    async function initUser() {
      const supabase = createClient();
      const profile = await getCurrentUserProfile(supabase);
      if (!profile || profile.role !== "member" || !profile.member_id) {
        router.replace("/");
        return;
      }
      setFallbackMemberId(profile.member_id);
    }
    void initUser();
  }, [contextMemberId, contextRole, router]);

  const loadData = React.useCallback(async (showLoading = true) => {
    if (!memberId) return;
    try {
      if (showLoading) {
        const cacheKey = `member_statement_${memberId}_${startDate || "all"}_${endDate || "all"}`;
        const cached = getCachedItem<MemberPersonalStatement>(cacheKey);
        if (cached) {
          setStatement(cached);
          setIsLoading(false);
        } else {
          setIsLoading(true);
        }
      }
      const supabase = createClient();
      const res = await getMemberPersonalStatement(
        supabase,
        memberId,
        startDate || undefined,
        endDate || undefined
      );
      setStatement(res);
    } catch (err: unknown) {
      toast.error("Failed to load deposits: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsLoading(false);
    }
  }, [memberId, startDate, endDate]);

  // Fetch data on range change
  React.useEffect(() => {
    void loadData(true);
  }, [loadData]);

  // Real-time synchronization
  useRealtimeSync(["deposits", "all"], () => {
    void loadData(false);
  });

  const handlePreset = (preset: DatePreset) => {
    setActivePreset(preset);
    if (preset === "all") {
      setStartDate("");
      setEndDate("");
    } else {
      const range = getPresetDateRange(preset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  const handleCustomStartDate = (e: React.ChangeEvent<HTMLInputElement>) => {
    setActivePreset("custom");
    setStartDate(e.target.value);
  };

  const handleCustomEndDate = (e: React.ChangeEvent<HTMLInputElement>) => {
    setActivePreset("custom");
    setEndDate(e.target.value);
  };

  const handleExportCSV = () => {
    if (!statement || statement.deposits.length === 0) {
      toast.info("No deposit records to export.");
      return;
    }
    const headers = ["Date", "Note / Details", "Amount (BDT)"];
    const rows = statement.deposits.map((d) => [
      d.deposit_date,
      d.note || "Regular Mess Deposit",
      d.amount.toString(),
    ]);
    downloadCSV(`my_deposits_${startDate || "all"}_to_${endDate || "current"}`, headers, rows);
    toast.success("Deposit records exported to CSV.");
  };

  const periodDeposited = statement?.summary.period_deposited ?? statement?.summary.total_deposited ?? 0;
  const currentBalance = statement?.summary.balance ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Personal Deposit Ledger"
        description="Verified deposit payments credited towards your mess account balance"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCSV}
            className="gap-1.5 text-xs h-9"
          >
            <Download className="h-4 w-4" />
            <span>Export Deposits CSV</span>
          </Button>
        }
      />

      {/* Date Filter & Presets Bar */}
      <Card className="border-border shadow-xs">
        <CardContent className="p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 text-xs scrollbar-none">
              <span className="text-xs font-semibold text-muted-foreground mr-1 flex items-center gap-1 shrink-0">
                <Filter className="h-3.5 w-3.5" />
                <span>Period:</span>
              </span>
              <button
                type="button"
                onClick={() => handlePreset("this_week")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer shrink-0 ${
                  activePreset === "this_week"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                This Week (এই সপ্তাহ)
              </button>
              <button
                type="button"
                onClick={() => handlePreset("this_month")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer shrink-0 ${
                  activePreset === "this_month"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                This Month (এই মাস)
              </button>
              <button
                type="button"
                onClick={() => handlePreset("last_month")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer shrink-0 ${
                  activePreset === "last_month"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                Last Month (গত মাস)
              </button>
              <button
                type="button"
                onClick={() => handlePreset("all")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer shrink-0 ${
                  activePreset === "all"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                All Time (সব রেকর্ড)
              </button>
            </div>

            <div className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>
                {startDate
                  ? `${formatDate(startDate)} → ${endDate ? formatDate(endDate) : "Today"}`
                  : "All Records (Inception to Date)"}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-border/60 flex flex-wrap items-end gap-3">
            <div className="space-y-1 flex-1 sm:flex-initial min-w-[140px]">
              <Label htmlFor="d-start-date" className="text-[11px] font-semibold text-muted-foreground">
                From Date
              </Label>
              <Input
                id="d-start-date"
                type="date"
                value={startDate}
                onChange={handleCustomStartDate}
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1 flex-1 sm:flex-initial min-w-[140px]">
              <Label htmlFor="d-end-date" className="text-[11px] font-semibold text-muted-foreground">
                To Date
              </Label>
              <Input
                id="d-end-date"
                type="date"
                value={endDate}
                onChange={handleCustomEndDate}
                className="h-9 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handlePreset("all")}
                className="h-9 text-xs gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset to All</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className={`grid grid-cols-1 ${statement?.summary.initial_balance ? "sm:grid-cols-3" : "sm:grid-cols-2"} gap-4`}>
        {statement?.summary.initial_balance !== undefined && statement?.summary.initial_balance !== 0 && (
          <Card>
            <CardContent className="p-5">
              <span className="text-xs text-muted-foreground uppercase font-semibold">
                Initial / Previous Balance (আগের বকেয়া)
              </span>
              <div
                className={`text-3xl font-extrabold mt-1 ${
                  statement.summary.initial_balance >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatBDT(statement.summary.initial_balance)}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {statement.summary.initial_balance >= 0 ? "Advance starting balance" : "Previous due / বকেয়া (15 Nov 2026)"}
              </p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="p-5">
            <span className="text-xs text-muted-foreground uppercase font-semibold">
              Period Deposits (জমা)
            </span>
            <div className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
              {formatBDT(periodDeposited)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {statement?.deposits.length ?? 0} deposit transaction(s) recorded
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <span className="text-xs text-muted-foreground uppercase font-semibold">
              Current Net Balance (বর্তমান ব্যালেন্স)
            </span>
            <div
              className={`text-3xl font-extrabold mt-1 ${
                currentBalance >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {formatBDT(currentBalance)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {currentBalance >= 0 ? "Advance surplus remaining" : "Outstanding balance due"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Deposit History</span>
            </CardTitle>
            <CardDescription>
              Chronological records of all payments acknowledged by the administrator
            </CardDescription>
          </div>
          {statement && statement.deposits.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <DepositSortControls sortOrder={sortOrder} onSortChange={setSortOrder} />
              <div className="relative w-full sm:w-44">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search note or date..."
                  value={depositSearch}
                  onChange={(e) => setDepositSearch(e.target.value)}
                  className="h-8 pl-8 pr-7 text-xs"
                />
                {depositSearch && (
                  <button
                    type="button"
                    onClick={() => setDepositSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label="Clear search"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="py-12 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
              <div className="h-5 w-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              <span>Loading deposit records...</span>
            </div>
          ) : !statement || statement.deposits.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              No deposit records logged for this selected period.
            </div>
          ) : (
            (() => {
              const visibleDeposits = filterAndSortDeposits(statement.deposits, {
                sortOrder,
                searchQuery: depositSearch,
              });
              if (visibleDeposits.length === 0) {
                return (
                  <div className="py-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
                    No deposit records match your search.
                  </div>
                );
              }
              return (
            <div className="space-y-2.5">
              {/* Desktop / Tablet Table View */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground uppercase text-[10px] font-semibold">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Note / Details</th>
                      <th className="py-2.5 px-3 text-right">Amount (BDT)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {visibleDeposits.map((d) => (
                      <tr key={d.id} className="hover:bg-muted/30 transition-colors">
                        <td className="py-2.5 px-3 font-medium text-foreground">
                          {formatDate(d.deposit_date)}
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground">
                          {d.note || "Regular Mess Deposit"}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                          +{formatBDT(d.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Phone Card View */}
              <div className="sm:hidden space-y-2">
                {visibleDeposits.map((d) => (
                  <div
                    key={d.id}
                    className="p-3 rounded-xl border border-border bg-card/60 shadow-2xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-xs text-foreground">
                        {formatDate(d.deposit_date)}
                      </span>
                      <span className="font-bold text-sm text-emerald-600 dark:text-emerald-400">
                        +{formatBDT(d.amount)}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {d.note || "Regular Mess Deposit"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
              );
            })()
          )}
        </CardContent>
      </Card>
    </div>
  );
}
