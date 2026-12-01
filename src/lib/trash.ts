import { SupabaseClient } from "@supabase/supabase-js";
import {
  Adjustment,
  Deposit,
  EmailLog,
  MealEntry,
  Member,
  TrashCategory,
  TrashEmailPayload,
  TrashItem,
  TrashMealPayload,
  TrashMemberPayload,
  TrashPaymentPayload,
} from "@/types";
import { formatBDT, formatDate, getWeekdayName } from "@/lib/date";

export const TRASH_RETENTION_DAYS = 10;
export const TRASH_BUCKET_NAME = "trash-backup";
const TRASH_STORAGE_PREFIX = "items";

let bucketEnsured = false;
let sqlTableCache: { available: boolean; checkedAt: number } | null = null;
const SQL_TABLE_CHECK_TTL_MS = 60_000;

export interface NewTrashRecord {
  category: TrashCategory;
  source_table: string;
  source_id: string;
  title: string;
  subtitle?: string | null;
  payload: Record<string, unknown>;
  deleted_by?: string | null;
}

export function isMissingTrashTableError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (msg.includes("trash_items") &&
      (msg.includes("schema cache") || msg.includes("does not exist")))
  );
}

async function isSqlTrashTableAvailable(supabase: SupabaseClient): Promise<boolean> {
  if (sqlTableCache && Date.now() - sqlTableCache.checkedAt < SQL_TABLE_CHECK_TTL_MS) {
    return sqlTableCache.available;
  }
  const { error } = await supabase.from("trash_items").select("id").limit(1);
  const available = !error;
  sqlTableCache = { available, checkedAt: Date.now() };
  return available;
}

async function ensureTrashBucket(supabase: SupabaseClient): Promise<void> {
  if (bucketEnsured) return;

  const { data: buckets, error: listErr } = await supabase.storage.listBuckets();
  if (listErr) {
    throw new Error(`Failed to access Trash storage: ${listErr.message}`);
  }

  const exists = (buckets || []).some((b) => b.name === TRASH_BUCKET_NAME);
  if (!exists) {
    const { error: createErr } = await supabase.storage.createBucket(
      TRASH_BUCKET_NAME,
      { public: false }
    );
    if (
      createErr &&
      !createErr.message.toLowerCase().includes("already exists")
    ) {
      throw new Error(`Failed to initialize Trash storage: ${createErr.message}`);
    }
  }

  bucketEnsured = true;
}

interface StorageTrashMeta {
  path: string;
  name: string;
  expiresMs: number;
  deletedMs: number;
  category: TrashCategory;
  id: string;
}

function parseStorageFilename(name: string): Omit<StorageTrashMeta, "path" | "name"> | null {
  const match = name.match(/^(\d+)__(\d+)__([a-z]+)__([0-9a-fA-F-]+)\.json$/);
  if (!match) return null;
  return {
    expiresMs: Number(match[1]),
    deletedMs: Number(match[2]),
    category: match[3] as TrashCategory,
    id: match[4],
  };
}

