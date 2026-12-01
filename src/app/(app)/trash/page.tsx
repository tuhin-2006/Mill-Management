"use client";

import * as React from "react";
import {
  Trash2,
  RotateCcw,
  Mail,
  Wallet,
  UtensilsCrossed,
  Users,
  Clock,
  Search,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Database,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  X,
  FolderArchive,
  type LucideIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getTrashItems,
  restoreTrashItem,
  permanentlyDeleteTrashItem,
  emptyTrash,
} from "@/lib/services";
import { TRASH_RETENTION_DAYS, TRASH_SQL_MIGRATION } from "@/lib/trash";
import { useRealtimeSync } from "@/hooks/use-realtime-sync";
import {
  formatBDT,
  formatDate,
  formatDateTime,
  formatTrashRemainingTime,
} from "@/lib/date";
import {
  TrashCategory,
  TrashEmailPayload,
  TrashItem,
  TrashMealPayload,
  TrashMemberPayload,
  TrashPaymentPayload,
} from "@/types";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

type TrashSectionFilter = "all" | TrashCategory;

interface SectionMeta {
  key: TrashSectionFilter;
  label: string;
  banglaLabel: string;
  description: string;
  icon: LucideIcon;
  badgeClass: string;
  iconBgClass: string;
}

const TRASH_SECTIONS: SectionMeta[] = [
  {
    key: "all",
    label: "All Sections",
    banglaLabel: "সকল আইটেম",
    description: "Everything backed up in Trash",
    icon: FolderArchive,
    badgeClass: "bg-primary/10 text-primary border-primary/20",
    iconBgClass: "bg-primary/10 text-primary",
  },
  {
    key: "email",
    label: "Emails",
    banglaLabel: "ইমেইল",
    description: "Deleted email delivery logs",
    icon: Mail,
    badgeClass: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    iconBgClass: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  },
  {
    key: "payment",
    label: "Payments",
    banglaLabel: "পেমেন্ট / জমা",
    description: "Deleted member deposits",
    icon: Wallet,
    badgeClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    iconBgClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  {
    key: "meal",
    label: "Meals",
    banglaLabel: "দৈনিক মিল",
    description: "Deleted daily meal entries",
    icon: UtensilsCrossed,
    badgeClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    iconBgClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
  {
    key: "member",
    label: "Members",
    banglaLabel: "সদস্য",
    description: "Deleted members & archives",
    icon: Users,
    badgeClass: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
    iconBgClass: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
  },
];

const SECTION_LOOKUP: Record<string, SectionMeta> = Object.fromEntries(
  TRASH_SECTIONS.map((s) => [s.key, s])
);

function TrashItemDetails({ item }: { item: TrashItem }) {
  if (item.category === "email") {
    const payload = item.payload as unknown as TrashEmailPayload;
    const log = payload?.log;
    if (!log) return null;
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Recipient</span>
          <span className="font-mono font-semibold text-foreground break-all">
            {log.recipient_email}
          </span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Type & Status</span>
          <span className="font-semibold text-foreground capitalize">
            {log.recipient_type} • {log.status}
          </span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Report Period</span>
          <span className="font-medium text-foreground">
            {log.report_period_start} → {log.report_period_end}
          </span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Original Sent At</span>
          <span className="font-medium text-foreground">
            {log.sent_at ? formatDateTime(log.sent_at) : "N/A"}
          </span>
        </div>
      </div>
    );
  }

  if (item.category === "payment") {
    const payload = item.payload as unknown as TrashPaymentPayload;
    const dep = payload?.deposit;
    if (!dep) return null;
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Member</span>
          <span className="font-semibold text-foreground">{payload.member_name || "Member"}</span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Amount</span>
          <span className="font-bold text-emerald-600 dark:text-emerald-400">
            +{formatBDT(Number(dep.amount) || 0)}
          </span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Deposit Date</span>
          <span className="font-medium text-foreground">{formatDate(dep.deposit_date)}</span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Note / Ref</span>
          <span className="font-medium text-foreground">{dep.note || "—"}</span>
        </div>
      </div>
    );
  }

  if (item.category === "meal") {
    const payload = item.payload as unknown as TrashMealPayload;
    const breakdown = payload?.member_breakdown || [];
    return (
      <div className="space-y-2.5 text-xs">
        <div className="flex flex-wrap gap-3 text-muted-foreground">
          <span>
            Date: <strong className="text-foreground">{formatDate(payload.meal_date)}</strong>
          </span>
          <span>
            Lunch: <strong className="text-foreground">{payload.lunch_count}</strong>
          </span>
          <span>
            Dinner: <strong className="text-foreground">{payload.dinner_count}</strong>
          </span>
          <span>
            Total Cost:{" "}
            <strong className="text-emerald-600 dark:text-emerald-400">
              {formatBDT(payload.total_cost)}
            </strong>
          </span>
        </div>
        {breakdown.length > 0 && (
          <div className="rounded-lg border border-border overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/60 text-muted-foreground text-[10px] uppercase">
                <tr>
                  <th className="py-2 px-3">Member</th>
                  <th className="py-2 px-2 text-center">Lunch</th>
                  <th className="py-2 px-2 text-center">Dinner</th>
                  <th className="py-2 px-2 text-center">Total</th>
                  <th className="py-2 px-3 text-right">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {breakdown.map((m) => (
                  <tr key={m.member_id}>
                    <td className="py-1.5 px-3 font-medium text-foreground">{m.member_name}</td>
                    <td className="py-1.5 px-2 text-center">{m.lunch}</td>
                    <td className="py-1.5 px-2 text-center">{m.dinner}</td>
                    <td className="py-1.5 px-2 text-center font-semibold">{m.total_meals}</td>
                    <td className="py-1.5 px-3 text-right font-semibold">{formatBDT(m.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (item.category === "member") {
    const payload = item.payload as unknown as TrashMemberPayload;
    const member = payload?.member;
    if (!member) return null;
    const totalDeposited = (payload.deposits || []).reduce(
      (sum, d) => sum + (Number(d.amount) || 0),
      0
    );
    const totalMeals = (payload.meal_entries || []).reduce(
      (sum, m) => sum + (Number(m.quantity) || 0),
      0
    );
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Member Status</span>
          <span className="font-semibold text-foreground capitalize">
            {member.name} ({member.status})
          </span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Email</span>
          <span className="font-mono text-foreground">{member.email || "No email"}</span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Archived Meals</span>
          <span className="font-semibold text-foreground">
            {totalMeals} meals ({payload.meal_entries?.length || 0} entries)
          </span>
        </div>
        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
          <span className="text-[10px] uppercase text-muted-foreground block">Archived Deposits</span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            {formatBDT(totalDeposited)} ({payload.deposits?.length || 0} txns)
          </span>
        </div>
      </div>
    );
  }

  return null;
}

export default function TrashPage() {
  const [items, setItems] = React.useState<TrashItem[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [isTableMissing, setIsTableMissing] = React.useState(false);
  const [copiedSql, setCopiedSql] = React.useState(false);

  const [activeSection, setActiveSection] = React.useState<TrashSectionFilter>("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [expandedIds, setExpandedIds] = React.useState<Set<string>>(new Set());

  const [busyItemId, setBusyItemId] = React.useState<string | null>(null);
  const [itemToDelete, setItemToDelete] = React.useState<TrashItem | null>(null);
  const [showEmptyModal, setShowEmptyModal] = React.useState(false);
  const [emptyScope, setEmptyScope] = React.useState<TrashSectionFilter>("all");
  const [isEmptying, setIsEmptying] = React.useState(false);

  const loadTrash = React.useCallback(async () => {
    try {
      const supabase = createClient();
      const data = await getTrashItems(supabase, "all");
      setItems(data);
      setIsTableMissing(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "TRASH_TABLE_MISSING") {
        setIsTableMissing(true);
      } else {
        toast.error("Failed to load Trash: " + msg);
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const supabase = createClient();
        const data = await getTrashItems(supabase, "all");
        if (!mounted) return;
        setItems(data);
        setIsTableMissing(false);
      } catch (err: unknown) {
        if (!mounted) return;
        const msg = err instanceof Error ? err.message : "";
        if (msg === "TRASH_TABLE_MISSING") {
          setIsTableMissing(true);
        } else {
          toast.error("Failed to load Trash: " + msg);
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    }
    void init();
    return () => {
      mounted = false;
    };
  }, []);

  useRealtimeSync(["trash", "all"], () => {
    void loadTrash();
  });

  const handleRefresh = () => {
    setIsRefreshing(true);
    void loadTrash();
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(TRASH_SQL_MIGRATION);
    setCopiedSql(true);
    toast.success("Trash SQL migration copied! Paste and Run in Supabase SQL Editor.");
    setTimeout(() => setCopiedSql(false), 3000);
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleRestore = async (item: TrashItem) => {
    try {
      setBusyItemId(item.id);
      const supabase = createClient();
      await restoreTrashItem(supabase, item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      toast.success(`Restored "${item.title}" back to active records.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to restore item.");
    } finally {
      setBusyItemId(null);
    }
  };

  const handleConfirmDeleteOne = async () => {
    if (!itemToDelete) return;
    try {
      setBusyItemId(itemToDelete.id);
      const supabase = createClient();
      await permanentlyDeleteTrashItem(supabase, itemToDelete.id);
      setItems((prev) => prev.filter((x) => x.id !== itemToDelete.id));
      toast.success(`Permanently deleted "${itemToDelete.title}" from Trash.`);
      setItemToDelete(null);
    } catch (err: unknown) {
      toast.error(
        "Failed to delete item: " + (err instanceof Error ? err.message : "")
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleConfirmEmptyTrash = async () => {
    try {
      setIsEmptying(true);
      const supabase = createClient();
      const deletedCount = await emptyTrash(supabase, emptyScope);
      if (emptyScope === "all") {
        setItems([]);
      } else {
        setItems((prev) => prev.filter((x) => x.category !== emptyScope));
      }
      setShowEmptyModal(false);
      toast.success(
        `Permanently deleted ${deletedCount} item${deletedCount === 1 ? "" : "s"} from Trash.`
      );
    } catch (err: unknown) {
      toast.error(
        "Failed to clear Trash: " + (err instanceof Error ? err.message : "")
      );
    } finally {
      setIsEmptying(false);
    }
  };

  const countsBySection = React.useMemo(() => {
    const counts: Record<TrashSectionFilter, number> = {
      all: items.length,
      email: 0,
      payment: 0,
      meal: 0,
      member: 0,
      other: 0,
    };
    for (const item of items) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [items]);

  const filteredItems = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activeSection !== "all" && item.category !== activeSection) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [items, activeSection, searchQuery]);

  const activeSectionMeta = SECTION_LOOKUP[activeSection] || TRASH_SECTIONS[0];
  const activeSectionCount = countsBySection[activeSection] || 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trash & 10-Day Backup"
        description={`Deleted emails, payments, daily meals, and members stay organized here for ${TRASH_RETENTION_DAYS} days before automatic permanent deletion.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              isLoading={isRefreshing}
              className="gap-1.5"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Refresh</span>
            </Button>
            {activeSection !== "all" && activeSectionCount > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEmptyScope(activeSection);
                  setShowEmptyModal(true);
                }}
                className="gap-1.5 text-rose-600 border-rose-500/30 hover:bg-rose-500/10"
              >
                <Trash2 className="h-4 w-4" />
                <span>
                  Delete All {activeSectionMeta.label} ({activeSectionCount})
                </span>
              </Button>
            )}
            <Button
              variant="destructive"
              size="sm"
              disabled={items.length === 0 || isTableMissing}
              onClick={() => {
                setEmptyScope("all");
                setShowEmptyModal(true);
              }}
              className="gap-1.5"
            >
              <Trash2 className="h-4 w-4" />
              <span>Delete All ({items.length})</span>
            </Button>
          </div>
        }
      />

      {/* SQL Migration Setup Alert if trash_items table doesn't exist yet */}
      {isTableMissing && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 sm:p-5 text-foreground shadow-sm">
          <div className="flex items-start gap-3.5">
            <div className="rounded-lg bg-amber-500/20 p-2.5 text-amber-600 dark:text-amber-400 shrink-0">
              <Database className="h-5 w-5" />
            </div>
            <div className="flex-1 space-y-2 min-w-0">
              <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Trash Database Setup Required (সুপাবেসে Trash টেবিল তৈরি করুন)
              </h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                ১০ দিনের অটোমেটিক ব্যাকআপ ও সেকশন-ভিত্তিক Trash চালু করতে{" "}
                <code className="font-mono text-xs">public.trash_items</code> টেবিলটি
                Supabase SQL Editor-এ একবার রান করতে হবে। নিচের বাটনে ক্লিক করে SQL কপি করে
                Supabase-এ Paste ও Run করুন।
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-2.5">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleCopySql}
                  className="h-8 text-xs gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
                >
                  {copiedSql ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {copiedSql ? "Trash SQL Copied!" : "Copy Trash SQL Script"}
                  </span>
                </Button>
                <a
                  href="https://supabase.com/dashboard/project/hnmvuopdpubdlsveojrq/sql/new"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg border border-border text-xs font-medium hover:bg-muted/60 transition-colors"
                >
                  <span>Open Supabase SQL Editor</span>
                  <ExternalLink className="h-3 w-3 text-muted-foreground" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 10-Day Automatic Retention Policy Notice */}
      <div className="rounded-xl border border-border bg-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-foreground">
              {TRASH_RETENTION_DAYS}-Day Automatic Backup & Auto-Cleanup Policy
            </p>
            <p className="text-muted-foreground">
              ডিলিট করা ইমেইল, পেমেন্ট, দৈনিক মিল এবং সদস্যের তথ্য ১০ দিন পর্যন্ত সংরক্ষিত থাকবে। ১০ দিন পর স্বয়ংক্রিয়ভাবে স্থায়ী ডিলিট হয়ে যাবে, অথবা অ্যাডমিন নিজেই যেকোনো সময় ডিলিট/রিস্টোর করতে পারবেন।
            </p>
          </div>
        </div>
        <Badge variant="outline" className="text-[11px] gap-1 shrink-0 self-start sm:self-center">
          <Clock className="h-3 w-3 text-primary" />
          <span>{TRASH_RETENTION_DAYS} Days Retention</span>
        </Badge>
      </div>

      {/* Categorized Section Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {TRASH_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const count = countsBySection[sec.key] || 0;
          const isSelected = activeSection === sec.key;

          return (
            <button
              key={sec.key}
              type="button"
              onClick={() => setActiveSection(sec.key)}
              className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                isSelected
                  ? "border-primary bg-primary/10 shadow-xs ring-1 ring-primary/30"
                  : "border-border bg-card hover:bg-muted/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className={`p-2 rounded-lg ${sec.iconBgClass}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <span className="text-xl font-extrabold text-foreground">{count}</span>
              </div>
              <div className="mt-2.5">
                <p className="text-xs font-bold text-foreground truncate">{sec.label}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {sec.banglaLabel} &bull; {sec.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter & Search Bar */}
      <Card className="border-border/80 shadow-2xs">
        <CardContent className="p-3.5 sm:p-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {TRASH_SECTIONS.map((sec) => {
                const count = countsBySection[sec.key] || 0;
                const isSelected = activeSection === sec.key;
                return (
                  <button
                    key={sec.key}
                    type="button"
                    onClick={() => setActiveSection(sec.key)}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {sec.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search deleted items..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9 text-xs sm:text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Trash Items List */}
      <Card className="border-border/80 shadow-2xs">
        <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <activeSectionMeta.icon className="h-4 w-4 text-primary" />
            <span>
              {activeSectionMeta.label} ({filteredItems.length})
            </span>
          </CardTitle>
          <span className="text-xs text-muted-foreground hidden sm:inline">
            Restore anytime within {TRASH_RETENTION_DAYS} days or permanently delete
          </span>
        </CardHeader>
        <CardContent className="p-4">
          {isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Loading Trash items...
            </div>
          ) : isTableMissing ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Run the Trash SQL setup script above to start backing up deleted items.
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <div className="h-12 w-12 rounded-full bg-muted/60 flex items-center justify-center mx-auto text-muted-foreground">
                <Trash2 className="h-6 w-6 opacity-60" />
              </div>
              <p className="text-sm font-semibold text-foreground">
                {items.length === 0
                  ? "Trash is empty"
                  : `No items in ${activeSectionMeta.label}`}
              </p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                {items.length === 0
                  ? "When you delete email logs, payments, daily meals, or members, they will appear here organized by section for 10 days."
                  : "Try clearing your search filter or switching to another Trash section."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((item) => {
                const sec = SECTION_LOOKUP[item.category] || TRASH_SECTIONS[0];
                const Icon = sec.icon;
                const remaining = formatTrashRemainingTime(item.expires_at);
                const isExpanded = expandedIds.has(item.id);
                const isBusy = busyItemId === item.id;

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-border bg-card/60 p-3.5 sm:p-4 space-y-3 transition-colors hover:border-border/90"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={`p-2.5 rounded-xl shrink-0 ${sec.iconBgClass}`}>
                          <Icon className="h-4 w-4" />
                        </div>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${sec.badgeClass}`}
                            >
                              {sec.label}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                remaining.isCritical
                                  ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                                  : remaining.isExpiringSoon
                                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                                  : "bg-muted text-muted-foreground border-border"
                              }`}
                              title={`Auto-deletes on ${formatDateTime(item.expires_at)}`}
                            >
                              <Clock className="h-2.5 w-2.5" />
                              <span>{remaining.label}</span>
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              Deleted {formatDateTime(item.deleted_at)}
                            </span>
                          </div>

                          <h4 className="text-sm font-bold text-foreground truncate">
                            {item.title}
                          </h4>
                          {item.subtitle && (
                            <p className="text-xs text-muted-foreground truncate">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Item Actions */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-border/50">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => toggleExpanded(item.id)}
                          className="h-8 text-xs gap-1 text-muted-foreground"
                        >
                          <span>{isExpanded ? "Hide Details" : "Details"}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          isLoading={isBusy}
                          onClick={() => handleRestore(item)}
                          className="h-8 text-xs gap-1.5 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Restore</span>
                        </Button>

                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => setItemToDelete(item)}
                          className="h-8 text-xs gap-1.5"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </Button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-3 border-t border-border/60 animate-in fade-in">
                        <TrashItemDetails item={item} />
                        <p className="text-[10px] text-muted-foreground mt-2">
                          Scheduled automatic deletion: {formatDateTime(item.expires_at)} ({remaining.banglaLabel})
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Single Permanent Delete Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <Card className="w-full max-w-md shadow-2xl border-destructive/40">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <CardTitle className="text-base font-bold text-destructive flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                <span>Delete Permanently</span>
              </CardTitle>
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                className="text-muted-foreground hover:text-foreground p-1 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <p className="text-sm text-foreground">
                Are you sure you want to permanently delete{" "}
                <strong>{itemToDelete.title}</strong> from Trash? This action cannot be undone.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setItemToDelete(null)}
                  disabled={busyItemId === itemToDelete.id}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmDeleteOne}
                  isLoading={busyItemId === itemToDelete.id}
                  className="gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Forever</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Delete All / Empty Section Confirmation Modal */}
      {showEmptyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <Card className="w-full max-w-md shadow-2xl border-destructive/40">
            <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
              <CardTitle className="text-base font-bold text-destructive flex items-center gap-2">
                <Trash2 className="h-4 w-4" />
                <span>
                  {emptyScope === "all"
                    ? "Delete All Trash Permanently"
                    : `Delete All in ${SECTION_LOOKUP[emptyScope]?.label || emptyScope}`}
                </span>
              </CardTitle>
              <button
                type="button"
                onClick={() => setShowEmptyModal(false)}
                className="text-muted-foreground hover:text-foreground p-1 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-xs text-foreground space-y-1">
                <p className="font-semibold text-destructive">
                  ⚠️ স্থায়ীভাবে মুছে ফেলার সতর্কবার্তা (Permanent Deletion Warning):
                </p>
                <p className="text-muted-foreground">
                  {emptyScope === "all"
                    ? `This will permanently delete all ${items.length} item(s) across every section in Trash. They cannot be recovered afterward.`
                    : `This will permanently delete all ${countsBySection[emptyScope] || 0} item(s) in the ${SECTION_LOOKUP[emptyScope]?.label} section.`}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowEmptyModal(false)}
                  disabled={isEmptying}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmEmptyTrash}
                  isLoading={isEmptying}
                  className="gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Confirm Delete All</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
