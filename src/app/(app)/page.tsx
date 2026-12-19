import { Suspense } from "react";
import { redirect } from "next/navigation";
import {
  createClient,
  getAuthenticatedUser,
  getServerCurrentUserProfile,
} from "@/lib/supabase/server";
import {
  getDashboardData,
  getMemberPersonalStatement,
  computeMealEntryCoverage,
} from "@/lib/services";
import { getTodayInDhaka } from "@/lib/date";
import { Deposit, MealEntry, GroupSummary, UserRole, MealEntryCoverage } from "@/types";
import { MemberDashboard } from "@/components/dashboard/member-dashboard";
import { GroupLedgerViewerDashboard } from "@/components/dashboard/viewer-dashboard";
import { AdminDashboard } from "@/components/dashboard/admin-dashboard";
import { computeGroupAggregateReport } from "@/lib/aggregate-server";
import DashboardLoading from "./loading";

async function DashboardDataSection({
  role,
  memberId,
  ssrNonce,
}: {
  role: UserRole;
  memberId: string | null;
  ssrNonce: string;
}) {
  const supabase = await createClient();

  if (role === "member") {
    let statement = null;
    if (memberId) {
      statement = await getMemberPersonalStatement(supabase, memberId);
    }
    if (statement) {
      return <MemberDashboard initialData={statement} ssrNonce={ssrNonce} />;
    }
  }

  if (role === "group_ledger_viewer") {
    const aggregateReport = await computeGroupAggregateReport();
    return <GroupLedgerViewerDashboard initialReport={aggregateReport} ssrNonce={ssrNonce} />;
  }

  let summary: GroupSummary;
  let recentDeposits: Deposit[] = [];
  let todayMeals: MealEntry[] = [];
  let mealCoverage: MealEntryCoverage;
  let isTableMissing = false;

  try {
    const data = await getDashboardData(supabase);
    summary = data.summary;
    recentDeposits = data.recentDeposits;
    todayMeals = data.todayMeals;
    mealCoverage = data.mealCoverage;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("does not exist") || msg.includes("PGRST205") || msg.includes("schema cache")) {
      isTableMissing = true;
    }
    const fallbackToday = getTodayInDhaka();
    summary = {
      today_date: fallbackToday,
      today_total_meals: 0,
      today_total_cost: 0,
      today_lunch_count: 0,
      today_dinner_count: 0,
      total_group_deposit: 0,
      total_group_expense: 0,
      remaining_group_balance: 0,
      active_members_count: 0,
      total_members_count: 0,
      member_summaries: [],
    };
    mealCoverage = computeMealEntryCoverage([], fallbackToday);
  }

  return (
    <AdminDashboard
      initialSummary={summary}
      initialRecentDeposits={recentDeposits}
      initialTodayMeals={todayMeals}
      initialMealCoverage={mealCoverage}
      isTableMissing={isTableMissing}
      ssrNonce={ssrNonce}
    />
  );
}

export default async function DashboardPage() {
  const ssrNonce = crypto.randomUUID();
  const supabase = await createClient();
  const user = await getAuthenticatedUser(supabase);

  if (!user) {
    redirect("/login");
  }

  // Reuses the per-request memoized profile lookup already executed in AppLayout
  const profile = await getServerCurrentUserProfile(supabase, user);

  return (
    <Suspense fallback={<DashboardLoading />}>
      <DashboardDataSection
        role={profile?.role || "admin"}
        memberId={profile?.member_id || null}
        ssrNonce={ssrNonce}
      />
    </Suspense>
  );
}