async function listStorageEntries(supabase: SupabaseClient): Promise<StorageTrashMeta[]> {
  await ensureTrashBucket(supabase);

  const entries: StorageTrashMeta[] = [];
  let offset = 0;
  const pageSize = 1000;

  while (true) {
    const { data, error } = await supabase.storage
      .from(TRASH_BUCKET_NAME)
      .list(TRASH_STORAGE_PREFIX, {
        limit: pageSize,
        offset,
        sortBy: { column: "name", order: "desc" },
      });

    if (error) {
      if (error.message.toLowerCase().includes("not found")) {
        bucketEnsured = false;
        await ensureTrashBucket(supabase);
        return entries;
      }
      throw new Error(`Failed to list Trash items: ${error.message}`);
    }

    const batch = data || [];
    for (const file of batch) {
      const parsed = parseStorageFilename(file.name);
      if (parsed) {
        entries.push({
          ...parsed,
          name: file.name,
          path: `${TRASH_STORAGE_PREFIX}/${file.name}`,
        });
      }
    }

    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  return entries;
}

async function removeStoragePaths(
  supabase: SupabaseClient,
  paths: string[]
): Promise<void> {
  if (paths.length === 0) return;
  const chunkSize = 100;
  for (let i = 0; i < paths.length; i += chunkSize) {
    const chunk = paths.slice(i, i + chunkSize);
    const { error } = await supabase.storage
      .from(TRASH_BUCKET_NAME)
      .remove(chunk);
    if (error) {
      throw new Error(`Failed to delete Trash files: ${error.message}`);
    }
  }
}

async function downloadStorageTrashItem(
  supabase: SupabaseClient,
  path: string
): Promise<TrashItem | null> {
  const { data, error } = await supabase.storage
    .from(TRASH_BUCKET_NAME)
    .download(path);

  if (error || !data) {
    return null;
  }

  try {
    const text = await data.text();
    return JSON.parse(text) as TrashItem;
  } catch {
    return null;
  }
}

async function resolveDeletedBy(
  supabase: SupabaseClient,
  explicitUserId?: string | null
): Promise<string | null> {
  if (explicitUserId !== undefined) {
    return explicitUserId;
  }
  try {
    const { data } = await supabase.auth.getUser();
    return data?.user?.id || null;
  } catch {
    return null;
  }
}

/**
 * Inserts one or more snapshots into Trash (uses public.trash_items if present,
 * otherwise stores automatically in private Supabase Storage bucket trash-backup).
 */
export async function moveRecordsToTrash(
  supabase: SupabaseClient,
  records: NewTrashRecord[],
  deletedBy?: string | null
): Promise<void> {
  if (records.length === 0) return;

  const actorId = await resolveDeletedBy(supabase, deletedBy);
  const deletedAt = new Date();
  const expiresAt = new Date(
    deletedAt.getTime() + TRASH_RETENTION_DAYS * 86_400_000
  );

  if (await isSqlTrashTableAvailable(supabase)) {
    const rows = records.map((rec) => ({
      category: rec.category,
      source_table: rec.source_table,
      source_id: rec.source_id,
      title: rec.title,
      subtitle: rec.subtitle ?? null,
      payload: rec.payload,
      deleted_by: rec.deleted_by ?? actorId,
      deleted_at: deletedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
    }));

    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const { error } = await supabase.from("trash_items").insert(chunk);
      if (error) {
        throw new Error(`Failed to move item to Trash: ${error.message}`);
      }
    }
    return;
  }

  // Storage-backed Trash (zero-SQL automatic setup)
  await ensureTrashBucket(supabase);
  const deletedMs = deletedAt.getTime();
  const expiresMs = expiresAt.getTime();

  const concurrency = 10;
  for (let i = 0; i < records.length; i += concurrency) {
    const batch = records.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (rec) => {
        const id = crypto.randomUUID();
        const item: TrashItem = {
          id,
          category: rec.category,
          source_table: rec.source_table,
          source_id: rec.source_id,
          title: rec.title,
          subtitle: rec.subtitle ?? null,
          payload: rec.payload,
          deleted_by: rec.deleted_by ?? actorId,
          deleted_at: deletedAt.toISOString(),
          expires_at: expiresAt.toISOString(),
        };

        const path = `${TRASH_STORAGE_PREFIX}/${expiresMs}__${deletedMs}__${rec.category}__${id}.json`;
        const { error } = await supabase.storage
          .from(TRASH_BUCKET_NAME)
          .upload(path, JSON.stringify(item), {
            contentType: "application/json",
            upsert: true,
          });

        if (error) {
          throw new Error(`Failed to back up item to Trash: ${error.message}`);
        }
      })
    );
  }
}

