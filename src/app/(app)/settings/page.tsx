"use client";

import * as React from "react";
import {
  Save,
  KeyRound,
  DollarSign,
  Info,
  Mail,
  Clock,
  Eye,
  EyeOff,
  UserCheck,
  ShieldCheck,
  Send,
  Copy,
  Check,
  UserPlus,
  Trash2,
  Edit2,
  Sparkles,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getSettings,
  updateSettings,
  getCachedItem,
  setToCache,
  getAdminViewerCredentials,
  invalidateCache,
  AdminCredentialInfo,
} from "@/lib/services";
import { Settings } from "@/types";
import { formatTime12Hour } from "@/lib/date";
import { PageHeader } from "@/components/layout/page-header";
import { ReadOnlyBanner } from "@/components/shared/read-only-banner";
import { usePermissions } from "@/components/providers/permissions-provider";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function SettingsPage() {
  const { isAdmin, canEdit, isReadOnly } = usePermissions();
  const canEditSettings = canEdit("settings");
  const readOnlySettings = isReadOnly("settings");
  const cachedSettings = React.useMemo(() => getCachedItem<Settings>("settings"), []);
  const cachedAdmin = React.useMemo(
    () => getCachedItem<{ id: string; email: string }>("admin_auth_info"),
    []
  );

  const [appName, setAppName] = React.useState(() => cachedSettings?.app_name || "Mill Manager");
  const [mealPrice, setMealPrice] = React.useState(() =>
    cachedSettings ? String(cachedSettings.meal_price) : "60"
  );
  const [fridayMealPrice, setFridayMealPrice] = React.useState(() =>
    cachedSettings ? String(cachedSettings.friday_meal_price ?? 120) : "120"
  );
  const [currency, setCurrency] = React.useState(() => cachedSettings?.currency || "BDT");
  const [timezone, setTimezone] = React.useState(() => cachedSettings?.timezone || "Asia/Dhaka");
  const [autoEmailEnabled, setAutoEmailEnabled] = React.useState(() =>
    Boolean(cachedSettings?.auto_email_enabled)
  );
  const [weeklyReportDay, setWeeklyReportDay] = React.useState(
    () => cachedSettings?.weekly_report_day || "Friday"
  );
  const [weeklyReportTime, setWeeklyReportTime] = React.useState(
    () => cachedSettings?.weekly_report_time || "20:00"
  );
  const [isSavingSettings, setIsSavingSettings] = React.useState(false);

  // 1. Separate: Viewer Report Destination Email (যে মেইলে রিপোর্ট পাঠানো হবে)
  const [viewerReportEmail, setViewerReportEmail] = React.useState(
    () => cachedSettings?.group_ledger_viewer_email || ""
  );
  const [isSavingViewerReportEmail, setIsSavingViewerReportEmail] = React.useState(false);

  // 2. Separate: Viewer Login Accounts Credentials (ওয়েবসাইটে লগইন করার ইউজারনেম ও পাসওয়ার্ড)
  const [viewerAccounts, setViewerAccounts] = React.useState<AdminCredentialInfo[]>(
    () => getCachedItem<AdminCredentialInfo[]>("user_credentials_viewers") || []
  );
  const [isLoadingViewers, setIsLoadingViewers] = React.useState(
    () => !getCachedItem<AdminCredentialInfo[]>("user_credentials_viewers")
  );
  const [visibleViewerPasswords, setVisibleViewerPasswords] = React.useState<Record<string, boolean>>({});
  const [copiedViewerKey, setCopiedViewerKey] = React.useState<string | null>(null);

  // Edit existing viewer account state
  const [editingViewerId, setEditingViewerId] = React.useState<string | null>(null);
  const [editViewerUsername, setEditViewerUsername] = React.useState("");
  const [editViewerPassword, setEditViewerPassword] = React.useState("");
  const [showEditViewerPassword, setShowEditViewerPassword] = React.useState(true);
  const [isUpdatingViewerLogin, setIsUpdatingViewerLogin] = React.useState(false);

  // Add new viewer account state
  const [isAddingViewer, setIsAddingViewer] = React.useState(false);
  const [newViewerUsername, setNewViewerUsername] = React.useState("");
  const [newViewerPassword, setNewViewerPassword] = React.useState("");
  const [showNewViewerPassword, setShowNewViewerPassword] = React.useState(true);
  const [isCreatingViewer, setIsCreatingViewer] = React.useState(false);
  const [deletingViewerId, setDeletingViewerId] = React.useState<string | null>(null);

  // 3. Separate: Administrator Account Credentials
  const [adminEmail, setAdminEmail] = React.useState(() => cachedAdmin?.email || "");
  const [adminNewPassword, setAdminNewPassword] = React.useState("");
  const [adminConfirmPassword, setAdminConfirmPassword] = React.useState("");
  const [showAdminPassword, setShowAdminPassword] = React.useState(false);
  const [isUpdatingAdmin, setIsUpdatingAdmin] = React.useState(false);
  const [adminUserId, setAdminUserId] = React.useState<string | null>(() => cachedAdmin?.id || null);

  const loadViewerAccounts = React.useCallback(async (forceRefresh = false) => {
    if (!isAdmin) {
      setIsLoadingViewers(false);
      return;
    }
    try {
      if (forceRefresh) {
        invalidateCache("user_credentials");
      }
      const viewers = await getAdminViewerCredentials();
      setViewerAccounts(viewers);
    } catch (err) {
      console.warn("Failed to load viewer credentials:", err);
    } finally {
      setIsLoadingViewers(false);
    }
  }, [isAdmin]);

  // Load existing settings and accounts
  React.useEffect(() => {
    async function loadData() {
      try {
        const supabase = createClient();
        const [settingsData, authRes] = await Promise.all([
          getSettings(supabase),
          supabase.auth.getUser(),
        ]);

        setAppName(settingsData.app_name);
        setMealPrice(String(settingsData.meal_price));
        setFridayMealPrice(String(settingsData.friday_meal_price ?? 120));
        setCurrency(settingsData.currency);
        setTimezone(settingsData.timezone);
        setViewerReportEmail(settingsData.group_ledger_viewer_email || "");
        setAutoEmailEnabled(Boolean(settingsData.auto_email_enabled));
        setWeeklyReportDay(settingsData.weekly_report_day || "Friday");
        setWeeklyReportTime(settingsData.weekly_report_time || "20:00");

        if (authRes.data.user) {
          const authInfo = {
            id: authRes.data.user.id,
            email: authRes.data.user.email || "",
          };
          setAdminUserId(authInfo.id);
          setAdminEmail(authInfo.email);
          setToCache("admin_auth_info", authInfo);
        }
      } catch (err: unknown) {
        toast.error("Failed to load settings: " + (err instanceof Error ? err.message : ""));
      }

      if (isAdmin) {
        try {
          const viewers = await getAdminViewerCredentials();
          setViewerAccounts(viewers);
        } catch (err) {
          console.warn("Failed to load viewer credentials:", err);
        } finally {
          setIsLoadingViewers(false);
        }
      } else {
        setIsLoadingViewers(false);
      }
    }

    void loadData();
  }, [isAdmin]);

  // Save General Configuration & Email Schedule
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    const priceNum = parseFloat(mealPrice);
    const fridayPriceNum = parseFloat(fridayMealPrice);
    if (isNaN(priceNum) || priceNum < 0) {
      toast.error("Please enter a valid regular meal price (0 or greater).");
      return;
    }
    if (isNaN(fridayPriceNum) || fridayPriceNum < 0) {
      toast.error("Please enter a valid Friday meal price (0 or greater).");
      return;
    }

    try {
      setIsSavingSettings(true);
      const supabase = createClient();
      await updateSettings(supabase, {
        app_name: appName.trim() || "Mill Manager",
        meal_price: priceNum,
        friday_meal_price: fridayPriceNum,
        currency: currency.trim() || "BDT",
        timezone: timezone.trim() || "Asia/Dhaka",
        auto_email_enabled: autoEmailEnabled,
        weekly_report_day: weeklyReportDay,
        weekly_report_time: weeklyReportTime,
      });

      toast.success("Meal rates and schedule saved successfully!");
    } catch (err: unknown) {
      toast.error("Failed to save settings: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsSavingSettings(false);
    }
  };

  // 1. Save Group Ledger Viewer Report Email (আলাদা: যেখানে রিপোর্ট যাবে)
  const handleSaveViewerReportEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    try {
      setIsSavingViewerReportEmail(true);
      const supabase = createClient();
      await updateSettings(supabase, {
        group_ledger_viewer_email: viewerReportEmail.trim() || null,
      });

      toast.success("Viewer report destination email saved successfully!");
    } catch (err: unknown) {
      toast.error("Failed to save viewer report email: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsSavingViewerReportEmail(false);
    }
  };

  const handleCopyViewerText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedViewerKey(key);
    toast.success("Copied to clipboard!");
    setTimeout(() => setCopiedViewerKey(null), 2000);
  };

  const generateRandomPassword = () => {
    return "View" + Math.floor(100000 + Math.random() * 900000) + "!";
  };

  const handleStartEditViewer = (viewer: AdminCredentialInfo) => {
    setIsAddingViewer(false);
    setEditingViewerId(viewer.userId);
    setEditViewerUsername(viewer.displayUsername || viewer.email);
    setEditViewerPassword(viewer.displayPassword || "");
    setShowEditViewerPassword(true);
  };

  // 2A. Update an existing Group Ledger Viewer Login Username & Password
  const handleUpdateViewerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingViewerId) return;
    if (!editViewerUsername.trim()) {
      toast.error("Viewer login username / email is required.");
      return;
    }
    const trimmedPass = editViewerPassword.trim();
    if (trimmedPass && trimmedPass.length < 6) {
      toast.error("Password must be at least 6 characters long.");
      return;
    }

    try {
      setIsUpdatingViewerLogin(true);
      const res = await fetch("/api/admin/provision-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: editingViewerId,
          email: editViewerUsername.trim(),
          password: trimmedPass || undefined,
          role: "group_ledger_viewer",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update viewer login account.");
      }

      toast.success(`Viewer login account (${data.user?.displayUsername || editViewerUsername}) updated!`);
      setEditingViewerId(null);
      setEditViewerPassword("");
      await loadViewerAccounts(true);
    } catch (err: unknown) {
      toast.error("Failed to update viewer login: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsUpdatingViewerLogin(false);
    }
  };

  // 2B. Create a brand new Viewer Login Account
  const handleCreateViewerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newViewerUsername.trim()) {
      toast.error("Viewer login username / email is required.");
      return;
    }
    const trimmedPass = newViewerPassword.trim();
    if (trimmedPass.length < 6) {
      toast.error("Password must be at least 6 characters long.");
      return;
    }

    try {
      setIsCreatingViewer(true);
      const res = await fetch("/api/admin/provision-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newViewerUsername.trim(),
          password: trimmedPass,
          role: "group_ledger_viewer",
          createOnly: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create viewer account.");
      }

      toast.success(`New viewer account (${data.user?.displayUsername || newViewerUsername}) created!`);
      setIsAddingViewer(false);
      setNewViewerUsername("");
      setNewViewerPassword("");
      await loadViewerAccounts(true);
    } catch (err: unknown) {
      toast.error("Failed to create viewer account: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsCreatingViewer(false);
    }
  };

  // 2C. Delete an extra Viewer Login Account
  const handleDeleteViewerLogin = async (viewer: AdminCredentialInfo) => {
    if (!confirm(`Remove viewer login account "${viewer.displayUsername || viewer.email}"?`)) {
      return;
    }

    try {
      setDeletingViewerId(viewer.userId);
      const res = await fetch(
        `/api/admin/user-credentials?userId=${encodeURIComponent(viewer.userId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to remove viewer account.");
      }

      if (editingViewerId === viewer.userId) {
        setEditingViewerId(null);
      }
      toast.success(data.message || "Viewer account removed.");
      await loadViewerAccounts(true);
    } catch (err: unknown) {
      toast.error("Failed to remove viewer: " + (err instanceof Error ? err.message : ""));
    } finally {
      setDeletingViewerId(null);
    }
  };

  // 3. Save Admin Account Credentials
  const handleUpdateAdminCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminNewPassword && adminNewPassword.length < 6) {
      toast.error("New password must be at least 6 characters long.");
      return;
    }
    if (adminNewPassword && adminNewPassword !== adminConfirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }

    try {
      setIsUpdatingAdmin(true);
      const res = await fetch("/api/admin/provision-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: adminUserId || undefined,
          email: adminEmail.trim(),
          password: adminNewPassword || undefined,
          role: "admin",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update administrator account.");
      }

      toast.success("Administrator login credentials updated successfully!");
      setAdminNewPassword("");
      setAdminConfirmPassword("");
    } catch (err: unknown) {
      toast.error("Account update failed: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsUpdatingAdmin(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & System Configuration"
        description="Configure meal rates, email reporting schedule, and separate notification emails from login accounts."
      />

      {readOnlySettings && <ReadOnlyBanner featureLabel="Settings" />}

      {/* Historical Integrity Info Note */}
      <div className="rounded-xl border border-border bg-card p-4 flex items-start gap-3">
        <div className="p-2 rounded-lg bg-primary/10 text-primary shrink-0">
          <Info className="h-5 w-5" />
        </div>
        <div className="text-xs space-y-1">
          <p className="font-semibold text-foreground">
            Financial Ledger Safety Notice
          </p>
          <p className="text-muted-foreground leading-relaxed">
            Changing the meal price here applies only to <strong>future meal records</strong>.
            Past entries retain the unit price applied when they were saved, ensuring that historical group accounts and financial balances remain 100% accurate.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* =========================================================================
            CARD 1: APP & MEAL CONFIGURATION + AUTOMATED SCHEDULE
            ========================================================================= */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-primary" />
              <span>Meal Rates & Automated Schedule</span>
            </CardTitle>
            <CardDescription>
              Unit rates applied to meal records and weekly report timing
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <fieldset disabled={!canEditSettings} className="space-y-4 disabled:opacity-75">
              <div className="space-y-1.5">
                <Label htmlFor="app-name">Application Name</Label>
                <Input
                  id="app-name"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="meal-price">Regular Meal Price (Sat–Thu) (৳)</Label>
                  <Input
                    id="meal-price"
                    type="number"
                    step="any"
                    min="0"
                    value={mealPrice}
                    onChange={(e) => setMealPrice(e.target.value)}
                    required
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Default: ৳60.00 BDT (Lunch / Dinner)
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="friday-meal-price">Friday Meal Price (Fri Lunch) (৳)</Label>
                  <Input
                    id="friday-meal-price"
                    type="number"
                    step="any"
                    min="0"
                    value={fridayMealPrice}
                    onChange={(e) => setFridayMealPrice(e.target.value)}
                    required
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Default: ৳120.00 BDT (Friday Lunch)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="currency">Currency Code</Label>
                  <Input
                    id="currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="timezone">System Timezone</Label>
                  <Input
                    id="timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    required
                  />
                </div>
              </div>

              {/* Automatic Email Schedule Section */}
              <div className="p-3.5 rounded-xl border border-border bg-card/60 space-y-3 pt-3">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-primary" />
                      <span>Automatic Email Reports</span>
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Master toggle for scheduled weekly email delivery.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setAutoEmailEnabled(!autoEmailEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary ${
                      autoEmailEnabled ? "bg-emerald-600" : "bg-muted-foreground/30"
                    }`}
                    role="switch"
                    aria-checked={autoEmailEnabled}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                        autoEmailEnabled ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <Label htmlFor="report-day" className="text-xs font-semibold text-muted-foreground">
                      Dispatch Day
                    </Label>
                    <select
                      id="report-day"
                      value={weeklyReportDay}
                      onChange={(e) => setWeeklyReportDay(e.target.value)}
                      className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <option value="Friday">Friday (Default)</option>
                      <option value="Thursday">Thursday</option>
                      <option value="Saturday">Saturday</option>
                      <option value="Sunday">Sunday</option>
                      <option value="Monday">Monday</option>
                      <option value="Tuesday">Tuesday</option>
                      <option value="Wednesday">Wednesday</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="report-time" className="text-xs font-semibold text-muted-foreground">
                      Dispatch Time (Asia/Dhaka)
                    </Label>
                    <Input
                      id="report-time"
                      type="time"
                      value={weeklyReportTime}
                      onChange={(e) => setWeeklyReportTime(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      autoEmailEnabled
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20"
                        : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        autoEmailEnabled ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                      }`}
                    />
                    <span>
                      {autoEmailEnabled
                        ? `ACTIVE — Dispatches every ${weeklyReportDay} at ${formatTime12Hour(weeklyReportTime)} (${weeklyReportTime})`
                        : "PAUSED — Safety lock active (No emails sent automatically)"}
                    </span>
                  </span>
                </div>

                {autoEmailEnabled && (
                  <p className="text-[11px] text-muted-foreground leading-relaxed pt-1.5 border-t border-border/50">
                    💡 <strong>স্বয়ংক্রিয় টাইমার গ্যারান্টি:</strong> অ্যাডমিন প্যানেলে লগইন থাকলে বা ব্রাউজ করলে ব্যাকগ্রাউন্ডে অটোমেটিক চেক হয়। এছাড়াও ২৪/৭ কাঁটায় কাঁটায় নির্ধারিত সময়ে পৌঁছানো নিশ্চিত করতে যেকোনো ফ্রি ওয়েব ক্রন (যেমন: <a href="https://cron-job.org" target="_blank" rel="noreferrer" className="text-primary underline font-medium">cron-job.org</a>) এ প্রতি ৫ মিনিটে পিং সেট করে রাখতে পারেন।
                  </p>
                )}
              </div>

              {canEditSettings && (
              <div className="flex justify-end pt-2">
                <Button type="submit" variant="primary" isLoading={isSavingSettings} className="gap-2 w-full sm:w-auto h-10 sm:h-9">
                  <Save className="h-4 w-4" />
                  <span>Save Meal Rates & Schedule</span>
                </Button>
              </div>
              )}
              </fieldset>
            </form>
          </CardContent>
        </Card>

        {/* =========================================================================
            CARD 2: VIEWER NOTIFICATION EMAIL (আলাদা: যেখানে রিপোর্ট যাবে)
            ========================================================================= */}
        <Card className="border-blue-500/20 bg-blue-500/5">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2 text-blue-900 dark:text-blue-300">
              <Mail className="h-4 w-4 text-blue-600" />
              <span>Viewer Report Recipient Email (রিপোর্ট পাঠানোর ইমেইল)</span>
            </CardTitle>
            <CardDescription>
              Set the destination email address where weekly aggregate financial reports are delivered.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveViewerReportEmail} className="space-y-4">
              <fieldset disabled={!canEditSettings} className="space-y-4 disabled:opacity-75">
              <div className="space-y-1.5">
                <Label htmlFor="viewer-report-email">Destination Email Address</Label>
                <Input
                  id="viewer-report-email"
                  type="email"
                  placeholder="e.g. auditor@gmail.com or messviewer@gmail.com"
                  value={viewerReportEmail}
                  onChange={(e) => setViewerReportEmail(e.target.value)}
                />
                <p className="text-[11px] text-muted-foreground">
                  The weekly aggregate summary will be sent to this email address. Does not affect login credentials.
                </p>
              </div>

              <div className="rounded-lg border border-blue-500/20 bg-background/60 p-3 text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
                  Privacy Enforcement:
                </p>
                <p className="text-[11px] leading-relaxed">
                  Emails delivered to this address contain aggregate totals only (total meals, expenses, deposits, treasury balance). Individual member records are never included.
                </p>
              </div>

              {canEditSettings && (
              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isSavingViewerReportEmail}
                  className="gap-2 w-full sm:w-auto h-10 sm:h-9"
                >
                  <Send className="h-4 w-4" />
                  <span>Save Report Email</span>
                </Button>
              </div>
              )}
              </fieldset>
            </form>
          </CardContent>
        </Card>

        {isAdmin && (
        <>
        {/* =========================================================================
            CARD 3: VIEWER LOGIN ACCOUNTS (ওয়েবসাইট লগইন ইউজারনেম ও পাসওয়ার্ড)
            ========================================================================= */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-primary" />
                <span>Viewer Login Accounts (ওয়েবসাইট লগইন ইউজারনেম ও পাসওয়ার্ড)</span>
              </CardTitle>
              <CardDescription>
                View saved viewer passwords, edit existing credentials, or add multiple viewer accounts.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant={isAddingViewer ? "outline" : "primary"}
              size="sm"
              onClick={() => {
                setEditingViewerId(null);
                setIsAddingViewer(!isAddingViewer);
                if (!isAddingViewer) {
                  setNewViewerUsername("");
                  setNewViewerPassword(generateRandomPassword());
                  setShowNewViewerPassword(true);
                }
              }}
              className="gap-1.5 text-xs shrink-0 h-8"
            >
              {isAddingViewer ? (
                <>
                  <X className="h-3.5 w-3.5" />
                  <span>Cancel</span>
                </>
              ) : (
                <>
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>+ Add Viewer Account</span>
                </>
              )}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Add New Viewer Account Form */}
            {isAddingViewer && (
              <form
                onSubmit={handleCreateViewerLogin}
                className="p-3.5 rounded-xl border border-primary/30 bg-primary/5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <UserPlus className="h-3.5 w-3.5 text-primary" />
                    <span>Create New Viewer Credential</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => setIsAddingViewer(false)}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="new-viewer-username" className="text-xs">
                    Username or Email
                  </Label>
                  <Input
                    id="new-viewer-username"
                    type="text"
                    placeholder="e.g. viewer2 or auditor@gmail.com"
                    value={newViewerUsername}
                    onChange={(e) => setNewViewerUsername(e.target.value)}
                    required
                    className="h-9 text-xs font-mono"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Plain usernames (e.g. &quot;viewer2&quot;) work directly on the login screen.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="new-viewer-password" className="text-xs">
                      Password
                    </Label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setNewViewerPassword(generateRandomPassword());
                          setShowNewViewerPassword(true);
                        }}
                        className="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Generate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowNewViewerPassword(!showNewViewerPassword)}
                        className="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        {showNewViewerPassword ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        <span>{showNewViewerPassword ? "Hide" : "Show"}</span>
                      </button>
                    </div>
                  </div>
                  <Input
                    id="new-viewer-password"
                    type={showNewViewerPassword ? "text" : "password"}
                    placeholder="Enter password (min 6 chars)"
                    value={newViewerPassword}
                    onChange={(e) => setNewViewerPassword(e.target.value)}
                    required
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAddingViewer(false)}
                    className="h-8 text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={isCreatingViewer}
                    className="h-8 text-xs gap-1.5"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Create Viewer Account</span>
                  </Button>
                </div>
              </form>
            )}

            {/* Existing Viewer Accounts List */}
            {isLoadingViewers ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                Loading viewer credentials...
              </div>
            ) : viewerAccounts.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground space-y-2">
                <p>No viewer login accounts configured yet.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsAddingViewer(true);
                    setNewViewerUsername("viewer");
                    setNewViewerPassword(generateRandomPassword());
                    setShowNewViewerPassword(true);
                  }}
                  className="h-8 text-xs gap-1.5"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Create First Viewer Account</span>
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {viewerAccounts.map((viewer, index) => {
                  const isEditingThis = editingViewerId === viewer.userId;
                  const isPasswordVisible = visibleViewerPasswords[viewer.userId] ?? true;
                  const displayUser = viewer.displayUsername || viewer.email;
                  const hasStoredPass = Boolean(viewer.displayPassword);

                  return (
                    <div
                      key={viewer.userId}
                      className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                            Viewer #{index + 1}
                          </span>
                          <span className="text-xs font-mono font-semibold text-foreground truncate">
                            {viewer.email}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              isEditingThis ? setEditingViewerId(null) : handleStartEditViewer(viewer)
                            }
                            className="h-7 px-2.5 text-[11px] gap-1"
                          >
                            <Edit2 className="h-3 w-3" />
                            <span>{isEditingThis ? "Close" : "Edit"}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={deletingViewerId === viewer.userId}
                            onClick={() => handleDeleteViewerLogin(viewer)}
                            className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-500/10 border-rose-500/30"
                            title="Delete viewer account"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>

                      {/* Visible Username & Saved Password Box */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                            Login Username / Email
                          </span>
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-mono font-semibold text-foreground">
                            <span className="truncate">{displayUser}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyViewerText(displayUser, `user-${viewer.userId}`)}
                              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary cursor-pointer shrink-0"
                              title="Copy username"
                            >
                              {copiedViewerKey === `user-${viewer.userId}` ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                            Saved Password (পাসওয়ার্ড)
                          </span>
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-mono font-bold text-foreground">
                            {hasStoredPass ? (
                              <span className="truncate">
                                {isPasswordVisible ? viewer.displayPassword : "••••••••••••"}
                              </span>
                            ) : (
                              <span className="text-[11px] font-sans font-normal text-amber-600 dark:text-amber-400">
                                Not stored yet (click Edit to set)
                              </span>
                            )}
                            {hasStoredPass && (
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVisibleViewerPasswords((prev) => ({
                                      ...prev,
                                      [viewer.userId]: !isPasswordVisible,
                                    }))
                                  }
                                  className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                                  title={isPasswordVisible ? "Hide password" : "Show password"}
                                >
                                  {isPasswordVisible ? (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyViewerText(
                                      viewer.displayPassword || "",
                                      `pass-${viewer.userId}`
                                    )
                                  }
                                  className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary cursor-pointer"
                                  title="Copy password"
                                >
                                  {copiedViewerKey === `pass-${viewer.userId}` ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {hasStoredPass && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              const shareText = `📋 মেস গ্রুপ অডিট ভিউয়ার লগইন তথ্য:\n👤 ইউজারনেম: ${displayUser}\n🔑 পাসওয়ার্ড: ${viewer.displayPassword}\n🔗 লগইন লিংক: ${window.location.origin}/login`;
                              handleCopyViewerText(shareText, `share-${viewer.userId}`);
                            }}
                            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            {copiedViewerKey === `share-${viewer.userId}` ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>Copy Login Message (Username + Password)</span>
                          </button>
                        </div>
                      )}

                      {/* Inline Edit Form for this Viewer */}
                      {isEditingThis && (
                        <form
                          onSubmit={handleUpdateViewerLogin}
                          className="pt-3 border-t border-border/70 space-y-3"
                        >
                          <div className="space-y-1.5">
                            <Label htmlFor={`edit-viewer-user-${viewer.userId}`} className="text-xs">
                              Login Username / Email
                            </Label>
                            <Input
                              id={`edit-viewer-user-${viewer.userId}`}
                              type="text"
                              value={editViewerUsername}
                              onChange={(e) => setEditViewerUsername(e.target.value)}
                              required
                              className="h-9 text-xs font-mono"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <Label htmlFor={`edit-viewer-pass-${viewer.userId}`} className="text-xs">
                                Password
                              </Label>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditViewerPassword(generateRandomPassword());
                                    setShowEditViewerPassword(true);
                                  }}
                                  className="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
                                >
                                  <Sparkles className="h-3 w-3" />
                                  <span>Generate</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setShowEditViewerPassword(!showEditViewerPassword)}
                                  className="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
                                >
                                  {showEditViewerPassword ? (
                                    <EyeOff className="h-3 w-3" />
                                  ) : (
                                    <Eye className="h-3 w-3" />
                                  )}
                                  <span>{showEditViewerPassword ? "Hide" : "Show"}</span>
                                </button>
                              </div>
                            </div>
                            <Input
                              id={`edit-viewer-pass-${viewer.userId}`}
                              type={showEditViewerPassword ? "text" : "password"}
                              placeholder="Leave blank to keep current password"
                              value={editViewerPassword}
                              onChange={(e) => setEditViewerPassword(e.target.value)}
                              className="h-9 text-xs font-mono"
                            />
                            <p className="text-[10px] text-muted-foreground">
                              Leave blank to keep existing password unchanged.
                            </p>
                          </div>

                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setEditingViewerId(null)}
                              className="h-8 text-xs"
                            >
                              Cancel
                            </Button>
                            <Button
                              type="submit"
                              variant="primary"
                              size="sm"
                              isLoading={isUpdatingViewerLogin}
                              className="h-8 text-xs gap-1.5"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              <span>Save Viewer Credentials</span>
                            </Button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* =========================================================================
            CARD 4: ADMIN ACCOUNT & CREDENTIALS
            ========================================================================= */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" />
              <span>Administrator Login Account</span>
            </CardTitle>
            <CardDescription>
              Update your primary administrator login email and password
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpdateAdminCredentials} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="admin-email">Admin Login Email</Label>
                <Input
                  id="admin-email"
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  required
                />
                <p className="text-[11px] text-muted-foreground">
                  Your primary administrator login identifier.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="admin-new-password">New Password</Label>
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword(!showAdminPassword)}
                    className="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {showAdminPassword ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    <span>{showAdminPassword ? "Hide" : "Show"}</span>
                  </button>
                </div>
                <Input
                  id="admin-new-password"
                  type={showAdminPassword ? "text" : "password"}
                  placeholder="Enter new password (min 6 chars)"
                  value={adminNewPassword}
                  onChange={(e) => setAdminNewPassword(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-confirm-password">Confirm Password</Label>
                <Input
                  id="admin-confirm-password"
                  type={showAdminPassword ? "text" : "password"}
                  placeholder="Confirm new password"
                  value={adminConfirmPassword}
                  onChange={(e) => setAdminConfirmPassword(e.target.value)}
                />
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isUpdatingAdmin}
                  className="gap-2 w-full sm:w-auto h-10 sm:h-9"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Update Admin Credentials</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
        </>
        )}
      </div>
    </div>
  );
}
