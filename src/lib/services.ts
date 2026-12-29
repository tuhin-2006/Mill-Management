import { SupabaseClient } from "@supabase/supabase-js";
import {
  Member,
  MealEntry,
  Deposit,
  Settings,
  MemberSummary,
  GroupSummary,
  DailyLedgerRow,
  DailyMemberMealDetail,
  DailyDepositDetail,
  PeriodPaymentRecord,
  DateGroupedPayment,
  PeriodLedgerReport,
  PeriodMemberStatement,
  UserProfile,
  UserRole,
  GroupDailyPayment,
  GroupAggregateDailyRow,
  GroupAggregateReport,
  MemberPersonalStatement,
  EmailLog,
  Adjustment,
  TrashCategory,
  TrashItem,
  EnteredMealDateSummary,
  SkippedMealDateInfo,
  MealEntryCoverage,
} from "@/types";
import { canViewFeature, normalizePermissions } from "@/lib/permissions";
import {
  addDaysToDateString,
  diffCalendarDays,
  getPresetDateRange,
  getTodayInDhaka,
  getWeekdayName,
  isFridayDate,
  isValidDateString,
} from "@/lib/date";
import {
  buildEmailTrashRecord,
  buildMealTrashRecord,
  buildMemberTrashRecord,
  buildPaymentTrashRecord,
  clearTrashRecords,
  deleteTrashRecordPermanently,
  fetchTrashItems,
  moveRecordsToTrash,
  purgeExpiredTrashItems,
  restoreTrashRecord,
} from "@/lib/trash";

// ==============================================================================
// In-Memory Fast Cache & Request Deduplication (Zero-latency client navigation)
// ==============================================================================
interface CacheItem<T> {
  data: T;
  timestamp: number;
}

const memoryCache = new Map<string, CacheItem<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();
const CLIENT_TTL_MS = 300_000; // 5 minutes TTL (actively invalidated by mutations & Realtime)
const SERVER_PROFILE_TTL_MS = 5_000; // Short per-user TTL for SSR layout+page deduplication
let cacheMutationVersion = 0;
const seenSsrNonces = new Map<string, number>();

type CacheInvalidationListener = (prefix?: string) => void;
const invalidationListeners = new Set<CacheInvalidationListener>();

/**
 * Register a listener to be notified whenever cache keys are invalidated
 */
export function onCacheInvalidated(listener: CacheInvalidationListener): () => void {
  invalidationListeners.add(listener);
  return () => {
    invalidationListeners.delete(listener);
  };
}

/**
 * Silently clear keys from the in-memory cache without notifying invalidation listeners.
 * Used by real-time notification handlers to prevent infinite recursion loops.
 */
export function clearCacheSilently(prefix?: string): void {
  if (
    typeof window !== "undefined" &&
    (!prefix ||
      !["trash", "email_logs", "user_credentials"].some((p) =>
        prefix.startsWith(p)
      ))
  ) {
    cacheMutationVersion += 1;
  }

  if (!prefix) {
    memoryCache.clear();
    inFlightRequests.clear();
  } else {
    for (const key of memoryCache.keys()) {
      if (key.startsWith(prefix)) {
        memoryCache.delete(key);
      }
    }
    for (const key of inFlightRequests.keys()) {
      if (key.startsWith(prefix)) {
        inFlightRequests.delete(key);
      }
    }
  }
}

/**
 * Invalidate in-memory cache and notify all active query subscribers
 */
export function invalidateCache(prefix?: string): void {
  clearCacheSilently(prefix);

  // Notify listeners immediately
  invalidationListeners.forEach((listener) => {
    try {
      listener(prefix);
    } catch (e) {
      console.error("Cache invalidation listener error:", e);
    }
  });
}

/**
 * Retrieves a cached item if within TTL.
 * On the server, only short-lived user-keyed profile entries are reused to avoid cross-request staleness.
 */
export function getFromCache<T>(key: string): T | null {
  const isBrowser = typeof window !== "undefined";
  if (!isBrowser && !key.startsWith("user_profile_")) {
    return null;
  }

  const item = memoryCache.get(key);
  if (!item) return null;

  const ttl = isBrowser ? CLIENT_TTL_MS : SERVER_PROFILE_TTL_MS;
  if (Date.now() - item.timestamp > ttl) {
    memoryCache.delete(key);
    return null;
  }
  return item.data as T;
}

/**
 * Returns currently cached data regardless of TTL (for instant Stale-While-Revalidate render)
 */
export function getCachedItem<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  const item = memoryCache.get(key);
  return item ? (item.data as T) : null;
}

export function setToCache<T>(key: string, data: T): void {
  if (typeof window === "undefined" && !key.startsWith("user_profile_")) {
    return;
  }
  memoryCache.set(key, { data, timestamp: Date.now() });
}

/**
 * Deduplicates concurrent client fetches for the same cache key and stores the result if still current.
 */
async function withClientCache<T>(
  key: string,
  fetcher: () => Promise<T>
): Promise<T> {
  if (typeof window === "undefined") {
    return fetcher();
  }

  const cached = getFromCache<T>(key);
  if (cached !== null) {
    return cached;
  }

  const existingPromise = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existingPromise) {
    return existingPromise;
  }

  const wrappedPromise: Promise<T> = fetcher()
    .then((result) => {
      if (inFlightRequests.get(key) === wrappedPromise) {
        setToCache(key, result);
      }
      return result;
    })
    .finally(() => {
      if (inFlightRequests.get(key) === wrappedPromise) {
        inFlightRequests.delete(key);
      }
    });

  inFlightRequests.set(key, wrappedPromise);
  return wrappedPromise;
}

/**
 * Default fallback settings
 */
export const DEFAULT_SETTINGS: Settings = {
  id: 1,
  app_name: "Mill Manager",
  meal_price: 60.0,
  friday_meal_price: 120.0,
  currency: "BDT",
  timezone: "Asia/Dhaka",
  friday_dinner_disabled: true,
  auto_email_enabled: false,
  weekly_report_day: "Friday",
  weekly_report_time: "20:00",
  gas_web_app_url: null,
  updated_at: new Date().toISOString(),
};

/**
 * 1. Fetch system settings
 */
export async function getSettings(supabase: SupabaseClient): Promise<Settings> {
  return withClientCache("settings", async () => {
    const { data, error } = await supabase
      .from("settings")
      .select("*")
      .eq("id", 1)
      .single();

    if (error || !data) {
      return DEFAULT_SETTINGS;
    }

    return {
      ...data,
      meal_price: Number(data.meal_price),
      friday_meal_price: data.friday_meal_price != null ? Number(data.friday_meal_price) : 120.0,
    };
  });
}

/**
 * 2. Update system settings
 */
export async function updateSettings(
  supabase: SupabaseClient,
  updates: Partial<Omit<Settings, "id" | "updated_at">>
): Promise<Settings> {
  invalidateCache();
  const res = await supabase
    .from("settings")
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1)
    .select()
    .single();

  let data = res.data;
  const error = res.error;

  // If columns don't exist yet in Supabase, retry without them gracefully
  if (error && (error.message.includes("friday_meal_price") || error.message.includes("group_ledger_viewer_email") || error.message.includes("gas_web_app_url"))) {
    const fallbackUpdates = { ...updates };
    if (error.message.includes("friday_meal_price")) delete fallbackUpdates.friday_meal_price;
    if (error.message.includes("group_ledger_viewer_email")) delete fallbackUpdates.group_ledger_viewer_email;
    if (error.message.includes("gas_web_app_url")) delete fallbackUpdates.gas_web_app_url;
    const retry = await supabase
      .from("settings")
      .update({
        ...fallbackUpdates,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1)
      .select()
      .single();

    if (retry.error) {
      throw new Error(`Failed to update settings: ${retry.error.message}`);
    }
    data = retry.data;
  } else if (error) {
    throw new Error(`Failed to update settings: ${error.message}`);
  }

  const result: Settings = {
    ...data,
    meal_price: Number(data.meal_price),
    friday_meal_price:
      data.friday_meal_price != null
        ? Number(data.friday_meal_price)
        : updates.friday_meal_price != null
        ? Number(updates.friday_meal_price)
        : 120.0,
  };

  setToCache("settings", result);
  return result;
}

/**
 * 3. Fetch all members
 */
export async function getMembers(supabase: SupabaseClient): Promise<Member[]> {
  return withClientCache("members", async () => {
    const { data, error } = await supabase
      .from("members")
      .select("*")
      .order("name", { ascending: true });

    if (error) {
      throw new Error(`Failed to fetch members: ${error.message}`);
    }

    return data || [];
  });
}

/**
 * 4. Add a new member
 */
export async function addMember(
  supabase: SupabaseClient,
  name: string,
  email?: string | null
): Promise<Member> {
  invalidateCache();
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Member name cannot be empty.");

  const payload: { name: string; status: "active"; email?: string | null } = {
    name: trimmed,
    status: "active",
  };
  if (email !== undefined) {
    payload.email = email && email.trim() ? email.trim() : null;
  }

  const { data, error } = await supabase
    .from("members")
    .insert(payload)
    .select()
    .single();

  if (error) {
    // Graceful fallback if email column does not exist yet
    if (error.message.includes("email") && payload.email !== undefined) {
      delete payload.email;
      const retry = await supabase.from("members").insert(payload).select().single();
      if (retry.error) throw new Error(`Failed to add member: ${retry.error.message}`);
      return retry.data;
    }
    throw new Error(`Failed to add member: ${error.message}`);
  }

  return data;
}

/**
 * 5. Update an existing member (name / status / email)
 */
export async function updateMember(
  supabase: SupabaseClient,
  id: string,
  updates: { name?: string; status?: "active" | "inactive"; email?: string | null }
): Promise<Member> {
  invalidateCache();
  const { data, error } = await supabase
    .from("members")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    if (error.message.includes("email") && "email" in updates) {
      const fallbackUpdates = { ...updates };
      delete fallbackUpdates.email;
      const retry = await supabase.from("members").update(fallbackUpdates).eq("id", id).select().single();
      if (retry.error) throw new Error(`Failed to update member: ${retry.error.message}`);
      return retry.data;
    }
    throw new Error(`Failed to update member: ${error.message}`);
  }

  return data;
}

/**
 * 5.1 Get Initial / Previous Balance for a Member
 */