export function buildEmailTrashRecord(
  log: EmailLog,
  memberName?: string | null
): NewTrashRecord {
  const cleanLog: Omit<EmailLog, "member"> = {
    id: log.id,
    report_period_start: log.report_period_start,
    report_period_end: log.report_period_end,
    recipient_type: log.recipient_type,
    recipient_email: log.recipient_email,
    member_id: log.member_id ?? null,
    status: log.status,
    error_message: log.error_message ?? null,
    metadata: log.metadata ?? {},
    sent_at: log.sent_at,
    created_at: log.created_at,
  };

  const payload: TrashEmailPayload = {
    log: cleanLog,
    member_name: memberName ?? log.member?.name ?? null,
  };

  return {
    category: "email",
    source_table: "email_logs",
    source_id: log.id,
    title: log.recipient_email,
    subtitle: `${log.recipient_type} • ${log.status} • ${log.report_period_start} → ${log.report_period_end}`,
    payload: payload as unknown as Record<string, unknown>,
  };
}

export function buildPaymentTrashRecord(
  deposit: Deposit,
  memberName?: string | null
): NewTrashRecord {
  const resolvedName = memberName ?? deposit.member?.name ?? "Member";
  const amount = Number(deposit.amount) || 0;

  const cleanDeposit: Omit<Deposit, "member"> = {
    id: deposit.id,
    member_id: deposit.member_id,
    amount,
    deposit_date: deposit.deposit_date,
    note: deposit.note ?? null,
    created_at: deposit.created_at,
    updated_at: deposit.updated_at,
  };

  const payload: TrashPaymentPayload = {
    deposit: cleanDeposit,
    member_name: resolvedName,
  };

  return {
    category: "payment",
    source_table: "deposits",
    source_id: deposit.id,
    title: `${resolvedName} — ${formatBDT(amount)}`,
    subtitle: `Date: ${formatDate(deposit.deposit_date)}${
      deposit.note ? ` • ${deposit.note}` : ""
    }`,
    payload: payload as unknown as Record<string, unknown>,
  };
}

export function buildMealTrashRecord(
  dateString: string,
  entries: MealEntry[]
): NewTrashRecord {
  let lunchCount = 0;
  let dinnerCount = 0;
  let totalCost = 0;

  const memberMap = new Map<
    string,
    { member_name: string; lunch: number; dinner: number; cost: number }
  >();

  const cleanEntries: Array<Omit<MealEntry, "member">> = entries.map((e) => {
    const qty = Number(e.quantity) || 0;
    const unitPrice = Number(e.unit_price) || 0;

    if (qty > 0) {
      if (e.session === "lunch") lunchCount += qty;
      if (e.session === "dinner") dinnerCount += qty;
      totalCost += qty * unitPrice;

      const cur = memberMap.get(e.member_id) || {
        member_name: e.member?.name || "Member",
        lunch: 0,
        dinner: 0,
        cost: 0,
      };
      if (e.session === "lunch") cur.lunch += qty;
      if (e.session === "dinner") cur.dinner += qty;
      cur.cost += qty * unitPrice;
      memberMap.set(e.member_id, cur);
    }

    return {
      id: e.id,
      member_id: e.member_id,
      meal_date: e.meal_date,
      session: e.session,
      quantity: qty,
      unit_price: unitPrice,
      created_at: e.created_at,
      updated_at: e.updated_at,
    };
  });

  const totalMeals = lunchCount + dinnerCount;
  const memberBreakdown = Array.from(memberMap.entries()).map(([memberId, m]) => ({
    member_id: memberId,
    member_name: m.member_name,
    lunch: m.lunch,
    dinner: m.dinner,
    total_meals: m.lunch + m.dinner,
    cost: m.cost,
  }));

  const payload: TrashMealPayload = {
    meal_date: dateString,
    total_meals: totalMeals,
    lunch_count: lunchCount,
    dinner_count: dinnerCount,
    total_cost: totalCost,
    member_breakdown: memberBreakdown,
    entries: cleanEntries,
  };

  return {
    category: "meal",
    source_table: "meal_entries",
    source_id: dateString,
    title: `Daily Meal Entry — ${formatDate(dateString)} (${getWeekdayName(dateString)})`,
    subtitle: `${totalMeals} meals (Lunch: ${lunchCount}, Dinner: ${dinnerCount}) • ${formatBDT(totalCost)}`,
    payload: payload as unknown as Record<string, unknown>,
  };
}

