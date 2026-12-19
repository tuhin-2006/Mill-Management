"use client";

import * as React from "react";
import {
  Download,
  FileSpreadsheet,
  Filter,
  Calendar,
  RotateCcw,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getDailyLedger,
  getGroupSummary,
  getCurrentUserProfile,
  getGroupAggregateLedger,
  getMealEntryCoverage,
  getSkippedDatesInRange,
  getCachedItem,
} from "@/lib/services";
import { useRealtime } from "@/lib/realtime/realtime-provider";
import { DailyTableFilterBar, MemberTableFilterBar } from "@/components/shared/table-filter-bar";
import { SkippedMealsBanner } from "@/components/meals/skipped-meals-banner";
import {
  DailyActivityFilter,
  DailySortOrder,
  MemberBalanceFilter,
  MemberSortOrder,
  filterAndSortDailyRows,
  filterAndSortMembers,
} from "@/lib/table-filters";
import { formatBDT, formatDate, getTodayInDhaka, getPresetDateRange, DatePreset } from "@/lib/date";
import { downloadCSV } from "@/lib/csv";
import { DailyLedgerRow, GroupAggregateReport, GroupSummary, MealEntryCoverage, MemberSummary, UserRole } from "@/types";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function ReportsPage() {
  const { userRole: contextRole } = useRealtime();
  const resolvedInitialRole: UserRole = contextRole || "admin";

  // Filter range
  const today = getTodayInDhaka();
  const firstDayOfMonth = today.slice(0, 8) + "01";
  const [startDate, setStartDate] = React.useState(firstDayOfMonth);
  const [endDate, setEndDate] = React.useState(today);
  const [dailySortOrder, setDailySortOrder] = React.useState<DailySortOrder>("newest");
  const [dailyActivityFilter, setDailyActivityFilter] = React.useState<DailyActivityFilter>("all");
  const [dailySearch, setDailySearch] = React.useState("");
  const [memberStatusFilter, setMemberStatusFilter] = React.useState<MemberBalanceFilter>("all");
  const [memberSortOrder, setMemberSortOrder] = React.useState<MemberSortOrder>("name_asc");
  const [memberSearch, setMemberSearch] = React.useState("");

  const [userRole, setUserRole] = React.useState<UserRole>(resolvedInitialRole);
  const [ledgerRows, setLedgerRows] = React.useState<DailyLedgerRow[]>(() => {
    if (resolvedInitialRole === "group_ledger_viewer") {
      const agg = getCachedItem<GroupAggregateReport>(`group_aggregate_${firstDayOfMonth}_${today}`);
      return agg
        ? agg.daily_rows.map((r) => ({
            meal_date: r.meal_date,
            day_name: r.day_name,
            is_friday: r.is_friday,
            lunch_count: r.lunch_count,
            dinner_count: r.dinner_count,
            total_meals: r.total_meals,
            total_cost: r.total_cost,
            active_members_ate: 0,
          }))
        : [];
    }
    return getCachedItem<DailyLedgerRow[]>(`daily_ledger_${firstDayOfMonth}_${today}`) || [];
  });
  const [memberSummaries, setMemberSummaries] = React.useState<MemberSummary[]>(() => {
    if (resolvedInitialRole === "group_ledger_viewer") return [];
    return getCachedItem<GroupSummary>("group_summary")?.member_summaries || [];
  });
  const [groupLifetimeDeposits, setGroupLifetimeDeposits] = React.useState<number>(() => {
    if (resolvedInitialRole === "group_ledger_viewer") {
      return getCachedItem<GroupAggregateReport>(`group_aggregate_${firstDayOfMonth}_${today}`)?.lifetime.total_deposits || 0;
    }
    const sum = getCachedItem<GroupSummary>("group_summary");
    return sum ? sum.total_group_deposit + (sum.total_group_adjustment ?? 0) : 0;
  });
  const [groupLifetimeExpenses, setGroupLifetimeExpenses] = React.useState<number>(() => {
    if (resolvedInitialRole === "group_ledger_viewer") {
      return getCachedItem<GroupAggregateReport>(`group_aggregate_${firstDayOfMonth}_${today}`)?.lifetime.total_expenses || 0;
    }
    return getCachedItem<GroupSummary>("group_summary")?.total_group_expense || 0;
  });
  const [mealCoverage, setMealCoverage] = React.useState<MealEntryCoverage | null>(() => {
    if (resolvedInitialRole !== "admin") return null;
    return getCachedItem<MealEntryCoverage>("meal_coverage");
  });

  React.useEffect(() => {
    async function fetchReportData() {
      try {
        const supabase = createClient();
        let role: UserRole | undefined = contextRole;
        if (!role) {
          const profile = await getCurrentUserProfile(supabase);
          role = profile?.role || "admin";
        }
        setUserRole(role);

        if (role === "group_ledger_viewer") {
          // Hydrate cached range immediately if available
          const cachedAgg = getCachedItem<GroupAggregateReport>(
            `group_aggregate_${startDate || "all"}_${endDate || "all"}`
          );
          if (cachedAgg) {
            setLedgerRows(
              cachedAgg.daily_rows.map((r) => ({
                meal_date: r.meal_date,
                day_name: r.day_name,
                is_friday: r.is_friday,
                lunch_count: r.lunch_count,
                dinner_count: r.dinner_count,
                total_meals: r.total_meals,
                total_cost: r.total_cost,
                active_members_ate: 0,
              }))
            );
            setGroupLifetimeDeposits(cachedAgg.lifetime.total_deposits);
            setGroupLifetimeExpenses(cachedAgg.lifetime.total_expenses);
          }

          // Strictly aggregate-only query for Group Ledger Viewer
          const agg = await getGroupAggregateLedger(supabase, startDate || undefined, endDate || undefined);
          const mappedRows: DailyLedgerRow[] = agg.daily_rows.map((r) => ({
            meal_date: r.meal_date,
            day_name: r.day_name,
            is_friday: r.is_friday,
            lunch_count: r.lunch_count,
            dinner_count: r.dinner_count,
            total_meals: r.total_meals,
            total_cost: r.total_cost,
            active_members_ate: 0,
          }));
          setLedgerRows(mappedRows);
          setGroupLifetimeDeposits(agg.lifetime.total_deposits);
          setGroupLifetimeExpenses(agg.lifetime.total_expenses);
        } else {
          const cachedLedger = getCachedItem<DailyLedgerRow[]>(
            `daily_ledger_${startDate || "all"}_${endDate || "all"}`
          );
          const cachedSum = getCachedItem<GroupSummary>("group_summary");
          if (cachedLedger) setLedgerRows(cachedLedger);
          if (cachedSum) {
            setMemberSummaries(cachedSum.member_summaries);
            setGroupLifetimeDeposits(cachedSum.total_group_deposit + (cachedSum.total_group_adjustment ?? 0));
            setGroupLifetimeExpenses(cachedSum.total_group_expense);
          }

          const [ledgerData, summaryData, coverageData] = await Promise.all([
            getDailyLedger(supabase, startDate || undefined, endDate || undefined),
            getGroupSummary(supabase),
            getMealEntryCoverage(supabase),
          ]);

          setLedgerRows(ledgerData);
          setMemberSummaries(summaryData.member_summaries);
          setGroupLifetimeDeposits(summaryData.total_group_deposit + (summaryData.total_group_adjustment ?? 0));
          setGroupLifetimeExpenses(summaryData.total_group_expense);
          setMealCoverage(coverageData);
        }
      } catch (err: unknown) {
        toast.error("Failed to load report data: " + (err instanceof Error ? err.message : ""));
      }
    }

    fetchReportData();
  }, [contextRole, startDate, endDate]);

  // Filtered & sorted rows (keeping current newest/A-Z defaults selected)
  const filteredLedgerRows = React.useMemo(() => {
    return filterAndSortDailyRows(ledgerRows, {
      sortOrder: dailySortOrder,
      activityFilter: dailyActivityFilter,
      searchQuery: dailySearch,
    });
  }, [ledgerRows, dailySortOrder, dailyActivityFilter, dailySearch]);

  const filteredMemberSummaries = React.useMemo(() => {
    return filterAndSortMembers(memberSummaries, {
      sortOrder: memberSortOrder,
      statusFilter: memberStatusFilter,
      searchQuery: memberSearch,
      getBalance: (m) => m.balance,
      getCost: (m) => m.total_meal_cost,
      getMeals: (m) => m.total_meals,
    });
  }, [memberSummaries, memberSortOrder, memberStatusFilter, memberSearch]);

  // Calculations for filtered range
  const totalMeals = ledgerRows.reduce((acc, r) => acc + r.total_meals, 0);
  const totalLunch = ledgerRows.reduce((acc, r) => acc + r.lunch_count, 0);
  const totalDinner = ledgerRows.reduce((acc, r) => acc + r.dinner_count, 0);
  const totalMealExpense = ledgerRows.reduce((acc, r) => acc + r.total_cost, 0);

  // Group balance
  const totalDeposits = groupLifetimeDeposits;
  const totalNetBalance = groupLifetimeDeposits - groupLifetimeExpenses;

  const periodSkippedDates = React.useMemo(() => {
    if (userRole !== "admin") return [];
    return getSkippedDatesInRange(mealCoverage, startDate || undefined, endDate || undefined);
  }, [userRole, mealCoverage, startDate, endDate]);

  // Export Complete Report CSV
  const handleExportFullCSV = () => {
    if (filteredLedgerRows.length === 0) {
      toast.info("No records to export for this period.");
      return;
    }

    const mealHeaders = [
      "Date",
      "Weekday",
      "Friday",
      "Lunch Meals",
      "Dinner Meals",
      "Total Meals",
      "Cost (BDT)",
    ];

    const mealRows = filteredLedgerRows.map((r) => [
      r.meal_date,
      r.day_name,
      r.is_friday ? "Yes" : "No",
      r.lunch_count,
      r.dinner_count,
      r.total_meals,
      r.total_cost,
    ]);

    downloadCSV(`mill-report-${startDate}-to-${endDate}`, mealHeaders, mealRows);
    toast.success("Report CSV downloaded.");
  };

  // Export Member Balances CSV
  const handleExportMemberBalancesCSV = () => {
    if (filteredMemberSummaries.length === 0) {
      toast.info("No member data to export.");
      return;
    }

    const headers = [
      "Member Name",
      "Status",
      "Total Meals",
      "Total Lunch",
      "Total Dinner",
      "Total Meal Cost (BDT)",
      "Total Deposited (BDT)",
      "Initial Balance (BDT)",
      "Current Balance (BDT)",
    ];

    const rows = filteredMemberSummaries.map((m) => [
      m.name,
      m.status,
      m.total_meals,
      m.total_lunch,
      m.total_dinner,
      m.total_meal_cost,
      m.total_deposited,
      m.initial_balance ?? 0,
      m.balance,
    ]);

    downloadCSV("member-financial-summaries", headers, rows);
    toast.success("Member summaries CSV downloaded.");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="History & Reports"
        description="Comprehensive expense analysis, monthly statistics, and audit reports."
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {userRole === "admin" && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportMemberBalancesCSV}
                className="gap-2 text-xs flex-1 sm:flex-initial h-9"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Export Member Balances</span>
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={handleExportFullCSV}
              className="gap-2 text-xs flex-1 sm:flex-initial h-9"
            >
              <Download className="h-4 w-4" />
              <span>Export Period Meals</span>
            </Button>
          </div>
        }
      />

      {/* Date Filter Card */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 text-xs scrollbar-none">
            <span className="text-xs font-semibold text-muted-foreground mr-1 flex items-center gap-1 shrink-0">
              <Filter className="h-3.5 w-3.5" />
              <span>Period:</span>
            </span>
            <button
              type="button"
              onClick={() => {
                const r = getPresetDateRange("this_week");
                setStartDate(r.startDate);
                setEndDate(r.endDate);
              }}
              className="px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer shrink-0 bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => {
                const r = getPresetDateRange("this_month");
                setStartDate(r.startDate);
                setEndDate(r.endDate);
              }}
              className="px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer shrink-0 bg-primary text-primary-foreground shadow-2xs"
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => {
                const r = getPresetDateRange("last_month");
                setStartDate(r.startDate);
                setEndDate(r.endDate);
              }}
              className="px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer shrink-0 bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Last Month
            </button>
            <button
              type="button"
              onClick={() => {
                setStartDate("");
                setEndDate("");
              }}
              className="px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer shrink-0 bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              All Time
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 pt-2 border-t border-border/60">
            <div className="space-y-1 flex-1 sm:flex-initial">
              <Label htmlFor="rep-start" className="text-xs">From Date</Label>
              <Input
                id="rep-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-9 text-xs w-full sm:w-auto"
              />
            </div>
            <div className="space-y-1 flex-1 sm:flex-initial">
              <Label htmlFor="rep-end" className="text-xs">To Date</Label>
              <Input
                id="rep-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-9 text-xs w-full sm:w-auto"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setStartDate("");
                setEndDate("");
              }}
              className="h-9 text-xs w-full sm:w-auto gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset to All</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Period Statistics Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <div className="p-3.5 sm:p-4 bg-card rounded-xl border border-border">
          <span className="text-[10px] font-semibold uppercase text-muted-foreground truncate block">
            Total Meals
          </span>
          <p className="text-lg sm:text-xl font-bold text-foreground mt-1 truncate">{totalMeals}</p>
        </div>
        <div className="p-3.5 sm:p-4 bg-card rounded-xl border border-border">
          <span className="text-[10px] font-semibold uppercase text-muted-foreground truncate block">
            Total Lunch
          </span>
          <p className="text-lg sm:text-xl font-bold text-amber-600 dark:text-amber-400 mt-1 truncate">
            {totalLunch}
          </p>
        </div>
        <div className="p-3.5 sm:p-4 bg-card rounded-xl border border-border">
          <span className="text-[10px] font-semibold uppercase text-muted-foreground truncate block">
            Total Dinner
          </span>
          <p className="text-lg sm:text-xl font-bold text-indigo-500 mt-1 truncate">{totalDinner}</p>
        </div>
        <div className="p-3.5 sm:p-4 bg-card rounded-xl border border-border">
          <span className="text-[10px] font-semibold uppercase text-muted-foreground truncate block">
            Meal Expense
          </span>
          <p className="text-lg sm:text-xl font-bold text-rose-600 dark:text-rose-400 mt-1 truncate">
            {formatBDT(totalMealExpense)}
          </p>
        </div>
        <div className="p-3.5 sm:p-4 bg-card rounded-xl border border-border">
          <span className="text-[10px] font-semibold uppercase text-muted-foreground truncate block">
            Total Deposits
          </span>
          <p className="text-lg sm:text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 truncate">
            {formatBDT(totalDeposits)}
          </p>
        </div>
        <div className="p-3.5 sm:p-4 bg-card rounded-xl border border-border">
          <span className="text-[10px] font-semibold uppercase text-muted-foreground truncate block">
            Net Balance
          </span>
          <p
            className={`text-lg sm:text-xl font-bold mt-1 truncate ${
              totalNetBalance >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-destructive"
            }`}
          >
            {formatBDT(totalNetBalance)}
          </p>
        </div>
      </div>

      {/* Member Financial Totals Table (Admin Only) */}
      {userRole === "admin" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Member Financial Standing (All-Time Audit)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {memberSummaries.length > 0 && (
              <MemberTableFilterBar
                statusFilter={memberStatusFilter}
                onStatusChange={setMemberStatusFilter}
                sortOrder={memberSortOrder}
                onSortChange={setMemberSortOrder}
                searchQuery={memberSearch}
                onSearchChange={setMemberSearch}
                totalCount={memberSummaries.length}
                filteredCount={filteredMemberSummaries.length}
              />
            )}
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase bg-muted/50 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4 text-center">Meals Eaten</th>
                    <th className="py-3 px-4 text-right">Total Meal Cost</th>
                    <th className="py-3 px-4 text-right">Total Deposited</th>
                    <th className="py-3 px-4 text-right">Current Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredMemberSummaries.map((m) => (
                    <tr key={m.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4 font-semibold text-foreground">{m.name}</td>
                      <td className="py-3 px-4 text-center font-medium">{m.total_meals}</td>
                      <td className="py-3 px-4 text-right text-muted-foreground">
                        {formatBDT(m.total_meal_cost)}
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-emerald-600 dark:text-emerald-400">
                        {formatBDT(m.total_deposited)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-bold ${
                          m.balance >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-destructive"
                        }`}
                      >
                        {formatBDT(m.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Phone Cards View */}
            <div className="md:hidden space-y-2.5">
              {filteredMemberSummaries.map((m) => {
                const isPositive = m.balance >= 0;
                return (
                  <div
                    key={m.id}
                    className="p-3.5 rounded-xl border border-border bg-card/60 shadow-2xs space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-foreground text-sm">{m.name}</span>
                      <span
                        className={`text-sm font-bold ${
                          isPositive
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-destructive"
                        }`}
                      >
                        {formatBDT(m.balance)}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 p-2 rounded-lg bg-muted/40 text-xs text-center border border-border/40">
                      <div>
                        <span className="text-[10px] text-muted-foreground block">Meals</span>
                        <span className="font-semibold text-foreground">{m.total_meals}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground block">Cost</span>
                        <span className="font-semibold text-muted-foreground">{formatBDT(m.total_meal_cost)}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground block">Deposited</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">{formatBDT(m.total_deposited)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Skipped Dates Alert for Admin inside Period */}
      {userRole === "admin" && periodSkippedDates.length > 0 && (
        <SkippedMealsBanner
          skippedDates={periodSkippedDates}
          isTodayEntered={mealCoverage?.is_today_entered ?? true}
          todayDate={mealCoverage?.today_date}
          compact={true}
        />
      )}

      {/* Aggregate Daily Table (Viewer & Admin) */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">Daily Meal Ledger Audit (Period Log)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {ledgerRows.length > 0 && (
            <DailyTableFilterBar
              sortOrder={dailySortOrder}
              onSortChange={setDailySortOrder}
              activityFilter={dailyActivityFilter}
              onActivityChange={setDailyActivityFilter}
              searchQuery={dailySearch}
              onSearchChange={setDailySearch}
              hasPaymentsFilter={false}
              totalCount={ledgerRows.length}
              filteredCount={filteredLedgerRows.length}
            />
          )}
          {/* Desktop Table View */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-border text-muted-foreground uppercase text-[10px] font-semibold">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Day</th>
                  <th className="py-2.5 px-3 text-center">Lunch</th>
                  <th className="py-2.5 px-3 text-center">Dinner</th>
                  <th className="py-2.5 px-3 text-center">Total Meals</th>
                  <th className="py-2.5 px-3 text-right">Total Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredLedgerRows.map((r) => (
                  <tr key={r.meal_date} className="hover:bg-muted/30 transition-colors">
                    <td className="py-2.5 px-3 font-medium text-foreground">{r.meal_date}</td>
                    <td className="py-2.5 px-3 text-muted-foreground">{r.day_name}</td>
                    <td className="py-2.5 px-3 text-center">{r.lunch_count}</td>
                    <td className="py-2.5 px-3 text-center">{r.dinner_count}</td>
                    <td className="py-2.5 px-3 text-center font-bold text-foreground">{r.total_meals}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-foreground">{formatBDT(r.total_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Phone Cards View */}
          <div className="sm:hidden space-y-2">
            {filteredLedgerRows.map((r) => (
              <div
                key={r.meal_date}
                className="p-3 rounded-xl border border-border bg-card/60 shadow-2xs space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <span>{r.meal_date}</span>
                    <span className="text-[11px] font-normal text-muted-foreground">({r.day_name})</span>
                  </div>
                  <span className="font-bold text-sm text-foreground">
                    {formatBDT(r.total_cost)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{r.total_meals} meals</span>
                  <span>Lunch: {r.lunch_count} • Dinner: {r.dinner_count}</span>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