export async function getMemberInitialBalance(
  supabase: SupabaseClient,
  memberId: string
): Promise<number> {
  const { data, error } = await supabase
    .from("adjustments")
    .select("amount")
    .eq("member_id", memberId)
    .ilike("note", "%initial balance%");

  if (error || !data) return 0;
  return data.reduce((acc, a) => acc + (Number(a.amount) || 0), 0);
}

/**
 * 5.2 Set or Update Initial / Previous Balance for a Member
 */
export async function setMemberInitialBalance(
  supabase: SupabaseClient,
  memberId: string,
  amount: number,
  date?: string,
  note?: string
): Promise<Adjustment | null> {
  invalidateCache();
  const targetDate = date || "2026-11-15";
  const targetNote = note || "Initial Balance (15 Nov 2026)";

  const { data: existing } = await supabase
    .from("adjustments")
    .select("id")
    .eq("member_id", memberId)
    .ilike("note", "%initial balance%")
    .order("created_at", { ascending: false })
    .limit(1);

  if (existing && existing.length > 0) {
    const { data: updated, error: uErr } = await supabase
      .from("adjustments")
      .update({
        amount,
        adjustment_date: targetDate,
        note: targetNote,
      })
      .eq("id", existing[0].id)
      .select()
      .single();

    if (uErr) throw new Error(`Failed to update initial balance: ${uErr.message}`);
    return updated;
  } else {
    const { data: inserted, error: iErr } = await supabase
      .from("adjustments")
      .insert({
        member_id: memberId,
        amount,
        adjustment_date: targetDate,
        note: targetNote,
      })
      .select()
      .single();

    if (iErr) throw new Error(`Failed to create initial balance: ${iErr.message}`);
    return inserted;
  }
}

/**
 * Fetch recent email reporting delivery logs
 */
export async function getEmailLogs(
  supabase: SupabaseClient,
  limit = 20
) {
  return withClientCache(`email_logs_${limit}`, async () => {
    const { data, error } = await supabase
      .from("email_logs")
      .select("*, member:members(name)")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      return [];
    }
    return data || [];
  });
}

/**
 * Delete a single email log entry (moves to 10-day Trash first)
 */
export async function deleteEmailLog(
  supabase: SupabaseClient,
  logId: string,
  deletedBy?: string | null
): Promise<void> {
  const { data: logRow, error: fetchErr } = await supabase
    .from("email_logs")
    .select("*, member:members(name)")
    .eq("id", logId)
    .maybeSingle();

  if (fetchErr) {
    throw new Error(`Failed to load email log before deleting: ${fetchErr.message}`);
  }

  if (logRow) {
    await moveRecordsToTrash(
      supabase,
      [buildEmailTrashRecord(logRow as unknown as EmailLog)],
      deletedBy
    );
  }

  const { error } = await supabase.from("email_logs").delete().eq("id", logId);
  if (error) {
    throw new Error(`Failed to delete email log: ${error.message}`);
  }
  invalidateCache("trash");
  invalidateCache("email_logs");
}

/**
 * Clear email logs by mode (moves matching logs to 10-day Trash first)
 */
export async function clearEmailLogs(
  supabase: SupabaseClient,
  mode: "all" | "failed_or_skipped" | "older_than_30_days" = "all",
  deletedBy?: string | null
): Promise<number> {
  let fetchQuery = supabase.from("email_logs").select("*, member:members(name)");

  if (mode === "failed_or_skipped") {
    fetchQuery = fetchQuery.in("status", ["failed", "skipped_duplicate"]);
  } else if (mode === "older_than_30_days") {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString();
    fetchQuery = fetchQuery.lt("created_at", thirtyDaysAgo);
  }

  const { data: matchingLogs, error: fetchErr } = await fetchQuery;
  if (fetchErr) {
    throw new Error(`Failed to load email logs before clearing: ${fetchErr.message}`);
  }

  const logs = (matchingLogs || []) as unknown as EmailLog[];
  if (logs.length === 0) {
    return 0;
  }

  await moveRecordsToTrash(
    supabase,
    logs.map((log) => buildEmailTrashRecord(log)),
    deletedBy
  );

  const ids = logs.map((l) => l.id);
  const chunkSize = 100;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const { error } = await supabase.from("email_logs").delete().in("id", chunk);
    if (error) {
      throw new Error(`Failed to clear email logs: ${error.message}`);
    }
  }

  invalidateCache("trash");
  invalidateCache("email_logs");
  return logs.length;
}

/**
 * Helper to invoke server-side /api/admin/trash when running in the browser
 */
async function postTrashApi<T>(payload: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/admin/trash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Trash request failed.");
  }
  return data as T;
}

/**
 * 5.1 Delete a member (moves member + associated records to 10-day Trash first)
 */
export async function deleteMember(
  supabase: SupabaseClient,
  id: string,
  deletedBy?: string | null
): Promise<void> {
  if (typeof window !== "undefined") {
    await postTrashApi({ action: "trash_member", id });
    invalidateCache();
    return;
  }

  const [memberRes, mealsRes, depositsRes, adjustmentsRes] = await Promise.all([
    supabase.from("members").select("*").eq("id", id).single(),
    supabase.from("meal_entries").select("*").eq("member_id", id),
    supabase.from("deposits").select("*").eq("member_id", id),
    supabase.from("adjustments").select("*").eq("member_id", id),
  ]);

  if (memberRes.error || !memberRes.data) {
    throw new Error(`Member not found: ${memberRes.error?.message || "Unknown error"}`);
  }

  await moveRecordsToTrash(
    supabase,
    [
      buildMemberTrashRecord(
        memberRes.data as Member,
        (mealsRes.data || []) as MealEntry[],
        (depositsRes.data || []) as Deposit[],
        (adjustmentsRes.data || []) as Adjustment[]
      ),
    ],
    deletedBy
  );

  // Delete associated child records first to satisfy foreign key constraints
  await supabase.from("meal_entries").delete().eq("member_id", id);
  await supabase.from("deposits").delete().eq("member_id", id);
  await supabase.from("adjustments").delete().eq("member_id", id);

  // Delete the member record
  const { error } = await supabase.from("members").delete().eq("id", id);

  if (error) {
    throw new Error(`Failed to delete member: ${error.message}`);
  }
  invalidateCache();
}

/**
 * Internal shared base query for all meal entries (deduplicated & cached on client)
 */
async function getRawMealEntries(supabase: SupabaseClient): Promise<MealEntry[]> {
  return withClientCache("meal_entries_raw", async () => {
    const { data, error } = await supabase
      .from("meal_entries")
      .select("id, member_id, meal_date, session, quantity, unit_price");
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") return [];
      throw new Error(`Failed to fetch meal entries: ${error.message}`);
    }
    return (data || []).map((m) => ({
      ...m,
      unit_price: Number(m.unit_price),
    })) as MealEntry[];
  });
}

/**
 * Internal shared base query for all balance adjustments (deduplicated & cached on client)
 */
async function getRawAdjustments(supabase: SupabaseClient): Promise<Adjustment[]> {
  return withClientCache("adjustments_raw", async () => {
    const { data, error } = await supabase
      .from("adjustments")
      .select("id, member_id, amount, adjustment_date, note");
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") return [];
      throw new Error(`Failed to fetch adjustments: ${error.message}`);
    }
    return (data || []).map((a) => ({
      ...a,
      amount: Number(a.amount),
    })) as Adjustment[];
  });
}

/**
 * 6. Get meal entries for a specific date
 */
export async function getMealsForDate(
  supabase: SupabaseClient,
  dateString: string
): Promise<MealEntry[]> {
  const cacheKey = `meals_date_${dateString}`;

  return withClientCache(cacheKey, async () => {
    // Fast path: derive from cached or in-flight raw meal entries in memory (avoids duplicate table query)
    if (typeof window !== "undefined") {
      let cachedRawMeals = getFromCache<MealEntry[]>("meal_entries_raw");
      if (!cachedRawMeals) {
        const inFlightRaw = inFlightRequests.get("meal_entries_raw") as
          | Promise<MealEntry[]>
          | undefined;
        if (inFlightRaw) {
          cachedRawMeals = await inFlightRaw.catch(() => null);
        }
      }
      if (cachedRawMeals) {
        const cachedMembers = getFromCache<Member[]>("members");
        const membersMap = cachedMembers ? new Map(cachedMembers.map((m) => [m.id, m])) : null;
        return cachedRawMeals
          .filter((row) => row.meal_date === dateString)
          .map((row) => ({
            ...row,
            member: row.member || membersMap?.get(row.member_id),
          }));
      }
    }

    const { data, error } = await supabase
      .from("meal_entries")
      .select("id, member_id, meal_date, session, quantity, unit_price, member:members(id, name, status)")
      .eq("meal_date", dateString);

    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") return [];
      throw new Error(`Failed to fetch meals for date: ${error.message}`);
    }

    return (data || []).map((row) => ({
      ...row,
      unit_price: Number(row.unit_price),
    })) as unknown as MealEntry[];
  });
}

/**
 * 7. Save or update daily meals for all members
 */
export async function saveDailyMeals(
  supabase: SupabaseClient,
  dateString: string,
  entries: { member_id: string; lunch: number; dinner: number }[],
  unitPrice: number
): Promise<void> {
  const isFriday = isFridayDate(dateString);

  // Prepare upsert payloads for each member
  const rowsToUpsert: Array<{
    member_id: string;
    meal_date: string;
    session: "lunch" | "dinner";
    quantity: number;
    unit_price: number;
  }> = [];

  for (const item of entries) {
    // Lunch session
    rowsToUpsert.push({
      member_id: item.member_id,
      meal_date: dateString,
      session: "lunch",
      quantity: Math.max(0, item.lunch || 0),
      unit_price: unitPrice,
    });

    // Dinner session (Disabled/0 on Friday)
    rowsToUpsert.push({
      member_id: item.member_id,
      meal_date: dateString,
      session: "dinner",
      quantity: isFriday ? 0 : Math.max(0, item.dinner || 0),
      unit_price: unitPrice,
    });
  }

  const { error } = await supabase.from("meal_entries").upsert(rowsToUpsert, {
    onConflict: "member_id,meal_date,session",
  });

  if (error) {
    if (error.message.includes("meal_entries_quantity_check")) {
      throw new Error(
        "গেস্ট মিল সেভ করতে সুপাবেস কোয়েরি রান করুন: ALTER TABLE public.meal_entries DROP CONSTRAINT IF EXISTS meal_entries_quantity_check; ALTER TABLE public.meal_entries ADD CONSTRAINT meal_entries_quantity_check CHECK (quantity >= 0);"
      );
    }
    throw new Error(`Failed to save daily meals: ${error.message}`);
  }

  invalidateCache();
}

