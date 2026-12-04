import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { executeWeeklyReportDispatch, getDateRange, getWeeklyPeriod } from "@/lib/report-dispatcher";
import { acquireWeeklyCronLock, completeWeeklyCronLock, releaseWeeklyCronLock } from "@/lib/cron-lock";
import {
  formatReadableDate,
  getDayName,
  renderGroupLedgerViewerEmailHtml,
  renderGroupLedgerViewerEmailText,
  renderMemberStatementHtml,
  renderMemberStatementText,
} from "@/lib/email-statement";
import { getTodayInDhaka } from "@/lib/date";
import { purgeExpiredTrashItems } from "@/lib/trash";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const REPORT_SHARED_SECRET =
  process.env.REPORT_SHARED_SECRET || "mill_sec_9e21a4f08c3d7b6a12e5f804";

function buildTestPreviewReports(targetEmail: string) {
  const { startDate, endDate } = getWeeklyPeriod(getTodayInDhaka());
  const days = getDateRange(startDate, endDate);

  const dailyBreakdown = days.map((date) => {
    const dayName = getDayName(date);
    const isFri = dayName === "Friday";
    return {
      date,
      dayName,
      lunch: 1,
      dinner: isFri ? 0 : 1,
      totalMeals: isFri ? 1 : 2,
      cost: 120,
    };
  });

  const totalPeriodMeals = dailyBreakdown.reduce((acc, d) => acc + d.totalMeals, 0);
  const totalPeriodCost = dailyBreakdown.reduce((acc, d) => acc + d.cost, 0);

  const memberParams = {
    periodType: "week" as const,
    periodTitle: "সাপ্তাহিক মিল ও ব্যালেন্স বিবরণী [টেস্ট]",
    periodSubtitle: `সাপ্তাহিক হিসাব: ${formatReadableDate(startDate)} থেকে ${formatReadableDate(endDate)}`,
    startDate,
    endDate,
    memberName: "Administrator Preview",
    recipientEmail: targetEmail,
    dailyBreakdown,
    totalPeriodMeals,
    totalPeriodCost,
    totalPeriodDeposits: 1000,
    openingBalance: 420,
    periodDepositsList: [
      {
        date: startDate,
        amount: 1000,
        note: "নমুনা জমা (Sample Deposit)",
      },
    ],
    initialBalance: 420,
    lifetimeDeposits: 5000,
    lifetimeCost: 4200,
    currentBalance: 420 + 1000 - totalPeriodCost,
    appName: "Mealora [TEST PREVIEW]",
  };

  const groupParams = {
    appName: "Mealora [TEST PREVIEW]",
    startDate,
    endDate,
    dailyGroupBreakdown: dailyBreakdown.map((d) => ({
      date: d.date,
      dayName: d.dayName,
      lunchCount: 4,
      dinnerCount: d.dayName === "Friday" ? 0 : 4,
      totalMeals: d.dayName === "Friday" ? 4 : 8,
      totalCost: 480,
    })),
    totalPeriodMeals: totalPeriodMeals * 4,
    totalPeriodLunch: 28,
    totalPeriodDinner: 24,
    totalPeriodCost: totalPeriodCost * 4,
    totalPeriodDeposits: 4000,
    lifetimeDeposits: 20000,
    lifetimeCost: 16800,
    initialBalance: 0,
    currentGroupBalance: 3200,
    activeMembersCount: 4,
    periodDepositsList: [],
  };

  return {
    period: { startDate, endDate },
    reports: [
      {
        recipient_type: "test",
        recipient_email: targetEmail,
        member_name: "Test Member Preview",
        subject: `[TEST] Mealora Weekly Statement: ${formatReadableDate(startDate)} - ${formatReadableDate(endDate)}`,
        textBody: renderMemberStatementText(memberParams),
        htmlBody: renderMemberStatementHtml(memberParams),
      },
      {
        recipient_type: "test",
        recipient_email: targetEmail,
        member_name: "Test Group Ledger Preview",
        subject: `[TEST] Mealora Group Ledger: ${formatReadableDate(startDate)} - ${formatReadableDate(endDate)}`,
        textBody: renderGroupLedgerViewerEmailText(groupParams),
        htmlBody: renderGroupLedgerViewerEmailHtml(groupParams),
      },
    ],
  };
}