export function buildMemberTrashRecord(
  member: Member,
  mealEntries: MealEntry[],
  deposits: Deposit[],
  adjustments: Adjustment[]
): NewTrashRecord {
  const cleanMeals: Array<Omit<MealEntry, "member">> = mealEntries.map((m) => ({
    id: m.id,
    member_id: m.member_id,
    meal_date: m.meal_date,
    session: m.session,
    quantity: Number(m.quantity) || 0,
    unit_price: Number(m.unit_price) || 0,
    created_at: m.created_at,
    updated_at: m.updated_at,
  }));

  const cleanDeposits: Array<Omit<Deposit, "member">> = deposits.map((d) => ({
    id: d.id,
    member_id: d.member_id,
    amount: Number(d.amount) || 0,
    deposit_date: d.deposit_date,
    note: d.note ?? null,
    created_at: d.created_at,
    updated_at: d.updated_at,
  }));

  const cleanAdjustments: Array<Omit<Adjustment, "member">> = adjustments.map((a) => ({
    id: a.id,
    member_id: a.member_id ?? null,
    amount: Number(a.amount) || 0,
    adjustment_date: a.adjustment_date,
    note: a.note,
    created_at: a.created_at,
  }));

  const payload: TrashMemberPayload = {
    member,
    meal_entries: cleanMeals,
    deposits: cleanDeposits,
    adjustments: cleanAdjustments,
  };

  return {
    category: "member",
    source_table: "members",
    source_id: member.id,
    title: member.name,
    subtitle: `${member.email || "No email"} • ${cleanMeals.length} meal records • ${cleanDeposits.length} deposits`,
    payload: payload as unknown as Record<string, unknown>,
  };
}

/**
 * Deletes all trash items whose 10-day retention period has expired.
 */
export async function purgeExpiredTrashItems(
  supabase: SupabaseClient
): Promise<number> {
  if (await isSqlTrashTableAvailable(supabase)) {
    const { data, error } = await supabase
      .from("trash_items")
      .delete()
      .lte("expires_at", new Date().toISOString())
      .select("id");

    if (error) return 0;
    return data?.length ?? 0;
  }

  try {
    const entries = await listStorageEntries(supabase);
    const now = Date.now();
    const expiredPaths = entries
      .filter((e) => e.expiresMs <= now)
      .map((e) => e.path);

    await removeStoragePaths(supabase, expiredPaths);
    return expiredPaths.length;
  } catch (err) {
    console.warn("Failed to purge expired trash items from storage:", err);
    return 0;
  }
}

/**
 * Fetches active (non-expired) Trash items after purging expired ones.
 */
