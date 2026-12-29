"use client";

import * as React from "react";
import {
  ShieldCheck,
  UserPlus,
  KeyRound,
  Eye,
  EyeOff,
  Edit2,
  Trash2,
  Copy,
  Check,
  Sparkles,
  X,
  Save,
  AlertTriangle,
  Lock,
  RefreshCw,
} from "lucide-react";
import {
  FEATURE_DEFINITIONS,
  PERMISSION_PRESETS,
  countGrantedPermissions,
  normalizePermissions,
} from "@/lib/permissions";
import { FeatureKey, UserPermissions } from "@/types";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

interface AccessProfile {
  userId: string;
  email: string;
  displayName: string;
  displayUsername: string;
  displayPassword: string | null;
  permissions: UserPermissions;
  createdAt: string;
  lastSignInAt: string | null;
}

function generateRandomPassword(length = 10): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#!";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

export default function AccessProfilesPage() {
  const [profiles, setProfiles] = React.useState<AccessProfile[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [migrationRequired, setMigrationRequired] = React.useState(false);
  const [visiblePasswords, setVisiblePasswords] = React.useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = React.useState(false);
  const [editingProfile, setEditingProfile] = React.useState<AccessProfile | null>(null);
  const [displayName, setDisplayName] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showModalPassword, setShowModalPassword] = React.useState(true);
  const [permissions, setPermissions] = React.useState<UserPermissions>({});
  const [isSaving, setIsSaving] = React.useState(false);

  const fetchProfiles = React.useCallback(async (isManual = false) => {
    try {
      if (isManual) setIsRefreshing(true);
      const res = await fetch("/api/admin/access-profiles", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load access profiles");
      }
      setProfiles(data.profiles || []);
      setMigrationRequired(Boolean(data.migrationRequired));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to load access profiles");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchProfiles(false);
  }, [fetchProfiles]);

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    toast.success("Copied to clipboard!");
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const openCreateModal = () => {
    setEditingProfile(null);
    setDisplayName("");
    setUsername("");
    setPassword(generateRandomPassword());
    setShowModalPassword(true);
    setPermissions({
      dashboard: { view: true, edit: false },
      meals: { view: true, edit: true },
      ledger: { view: true, edit: false },
    });
    setIsModalOpen(true);
  };

  const openEditModal = (profile: AccessProfile) => {
    setEditingProfile(profile);
    setDisplayName(profile.displayName);
    setUsername(profile.displayUsername);
    setPassword("");
    setShowModalPassword(true);
    setPermissions(normalizePermissions(profile.permissions));
    setIsModalOpen(true);
  };

  const toggleView = (key: FeatureKey) => {
    setPermissions((prev) => {
      const current = prev[key];
      const nextView = !(current?.view || current?.edit);
      if (!nextView) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return {
        ...prev,
        [key]: { view: true, edit: false },
      };
    });
  };

  const toggleEdit = (key: FeatureKey) => {
    setPermissions((prev) => {
      const current = prev[key];
      const nextEdit = !current?.edit;
      return {
        ...prev,
        [key]: {
          view: true, // Edit always grants View
          edit: nextEdit,
        },
      };
    });
  };

  const handleApplyPreset = (presetPerms: UserPermissions) => {
    setPermissions(normalizePermissions(presetPerms));
  };

  const handleSelectAllView = () => {
    const next: UserPermissions = {};
    for (const def of FEATURE_DEFINITIONS) {
      next[def.key] = { view: true, edit: Boolean(permissions[def.key]?.edit && def.supportsEdit) };
    }
    setPermissions(next);
  };

  const handleClearAll = () => {
    setPermissions({});
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizePermissions(permissions);

    if (!displayName.trim()) {
      toast.error("Please enter a profile name (e.g. Meal Manager).");
      return;
    }
    if (!editingProfile && !username.trim()) {
      toast.error("Please enter a username or email.");
      return;
    }
    if (!editingProfile && password.trim().length < 6) {
      toast.error("Password must be at least 6 characters.");
      return;
    }
    if (editingProfile && password.trim() && password.trim().length < 6) {
      toast.error("New password must be at least 6 characters.");
      return;
    }
    if (Object.keys(cleaned).length === 0) {
      toast.error("Please select at least one feature (View or Edit).");
      return;
    }

    try {
      setIsSaving(true);
      const res = await fetch("/api/admin/access-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: editingProfile?.userId,
          displayName: displayName.trim(),
          username: username.trim(),
          password: password.trim() || undefined,
          permissions: cleaned,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save access profile");
      }

      toast.success(data.message || "Access profile saved!");
      setIsModalOpen(false);
      await fetchProfiles(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save access profile");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteProfile = async (profile: AccessProfile) => {
    if (
      !confirm(
        `Delete access profile "${profile.displayName}" (${profile.displayUsername})?\nThey will no longer be able to log in.`
      )
    ) {
      return;
    }

    try {
      setDeletingId(profile.userId);
      const res = await fetch(
        `/api/admin/access-profiles?userId=${encodeURIComponent(profile.userId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete access profile");
      }
      toast.success(data.message || "Access profile removed.");
      setProfiles((prev) => prev.filter((p) => p.userId !== profile.userId));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to delete access profile");
    } finally {
      setDeletingId(null);
    }
  };

  const totalEditProfiles = profiles.filter((p) => countGrantedPermissions(p.permissions).editCount > 0).length;
  const totalViewOnlyProfiles = profiles.length - totalEditProfiles;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Access Profiles & Permissions"
        description="কাস্টম ইউজারনেম ও পাসওয়ার্ড তৈরি করে প্রতিটি প্রোফাইলের জন্য আলাদা আলাদা View অথবা Edit এক্সেস নির্ধারণ করুন।"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchProfiles(true)}
              isLoading={isRefreshing}
              className="gap-1.5"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Refresh</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={openCreateModal}
              className="gap-1.5 shadow-xs"
            >
              <UserPlus className="h-4 w-4" />
              <span>New Access Profile</span>
            </Button>
          </div>
        }
      />

      {migrationRequired && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1.5">
            <p className="font-bold text-amber-800 dark:text-amber-300">
              Database Migration Required (একবার রান করতে হবে)
            </p>
            <p className="text-muted-foreground leading-relaxed">
              কাস্টম Access Profile ফিচারটি চালু করতে Supabase SQL Editor-এ গিয়ে{" "}
              <code className="px-1.5 py-0.5 rounded bg-muted font-mono text-foreground">
                supabase/migrations/008_custom_access_profiles.sql
              </code>{" "}
              ফাইলটির SQL রান করুন।
            </p>
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <Card className="border-border/80 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Total Custom Profiles
              </span>
              <p className="text-2xl font-bold text-foreground mt-1">{profiles.length}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                With Edit Access
              </span>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                {totalEditProfiles}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600">
              <Edit2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                View-Only Profiles
              </span>
              <p className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1">
                {totalViewOnlyProfiles}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600">
              <Eye className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Profiles List */}
      <Card className="border-border/80 shadow-2xs">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            <span>Custom Access Profiles ({profiles.length})</span>
          </CardTitle>
          <CardDescription>
            প্রতিটি প্রোফাইল আলাদা ইউজারনেম ও পাসওয়ার্ড দিয়ে লগইন করতে পারবে এবং শুধু নির্ধারিত ফিচার দেখতে বা আপডেট করতে পারবে।
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4">
          {isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Loading access profiles...
            </div>
          ) : profiles.length === 0 ? (
            <div className="py-14 text-center space-y-3">
              <div className="h-12 w-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  No custom access profiles yet
                </p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  কাউকে নির্দিষ্ট ফিচারে View বা Edit এক্সেস দিতে &quot;New Access Profile&quot; বাটনে ক্লিক করে ইউজারনেম, পাসওয়ার্ড ও পারমিশন সেট করুন।
                </p>
              </div>
              <Button size="sm" variant="primary" onClick={openCreateModal} className="gap-1.5">
                <UserPlus className="h-4 w-4" />
                <span>Create First Profile</span>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {profiles.map((profile) => {
                const isPassVisible = Boolean(visiblePasswords[profile.userId]);
                const counts = countGrantedPermissions(profile.permissions);

                return (
                  <div
                    key={profile.userId}
                    className="rounded-xl border border-border bg-card/60 p-4 space-y-3.5 shadow-2xs"
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-10 w-10 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 border border-amber-500/25 flex items-center justify-center font-bold text-xs shrink-0">
                          {profile.displayName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-sm text-foreground truncate">
                            {profile.displayName}
                          </h4>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                              {counts.viewCount} View
                            </Badge>
                            {counts.editCount > 0 ? (
                              <Badge variant="success" className="text-[10px] px-1.5 py-0">
                                {counts.editCount} Edit
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                Read-Only
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => openEditModal(profile)}
                          className="h-8 w-8"
                          title="Edit profile & permissions"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          disabled={deletingId === profile.userId}
                          onClick={() => void handleDeleteProfile(profile)}
                          className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          title="Delete access profile"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {/* Credentials Box */}
                    <div className="rounded-lg border border-border/70 bg-muted/35 p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground shrink-0">Username:</span>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono font-semibold text-foreground truncate">
                            {profile.displayUsername}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(profile.displayUsername, `u-${profile.userId}`)
                            }
                            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Copy username"
                          >
                            {copiedKey === `u-${profile.userId}` ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground shrink-0">Password:</span>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono font-semibold text-foreground truncate">
                            {profile.displayPassword
                              ? isPassVisible
                                ? profile.displayPassword
                                : "••••••••"
                              : "Hidden (reset via Edit)"}
                          </span>
                          {profile.displayPassword && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setVisiblePasswords((prev) => ({
                                    ...prev,
                                    [profile.userId]: !prev[profile.userId],
                                  }))
                                }
                                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                                title={isPassVisible ? "Hide password" : "Show password"}
                              >
                                {isPassVisible ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopy(profile.displayPassword!, `p-${profile.userId}`)
                                }
                                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                                title="Copy password"
                              >
                                {copiedKey === `p-${profile.userId}` ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {profile.lastSignInAt && (
                        <div className="text-[10px] text-muted-foreground pt-1 border-t border-border/50">
                          Last login: {new Date(profile.lastSignInAt).toLocaleString()}
                        </div>
                      )}
                    </div>

                    {/* Granted Feature Permission Chips */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                        Feature Access
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {FEATURE_DEFINITIONS.map((def) => {
                          const perm = profile.permissions[def.key];
                          if (!perm?.view && !perm?.edit) return null;
                          const canEdit = def.supportsEdit && Boolean(perm.edit);
                          return (
                            <span
                              key={def.key}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                                canEdit
                                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                                  : "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25"
                              }`}
                            >
                              {canEdit ? (
                                <Edit2 className="h-2.5 w-2.5" />
                              ) : (
                                <Eye className="h-2.5 w-2.5" />
                              )}
                              <span>{def.label}</span>
                              <span className="text-[9px] opacity-80 uppercase">
                                {canEdit ? "Edit" : "View"}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Admin Security Note */}
      <div className="rounded-xl border border-border bg-card p-3.5 sm:p-4 flex items-start gap-3 text-xs text-muted-foreground">
        <Lock className="h-4 w-4 text-primary shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-foreground">Security Guarantee:</strong> কাস্টম প্রোফাইল কখনোই এই{" "}
          <strong>Access Profiles</strong> পেজ দেখতে বা অন্য কারো পাসওয়ার্ড/পারমিশন পরিবর্তন করতে পারবে না। প্রতিটি View/Edit নিয়ম UI, Server API এবং Supabase RLS — তিন স্তরেই সুরক্ষিত থাকে।
        </p>
      </div>

      {/* CREATE / EDIT PROFILE MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-150">
          <Card className="w-full max-w-2xl shadow-2xl border-border max-h-[92vh] flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-border shrink-0">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  <span>
                    {editingProfile
                      ? `Edit Access Profile — ${editingProfile.displayName}`
                      : "Create Custom Access Profile"}
                  </span>
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  লগইন তথ্য দিন এবং প্রতিটি ফিচারের জন্য View অথবা View + Edit সিলেক্ট করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </CardHeader>

            <form
              onSubmit={handleSaveProfile}
              className="flex flex-col flex-1 min-h-0 overflow-hidden"
            >
              <CardContent className="pt-4 space-y-5 overflow-y-auto flex-1">
                {/* 1. Profile & Credentials */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="profile-name">Profile Name / Label (নাম)</Label>
                    <Input
                      id="profile-name"
                      placeholder="e.g. Rahim (Meal Manager), Auditor, Assistant"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="profile-username">Login Username or Email</Label>
                    <Input
                      id="profile-username"
                      placeholder="e.g. mealmanager or user@gmail.com"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required={!editingProfile}
                    />
                    <p className="text-[10px] text-muted-foreground">
                      @ ছাড়া শুধু ইউজারনেম দিলেও লগইন কাজ করবে।
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="profile-password">
                        {editingProfile ? "New Password (Optional)" : "Password"}
                      </Label>
                      <button
                        type="button"
                        onClick={() => {
                          setPassword(generateRandomPassword());
                          setShowModalPassword(true);
                        }}
                        className="text-[11px] text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Generate</span>
                      </button>
                    </div>
                    <div className="relative">
                      <Input
                        id="profile-password"
                        type={showModalPassword ? "text" : "password"}
                        placeholder={
                          editingProfile
                            ? "Leave blank to keep existing"
                            : "Minimum 6 characters"
                        }
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required={!editingProfile}
                        className="pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setShowModalPassword((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        aria-label="Toggle password visibility"
                      >
                        {showModalPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* 2. Quick Presets */}
                <div className="space-y-2 pt-3 border-t border-border/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">
                      Quick Presets (দ্রুত নির্বাচন)
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={handleSelectAllView}
                        className="text-primary hover:underline cursor-pointer font-medium"
                      >
                        All View
                      </button>
                      <span className="text-muted-foreground">•</span>
                      <button
                        type="button"
                        onClick={handleClearAll}
                        className="text-muted-foreground hover:text-destructive cursor-pointer font-medium"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PERMISSION_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyPreset(preset.permissions)}
                        className="text-left p-2.5 rounded-lg border border-border bg-muted/30 hover:bg-primary/10 hover:border-primary/40 transition-colors cursor-pointer"
                      >
                        <span className="text-xs font-semibold text-foreground block truncate">
                          {preset.label}
                        </span>
                        <span className="text-[10px] text-muted-foreground block truncate">
                          {preset.labelBn}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3. Feature Permissions Matrix */}
                <div className="space-y-2">
                  <span className="text-xs font-bold text-foreground block">
                    Feature Permissions (কোন ফিচার দেখতে / আপডেট করতে পারবে)
                  </span>

                  <div className="rounded-xl border border-border overflow-hidden divide-y divide-border">
                    <div className="grid grid-cols-[minmax(0,1fr)_70px_76px] sm:grid-cols-[minmax(0,1fr)_88px_96px] gap-2 px-3 py-2 bg-muted/60 text-[10px] uppercase tracking-wider font-bold text-muted-foreground">
                      <span>Feature</span>
                      <span className="text-center">View</span>
                      <span className="text-center">Edit</span>
                    </div>

                    {FEATURE_DEFINITIONS.map((def) => {
                      const perm = permissions[def.key];
                      const viewChecked = Boolean(perm?.view || perm?.edit);
                      const editChecked = Boolean(def.supportsEdit && perm?.edit);

                      return (
                        <div
                          key={def.key}
                          className={`grid grid-cols-[minmax(0,1fr)_70px_76px] sm:grid-cols-[minmax(0,1fr)_88px_96px] gap-2 px-3 py-2.5 items-center transition-colors ${
                            editChecked
                              ? "bg-emerald-500/[0.05]"
                              : viewChecked
                              ? "bg-blue-500/[0.04]"
                              : "bg-card"
                          }`}
                        >
                          <div className="min-w-0 pr-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs sm:text-sm font-semibold text-foreground">
                                {def.label}
                              </span>
                              <span className="text-[10px] text-muted-foreground hidden sm:inline">
                                ({def.labelBn})
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {def.supportsEdit && def.editHint ? def.editHint : def.description}
                            </p>
                          </div>

                          {/* View Toggle */}
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => toggleView(def.key)}
                              aria-pressed={viewChecked}
                              className={`h-7.5 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                                viewChecked
                                  ? "bg-blue-600 text-white border-blue-500"
                                  : "bg-muted text-muted-foreground border-border hover:text-foreground"
                              }`}
                            >
                              <Eye className="h-3 w-3 shrink-0" />
                              <span className="hidden sm:inline">
                                {viewChecked ? "On" : "Off"}
                              </span>
                            </button>
                          </div>

                          {/* Edit Toggle */}
                          <div className="flex justify-center">
                            {def.supportsEdit ? (
                              <button
                                type="button"
                                onClick={() => toggleEdit(def.key)}
                                aria-pressed={editChecked}
                                className={`h-7.5 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                                  editChecked
                                    ? "bg-emerald-600 text-white border-emerald-500"
                                    : "bg-muted text-muted-foreground border-border hover:text-foreground"
                                }`}
                              >
                                <Edit2 className="h-3 w-3 shrink-0" />
                                <span className="hidden sm:inline">
                                  {editChecked ? "On" : "Off"}
                                </span>
                              </button>
                            ) : (
                              <span className="text-[10px] text-muted-foreground/60 select-none">
                                View only
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </CardContent>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 p-4 border-t border-border bg-card shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={isSaving}
                  className="gap-1.5 shadow-sm"
                >
                  <Save className="h-4 w-4" />
                  <span>{editingProfile ? "Save Changes" : "Create Access Profile"}</span>
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