async function handleCron(req: Request) {
  try {
    const url = new URL(req.url);
    const searchParams = url.searchParams;
    const isVercelCron = Boolean(req.headers.get("x-vercel-cron"));
    const providedSecret =
      searchParams.get("secret") ||
      req.headers.get("x-report-secret") ||
      (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");

    const isSecretAuthorized = providedSecret === REPORT_SHARED_SECRET;
    const isForce = searchParams.get("force") === "true";
    const mode = searchParams.get("mode");

    // Only allow Vercel Cron or authenticated secret calls
    if (!isVercelCron && !isSecretAuthorized && process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Unauthorized: Invalid or missing cron authentication." },
        { status: 401 }
      );
    }

    // Optional preview mode for Google Apps Script sendTestEmail()
    if (mode === "test") {
      if (!isSecretAuthorized && process.env.NODE_ENV === "production") {
        return NextResponse.json({ error: "Unauthorized test preview call." }, { status: 401 });
      }
      const testEmail = (searchParams.get("testEmail") || "admin@mill.local").trim();
      const preview = buildTestPreviewReports(testEmail);
      return NextResponse.json({
        success: true,
        mode: "test",
        period: preview.period,
        reports: preview.reports,
      });
    }

    const supabase = createAdminClient();

    // Always purge Trash items past their 10-day retention window
    const purgedTrashCount = await purgeExpiredTrashItems(supabase);

    // 1. Fetch scheduling settings
    const { data: settings, error: settingsError } = await supabase
      .from("settings")
      .select("*")
      .eq("id", 1)
      .single();

    if (settingsError || !settings) {
      return NextResponse.json(
        { error: `Failed to load settings: ${settingsError?.message || "Not found"}` },
        { status: 500 }
      );
    }

    // Safety lock check: if disabled in web settings, exit safely without dispatching
    if (!settings.auto_email_enabled && !isForce) {
      return NextResponse.json({
        status: "paused",
        message: "Automatic weekly email reporting is paused in Admin Settings (Safety Lock Active).",
        auto_email_enabled: false,
        purgedTrashCount,
      });
    }

    // 2. Compute current Bangladesh Asia/Dhaka time (UTC+6) accurately using Intl.DateTimeFormat
    const now = new Date();
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Dhaka",
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const parts = dtf.formatToParts(now);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || "";

    const currentDayName = getPart("weekday"); // "Saturday", "Friday", etc.
    const currentHour = (parseInt(getPart("hour"), 10) || 0) % 24;
    const currentMinute = parseInt(getPart("minute"), 10) || 0;
    const currentYear = parseInt(getPart("year"), 10) || now.getUTCFullYear();
    const currentMonth = parseInt(getPart("month"), 10) || now.getUTCMonth() + 1;
    const currentDay = parseInt(getPart("day"), 10) || now.getUTCDate();
    const currentTimeInMinutes = currentHour * 60 + currentMinute;

    const scheduledDay = (settings.weekly_report_day || "Friday").trim();
    const scheduledTimeStr = (settings.weekly_report_time || "20:00").trim();
    const [schedH, schedM] = scheduledTimeStr.split(":").map(Number);
    const scheduledHour = isNaN(schedH) ? 20 : schedH;
    const scheduledMin = isNaN(schedM) ? 0 : schedM;
    const scheduledTimeInMinutes = scheduledHour * 60 + scheduledMin;

    const currentTimeFormatted = `${String(currentHour).padStart(2, "0")}:${String(currentMinute).padStart(2, "0")}`;
    const currentDateDhaka = `${currentYear}-${String(currentMonth).padStart(2, "0")}-${String(currentDay).padStart(2, "0")}`;
    const scheduledTimeKey = `${String(scheduledHour).padStart(2, "0")}-${String(scheduledMin).padStart(2, "0")}`;
    const slotLockKey = `${currentDateDhaka}-${scheduledTimeKey}`;

    // 3. Day Check (unless force is requested)
    if (!isForce && currentDayName.toLowerCase() !== scheduledDay.toLowerCase()) {
      return NextResponse.json({
        status: "waiting",
        message: `Today is ${currentDayName}. Reports are scheduled for ${scheduledDay} at ${scheduledTimeStr}.`,
        currentTimeDhaka: `${currentDayName} ${currentTimeFormatted}`,
        scheduledDay,
        scheduledTime: scheduledTimeStr,
      });
    }

    // 4. Time Check: Has the scheduled time arrived today?
    if (!isForce && currentTimeInMinutes < scheduledTimeInMinutes) {
      return NextResponse.json({
        status: "waiting",
        message: `Current Dhaka time (${currentTimeFormatted}) is before the scheduled time (${scheduledTimeStr}).`,
        currentTimeDhaka: currentTimeFormatted,
        scheduledTime: scheduledTimeStr,
      });
    }

    // 5. Check if today's dispatch for the current scheduled time slot has already run.
    // Using scheduledIsoString allows rescheduling to a new later time on the same day.
    // Asia/Dhaka is UTC+6
    const scheduledUtcMs = Date.UTC(
      currentYear,
      currentMonth - 1,
      currentDay,
      scheduledHour - 6,
      scheduledMin,
      0
    );
    const scheduledIsoString = new Date(scheduledUtcMs).toISOString();

    const { data: recentLogs } = await supabase
      .from("email_logs")
      .select("id, recipient_email, recipient_type, status, created_at, metadata")
      .eq("status", "sent")
      .gte("created_at", scheduledIsoString);

    // Block duplicate sends for the active scheduled slot (ignore on-demand single statements)
    const alreadyDispatchedForSlot = (recentLogs || []).filter((log) => {
      const meta = log.metadata as {
        is_weekly_batch?: boolean;
        is_on_demand_single?: boolean;
      } | null;
      if (!meta || meta.is_on_demand_single) {
        return false;
      }
      return meta.is_weekly_batch === true;
    });

    if (!isForce && alreadyDispatchedForSlot.length > 0) {
      return NextResponse.json({
        status: "already_completed_today",
        message: `Today's scheduled weekly report for ${scheduledDay} at ${scheduledTimeStr} was already dispatched (${alreadyDispatchedForSlot.length} emails delivered).`,
        scheduledDay,
        scheduledTime: scheduledTimeStr,
        currentTimeDhaka: currentTimeFormatted,
        sentCount: alreadyDispatchedForSlot.length,
      });
    }

    // 6. Acquire atomic per-slot distributed lock so concurrent cron callers cannot double-send
    const lock = isForce ? null : await acquireWeeklyCronLock(supabase, slotLockKey);
    if (lock && !lock.acquired) {
      const status =
        lock.reason === "already_completed" ? "already_completed_today" : "already_in_progress";
      return NextResponse.json({
        status,
        message:
          lock.reason === "already_completed"
            ? `Today's scheduled weekly report for ${scheduledDay} at ${scheduledTimeStr} was already completed.`
            : "Weekly report dispatch is currently in progress from another trigger.",
        scheduledDay,
        scheduledTime: scheduledTimeStr,
        currentTimeDhaka: currentTimeFormatted,
      });
    }

    // 7. Time has arrived and lock is held -> DISPATCH!
    try {
      const result = await executeWeeklyReportDispatch({
        force: isForce,
        isManual: false,
        skipAlreadySentSinceIso: isForce ? undefined : scheduledIsoString,
        supabaseClient: supabase,
      });

      if (lock) {
        await completeWeeklyCronLock(supabase, lock.lockPath, lock.acquiredAt, result.sentCount);
      }

      return NextResponse.json({
        status: "dispatched",
        message: result.message,
        sentCount: result.sentCount,
        skippedCount: result.skippedCount,
        failedCount: result.failedCount,
        period: result.period,
        scheduledTime: scheduledTimeStr,
        dispatchedAtDhaka: currentTimeFormatted,
        details: result.details,
      });
    } catch (dispatchErr) {
      if (lock) {
        await releaseWeeklyCronLock(supabase, lock.lockPath);
      }
      throw dispatchErr;
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Internal cron error";
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return handleCron(req);
}

export async function POST(req: Request) {
  return handleCron(req);
}