/**
 * 8. Delete daily meal entries for a given date (moves to 10-day Trash first)
 */
export async function deleteDailyMeals(
  supabase: SupabaseClient,
  dateString: string,
  deletedBy?: string | null
): Promise<void> {
  if (typeof window !== "undefined") {
    await postTrashApi({ action: "trash_meals", mealDate: dateString });
    invalidateCache();
    return;
  }

  const { data: existingRows, error: fetchErr } = await supabase
    .from("meal_entries")
    .select("*, member:members(id, name)")
    .eq("meal_date", dateString);

  if (fetchErr) {
    throw new Error(`Failed to load daily meals before deleting: ${fetchErr.message}`);
  }

  const entries = (existingRows || []) as MealEntry[];
  const hasPositiveMeals = entries.some((e) => (Number(e.quantity) || 0) > 0);
  if (entries.length > 0 && hasPositiveMeals) {
    await moveRecordsToTrash(
      supabase,
      [buildMealTrashRecord(dateString, entries)],
      deletedBy
    );
  }

  const { error } = await supabase
    .from("meal_entries")
    .delete()
    .eq("meal_date", dateString);

  if (error) {
    throw new Error(`Failed to delete daily meals: ${error.message}`);
  }
  invalidateCache();
}

/**
 * Internal flat deposits query (avoids PostgREST nested member join overhead)
 */
async function getRawDeposits(supabase: SupabaseClient): Promise<Deposit[]> {
  return withClientCache("deposits_raw", async () => {
    const { data, error } = await supabase
      .from("deposits")
      .select("id, member_id, amount, deposit_date, note, created_at")
      .order("deposit_date", { ascending: false });

    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") return [];
      throw new Error(`Failed to fetch deposits: ${error.message}`);
    }

    return (data || []).map((d) => ({
      ...d,
      amount: Number(d.amount),
    })) as Deposit[];
  });
}

/**
 * 9. Fetch deposits with member details
 */
export async function getDeposits(supabase: SupabaseClient): Promise<Deposit[]> {
  return withClientCache("deposits", async () => {
    const [rawDeposits, members] = await Promise.all([
      getRawDeposits(supabase),
      getMembers(supabase),
    ]);
    const membersMap = new Map(members.map((m) => [m.id, m]));
    return rawDeposits.map((d) => ({
      ...d,
      member: membersMap.get(d.member_id),
    }));
  });
}

/**
 * 10. Add deposit
 */
export async function addDeposit(
  supabase: SupabaseClient,
  deposit: {
    member_id: string;
    amount: number;
    deposit_date: string;
    note?: string;
  }
): Promise<Deposit> {
  invalidateCache();
  if (deposit.amount <= 0) {
    throw new Error("Deposit amount must be greater than zero.");
  }

  const { data, error } = await supabase
    .from("deposits")
    .insert({
      member_id: deposit.member_id,
      amount: deposit.amount,
      deposit_date: deposit.deposit_date,
      note: deposit.note?.trim() || null,
    })
    .select("*, member:members(*)")
    .single();

  if (error) {
    throw new Error(`Failed to record deposit: ${error.message}`);
  }

  return {
    ...data,
    amount: Number(data.amount),
  };
}

/**
 * 11. Update deposit
 */
export async function updateDeposit(
  supabase: SupabaseClient,
  id: string,
  updates: {
    member_id: string;
    amount: number;
    deposit_date: string;
    note?: string;
  }
): Promise<Deposit> {
  invalidateCache();
  const { data, error } = await supabase
    .from("deposits")
    .update({
      member_id: updates.member_id,
      amount: updates.amount,
      deposit_date: updates.deposit_date,
      note: updates.note?.trim() || null,
    })
    .eq("id", id)
    .select("*, member:members(*)")
    .single();

  if (error) {
    throw new Error(`Failed to update deposit: ${error.message}`);
  }

  return {
    ...data,
    amount: Number(data.amount),
  };
}

/**
 * 12. Delete deposit (moves to 10-day Trash first)
 */
export async function deleteDeposit(
  supabase: SupabaseClient,
  id: string,
  deletedBy?: string | null
): Promise<void> {
  if (typeof window !== "undefined") {
    await postTrashApi({ action: "trash_deposit", id });
    invalidateCache();
    return;
  }

  const { data: existingDeposit, error: fetchErr } = await supabase
    .from("deposits")
    .select("*, member:members(id, name)")
    .eq("id", id)
    .maybeSingle();

  if (fetchErr) {
    throw new Error(`Failed to load payment before deleting: ${fetchErr.message}`);
  }

  if (existingDeposit) {
    await moveRecordsToTrash(
      supabase,
      [buildPaymentTrashRecord(existingDeposit as Deposit)],
      deletedBy
    );
  }

  const { error } = await supabase.from("deposits").delete().eq("id", id);
  if (error) {
    throw new Error(`Failed to delete deposit: ${error.message}`);
  }
  invalidateCache();
}

export interface DashboardData {
  summary: GroupSummary;
  todayMeals: MealEntry[];
  recentDeposits: Deposit[];
  mealCoverage: MealEntryCoverage;
}

/**
 * Pure dynamic calculator that detects every entered meal date and every skipped past date
 * starting from the first recorded meal date through yesterday (Asia/Dhaka).
 * Zero-meal off-days that were explicitly saved in meal_entries count as entered, not skipped.
 */
export function computeMealEntryCoverage(
  allMeals: Array<Pick<MealEntry, "meal_date" | "session" | "quantity" | "unit_price">>,
  todayDate?: string
): MealEntryCoverage {
  const today = todayDate || getTodayInDhaka();
  const enteredDates: Record<string, EnteredMealDateSummary> = {};
  let firstMealDate: string | null = null;

  for (const meal of allMeals) {
    if (!isValidDateString(meal.meal_date)) continue;

    const existing = enteredDates[meal.meal_date] || {
      meal_date: meal.meal_date,
      total_meals: 0,
      lunch_count: 0,
      dinner_count: 0,
      total_cost: 0,
      entry_rows_count: 0,
    };

    existing.entry_rows_count += 1;
    const qty = Number(meal.quantity) || 0;
    const unitPrice = Number(meal.unit_price) || 0;
    if (qty > 0) {
      existing.total_meals += qty;
      existing.total_cost += qty * unitPrice;
      if (meal.session === "lunch") existing.lunch_count += qty;
      if (meal.session === "dinner") existing.dinner_count += qty;
    }

    enteredDates[meal.meal_date] = existing;

    if (meal.meal_date <= today) {
      if (!firstMealDate || meal.meal_date < firstMealDate) {
        firstMealDate = meal.meal_date;
      }
    }
  }

  const isTodayEntered = Boolean(enteredDates[today]);
  const skippedDates: SkippedMealDateInfo[] = [];
  let totalTrackedDays = 0;

  if (firstMealDate && firstMealDate < today) {
    const yesterday = addDaysToDateString(today, -1);
    let cursor = firstMealDate;
    let guard = 0;
    while (cursor <= yesterday && guard < 3660) {
      totalTrackedDays += 1;
      if (!enteredDates[cursor]) {
        skippedDates.push({
          meal_date: cursor,
          day_name: getWeekdayName(cursor),
          is_friday: isFridayDate(cursor),
          days_ago: diffCalendarDays(cursor, today),
        });
      }
      cursor = addDaysToDateString(cursor, 1);
      guard += 1;
    }
    // Newest skipped day first so the most recent missed entry surfaces at the top
    skippedDates.sort((a, b) => b.meal_date.localeCompare(a.meal_date));
  }

  return {
    today_date: today,
    first_meal_date: firstMealDate,
    is_today_entered: isTodayEntered,
    skipped_dates: skippedDates,
    entered_dates: enteredDates,
    total_tracked_days: totalTrackedDays,
    total_entered_past_days: Math.max(0, totalTrackedDays - skippedDates.length),
  };
}

/**
 * Filters a MealEntryCoverage's skipped dates down to an optional [startDate, endDate] range.
 */
export function getSkippedDatesInRange(
  coverage: MealEntryCoverage | null | undefined,
  startDate?: string,
  endDate?: string
): SkippedMealDateInfo[] {
  if (!coverage) return [];
  return coverage.skipped_dates.filter((item) => {
    if (startDate && item.meal_date < startDate) return false;
    if (endDate && item.meal_date > endDate) return false;
    return true;
  });
}

/**
 * Fetches dynamic meal entry coverage (entered vs skipped dates) using cached raw meal entries.
 */
export async function getMealEntryCoverage(
  supabase: SupabaseClient
): Promise<MealEntryCoverage> {
  return withClientCache("meal_coverage", async () => {
    const rawMeals = await getRawMealEntries(supabase);
    return computeMealEntryCoverage(rawMeals);
  });
}

