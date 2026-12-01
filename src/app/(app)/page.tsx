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
} from "@/lib/services";
import { Deposit, MealEntry, GroupSummary, UserRole } from "@/types";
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
  let isTableMissing = false;

  try {
    const data = await getDashboardData(supabase);
    summary = data.summary;
    recentDeposits = data.recentDeposits;
    todayMeals = data.todayMeals;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("does not exist") || msg.includes("PGRST205") || msg.includes("schema cache")) {
      isTableMissing = true;
    }
    summary = {
      today_date: new Date().toISOString().split("T")[0],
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
  }

  return (
    <AdminDashboard
      initialSummary={summary}
      initialRecentDeposits={recentDeposits}
      initialTodayMeals={todayMeals}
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