export async function fetchTrashItems(
  supabase: SupabaseClient,
  category: TrashCategory | "all" = "all"
): Promise<TrashItem[]> {
  if (await isSqlTrashTableAvailable(supabase)) {
    await purgeExpiredTrashItems(supabase);

    let query = supabase
      .from("trash_items")
      .select("*")
      .order("deleted_at", { ascending: false });

    if (category !== "all") {
      query = query.eq("category", category);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed to fetch Trash items: ${error.message}`);
    }
    return (data || []) as TrashItem[];
  }

  const entries = await listStorageEntries(supabase);
  const now = Date.now();
  const expiredPaths = entries.filter((e) => e.expiresMs <= now).map((e) => e.path);
  if (expiredPaths.length > 0) {
    await removeStoragePaths(supabase, expiredPaths);
  }

  const activeEntries = entries.filter(
    (e) => e.expiresMs > now && (category === "all" || e.category === category)
  );

  const items: TrashItem[] = [];
  const concurrency = 15;
  for (let i = 0; i < activeEntries.length; i += concurrency) {
    const batch = activeEntries.slice(i, i + concurrency);
    const downloaded = await Promise.all(
      batch.map((entry) => downloadStorageTrashItem(supabase, entry.path))
    );
    for (const item of downloaded) {
      if (item) items.push(item);
    }
  }

  return items.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
}

async function restoreItemPayload(
  supabase: SupabaseClient,
  trashItem: TrashItem
): Promise<void> {
  if (trashItem.category === "email") {
    const payload = trashItem.payload as unknown as TrashEmailPayload;
    const logData = { ...payload.log };

    if (logData.member_id) {
      const { data: existingMember } = await supabase
        .from("members")
        .select("id")
        .eq("id", logData.member_id)
        .maybeSingle();
      if (!existingMember) {
        logData.member_id = null;
      }
    }

    const { error } = await supabase
      .from("email_logs")
      .upsert(logData, { onConflict: "id" });

    if (error) {
      throw new Error(`Failed to restore email log: ${error.message}`);
    }
    return;
  }

  if (trashItem.category === "payment") {
    const payload = trashItem.payload as unknown as TrashPaymentPayload;
    const { data: existingMember } = await supabase
      .from("members")
      .select("id")
      .eq("id", payload.deposit.member_id)
      .maybeSingle();

    if (!existingMember) {
      throw new Error(
        `Cannot restore payment because member "${
          payload.member_name || "Unknown"
        }" is currently in Trash or deleted. Restore the member first.`
      );
    }

    const { error } = await supabase
      .from("deposits")
      .upsert(payload.deposit, { onConflict: "id" });

    if (error) {
      throw new Error(`Failed to restore payment: ${error.message}`);
    }
    return;
  }

  if (trashItem.category === "meal") {
    const payload = trashItem.payload as unknown as TrashMealPayload;
    const { data: existingMembers, error: membersErr } = await supabase
      .from("members")
      .select("id");

    if (membersErr) {
      throw new Error(`Failed to verify members: ${membersErr.message}`);
    }

    const validMemberIds = new Set((existingMembers || []).map((m) => m.id));
    const validEntries = (payload.entries || []).filter((e) =>
      validMemberIds.has(e.member_id)
    );

    if (validEntries.length === 0) {
      throw new Error(
        "Cannot restore daily meals because the associated members are currently deleted. Restore the members first."
      );
    }

    const { error } = await supabase
      .from("meal_entries")
      .upsert(validEntries, { onConflict: "member_id,meal_date,session" });

    if (error) {
      throw new Error(`Failed to restore daily meal entry: ${error.message}`);
    }
    return;
  }

  if (trashItem.category === "member") {
    const payload = trashItem.payload as unknown as TrashMemberPayload;
    const memberRow = { ...payload.member };

    const { error: memberErr } = await supabase
      .from("members")
      .upsert(memberRow, { onConflict: "id" });

    if (memberErr) {
      if (
        memberErr.message.includes("user_id") ||
        memberErr.message.includes("unique_member_user_id")
      ) {
        const retryRes = await supabase
          .from("members")
          .upsert({ ...memberRow, user_id: null }, { onConflict: "id" });
        if (retryRes.error) {
          throw new Error(`Failed to restore member: ${retryRes.error.message}`);
        }
      } else {
        throw new Error(`Failed to restore member: ${memberErr.message}`);
      }
    }

    if (payload.meal_entries?.length) {
      const { error: mealErr } = await supabase
        .from("meal_entries")
        .upsert(payload.meal_entries, { onConflict: "member_id,meal_date,session" });
      if (mealErr) {
        throw new Error(`Member restored, but failed to restore meals: ${mealErr.message}`);
      }
    }

    if (payload.deposits?.length) {
      const { error: depErr } = await supabase
        .from("deposits")
        .upsert(payload.deposits, { onConflict: "id" });
      if (depErr) {
        throw new Error(`Member restored, but failed to restore payments: ${depErr.message}`);
      }
    }

    if (payload.adjustments?.length) {
      const { error: adjErr } = await supabase
        .from("adjustments")
        .upsert(payload.adjustments, { onConflict: "id" });
      if (adjErr) {
        throw new Error(`Member restored, but failed to restore balance adjustments: ${adjErr.message}`);
      }
    }
    return;
  }

  throw new Error("Restore is not supported for this item type.");
}