function buildGroupSummaryFromTables(
  today: string,
  members: Member[],
  allMeals: MealEntry[],
  allDeposits: Deposit[],
  allAdjustments: Adjustment[]
): { summary: GroupSummary; todayMeals: MealEntry[] } {
  const todayMeals: MealEntry[] = [];
  const mealsByMember = new Map<string, MealEntry[]>();
  const depositsByMember = new Map<string, number>();
  const adjustmentsByMember = new Map<string, number>();

  let todayTotalMeals = 0;
  let todayTotalCost = 0;
  let todayLunchCount = 0;
  let todayDinnerCount = 0;
  let totalGroupExpense = 0;
  let totalGroupDeposit = 0;
  let totalGroupAdjustment = 0;

  for (const meal of allMeals) {
    if (meal.meal_date === today) {
      todayMeals.push(meal);
      if (meal.quantity > 0) {
        todayTotalMeals += meal.quantity;
        todayTotalCost += meal.quantity * meal.unit_price;
        if (meal.session === "lunch") todayLunchCount += meal.quantity;
        if (meal.session === "dinner") todayDinnerCount += meal.quantity;
      }
    }
    if (meal.quantity > 0) {
      totalGroupExpense += meal.quantity * meal.unit_price;
    }
    const list = mealsByMember.get(meal.member_id);
    if (list) list.push(meal);
    else mealsByMember.set(meal.member_id, [meal]);
  }

  for (const d of allDeposits) {
    totalGroupDeposit += d.amount;
    depositsByMember.set(d.member_id, (depositsByMember.get(d.member_id) || 0) + d.amount);
  }

  for (const a of allAdjustments) {
    totalGroupAdjustment += a.amount;
    if (a.member_id) {
      adjustmentsByMember.set(a.member_id, (adjustmentsByMember.get(a.member_id) || 0) + a.amount);
    }
  }

  const memberSummaries: MemberSummary[] = members.map((member) => {
    const memberMeals = mealsByMember.get(member.id) || [];
    let totalLunch = 0;
    let totalDinner = 0;
    let totalCost = 0;

    for (const meal of memberMeals) {
      if (meal.quantity > 0) {
        if (meal.session === "lunch") totalLunch += meal.quantity;
        if (meal.session === "dinner") totalDinner += meal.quantity;
        totalCost += meal.quantity * meal.unit_price;
      }
    }

    const totalDeposited = depositsByMember.get(member.id) || 0;
    const totalAdjusted = adjustmentsByMember.get(member.id) || 0;
    return {
      id: member.id,
      name: member.name,
      status: member.status,
      total_meals: totalLunch + totalDinner,
      total_lunch: totalLunch,
      total_dinner: totalDinner,
      total_meal_cost: totalCost,
      total_deposited: totalDeposited,
      initial_balance: totalAdjusted,
      balance: totalDeposited + totalAdjusted - totalCost,
    };
  });

  const summary: GroupSummary = {
    today_date: today,
    today_total_meals: todayTotalMeals,
    today_total_cost: todayTotalCost,
    today_lunch_count: todayLunchCount,
    today_dinner_count: todayDinnerCount,
    total_group_deposit: totalGroupDeposit,
    total_group_adjustment: totalGroupAdjustment,
    total_group_expense: totalGroupExpense,
    remaining_group_balance: totalGroupDeposit + totalGroupAdjustment - totalGroupExpense,
    active_members_count: members.filter((m) => m.status === "active").length,
    total_members_count: members.length,
    member_summaries: memberSummaries,
  };

  return { summary, todayMeals };
}

/**
 * 12.1 Unified Dashboard Data Fetcher (Fast single parallel query)
 */
export async function getDashboardData(
  supabase: SupabaseClient
): Promise<DashboardData> {
  return withClientCache("dashboard_data", async () => {
    const today = getTodayInDhaka();

    // Fetch each base table strictly once in parallel (no duplicate member join)
    const [members, rawMeals, rawDeposits, allAdjustments] = await Promise.all([
      getMembers(supabase),
      getRawMealEntries(supabase),
      getRawDeposits(supabase),
      getRawAdjustments(supabase),
    ]);

    const membersMap = new Map(members.map((m) => [m.id, m]));

    const allMeals: MealEntry[] = rawMeals.map((m) => ({
      ...m,
      unit_price: Number(m.unit_price),
      member: m.member || membersMap.get(m.member_id),
    }));

    const allDeposits: Deposit[] = rawDeposits.map((d) => ({
      ...d,
      member: d.member || membersMap.get(d.member_id),
    }));

    const { summary, todayMeals } = buildGroupSummaryFromTables(
      today,
      members,
      allMeals,
      allDeposits,
      allAdjustments
    );

    const mealCoverage = computeMealEntryCoverage(allMeals, today);

    const dashboardData: DashboardData = {
      summary,
      todayMeals,
      recentDeposits: allDeposits.slice(0, 5),
      mealCoverage,
    };

    setToCache("group_summary", summary);
    setToCache("deposits", allDeposits);
    setToCache("meal_coverage", mealCoverage);
    return dashboardData;
  });
}

/**
 * 13. Comprehensive Group & Member Financial Summary
 */
export async function getGroupSummary(
  supabase: SupabaseClient
): Promise<GroupSummary> {
  return withClientCache("group_summary", async () => {
    const today = getTodayInDhaka();

    const [members, allMeals, rawDeposits, allAdjustments] = await Promise.all([
      getMembers(supabase),
      getRawMealEntries(supabase),
      getRawDeposits(supabase),
      getRawAdjustments(supabase),
    ]);

    const { summary } = buildGroupSummaryFromTables(
      today,
      members,
      allMeals,
      rawDeposits,
      allAdjustments
    );

    return summary;
  });
}

/**
 * 14. Daily Group Ledger (Group by date)
 */
export async function getDailyLedger(
  supabase: SupabaseClient,
  startDate?: string,
  endDate?: string
): Promise<DailyLedgerRow[]> {
  const cacheKey = `daily_ledger_${startDate || "all"}_${endDate || "all"}`;
  return withClientCache(cacheKey, async () => {
    const rawMeals = await getRawMealEntries(supabase);
    const entries = rawMeals.filter((m) => {
      if (startDate && m.meal_date < startDate) return false;
      if (endDate && m.meal_date > endDate) return false;
      return true;
    });

    // Group entries by date
    const mapByDate = new Map<string, MealEntry[]>();
    for (const entry of entries) {
      const list = mapByDate.get(entry.meal_date) || [];
      list.push(entry);
      mapByDate.set(entry.meal_date, list);
    }

    const rows: DailyLedgerRow[] = [];
    for (const [date, list] of mapByDate.entries()) {
      let lunchCount = 0;
      let dinnerCount = 0;
      let totalCost = 0;
      const membersAte = new Set<string>();

      for (const item of list) {
        if (item.quantity > 0) {
          membersAte.add(item.member_id);
          totalCost += item.quantity * item.unit_price;
          if (item.session === "lunch") lunchCount += item.quantity;
          if (item.session === "dinner") dinnerCount += item.quantity;
        }
      }

      rows.push({
        meal_date: date,
        day_name: getWeekdayName(date),
        is_friday: isFridayDate(date),
        lunch_count: lunchCount,
        dinner_count: dinnerCount,
        total_meals: lunchCount + dinnerCount,
        total_cost: totalCost,
        active_members_ate: membersAte.size,
      });
    }

    return rows.sort((a, b) => b.meal_date.localeCompare(a.meal_date));
  });
}

/**
 * 15. Individual Member Ledger
 */
export async function getMemberLedger(
  supabase: SupabaseClient,
  memberId: string
): Promise<{
  member: Member | null;
  dailyMeals: Array<{
    meal_date: string;
    day_name: string;
    lunch: number;
    dinner: number;
    total_meals: number;
    total_cost: number;
  }>;
  deposits: Deposit[];
  adjustments?: Adjustment[];
  summary: {
    total_meals: number;
    total_cost: number;
    total_deposited: number;
    initial_balance?: number;
    balance: number;
  };
}> {
  const [memberRes, mealsRes, depositsRes, adjustmentsRes] = await Promise.all([
    supabase.from("members").select("*").eq("id", memberId).single(),
    supabase
      .from("meal_entries")
      .select("*")
      .eq("member_id", memberId)
      .order("meal_date", { ascending: false }),
    supabase
      .from("deposits")
      .select("*")
      .eq("member_id", memberId)
      .order("deposit_date", { ascending: false }),
    supabase
      .from("adjustments")
      .select("*")
      .eq("member_id", memberId)
      .order("adjustment_date", { ascending: false }),
  ]);

  const member: Member | null = memberRes.data || null;
  const meals: MealEntry[] = (mealsRes.data || []).map((m) => ({
    ...m,
    unit_price: Number(m.unit_price),
  }));
  const deposits: Deposit[] = (depositsRes.data || []).map((d) => ({
    ...d,
    amount: Number(d.amount),
  }));
  const adjustments: Adjustment[] = (adjustmentsRes.data || []).map((a) => ({
    ...a,
    amount: Number(a.amount),
  }));

  // Aggregate meals by date
  const mapByDate = new Map<
    string,
    { lunch: number; dinner: number; cost: number }
  >();

  for (const m of meals) {
    const existing = mapByDate.get(m.meal_date) || {
      lunch: 0,
      dinner: 0,
      cost: 0,
    };
    if (m.session === "lunch" && m.quantity > 0) {
      existing.lunch += m.quantity;
      existing.cost += m.quantity * m.unit_price;
    }
    if (m.session === "dinner" && m.quantity > 0) {
      existing.dinner += m.quantity;
      existing.cost += m.quantity * m.unit_price;
    }
    mapByDate.set(m.meal_date, existing);
  }

  const dailyMeals = Array.from(mapByDate.entries())
    .map(([date, data]) => ({
      meal_date: date,
      day_name: getWeekdayName(date),
      lunch: data.lunch,
      dinner: data.dinner,
      total_meals: data.lunch + data.dinner,
      total_cost: data.cost,
    }))
    .sort((a, b) => b.meal_date.localeCompare(a.meal_date));

  const totalMeals = dailyMeals.reduce((acc, m) => acc + m.total_meals, 0);
  const totalCost = dailyMeals.reduce((acc, m) => acc + m.total_cost, 0);
  const totalDeposited = deposits.reduce((acc, d) => acc + d.amount, 0);
  const totalAdjusted = adjustments.reduce((acc, a) => acc + a.amount, 0);
  const balance = totalDeposited + totalAdjusted - totalCost;

  return {
    member,
    dailyMeals,
    deposits, // Strictly real monetary deposits
    adjustments,
    summary: {
      total_meals: totalMeals,
      total_cost: totalCost,
      total_deposited: totalDeposited,
      initial_balance: totalAdjusted,
      balance,
    },
  };
}

/**
 * 16. Comprehensive Period Ledger Report
 * Computes Opening / Previous balance (unpaid / advance),
 * Period Activity (meals, cost, deposits, net flow),
 * Closing balance, daily breakdown, and member-wise statements.
 */
