"use client";

import * as React from "react";
import {
  Mail,
  Clock,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RotateCw,
  ExternalLink,
  Send,
  Users,
  Power,
  Search,
  Sparkles,
  Info,
  Calendar,
  Check,
  X,
  Trash2,
  Edit2,
  Save,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getMembers,
  getSettings,
  updateSettings,
  getEmailLogs,
  invalidateCache,
  getCachedItem,
} from "@/lib/services";
import { useRealtimeSync } from "@/hooks/use-realtime-sync";
import { PageHeader } from "@/components/layout/page-header";
import { ReadOnlyBanner } from "@/components/shared/read-only-banner";
import { usePermissions } from "@/components/providers/permissions-provider";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatDate,
  getPresetDateRange,
  DatePreset,
  formatBanglaTime,
  formatTime12Hour,
  getBanglaWeekdayName,
} from "@/lib/date";
import { Member, Settings, EmailLog } from "@/types";
import { DepositSortControls } from "@/components/shared/table-filter-bar";
import { DateDirection } from "@/lib/table-filters";
import { toast } from "sonner";

export default function EmailReportsPage() {
  const { canEdit, isReadOnly } = usePermissions();
  const canEditEmailReports = canEdit("email_reports");
  const readOnlyEmailReports = isReadOnly("email_reports");
  const cachedSettings = React.useMemo(() => getCachedItem<Settings>("settings"), []);
  const [members, setMembers] = React.useState<Member[]>(() => {
    return getCachedItem<Member[]>("members") || [];
  });
  const [settings, setSettings] = React.useState<Settings | null>(() => cachedSettings);
  const [logs, setLogs] = React.useState<EmailLog[]>(() => {
    return (getCachedItem<EmailLog[]>("email_logs_100") as EmailLog[] | null) || [];
  });
  const [isLoading, setIsLoading] = React.useState(() => {
    return !(
      getCachedItem<Member[]>("members") &&
      cachedSettings &&
      getCachedItem<EmailLog[]>("email_logs_100")
    );
  });
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  // Toggle & inline schedule editor states
  const [isToggling, setIsToggling] = React.useState(false);
  const [isEditingSchedule, setIsEditingSchedule] = React.useState(false);
  const [scheduleDayInput, setScheduleDayInput] = React.useState(() => cachedSettings?.weekly_report_day || "Friday");
  const [scheduleTimeInput, setScheduleTimeInput] = React.useState(() => cachedSettings?.weekly_report_time || "20:00");
  const [isSavingSchedule, setIsSavingSchedule] = React.useState(false);

  // Manual trigger states
  const [isDispatching, setIsDispatching] = React.useState(false);
  const [isTesting, setIsTesting] = React.useState(false);
  const [testEmail, setTestEmail] = React.useState<string>("mostofarahmantuhin2006@gmail.com");
  const [showConfirmDispatch, setShowConfirmDispatch] = React.useState(false);
  const [forceReSend, setForceReSend] = React.useState<boolean>(true);

  // On-demand single member statement dispatch state
  const [selectedMemberId, setSelectedMemberId] = React.useState<string>("");
  const [singleTargetEmail, setSingleTargetEmail] = React.useState<string>("");
  const [singlePreset, setSinglePreset] = React.useState<DatePreset | "custom" | "month">("month");
  const [singleMonth, setSingleMonth] = React.useState<number>(() => {
    const today = new Date();
    return today.getMonth() + 1;
  });
  const [singleYear, setSingleYear] = React.useState<number>(() => {
    return new Date().getFullYear();
  });
  const [singleStartDate, setSingleStartDate] = React.useState("");
  const [singleEndDate, setSingleEndDate] = React.useState("");
  const [isSendingSingle, setIsSendingSingle] = React.useState(false);

  // Initialize dates
  React.useEffect(() => {
    const r = getPresetDateRange("this_month");
    setSingleStartDate(r.startDate);
    setSingleEndDate(r.endDate);
  }, []);

  const handleSinglePreset = (preset: DatePreset | "month") => {
    setSinglePreset(preset);
    if (preset === "all") {
      setSingleStartDate("");
      setSingleEndDate("");
    } else if (preset === "month") {
      const lastDay = new Date(singleYear, singleMonth, 0).getDate();
      setSingleStartDate(`${singleYear}-${String(singleMonth).padStart(2, "0")}-01`);
      setSingleEndDate(`${singleYear}-${String(singleMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`);
    } else {
      const r = getPresetDateRange(preset);
      setSingleStartDate(r.startDate);
      setSingleEndDate(r.endDate);
    }
  };

  const handleSendSingleStatement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMemberId) {
      toast.error("Please select a member.");
      return;
    }
    const targetM = members.find((m) => m.id === selectedMemberId);
    const destEmail = singleTargetEmail.trim() || targetM?.email?.trim() || "";
    if (!destEmail) {
      toast.error(`Please enter a valid recipient email address for ${targetM?.name || "this member"}.`);
      return;
    }

    try {
      setIsSendingSingle(true);
      const payload: any = {
        action: "single_member_statement",
        memberId: selectedMemberId,
        periodType: singlePreset,
        targetEmail: destEmail,
      };

      if (singlePreset === "month") {
        payload.month = singleMonth;
        payload.year = singleYear;
      } else if (singlePreset === "custom") {
        payload.startDate = singleStartDate;
        payload.endDate = singleEndDate;
      }

      const res = await fetch("/api/admin/dispatch-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to dispatch statement email");
      }

      toast.success(
        data.message || `Statement email delivered to ${targetM?.name} (${destEmail})! If not in Inbox, check Spam / Promotions.`
      );
      invalidateCache("email_logs");
      loadData();
    } catch (err: unknown) {
      toast.error("Failed to send statement email: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsSendingSingle(false);
    }
  };

  // Logs search and filter
  const [logFilter, setLogFilter] = React.useState<"all" | "sent" | "failed" | "skipped_duplicate">("all");
  const [logSearch, setLogSearch] = React.useState("");
  const [logSortDirection, setLogSortDirection] = React.useState<DateDirection>("newest");

  // Log delete and clear states
  const [isDeletingLogId, setIsDeletingLogId] = React.useState<string | null>(null);
  const [showClearModal, setShowClearModal] = React.useState(false);
  const [clearOption, setClearOption] = React.useState<"all" | "failed_or_skipped" | "older_than_30_days">("all");
  const [isClearingLogs, setIsClearingLogs] = React.useState(false);

  const handleDeleteSingleLog = async (logId: string) => {
    if (!confirm("Move this email log entry to Trash? (Backed up for 10 days)")) return;

    try {
      setIsDeletingLogId(logId);
      const res = await fetch("/api/admin/dispatch-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_single_log",
          logId,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to move log to Trash");
      }

      setLogs((prev) => prev.filter((l) => l.id !== logId));
      invalidateCache("trash");
      invalidateCache("email_logs");
      toast.success(data.message || "Log entry moved to Trash (10-day backup).");
    } catch (err: unknown) {
      toast.error("Failed to delete log: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsDeletingLogId(null);
    }
  };

  const handleClearLogs = async () => {
    try {
      setIsClearingLogs(true);
      const res = await fetch("/api/admin/dispatch-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clear_email_logs",
          clearMode: clearOption,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to clear logs");
      }

      toast.success(data.message || "Audit logs moved to Trash (10-day backup)!");
      setShowClearModal(false);
      invalidateCache("trash");
      invalidateCache("email_logs");
      loadData();
    } catch (err: unknown) {
      toast.error("Failed to clear logs: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsClearingLogs(false);
    }
  };

  const loadData = React.useCallback(async () => {
    try {
      const supabase = createClient();
      const [membersData, settingsData, logsData] = await Promise.all([
        getMembers(supabase),
        getSettings(supabase),
        getEmailLogs(supabase, 100),
      ]);

      setMembers(membersData);
      setSettings(settingsData);
      setScheduleDayInput(settingsData.weekly_report_day || "Friday");
      setScheduleTimeInput(settingsData.weekly_report_time || "20:00");
      setLogs((logsData as unknown as EmailLog[]) || []);
    } catch (err) {
      toast.error("Failed to load email reports data: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  useRealtimeSync(["settings", "members", "all"], () => {
    void loadData();
  });

  const handleRefresh = () => {
    setIsRefreshing(true);
    invalidateCache("email_logs");
    invalidateCache("settings");
    loadData();
  };

  const scheduledDay = settings?.weekly_report_day || "Friday";
  const scheduledTime = settings?.weekly_report_time || "20:00";
  const scheduledTimezone = settings?.timezone || "Asia/Dhaka";
  const scheduledDayBn = getBanglaWeekdayName(scheduledDay);
  const scheduledTime12h = formatTime12Hour(scheduledTime);
  const scheduledTimeBn = formatBanglaTime(scheduledTime);

  // Toggle Automatic Weekly Email Sending ON / OFF
  const handleToggleAutoEmail = async () => {
    if (!settings) return;
    const currentState = Boolean(settings.auto_email_enabled);
    const nextState = !currentState;

    try {
      setIsToggling(true);
      const supabase = createClient();
      const updated = await updateSettings(supabase, {
        auto_email_enabled: nextState,
      });

      setSettings(updated);

      if (nextState) {
        toast.success(
          `✅ Automatic weekly reporting is now ACTIVE! Emails will send every ${scheduledDay} at ${scheduledTime12h}.`
        );
      } else {
        toast.info("🔒 Safety Lock Activated. Automatic email sending is now PAUSED.");
      }
    } catch (err: unknown) {
      toast.error("Failed to update automatic email status: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsToggling(false);
    }
  };

  // Inline Save Schedule (Day & Time)
  const handleSaveScheduleInline = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSavingSchedule(true);
      const supabase = createClient();
      const updated = await updateSettings(supabase, {
        weekly_report_day: scheduleDayInput,
        weekly_report_time: scheduleTimeInput,
      });
      setSettings(updated);
      setIsEditingSchedule(false);
      toast.success(
        `✅ Schedule updated: Every ${scheduleDayInput} at ${formatTime12Hour(scheduleTimeInput)} (${scheduledTimezone})`
      );
    } catch (err: unknown) {
      toast.error("Failed to update schedule: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsSavingSchedule(false);
    }
  };

  // Send Test Preview Email
  const handleSendTestEmail = async () => {
    const target = testEmail.trim() || "mostofarahmantuhin2006@gmail.com";
    try {
      setIsTesting(true);
      const res = await fetch("/api/admin/dispatch-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test_preview",
          targetEmail: target,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate test email");
      }

      toast.success(
        data.message || `Test preview sent to ${target}! Please check Inbox (and Spam / Promotions folder).`
      );
      invalidateCache("email_logs");
      loadData();
    } catch (err: unknown) {
      toast.error("Test email failed: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsTesting(false);
    }
  };

  // Dispatch Weekly Reports Now (Manual trigger)
  const handleDispatchNow = async () => {
    try {
      setIsDispatching(true);
      setShowConfirmDispatch(false);

      const res = await fetch("/api/admin/dispatch-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "manual_dispatch",
          force: forceReSend,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to trigger dispatch");
      }

      toast.success(data.message || `Reports dispatched successfully!`);
      invalidateCache("email_logs");
      loadData();
    } catch (err: unknown) {
      toast.error("Dispatch failed: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsDispatching(false);
    }
  };

  const isAutoEnabled = Boolean(settings?.auto_email_enabled);
  const membersWithEmail = members.filter((m) => m.email && m.email.trim());

  // Filter & sort logs (keeping Newest First default)
  const filteredLogs = React.useMemo(() => {
    const matched = logs.filter((log) => {
      const matchesFilter = logFilter === "all" || log.status === logFilter;
      const matchesSearch =
        !logSearch.trim() ||
        log.recipient_email.toLowerCase().includes(logSearch.toLowerCase().trim()) ||
        log.recipient_type.toLowerCase().includes(logSearch.toLowerCase().trim());
      return matchesFilter && matchesSearch;
    });
    return [...matched].sort((a, b) =>
      logSortDirection === "oldest"
        ? a.created_at.localeCompare(b.created_at)
        : b.created_at.localeCompare(a.created_at)
    );
  }, [logs, logFilter, logSearch, logSortDirection]);

  const sentCount = logs.filter((l) => l.status === "sent").length;
  const skippedCount = logs.filter((l) => l.status === "skipped_duplicate").length;
  const failedCount = logs.filter((l) => l.status === "failed").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly Email Reports & Automation"
        description={`Control automated ${scheduledDay} (${scheduledTime12h}) email reporting, toggle schedule ON/OFF, and monitor delivery audit logs.`}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              isLoading={isRefreshing}
              className="gap-1.5"
            >
              <RotateCw className="h-4 w-4" />
              <span>Refresh</span>
            </Button>
            {canEditEmailReports && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowConfirmDispatch(true)}
              className="gap-1.5 shadow-xs"
            >
              <Send className="h-4 w-4" />
              <span>Send Reports Now</span>
            </Button>
            )}
          </div>
        }
      />

      {readOnlyEmailReports && <ReadOnlyBanner featureLabel="Email Reports" />}

      {/* 1. MASTER AUTOMATIC SENDING SWITCH CARD */}
      <Card
        className={`border-2 transition-all shadow-sm ${
          isAutoEnabled
            ? "border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-950/20"
            : "border-amber-500/40 bg-amber-500/5 dark:bg-amber-950/20"
        }`}
      >
        <CardContent className="p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2">
                {isAutoEnabled ? (
                  <Badge variant="success" className="px-2.5 py-1 text-xs gap-1.5 font-bold">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>AUTOMATIC {scheduledDay.toUpperCase()} DISPATCH: ACTIVE (সক্রিয়)</span>
                  </Badge>
                ) : (
                  <Badge variant="destructive" className="px-2.5 py-1 text-xs gap-1.5 font-bold bg-amber-600 text-white">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>SAFETY LOCK ACTIVE: SENDING PAUSED (স্থগিত)</span>
                  </Badge>
                )}
              </div>

              <h3 className="text-base sm:text-lg font-bold text-foreground">
                {isAutoEnabled
                  ? "স্বয়ংক্রিয় সাপ্তাহিক ইমেইল রিপোর্ট চালু রয়েছে"
                  : "স্বয়ংক্রিয় সাপ্তাহিক ইমেইল রিপোর্ট বন্ধ রয়েছে (নিরাপদ অবস্থা)"}
              </h3>

              <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
                {isAutoEnabled
                  ? `প্রতি ${scheduledDayBn} ${scheduledTimeBn} (${scheduledTime12h}, ${scheduledTimezone}) গুগল অ্যাপস স্ক্রিপ্ট স্বয়ংক্রিয়ভাবে সকল সক্রিয় সদস্যের কাছে ব্যক্তিগত সাপ্তাহিক হিসাব এবং গ্রুপ লেজার ভিউয়ারের কাছে সামগ্রিক রিপোর্ট পাঠিয়ে দেবে।`
                  : "অ্যাডমিন অনুমতি ছাড়া কোনো ইমেইল স্বয়ংক্রিয়ভাবে পাঠানো হবে না। আপনি প্রস্তুত হলে নিচের সুইচে ক্লিক করে এটি এক ক্লিকে চালু করতে পারেন।"}
              </p>
            </div>

            {/* BIG ON / OFF TOGGLE BUTTON */}
            {canEditEmailReports && (
            <div className="flex flex-col items-center sm:items-end gap-2 shrink-0 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-border/60">
              <button
                type="button"
                onClick={handleToggleAutoEmail}
                disabled={isToggling}
                className={`relative inline-flex h-9 w-20 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${
                  isAutoEnabled ? "bg-emerald-600" : "bg-muted-foreground/30"
                }`}
                role="switch"
                aria-checked={isAutoEnabled}
              >
                <span className="sr-only">Toggle Automatic Sending</span>
                <span
                  className={`pointer-events-none inline-block h-8 w-8 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out flex items-center justify-center text-xs font-bold ${
                    isAutoEnabled ? "translate-x-11 text-emerald-600" : "translate-x-0 text-muted-foreground"
                  }`}
                >
                  {isToggling ? (
                    <RotateCw className="h-4 w-4 animate-spin text-muted-foreground" />
                  ) : isAutoEnabled ? (
                    "ON"
                  ) : (
                    "OFF"
                  )}
                </span>
              </button>

              <span className="text-[11px] font-semibold text-muted-foreground">
                Click to turn {isAutoEnabled ? "OFF (Pause)" : "ON (Enable)"}
              </span>
            </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 2. OVERVIEW METRIC CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Email Provider */}
        <Card className="border-border/80 shadow-2xs">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
              Channel
            </span>
            <div className="text-base sm:text-lg font-bold text-foreground mt-1 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>Gmail MailApp</span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              Zero-cost &bull; 100 free emails/day
            </p>
          </CardContent>
        </Card>

        {/* Schedule */}
        <Card className="border-border/80 shadow-2xs">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                Scheduled Dispatch Time
              </span>
              {canEditEmailReports && (
              <button
                type="button"
                onClick={() => {
                  setScheduleDayInput(scheduledDay);
                  setScheduleTimeInput(scheduledTime);
                  setIsEditingSchedule(!isEditingSchedule);
                }}
                className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                title="Change schedule day and time"
              >
                <Edit2 className="h-3 w-3" />
                <span>{isEditingSchedule ? "Cancel" : "Change"}</span>
              </button>
              )}
            </div>

            {isEditingSchedule ? (
              <form onSubmit={handleSaveScheduleInline} className="mt-2 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <select
                    value={scheduleDayInput}
                    onChange={(e) => setScheduleDayInput(e.target.value)}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs font-medium"
                  >
                    <option value="Friday">Friday</option>
                    <option value="Saturday">Saturday</option>
                    <option value="Sunday">Sunday</option>
                    <option value="Monday">Monday</option>
                    <option value="Tuesday">Tuesday</option>
                    <option value="Wednesday">Wednesday</option>
                    <option value="Thursday">Thursday</option>
                  </select>
                  <Input
                    type="time"
                    value={scheduleTimeInput}
                    onChange={(e) => setScheduleTimeInput(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  isLoading={isSavingSchedule}
                  className="h-7 text-xs w-full gap-1"
                >
                  <Save className="h-3 w-3" />
                  <span>Save Time</span>
                </Button>
              </form>
            ) : (
              <>
                <div className="text-base sm:text-lg font-bold text-foreground mt-1 flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-primary shrink-0" />
                  <span>
                    {scheduledDay} at {scheduledTime12h}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Bangladesh Time ({scheduledTimezone}) &bull; {scheduledTime} (24h)
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Recipients */}
        <Card className="border-border/80 shadow-2xs">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
              Recipients
            </span>
            <div className="text-base sm:text-lg font-bold text-foreground mt-1 flex items-center gap-1.5">
              <Users className="h-4 w-4 text-primary shrink-0" />
              <span>{membersWithEmail.length} Members</span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              + 1 Group Ledger Viewer
            </p>
          </CardContent>
        </Card>

        {/* Delivery Success Rate */}
        <Card className="border-border/80 shadow-2xs">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
              Audit Receipts
            </span>
            <div className="text-base sm:text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{sentCount} Delivered</span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {skippedCount} duplicates skipped &bull; {failedCount} failed
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 3. QUICK ACTIONS & GAS EDITOR SHORTCUT */}
      <Card className="border-border/80 shadow-2xs bg-muted/20">
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-primary" />
                <span>Manual Testing & Trigger Controls</span>
              </h4>
              <p className="text-xs text-muted-foreground">
                You can safely test email formatting or trigger an instant weekly dispatch without waiting for {scheduledDay}.
              </p>
            </div>

            {canEditEmailReports && (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="email"
                placeholder="Enter test email..."
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                className="h-8 text-xs w-48 sm:w-56"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={handleSendTestEmail}
                isLoading={isTesting}
                className="gap-1.5 text-xs h-8"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Send Test Email</span>
              </Button>

              <a
                href="https://script.google.com/home/projects/1LU-TD3RUOzjj_gAejYDlo6ZNoJN2XAJNXdMmZ7VEXVZce_juFao-E853/edit"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs h-8 px-3 rounded-lg border border-border bg-background text-foreground hover:bg-muted font-medium transition-colors"
              >
                <span>Apps Script Project</span>
                <ExternalLink className="h-3 w-3 text-muted-foreground" />
              </a>
            </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 4. ON-DEMAND INDIVIDUAL STATEMENT DISPATCH */}
      <Card className="border-border/80 shadow-2xs border-blue-500/20 bg-blue-500/5">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="text-base flex items-center gap-2">
            <Mail className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <span>Send On-Demand Member Statement (চাহিদামত ব্যক্তিগত হিসাবের ইমেইল)</span>
          </CardTitle>
          <CardDescription>
            If a member requests their statement immediately, dispatch their full breakdown without waiting for the scheduled report.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <form onSubmit={handleSendSingleStatement} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="single-member-select" className="text-xs font-semibold">
                  Select Member (সদস্য নির্বাচন করুন)
                </Label>
                <select
                  id="single-member-select"
                  value={selectedMemberId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedMemberId(id);
                    const m = members.find((x) => x.id === id);
                    setSingleTargetEmail(m?.email || "");
                  }}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  required
                >
                  <option value="">-- Choose Member --</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.email ? `(${m.email})` : "(No email set)"}
                    </option>
                  ))}
                </select>

                <div className="pt-2 space-y-1">
                  <Label htmlFor="single-target-email" className="text-[11px] font-semibold text-muted-foreground">
                    Recipient Email Address (প্রাপকের ইমেইল):
                  </Label>
                  <Input
                    id="single-target-email"
                    type="email"
                    placeholder="member@gmail.com"
                    value={singleTargetEmail}
                    onChange={(e) => setSingleTargetEmail(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Gmail MailApp দিয়ে সরাসরি প্রেরিত হবে। ইনবক্সে না পেলে Spam / Promotions ফোল্ডার চেক করুন।
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Period Preset (হিসাবের সময়কাল)</Label>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => handleSinglePreset("all")}
                    className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                      singlePreset === "all"
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    সার্বিক হিসাব (All Time)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSinglePreset("month")}
                    className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                      singlePreset === "month"
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    যেকোনো মাস (Select Month)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSinglePreset("this_month")}
                    className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                      singlePreset === "this_month"
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    চলতি মাস (This Month)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSinglePreset("this_week")}
                    className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                      singlePreset === "this_week"
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    সাপ্তাহিক (This Week)
                  </button>
                </div>

                {/* Specific Month Selector */}
                {singlePreset === "month" && (
                  <div className="pt-2 animate-in fade-in">
                    <select
                      value={singleMonth}
                      onChange={(e) => {
                        const m = parseInt(e.target.value, 10);
                        setSingleMonth(m);
                        const lastDay = new Date(singleYear, m, 0).getDate();
                        setSingleStartDate(`${singleYear}-${String(m).padStart(2, "0")}-01`);
                        setSingleEndDate(`${singleYear}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`);
                      }}
                      className="w-full h-8 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-semibold"
                    >
                      <option value={11}>নভেম্বর ২০২৬ (November 2026)</option>
                      <option value={10}>অক্টোবর ২০২৬ (October 2026)</option>
                      <option value={9}>সেপ্টেম্বর ২০২৬ (September 2026)</option>
                      <option value={8}>আগস্ট ২০২৬ (August 2026)</option>
                      <option value={7}>জুলাই ২০২৬ (July 2026)</option>
                      <option value={6}>জুন ২০২৬ (June 2026)</option>
                      <option value={5}>মে ২০২৬ (May 2026)</option>
                      <option value={4}>এপ্রিল ২০২৬ (April 2026)</option>
                      <option value={3}>মার্চ ২০২৬ (March 2026)</option>
                      <option value={2}>ফেব্রুয়ারি ২০২৬ (February 2026)</option>
                      <option value={1}>জানুয়ারি ২০২৬ (January 2026)</option>
                    </select>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-3 pt-2 border-t border-border/40">
              <div className="flex flex-wrap gap-3">
                <div className="space-y-1">
                  <Label htmlFor="s-from" className="text-[11px] text-muted-foreground">From Date</Label>
                  <Input
                    id="s-from"
                    type="date"
                    value={singleStartDate}
                    onChange={(e) => {
                      setSinglePreset("custom");
                      setSingleStartDate(e.target.value);
                    }}
                    disabled={singlePreset === "all"}
                    placeholder={singlePreset === "all" ? "Beginning of time" : ""}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="s-to" className="text-[11px] text-muted-foreground">To Date</Label>
                  <Input
                    id="s-to"
                    type="date"
                    value={singleEndDate}
                    onChange={(e) => {
                      setSinglePreset("custom");
                      setSingleEndDate(e.target.value);
                    }}
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSendingSingle}
                className="gap-1.5 h-9 text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send Statement Email Now</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 4. RECIPIENT ROSTER OVERVIEW */}
      <Card className="border-border/80 shadow-2xs">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="text-base flex items-center gap-2">
            <Mail className="h-4 w-4 text-primary" />
            <span>Configured Report Recipients ({members.length} Members + 1 Viewer)</span>
          </CardTitle>
          <CardDescription>
            Each member receives a separate, personalized weekly HTML statement. The Group Ledger Viewer receives aggregate totals only.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {members.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded-lg border border-border bg-card/60 flex items-center justify-between"
              >
                <div className="min-w-0 pr-2">
                  <span className="font-semibold text-sm text-foreground block truncate">{m.name}</span>
                  <span className="text-xs text-muted-foreground truncate block">
                    {m.email || "No email configured"}
                  </span>
                </div>
                <Badge variant={m.email ? "success" : "secondary"} className="text-[10px] shrink-0">
                  {m.email ? "Subscribed" : "No Email"}
                </Badge>
              </div>
            ))}

            {/* Group Ledger Viewer Recipient */}
            <div className="p-3 rounded-lg border border-blue-500/30 bg-blue-500/5 flex items-center justify-between">
              <div className="min-w-0 pr-2">
                <span className="font-semibold text-sm text-blue-900 dark:text-blue-300 block truncate">
                  Group Ledger Viewer
                </span>
                <span className="text-xs text-muted-foreground truncate block">
                  {settings?.group_ledger_viewer_email || "viewer@mill.local"}
                </span>
              </div>
              <Badge variant="default" className="text-[10px] shrink-0">
                Aggregate Only
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 5. DELIVERY AUDIT LOGS TABLE */}
      <Card className="border-border/80 shadow-2xs overflow-hidden">
        <CardHeader className="pb-3 border-b border-border/60 bg-muted/20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-semibold">Delivery Audit Logs</CardTitle>
              <CardDescription className="text-xs">
                Historical record of all sent statements, duplicates skipped, and failed attempts
              </CardDescription>
            </div>

            {/* Filter and Search */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Filter logs by email..."
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  className="pl-8 h-8 text-xs w-44"
                />
              </div>

              <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setLogFilter("all")}
                  className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                    logFilter === "all" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                  }`}
                >
                  All ({logs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter("sent")}
                  className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                    logFilter === "sent" ? "bg-background text-emerald-600 shadow-xs font-semibold" : "text-muted-foreground"
                  }`}
                >
                  Sent ({sentCount})
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter("skipped_duplicate")}
                  className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                    logFilter === "skipped_duplicate" ? "bg-background text-amber-600 shadow-xs font-semibold" : "text-muted-foreground"
                  }`}
                >
                  Skipped ({skippedCount})
                </button>
              </div>

              <DepositSortControls
                sortOrder={logSortDirection}
                onSortChange={(o) => setLogSortDirection(o === "oldest" ? "oldest" : "newest")}
                allowAmountSort={false}
              />

              {/* Clear Logs Button */}
              {canEditEmailReports && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowClearModal(true)}
                disabled={logs.length === 0}
                className="h-8 text-xs gap-1.5 text-rose-600 hover:bg-rose-500/10 border-rose-500/30 cursor-pointer"
                title="Clear or delete delivery audit logs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear Logs</span>
              </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {logs.length === 0
                ? `No email reports dispatched yet. When reports are sent on ${scheduledDay}s, audit receipts will appear here.`
                : "No logs match your filter criteria."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-sm text-left">
                <thead className="text-[11px] font-semibold uppercase tracking-wider bg-muted/50 text-muted-foreground border-b border-border/70">
                  <tr>
                    <th className="py-3 px-4">Dispatched At</th>
                    <th className="py-3 px-4">Period</th>
                    <th className="py-3 px-4">Recipient</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4">Details</th>
                    {canEditEmailReports && <th className="py-3 px-3 text-center">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                        {log.sent_at ? new Date(log.sent_at).toLocaleString() : "Recently"}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        {log.report_period_start} → {log.report_period_end}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-foreground">
                        {log.recipient_email}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize">
                        <span className="inline-block px-2 py-0.5 rounded bg-muted text-[11px]">
                          {log.recipient_type}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <Badge
                          variant={
                            log.status === "sent"
                              ? "success"
                              : log.status === "skipped_duplicate"
                              ? "secondary"
                              : "destructive"
                          }
                          className="text-[10px] capitalize font-medium"
                        >
                          {log.status === "skipped_duplicate" ? "Duplicate Suppressed" : log.status}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-xs text-muted-foreground max-w-xs truncate">
                        {log.error_message || "Delivered via MailApp"}
                      </td>
                      {canEditEmailReports && (
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteSingleLog(log.id)}
                          disabled={isDeletingLogId === log.id}
                          className="p-1 rounded text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          title="Delete this log entry"
                        >
                          {isDeletingLogId === log.id ? (
                            <RotateCw className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* CONFIRM MANUAL DISPATCH DIALOG */}
      {showConfirmDispatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs">
          <Card className="w-full max-w-md shadow-xl border-border">
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-base flex items-center gap-2">
                <Send className="h-4 w-4 text-primary" />
                <span>Confirm Immediate Report Dispatch</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <p className="text-sm text-foreground">
                Do you want to dispatch weekly statements right now to all{" "}
                <strong>{membersWithEmail.length} configured members</strong> + Group Ledger Viewer?
              </p>
              <div className="p-3 rounded-lg bg-primary/10 border border-primary/20 text-xs text-foreground space-y-1">
                <strong>Dispatched Content:</strong>
                <p>
                  Each member will receive their personalized weekly meal breakdown, weekly deposits, and current net balance in an HTML email.
                </p>
              </div>

              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-muted/40 border border-border">
                <input
                  type="checkbox"
                  id="force-resend"
                  checked={forceReSend}
                  onChange={(e) => setForceReSend(e.target.checked)}
                  className="rounded border-input text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                />
                <label htmlFor="force-resend" className="text-xs text-foreground cursor-pointer select-none">
                  Force re-send to all recipients (এমনকি পূর্বে পাঠানো হয়ে থাকলেও আবার পাঠান)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowConfirmDispatch(false)}
                  disabled={isDispatching}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleDispatchNow}
                  isLoading={isDispatching}
                >
                  Confirm & Dispatch
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
      {/* CLEAR LOGS DIALOG */}
      {showClearModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <Card className="w-full max-w-md shadow-2xl border-border">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-rose-500/10 text-rose-600">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-foreground">
                    Move Delivery Logs to Trash
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    ডেলিভারি লগগুলো Trash-এর Emails সেকশনে ১০ দিনের ব্যাকআপ হিসেবে যাবে
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="text-muted-foreground hover:text-foreground p-1 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <p className="text-xs text-muted-foreground">
                অনেক বেশি লগ জমা হলে এখান থেকে সহজে অপ্রয়োজনীয় বা পুরোনো লগগুলো ডিলিট করে পরিষ্কার রাখতে পারেন:
              </p>

              {/* Options */}
              <div className="space-y-2">
                <label
                  onClick={() => setClearOption("all")}
                  className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                    clearOption === "all"
                      ? "border-rose-500 bg-rose-500/10 text-foreground font-semibold"
                      : "border-border hover:bg-muted/50 text-muted-foreground"
                  }`}
                >
                  <input
                    type="radio"
                    name="clear_option"
                    checked={clearOption === "all"}
                    onChange={() => setClearOption("all")}
                    className="mt-0.5 text-rose-600"
                  />
                  <div>
                    <span className="block font-bold text-foreground">
                      সবগুলো লগ মুছুন (Clear All Logs)
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      মোট {logs.length}টি অডিট লগ Trash (Emails সেকশন)-এ ১০ দিনের ব্যাকআপ হিসেবে যাবে
                    </span>
                  </div>
                </label>

                <label
                  onClick={() => setClearOption("failed_or_skipped")}
                  className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                    clearOption === "failed_or_skipped"
                      ? "border-rose-500 bg-rose-500/10 text-foreground font-semibold"
                      : "border-border hover:bg-muted/50 text-muted-foreground"
                  }`}
                >
                  <input
                    type="radio"
                    name="clear_option"
                    checked={clearOption === "failed_or_skipped"}
                    onChange={() => setClearOption("failed_or_skipped")}
                    className="mt-0.5 text-rose-600"
                  />
                  <div>
                    <span className="block font-bold text-foreground">
                      ব্যর্থ ও ডুপ্লিকেট স্কিপড লগ মুছুন (Failed & Skipped Only)
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      মোট {failedCount + skippedCount}টি ব্যর্থ বা অতিরিক্ত রেকর্ড Trash-এ যাবে, সফলগুলো অক্ষত থাকবে
                    </span>
                  </div>
                </label>

                <label
                  onClick={() => setClearOption("older_than_30_days")}
                  className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                    clearOption === "older_than_30_days"
                      ? "border-rose-500 bg-rose-500/10 text-foreground font-semibold"
                      : "border-border hover:bg-muted/50 text-muted-foreground"
                  }`}
                >
                  <input
                    type="radio"
                    name="clear_option"
                    checked={clearOption === "older_than_30_days"}
                    onChange={() => setClearOption("older_than_30_days")}
                    className="mt-0.5 text-rose-600"
                  />
                  <div>
                    <span className="block font-bold text-foreground">
                      ৩০ দিনের পুরোনো লগ মুছুন (Older Than 30 Days)
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      সাম্প্রতিক ১ মাসের লগ অক্ষত রেখে পুরোনো হিস্টোরি পরিষ্কার করবে
                    </span>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowClearModal(false)}
                  disabled={isClearingLogs}
                  className="h-8 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleClearLogs}
                  isLoading={isClearingLogs}
                  className="h-8 text-xs gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Confirm & Clear</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