/**
 * Restores a single item from Trash back to its original database table(s).
 */
export async function restoreTrashRecord(
  supabase: SupabaseClient,
  trashId: string
): Promise<TrashItem> {
  if (await isSqlTrashTableAvailable(supabase)) {
    const { data: item, error: fetchErr } = await supabase
      .from("trash_items")
      .select("*")
      .eq("id", trashId)
      .single();

    if (fetchErr || !item) {
      throw new Error("Trash item not found or already deleted.");
    }

    const trashItem = item as TrashItem;
    if (new Date(trashItem.expires_at).getTime() <= Date.now()) {
      await supabase.from("trash_items").delete().eq("id", trashId);
      throw new Error(
        "This item expired after the 10-day backup window and has been removed."
      );
    }

    await restoreItemPayload(supabase, trashItem);

    const { error: delErr } = await supabase
      .from("trash_items")
      .delete()
      .eq("id", trashId);

    if (delErr) {
      throw new Error(`Restored item, but failed to clear Trash record: ${delErr.message}`);
    }

    return trashItem;
  }

  const entries = await listStorageEntries(supabase);
  const entry = entries.find((e) => e.id === trashId);
  if (!entry) {
    throw new Error("Trash item not found or already deleted.");
  }

  if (entry.expiresMs <= Date.now()) {
    await removeStoragePaths(supabase, [entry.path]);
    throw new Error(
      "This item expired after the 10-day backup window and has been removed."
    );
  }

  const trashItem = await downloadStorageTrashItem(supabase, entry.path);
  if (!trashItem) {
    throw new Error("Trash item payload could not be read.");
  }

  await restoreItemPayload(supabase, trashItem);
  await removeStoragePaths(supabase, [entry.path]);
  return trashItem;
}

/**
 * Permanently deletes a single item from Trash.
 */
export async function deleteTrashRecordPermanently(
  supabase: SupabaseClient,
  trashId: string
): Promise<void> {
  if (await isSqlTrashTableAvailable(supabase)) {
    const { error } = await supabase
      .from("trash_items")
      .delete()
      .eq("id", trashId);

    if (error) {
      throw new Error(`Failed to permanently delete item: ${error.message}`);
    }
    return;
  }

  const entries = await listStorageEntries(supabase);
  const matching = entries.filter((e) => e.id === trashId).map((e) => e.path);
  await removeStoragePaths(supabase, matching);
}

/**
 * Permanently deletes all Trash items (either for a single category or across all categories).
 */
export async function clearTrashRecords(
  supabase: SupabaseClient,
  category: TrashCategory | "all" = "all"
): Promise<number> {
  if (await isSqlTrashTableAvailable(supabase)) {
    let query = supabase.from("trash_items").delete();

    if (category === "all") {
      query = query.neq("id", "00000000-0000-0000-0000-000000000000");
    } else {
      query = query.eq("category", category);
    }

    const { data, error } = await query.select("id");
    if (error) {
      throw new Error(`Failed to empty Trash: ${error.message}`);
    }

    return data?.length ?? 0;
  }

  const entries = await listStorageEntries(supabase);
  const targetPaths = entries
    .filter((e) => category === "all" || e.category === category)
    .map((e) => e.path);

  await removeStoragePaths(supabase, targetPaths);
  return targetPaths.length;
}