export async function getPeriodLedgerReport(
  supabase: SupabaseClient,
  startDate?: string,
  endDate?: string,
  memberId?: string
): Promise<PeriodLedgerReport> {
  const isMemberFiltered = Boolean(memberId && memberId !== "all");
  const cacheKey = `period_ledger_${startDate || "all"}_${endDate || "all"}_${memberId || "all"}`;

  return withClientCache(cacheKey, async () => {
    let members: Member[] = [];
    let meals: MealEntry[] = [];
    let deposits: Deposit[] = [];
    let adjustments: Adjustment[] = [];

    try {
      [members, meals, deposits, adjustments] = await Promise.all([
        getMembers(supabase),
        getRawMealEntries(supabase),
        getRawDeposits(supabase),
        getRawAdjustments(supabase),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("42P01") || msg.includes("PGRST205")) {
        return {
          startDate,
          endDate,
          selectedMemberId: memberId || "all",
          opening: { total_meals: 0, total_cost: 0, total_deposit: 0, balance: 0, unpaid: 0, advance: 0 },
          period: { total_meals: 0, lunch_count: 0, dinner_count: 0, total_cost: 0, total_deposit: 0, net_flow: 0, active_days: 0 },
          closing: { total_cost: 0, total_deposit: 0, balance: 0, unpaid: 0, advance: 0 },
          dailyRows: [],
          memberStatements: [],
          paymentTransactions: [],
        };
      }
      throw err;
    }

    const targetMember = isMemberFiltered ? members.find((m) => m.id === memberId) : undefined;
    const targetMemberName = targetMember?.name || "Unknown";

  // Separate Opening (records strictly BEFORE startDate)
  let openingMealsCount = 0;
  let openingCost = 0;
  let openingDeposit = 0;

  // Selected Period aggregates
  let periodMealsCount = 0;
  let periodLunchCount = 0;
  let periodDinnerCount = 0;
  let periodCost = 0;
  let periodDeposit = 0;

  // Maps for member-level calculation
  const memberPreviousMap = new Map<string, { cost: number; deposit: number }>();
  const memberPeriodMap = new Map<
    string,
    { meals: number; lunch: number; dinner: number; cost: number; deposit: number }
  >();

  const memberMap = new Map<string, string>();
  for (const m of members) {
    memberMap.set(m.id, m.name);
    memberPreviousMap.set(m.id, { cost: 0, deposit: 0 });
    memberPeriodMap.set(m.id, { meals: 0, lunch: 0, dinner: 0, cost: 0, deposit: 0 });
  }

  // Daily map for period rows
  const dailyPeriodMealMap = new Map<string, MealEntry[]>();
  const dailyPeriodDepositMap = new Map<string, Deposit[]>();
  const paymentTransactions: PeriodPaymentRecord[] = [];

  // Process all meals
  for (const meal of meals) {
    const isBeforeStart = startDate ? meal.meal_date < startDate : false;
    const isAfterEnd = endDate ? meal.meal_date > endDate : false;
    const isInPeriod = !isBeforeStart && !isAfterEnd;

    const mealCost = meal.quantity * meal.unit_price;

    if (isBeforeStart) {
      if (meal.quantity > 0) {
        if (!isMemberFiltered || meal.member_id === memberId) {
          openingMealsCount += meal.quantity;
          openingCost += mealCost;
        }
        const prev = memberPreviousMap.get(meal.member_id);
        if (prev) {
          prev.cost += mealCost;
        }
      }
    } else if (isInPeriod) {
      if (meal.quantity > 0) {
        if (!isMemberFiltered || meal.member_id === memberId) {
          periodMealsCount += meal.quantity;
          periodCost += mealCost;
          if (meal.session === "lunch") periodLunchCount += meal.quantity;
          if (meal.session === "dinner") periodDinnerCount += meal.quantity;

          const dateList = dailyPeriodMealMap.get(meal.meal_date) || [];
          dateList.push(meal);
          dailyPeriodMealMap.set(meal.meal_date, dateList);
        }

        const pMember = memberPeriodMap.get(meal.member_id);
        if (pMember) {
          pMember.meals += meal.quantity;
          pMember.cost += mealCost;
          if (meal.session === "lunch") pMember.lunch += meal.quantity;
          if (meal.session === "dinner") pMember.dinner += meal.quantity;
        }
      }
    }
  }

  // Process all deposits
  for (const dep of deposits) {
    const isBeforeStart = startDate ? dep.deposit_date < startDate : false;
    const isAfterEnd = endDate ? dep.deposit_date > endDate : false;
    const isInPeriod = !isBeforeStart && !isAfterEnd;

    if (isBeforeStart) {
      if (!isMemberFiltered || dep.member_id === memberId) {
        openingDeposit += dep.amount;
      }
      const prev = memberPreviousMap.get(dep.member_id);
      if (prev) {
        prev.deposit += dep.amount;
      }
    } else if (isInPeriod) {
      if (!isMemberFiltered || dep.member_id === memberId) {
        periodDeposit += dep.amount;

        // Add to daily deposit map
        const dateList = dailyPeriodDepositMap.get(dep.deposit_date) || [];
        dateList.push(dep);
        dailyPeriodDepositMap.set(dep.deposit_date, dateList);

        // Record payment transaction
        paymentTransactions.push({
          id: dep.id,
          deposit_date: dep.deposit_date,
          member_id: dep.member_id,
          member_name: memberMap.get(dep.member_id) || "Unknown",
          amount: dep.amount,
          note: dep.note || undefined,
          created_at: dep.created_at,
        });
      }

      const pMember = memberPeriodMap.get(dep.member_id);
      if (pMember) {
        pMember.deposit += dep.amount;
      }
    }
  }

  // Process all adjustments (initial balances are treated strictly as Previous/Opening Balance)
  for (const adj of adjustments) {
    const isInitialBalance =
      !adj.note ||
      adj.note.toLowerCase().includes("initial balance") ||
      adj.adjustment_date <= "2026-11-15";
    const isBeforeStart = startDate ? adj.adjustment_date < startDate : false;
    const isAfterEnd = endDate ? adj.adjustment_date > endDate : false;
    const isInPeriod = !isBeforeStart && !isAfterEnd;

    if (isInitialBalance) {
      // Initial balances are the starting balance / Previous Due (আগের বকেয়া / শুরুর ব্যালেন্স)
      // They are ALWAYS credited to opening/previous balance, NEVER as a period deposit or payment transaction!
      if (!isMemberFiltered || adj.member_id === memberId) {
        openingDeposit += adj.amount;
      }
      if (adj.member_id) {
        const prev = memberPreviousMap.get(adj.member_id);
        if (prev) {
          prev.deposit += adj.amount;
        }
      }
    } else if (isBeforeStart) {
      if (!isMemberFiltered || adj.member_id === memberId) {
        openingDeposit += adj.amount;
      }
      if (adj.member_id) {
        const prev = memberPreviousMap.get(adj.member_id);
        if (prev) {
          prev.deposit += adj.amount;
        }
      }
    } else if (isInPeriod) {
      // Mid-period manual adjustments (non-initial)
      if (!isMemberFiltered || adj.member_id === memberId) {
        periodDeposit += adj.amount;
      }

      if (adj.member_id) {
        const pMember = memberPeriodMap.get(adj.member_id);
        if (pMember) {
          pMember.deposit += adj.amount;
        }
      }
    }
  }

  // Sort payment transactions newest first
  paymentTransactions.sort((a, b) => b.deposit_date.localeCompare(a.deposit_date));

  // Group payment transactions by date (descending) with aggregated day totals
  const datePaymentMap = new Map<string, { total_amount: number; payments: PeriodPaymentRecord[] }>();
  for (const p of paymentTransactions) {
    const existing = datePaymentMap.get(p.deposit_date) || { total_amount: 0, payments: [] };
    existing.total_amount += p.amount;
    existing.payments.push(p);
    datePaymentMap.set(p.deposit_date, existing);
  }

  const dateGroupedPayments: DateGroupedPayment[] = Array.from(datePaymentMap.entries())
    .map(([date, grp]) => ({
      deposit_date: date,
      day_name: getWeekdayName(date),
      is_friday: isFridayDate(date),
      total_amount: grp.total_amount,
      payment_count: grp.payments.length,
      payments: grp.payments,
    }))
    .sort((a, b) => b.deposit_date.localeCompare(a.deposit_date));

  // Opening calculations
  const openingBalance = openingDeposit - openingCost;
  const openingUnpaid = openingBalance < 0 ? Math.abs(openingBalance) : 0;
  const openingAdvance = openingBalance >= 0 ? openingBalance : 0;

  // Period net flow
  const periodNetFlow = periodDeposit - periodCost;

  // Closing calculations (Opening + Period)
  const closingCost = openingCost + periodCost;
  const closingDeposit = openingDeposit + periodDeposit;
  const closingBalance = closingDeposit - closingCost;
  const closingUnpaid = closingBalance < 0 ? Math.abs(closingBalance) : 0;
  const closingAdvance = closingBalance >= 0 ? closingBalance : 0;

  // Collect all unique dates in the period (meals or deposits)
  const allPeriodDates = new Set<string>();
  for (const date of dailyPeriodMealMap.keys()) allPeriodDates.add(date);
  for (const date of dailyPeriodDepositMap.keys()) allPeriodDates.add(date);

  const sortedDatesAsc = Array.from(allPeriodDates).sort((a, b) => a.localeCompare(b));

  // Compute chronological progression: Previous Balance -> Day Cost -> Day Deposit -> Running Balance
  let currentRunningBalance = openingBalance;
  const rowsAsc: DailyLedgerRow[] = [];

  for (const date of sortedDatesAsc) {
    const mealList = dailyPeriodMealMap.get(date) || [];
    const depositList = dailyPeriodDepositMap.get(date) || [];

    let lunchCount = 0;
    let dinnerCount = 0;
    let totalCost = 0;
    const membersAte = new Set<string>();

    const memberMealMap = new Map<string, { lunch: number; dinner: number; cost: number }>();
    for (const m of mealList) {
      if (m.quantity > 0) {
        membersAte.add(m.member_id);
        const mCost = m.quantity * m.unit_price;
        totalCost += mCost;
        if (m.session === "lunch") lunchCount += m.quantity;
        if (m.session === "dinner") dinnerCount += m.quantity;

        const currentM = memberMealMap.get(m.member_id) || { lunch: 0, dinner: 0, cost: 0 };
        if (m.session === "lunch") currentM.lunch += m.quantity;
        if (m.session === "dinner") currentM.dinner += m.quantity;
        currentM.cost += mCost;
        memberMealMap.set(m.member_id, currentM);
      }
    }

    const memberMeals: DailyMemberMealDetail[] = Array.from(memberMealMap.entries()).map(([mId, detail]) => ({
      member_id: mId,
      member_name: memberMap.get(mId) || "Unknown",
      lunch: detail.lunch,
      dinner: detail.dinner,
      total_meals: detail.lunch + detail.dinner,
      cost: detail.cost,
    }));

    let dayDeposit = 0;
    const dailyDepositsList: DailyDepositDetail[] = [];
    for (const dep of depositList) {
      dayDeposit += dep.amount;
      dailyDepositsList.push({
        id: dep.id,
        member_id: dep.member_id,
        member_name: memberMap.get(dep.member_id) || "Unknown",
        amount: dep.amount,
        note: dep.note || undefined,
      });
    }

    const prevDayBal = currentRunningBalance;
    currentRunningBalance = currentRunningBalance + dayDeposit - totalCost;

    rowsAsc.push({
      meal_date: date,
      day_name: getWeekdayName(date),
      is_friday: isFridayDate(date),
      lunch_count: lunchCount,
      dinner_count: dinnerCount,
      total_meals: lunchCount + dinnerCount,
      total_cost: totalCost,
      active_members_ate: membersAte.size,
      daily_deposit: dayDeposit,
      daily_deposits_list: dailyDepositsList,
      member_meals: memberMeals,
      previous_day_balance: prevDayBal,
      running_balance: currentRunningBalance,
    });
  }

  // Reverse to descending (latest date on top)
  const dailyRows: DailyLedgerRow[] = rowsAsc.reverse();

  // Member statements
  const memberStatements: PeriodMemberStatement[] = members.map((m) => {
    const prev = memberPreviousMap.get(m.id) || { cost: 0, deposit: 0 };
    const curr = memberPeriodMap.get(m.id) || { meals: 0, lunch: 0, dinner: 0, cost: 0, deposit: 0 };

    const prevBalance = prev.deposit - prev.cost;
    const prevUnpaid = prevBalance < 0 ? Math.abs(prevBalance) : 0;

    const periodNet = curr.deposit - curr.cost;
    const closingBal = prevBalance + curr.deposit - curr.cost;
    const closingUnpaid = closingBal < 0 ? Math.abs(closingBal) : 0;

    return {
      member_id: m.id,
      member_name: m.name,
      status: m.status,
      previous_cost: prev.cost,
      previous_deposit: prev.deposit,
      previous_balance: prevBalance,
      previous_unpaid: prevUnpaid,
      period_meals: curr.meals,
      period_lunch: curr.lunch,
      period_dinner: curr.dinner,
      period_cost: curr.cost,
      period_deposit: curr.deposit,
      period_net: periodNet,
      closing_balance: closingBal,
      closing_unpaid: closingUnpaid,
    };
  });

  const report: PeriodLedgerReport = {
    startDate,
    endDate,
    selectedMemberId: memberId || "all",
    selectedMemberName: isMemberFiltered ? targetMemberName : undefined,
    allMembers: members,
    opening: {
      total_meals: openingMealsCount,
      total_cost: openingCost,
      total_deposit: openingDeposit,
      balance: openingBalance,
      unpaid: openingUnpaid,
      advance: openingAdvance,
    },
    period: {
      total_meals: periodMealsCount,
      lunch_count: periodLunchCount,
      dinner_count: periodDinnerCount,
      total_cost: periodCost,
      total_deposit: periodDeposit,
      net_flow: periodNetFlow,
      active_days: dailyRows.length,
    },
    closing: {
      total_cost: closingCost,
      total_deposit: closingDeposit,
      balance: closingBalance,
      unpaid: closingUnpaid,
      advance: closingAdvance,
    },
    dailyRows,
    memberStatements,
    paymentTransactions,
    dateGroupedPayments,
  };

    return report;
  });
}

/**
 * 17. Multi-User Authentication & Profile Services
 */
export async function getCurrentUserProfile(
  supabase: SupabaseClient,
  currentUser?: { id: string; email?: string } | null
): Promise<(UserProfile & { member_name?: string }) | null> {
  let user = currentUser;
  if (!user) {
    const { data: authData, error: authErr } = await supabase.auth.getUser();
    if (authErr || !authData?.user) return null;
    user = authData.user;
  }

  const cacheKey = `user_profile_${user.id}`;
  const cached = getFromCache<UserProfile & { member_name?: string }>(cacheKey);
  if (cached) return cached;

  const { data: profile, error: profErr } = await supabase
    .from("profiles")
    .select("id, email, role, display_name, permissions, member_id, created_at, member:members(name)")
    .eq("id", user.id)
    .single();

  let role: UserRole = "member";
  let memberId: string | null = null;
  let memberName: string | undefined;
  let displayName: string | null = null;
  let permissions: UserProfile["permissions"] = {};

  if (profErr || !profile) {
    role = user.email?.toLowerCase().includes("admin") ? "admin" : "member";
  } else {
    role = (profile.role as UserRole) || (user.email?.toLowerCase().includes("admin") ? "admin" : "member");
    memberId = profile.member_id || null;
    displayName = (profile as { display_name?: string | null }).display_name || null;
    permissions = normalizePermissions((profile as { permissions?: unknown }).permissions);
    const joinedMember = (profile as { member?: { name?: string } | { name?: string }[] | null }).member;
    if (joinedMember && !Array.isArray(joinedMember) && joinedMember.name) {
      memberName = joinedMember.name;
    } else if (Array.isArray(joinedMember) && joinedMember[0]?.name) {
      memberName = joinedMember[0].name;
    }
  }

  // If memberId is null and role is member, try resolving via members table
  if (!memberId && role === "member") {
    const { data: matchedMember } = await supabase
      .from("members")
      .select("id, name")
      .or(`user_id.eq.${user.id},email.eq.${user.email}`)
      .limit(1)
      .maybeSingle();

    if (matchedMember) {
      memberId = matchedMember.id;
      memberName = matchedMember.name;
    }
  } else if (memberId && !memberName) {
    const { data: memberData } = await supabase
      .from("members")
      .select("name")
      .eq("id", memberId)
      .single();
    if (memberData) {
      memberName = memberData.name;
    }
  }

  const result: UserProfile & { member_name?: string } = {
    id: user.id,
    email: user.email || "",
    role,
    display_name: displayName,
    permissions,
    member_id: memberId,
    member_name: memberName,
    created_at: profile?.created_at || new Date().toISOString(),
  };

  setToCache(cacheKey, result);
  return result;
}

interface MemberRawDataset {
  member: Member;
  rawMeals: MealEntry[];
  deposits: Deposit[];
  adjustments: Adjustment[];
}

async function getMemberRawDatasets(
  supabase: SupabaseClient,
  memberId: string
): Promise<MemberRawDataset | null> {
  const rawCacheKey = `member_raw_${memberId}`;
  if (typeof window !== "undefined") {
    const cachedRaw = getFromCache<MemberRawDataset>(rawCacheKey);
    if (cachedRaw) return cachedRaw;
  }

  return withClientCache(rawCacheKey, async () => {
    const [memberRes, mealsRes, depositsRes, adjustmentsRes] = await Promise.all([
      supabase.from("members").select("*").eq("id", memberId).single(),
      supabase.from("meal_entries").select("*").eq("member_id", memberId),
      supabase.from("deposits").select("*").eq("member_id", memberId).order("deposit_date", { ascending: false }),
      supabase.from("adjustments").select("*").eq("member_id", memberId).order("adjustment_date", { ascending: false }),
    ]);

    if (memberRes.error || !memberRes.data) {
      return null;
    }

    return {
      member: memberRes.data as Member,
      rawMeals: (mealsRes.data || []).map((m) => ({
        ...m,
        unit_price: Number(m.unit_price),
        quantity: Number(m.quantity),
      })),
      deposits: (depositsRes.data || []).map((d) => ({
        ...d,
        amount: Number(d.amount),
      })),
      adjustments: (adjustmentsRes?.data || []).map((a) => ({
        ...a,
        amount: Number(a.amount),
      })),
    };
  });
}

/**
 * 18. Member Personal Statement (For authenticated Member role)
 */
export async function getMemberPersonalStatement(
  supabase: SupabaseClient,
  memberId: string,
  startDate?: string,
  endDate?: string
): Promise<MemberPersonalStatement | null> {
  const cacheKey = `member_statement_${memberId}_${startDate || "all"}_${endDate || "all"}`;
  return withClientCache(cacheKey, async () => {
    const dataset = await getMemberRawDatasets(supabase, memberId);
    if (!dataset) {
      return null;
    }

    const { member, rawMeals, deposits, adjustments } = dataset;

  // Filter meals, deposits & adjustments if period given
  const filteredMeals = rawMeals.filter((m) => {
    if (startDate && m.meal_date < startDate) return false;
    if (endDate && m.meal_date > endDate) return false;
    return true;
  });

  const filteredDeposits = deposits.filter((d) => {
    if (startDate && d.deposit_date < startDate) return false;
    if (endDate && d.deposit_date > endDate) return false;
    return true;
  });

  const filteredAdjustments = adjustments.filter((a) => {
    if (startDate && a.adjustment_date < startDate) return false;
    if (endDate && a.adjustment_date > endDate) return false;
    return true;
  });

  // Calculate daily grouped meals
  const dailyMealMap = new Map<
    string,
    { lunch: number; dinner: number; cost: number; unit_price: number }
  >();

  for (const m of filteredMeals) {
    const existing = dailyMealMap.get(m.meal_date) || { lunch: 0, dinner: 0, cost: 0, unit_price: m.unit_price };
    if (m.session === "lunch") existing.lunch += m.quantity;
    if (m.session === "dinner") existing.dinner += m.quantity;
    existing.cost += m.quantity * m.unit_price;
    existing.unit_price = m.unit_price;
    dailyMealMap.set(m.meal_date, existing);
  }

  const dailyMeals = Array.from(dailyMealMap.entries())
    .map(([date, data]) => ({
      meal_date: date,
      day_name: getWeekdayName(date),
      is_friday: isFridayDate(date),
      lunch: data.lunch,
      dinner: data.dinner,
      total_meals: data.lunch + data.dinner,
      unit_price: data.unit_price,
      cost: data.cost,
    }))
    .sort((a, b) => b.meal_date.localeCompare(a.meal_date));

  // Lifetime metrics (incorporating adjustments)
  const totalLifetimeDeposited = deposits.reduce((acc, d) => acc + d.amount, 0);
  const totalLifetimeAdjusted = adjustments.reduce((acc, a) => acc + a.amount, 0);
  const totalLifetimeMealCost = rawMeals.reduce(
    (acc, m) => acc + (m.quantity > 0 ? m.quantity * m.unit_price : 0),
    0
  );
  const currentBalance = totalLifetimeDeposited + totalLifetimeAdjusted - totalLifetimeMealCost;

  let totalLunch = 0;
  let totalDinner = 0;
  for (const m of filteredMeals) {
    if (m.session === "lunch") totalLunch += m.quantity;
    if (m.session === "dinner") totalDinner += m.quantity;
  }

  const periodCost = filteredMeals.reduce((acc, m) => acc + m.quantity * m.unit_price, 0);
  const periodDeposited = filteredDeposits.reduce((acc, d) => acc + d.amount, 0);
  const periodAdjusted = filteredAdjustments.reduce((acc, a) => acc + a.amount, 0);

  const result: MemberPersonalStatement = {
    member,
    summary: {
      total_meals: totalLunch + totalDinner,
      total_lunch: totalLunch,
      total_dinner: totalDinner,
      total_meal_cost: periodCost,
      total_deposited: totalLifetimeDeposited,
      initial_balance: totalLifetimeAdjusted,
      period_deposited: periodDeposited,
      period_adjusted: periodAdjusted,
      balance: currentBalance,
    },
    dailyMeals,
    deposits: filteredDeposits, // Strictly real monetary deposits
  };

    return result;
  });
}

/**
 * 19. Group Aggregate Ledger (Strictly excludes individual member details)
 */
export async function getGroupAggregateLedger(
  supabase: SupabaseClient,
  startDate?: string,
  endDate?: string
): Promise<GroupAggregateReport> {
  const cacheKey = `group_aggregate_${startDate || "all"}_${endDate || "all"}`;
  return withClientCache(cacheKey, async () => {

  // On client browser, fetch from the secure server-side aggregate API endpoint
  if (typeof window !== "undefined") {
    try {
      const params = new URLSearchParams();
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      const url = `/api/viewer/aggregate${params.toString() ? `?${params.toString()}` : ""}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = (await res.json()) as GroupAggregateReport;
        setToCache(cacheKey, data);
        return data;
      }
    } catch (e) {
      console.warn("Could not fetch aggregate from /api/viewer/aggregate:", e);
    }
  }

  // First try the secure PostgreSQL SECURITY DEFINER function
  const { data: rpcData, error: rpcErr } = await supabase.rpc("get_group_aggregate_ledger", {
    p_start_date: startDate || null,
    p_end_date: endDate || null,
  });

  if (!rpcErr && rpcData) {
    const rawData = rpcData as GroupAggregateReport;
    const rawRows = rawData.daily_rows || [];

    let openingCost = 0;
    let openingDeposit = 0;
    let openingBalance = 0;
    if (startDate && rawData.lifetime && rawData.period) {
      openingDeposit = (rawData.lifetime.total_deposits ?? 0) - (rawData.period.total_deposit ?? 0);
      openingCost = Math.max(0, (rawData.lifetime.total_expenses ?? 0) - (rawData.period.total_cost ?? 0));
      openingBalance = openingDeposit - openingCost;
    }

    // Chronological progression for running balance (oldest to newest)
    const rowsAsc = [...rawRows].sort((a, b) => a.meal_date.localeCompare(b.meal_date));
    let currBal = openingBalance;
    for (const r of rowsAsc) {
      r.previous_day_balance = currBal;
      currBal = currBal + (r.total_deposit || 0) - (r.total_cost || 0);
      r.running_balance = currBal;
    }
    const enrichedRows = rowsAsc.reverse();

    // Aggregate date-wise payments (STRICTLY excludes member names and private notes)
    const daily_payments: GroupDailyPayment[] = enrichedRows
      .filter((r) => r.total_deposit !== 0)
      .map((r) => ({
        deposit_date: r.meal_date,
        day_name: r.day_name,
        is_friday: r.is_friday,
        total_amount: r.total_deposit,
        deposit_count: 1,
      }))
      .sort((a, b) => b.deposit_date.localeCompare(a.deposit_date));

    const finalResult: GroupAggregateReport = {
      ...rawData,
      opening: {
        total_cost: openingCost,
        total_deposit: openingDeposit,
        balance: openingBalance,
      },
      period: {
        ...rawData.period,
        net_flow: (rawData.period?.total_deposit ?? 0) - (rawData.period?.total_cost ?? 0),
        opening_balance: openingBalance,
        closing_balance: currBal,
      },
      closing: {
        total_cost: openingCost + (rawData.period?.total_cost ?? 0),
        total_deposit: openingDeposit + (rawData.period?.total_deposit ?? 0),
        balance: currBal,
      },
      daily_rows: enrichedRows,
      daily_payments,
    };

    return finalResult;
  }

  // Fallback if RPC is not yet executed in database (computes aggregate totals without member names)
  const [mealsRes, depositsRes, membersRes, adjustmentsRes] = await Promise.all([
    supabase.from("meal_entries").select("meal_date, session, quantity, unit_price"),
    supabase.from("deposits").select("deposit_date, amount"),
    supabase.from("members").select("id, status"),
    supabase.from("adjustments").select("adjustment_date, amount"),
  ]);

  const meals = (mealsRes.data || []).map((m) => ({
    ...m,
    quantity: Number(m.quantity),
    unit_price: Number(m.unit_price),
  }));
  const deposits = (depositsRes.data || []).map((d) => ({
    ...d,
    amount: Number(d.amount),
  }));
  const adjustments = (adjustmentsRes.data || []).map((a) => ({
    ...a,
    amount: Number(a.amount),
  }));

  const activeCount = (membersRes.data || []).filter((m) => m.status === "active").length;

  // Opening balance before startDate (incorporates adjustments)
  let openingDeposit = 0;
  let openingCost = 0;
  let openingBalance = 0;
  if (startDate) {
    openingDeposit =
      deposits.filter((d) => d.deposit_date < startDate).reduce((acc, d) => acc + d.amount, 0) +
      adjustments.filter((a) => a.adjustment_date < startDate).reduce((acc, a) => acc + a.amount, 0);
    openingCost = meals.filter((m) => m.meal_date < startDate).reduce((acc, m) => acc + (m.quantity > 0 ? m.quantity * m.unit_price : 0), 0);
    openingBalance = openingDeposit - openingCost;
  }

  const datesMap = new Map<
    string,
    { lunch_count: number; dinner_count: number; total_meals: number; total_cost: number; total_deposit: number; deposit_count: number }
  >();

  for (const m of meals) {
    if (startDate && m.meal_date < startDate) continue;
    if (endDate && m.meal_date > endDate) continue;
    if (m.quantity <= 0) continue;

    const row = datesMap.get(m.meal_date) || { lunch_count: 0, dinner_count: 0, total_meals: 0, total_cost: 0, total_deposit: 0, deposit_count: 0 };
    if (m.session === "lunch") row.lunch_count += m.quantity;
    if (m.session === "dinner") row.dinner_count += m.quantity;
    row.total_meals += m.quantity;
    row.total_cost += m.quantity * m.unit_price;
    datesMap.set(m.meal_date, row);
  }

  for (const d of deposits) {
    if (startDate && d.deposit_date < startDate) continue;
    if (endDate && d.deposit_date > endDate) continue;

    const row = datesMap.get(d.deposit_date) || { lunch_count: 0, dinner_count: 0, total_meals: 0, total_cost: 0, total_deposit: 0, deposit_count: 0 };
    row.total_deposit += d.amount;
    row.deposit_count += 1;
    datesMap.set(d.deposit_date, row);
  }

  for (const a of adjustments) {
    if (startDate && a.adjustment_date < startDate) continue;
    if (endDate && a.adjustment_date > endDate) continue;

    const row = datesMap.get(a.adjustment_date) || { lunch_count: 0, dinner_count: 0, total_meals: 0, total_cost: 0, total_deposit: 0, deposit_count: 0 };
    row.total_deposit += a.amount;
    row.deposit_count += 1;
    datesMap.set(a.adjustment_date, row);
  }

  // Chronological progression for running balance
  const sortedAsc = Array.from(datesMap.entries())
    .map(([date, d]) => ({
      meal_date: date,
      day_name: getWeekdayName(date),
      is_friday: isFridayDate(date),
      lunch_count: d.lunch_count,
      dinner_count: d.dinner_count,
      total_meals: d.total_meals,
      total_cost: d.total_cost,
      total_deposit: d.total_deposit,
      deposit_count: d.deposit_count,
      previous_day_balance: 0,
      running_balance: 0,
    }))
    .sort((a, b) => a.meal_date.localeCompare(b.meal_date));

  let currentRunning = openingBalance;
  for (const row of sortedAsc) {
    row.previous_day_balance = currentRunning;
    currentRunning = currentRunning + row.total_deposit - row.total_cost;
    row.running_balance = currentRunning;
  }

  const daily_rows: GroupAggregateDailyRow[] = sortedAsc.reverse();

  // Aggregate date-wise payments (Strictly aggregate totals, NO member names)
  const daily_payments: GroupDailyPayment[] = daily_rows
    .filter((r) => r.total_deposit !== 0)
    .map((r) => ({
      deposit_date: r.meal_date,
      day_name: r.day_name,
      is_friday: r.is_friday,
      total_amount: r.total_deposit,
      deposit_count: (r as { deposit_count?: number }).deposit_count || 1,
    }))
    .sort((a, b) => b.deposit_date.localeCompare(a.deposit_date));

  const totalPeriodMeals = daily_rows.reduce((acc, r) => acc + r.total_meals, 0);
  const totalPeriodLunch = daily_rows.reduce((acc, r) => acc + r.lunch_count, 0);
  const totalPeriodDinner = daily_rows.reduce((acc, r) => acc + r.dinner_count, 0);
  const totalPeriodCost = daily_rows.reduce((acc, r) => acc + r.total_cost, 0);
  const totalPeriodDeposit = daily_rows.reduce((acc, r) => acc + r.total_deposit, 0);

  const totalLifetimeDeposits =
    deposits.reduce((acc, d) => acc + d.amount, 0) +
    adjustments.reduce((acc, a) => acc + a.amount, 0);
  const totalLifetimeExpenses = meals.reduce((acc, m) => acc + (m.quantity > 0 ? m.quantity * m.unit_price : 0), 0);

  const report: GroupAggregateReport = {
    opening: {
      total_cost: openingCost,
      total_deposit: openingDeposit,
      balance: openingBalance,
    },
    period: {
      startDate,
      endDate,
      total_meals: totalPeriodMeals,
      total_lunch: totalPeriodLunch,
      total_dinner: totalPeriodDinner,
      total_cost: totalPeriodCost,
      total_deposit: totalPeriodDeposit,
      net_flow: totalPeriodDeposit - totalPeriodCost,
      opening_balance: openingBalance,
      closing_balance: currentRunning,
    },
    closing: {
      total_cost: openingCost + totalPeriodCost,
      total_deposit: openingDeposit + totalPeriodDeposit,
      balance: currentRunning,
    },
    lifetime: {
      total_deposits: totalLifetimeDeposits,
      total_expenses: totalLifetimeExpenses,
      balance: totalLifetimeDeposits - totalLifetimeExpenses,
      active_members_count: activeCount,
    },
    daily_rows,
    daily_payments,
  };

    return report;
  });
}

export interface AdminCredentialInfo {
  userId: string;
  email: string;
  displayUsername: string;
  displayPassword: string | null;
  role: string;
  createdAt: string;
  lastSignInAt: string | null;
}

/**
 * Fetches member account credentials map (cached on client for instant /members load)
 */
export async function getAdminUserCredentials(): Promise<Record<string, AdminCredentialInfo>> {
  return withClientCache("user_credentials", async () => {
    const res = await fetch("/api/admin/user-credentials");
    if (!res.ok) {
      throw new Error("Failed to load user credentials");
    }
    const json = await res.json();
    return (json.credentials || {}) as Record<string, AdminCredentialInfo>;
  });
}

/**
 * Fetches all Group Ledger Viewer accounts with stored display credentials
 */
export async function getAdminViewerCredentials(): Promise<AdminCredentialInfo[]> {
  return withClientCache("user_credentials_viewers", async () => {
    const res = await fetch("/api/admin/user-credentials?role=group_ledger_viewer");
    if (!res.ok) {
      throw new Error("Failed to load viewer credentials");
    }
    const json = await res.json();
    return (json.viewers || []) as AdminCredentialInfo[];
  });
}

/**
 * 20. Trash & 10-Day Backup Services
 */
export async function getTrashItems(
  supabase: SupabaseClient,
  category: TrashCategory | "all" = "all"
): Promise<TrashItem[]> {
  if (typeof window !== "undefined") {
    const cacheKey = `trash_items_${category}`;
    return withClientCache(cacheKey, async () => {
      // Fast path: filter cached full trash list when available
      if (category !== "all") {
        const cachedAll = getFromCache<TrashItem[]>("trash_items_all");
        if (cachedAll) {
          return cachedAll.filter((item) => item.category === category);
        }
      }

      const params = new URLSearchParams();
      if (category && category !== "all") {
        params.set("category", category);
      }
      const url = `/api/admin/trash${params.toString() ? `?${params.toString()}` : ""}`;
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to load Trash items.");
      }
      return (data.items || []) as TrashItem[];
    });
  }
  return fetchTrashItems(supabase, category);
}

export async function restoreTrashItem(
  supabase: SupabaseClient,
  trashId: string
): Promise<TrashItem> {
  if (typeof window !== "undefined") {
    const data = await postTrashApi<{ item: TrashItem }>({
      action: "restore",
      trashId,
    });
    invalidateCache();
    return data.item;
  }
  const restored = await restoreTrashRecord(supabase, trashId);
  invalidateCache();
  return restored;
}

export async function permanentlyDeleteTrashItem(
  supabase: SupabaseClient,
  trashId: string
): Promise<void> {
  if (typeof window !== "undefined") {
    await postTrashApi({ action: "delete_one", trashId });
    invalidateCache("trash");
    return;
  }
  await deleteTrashRecordPermanently(supabase, trashId);
  invalidateCache("trash");
}

export async function emptyTrash(
  supabase: SupabaseClient,
  category: TrashCategory | "all" = "all"
): Promise<number> {
  if (typeof window !== "undefined") {
    const data = await postTrashApi<{ deletedCount: number }>({
      action: "delete_all",
      category,
    });
    invalidateCache("trash");
    return data.deletedCount ?? 0;
  }
  const count = await clearTrashRecords(supabase, category);
  invalidateCache("trash");
  return count;
}

export { purgeExpiredTrashItems };

/**
 * Synchronizes SSR-rendered Dashboard props with the client cache & Router Cache.
 * Seeds memoryCache on first fresh load and triggers non-blocking refresh if a mutation
 * occurred while returning via the Next.js Client Router Cache.
 */
export function syncSsrDashboardCache(
  ssrNonce: string | undefined,
  cacheKey: string,
  seedFn: () => void,
  onStale: () => void
): void {
  if (typeof window === "undefined") return;

  if (!ssrNonce) {
    if (getFromCache(cacheKey) === null) {
      onStale();
    }
    return;
  }

  const prevVersion = seenSsrNonces.get(ssrNonce);
  if (prevVersion !== undefined) {
    if (cacheMutationVersion !== prevVersion || getFromCache(cacheKey) === null) {
      seenSsrNonces.set(ssrNonce, cacheMutationVersion);
      onStale();
    }
    return;
  }

  seenSsrNonces.set(ssrNonce, cacheMutationVersion);
  if (cacheMutationVersion > 0 && getFromCache(cacheKey) === null) {
    onStale();
    return;
  }

  seedFn();
}

/**
 * Background data warmup for instant zero-spinner navigation across role routes.
 */
export function warmClientDataForRole(
  supabase: SupabaseClient,
  role: UserRole,
  memberId?: string | null,
  permissions?: UserProfile["permissions"]
): void {
  if (typeof window === "undefined") return;
  const thisMonth = getPresetDateRange("this_month");

  if (role === "admin" || role === "custom") {
    const today = getTodayInDhaka();
    const canSeeMeals = role === "admin" || canViewFeature(role, permissions, "meals");
    const canSeeSettings = role === "admin" || canViewFeature(role, permissions, "settings");
    const canSeeMembers = role === "admin" || canViewFeature(role, permissions, "members");
    const canSeeLedger = role === "admin" || canViewFeature(role, permissions, "ledger");
    const canSeeDeposits = role === "admin" || canViewFeature(role, permissions, "deposits");
    const canSeeReports = role === "admin" || canViewFeature(role, permissions, "reports");

    // Phase 1: Warm base tables strictly once so downstream helpers derive from memory cache
    const phase1: Array<Promise<unknown>> = [];
    if (canSeeSettings || canSeeMeals) phase1.push(getSettings(supabase));
    if (canSeeMembers || canSeeMeals || canSeeDeposits || canSeeLedger) {
      phase1.push(getMembers(supabase));
    }
    if (canSeeMeals || canSeeLedger || canSeeReports) {
      phase1.push(getRawMealEntries(supabase));
    }

    void Promise.allSettled(phase1).then(() => {
      if (canSeeMeals) {
        void getMealsForDate(supabase, today).catch(() => {});
        void getMealEntryCoverage(supabase).catch(() => {});
      }
      if (canSeeLedger) {
        window.setTimeout(() => {
          void getPeriodLedgerReport(supabase, thisMonth.startDate, thisMonth.endDate, "all").catch(() => {});
          if (canSeeReports) {
            void getDailyLedger(supabase, thisMonth.startDate, thisMonth.endDate).catch(() => {});
          }
        }, 1200);
      }
    });
    return;
  }

  if (role === "member" && memberId) {
    void Promise.allSettled([
      getMemberPersonalStatement(supabase, memberId),
      getMemberPersonalStatement(supabase, memberId, thisMonth.startDate, thisMonth.endDate),
      getPeriodLedgerReport(supabase, thisMonth.startDate, thisMonth.endDate, memberId),
    ]);
    return;
  }

  if (role === "group_ledger_viewer") {
    void Promise.allSettled([
      getGroupAggregateLedger(supabase),
      getGroupAggregateLedger(supabase, thisMonth.startDate, thisMonth.endDate),
    ]);
  }
}

/**
 * Pre-warms data for a specific destination route on hover / touch intent.
 */
export function warmRouteData(
  supabase: SupabaseClient,
  href: string,
  role: UserRole,
  memberId?: string | null
): void {
  if (typeof window === "undefined") return;
  const thisMonth = getPresetDateRange("this_month");

  if (href === "/") {
    if (role === "admin") {
      void getDashboardData(supabase).catch(() => {});
    } else if (role === "member" && memberId) {
      void getMemberPersonalStatement(supabase, memberId).catch(() => {});
    } else if (role === "group_ledger_viewer") {
      void getGroupAggregateLedger(supabase).catch(() => {});
    }
    return;
  }

  if (href === "/meals" && role === "admin") {
    const today = getTodayInDhaka();
    void Promise.allSettled([
      getMembers(supabase),
      getSettings(supabase),
      getMealsForDate(supabase, today),
      getMealEntryCoverage(supabase),
    ]);
  } else if (href === "/members" && role === "admin") {
    void Promise.allSettled([
      getMembers(supabase),
      getGroupSummary(supabase),
      getAdminUserCredentials(),
    ]);
  } else if (href === "/deposits" && role === "admin") {
    void Promise.allSettled([
      getMembers(supabase),
      getDeposits(supabase),
      getGroupSummary(supabase),
    ]);
  } else if (href === "/ledger" && role === "admin") {
    void getPeriodLedgerReport(supabase, thisMonth.startDate, thisMonth.endDate, "all").catch(() => {});
  } else if (href === "/reports") {
    if (role === "group_ledger_viewer") {
      void getGroupAggregateLedger(supabase, thisMonth.startDate, thisMonth.endDate).catch(() => {});
    } else if (role === "admin") {
      void Promise.allSettled([
        getDailyLedger(supabase, thisMonth.startDate, thisMonth.endDate),
        getGroupSummary(supabase),
      ]);
    }
  } else if (href === "/email-reports" && role === "admin") {
    void Promise.allSettled([
      getMembers(supabase),
      getSettings(supabase),
      getEmailLogs(supabase, 100),
    ]);
  } else if (href === "/trash" && role === "admin") {
    void getTrashItems(supabase, "all").catch(() => {});
  } else if (href === "/settings" && role === "admin") {
    void getSettings(supabase).catch(() => {});
  } else if (href === "/my-meals" && role === "member" && memberId) {
    void getPeriodLedgerReport(supabase, thisMonth.startDate, thisMonth.endDate, memberId).catch(() => {});
  } else if ((href === "/my-deposits" || href === "/my-statement") && role === "member" && memberId) {
    void getMemberPersonalStatement(supabase, memberId).catch(() => {});
  }
}

