import { SupabaseClient } from "@supabase/supabase-js";

const CRON_LOCK_BUCKET = "cron-locks";
const LOCK_STALE_MS = 2 * 60 * 1000; // 2 minutes covers sequential GAS dispatch latency

let cronBucketEnsured = false;

export interface CronLockResult {
  acquired: boolean;
  reason?: "already_completed" | "in_progress";
  lockPath: string;
  acquiredAt: number;
}

interface CronLockPayload {
  acquiredAt: number;
  completedAt: number | null;
  sentCount: number;
}

function isAlreadyExistsError(error: { message?: string; statusCode?: string | number } | null): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  const code = String(error.statusCode ?? "");
  return (
    code === "409" ||
    msg.includes("already exists") ||
    msg.includes("duplicate")
  );
}

async function ensureCronLockBucket(supabase: SupabaseClient): Promise<void> {
  if (cronBucketEnsured) return;

  const { data: buckets, error: listErr } = await supabase.storage.listBuckets();
  if (listErr) {
    throw new Error(`Failed to access cron lock storage: ${listErr.message}`);
  }

  const exists = (buckets || []).some((b) => b.name === CRON_LOCK_BUCKET);
  if (!exists) {
    const { error: createErr } = await supabase.storage.createBucket(CRON_LOCK_BUCKET, {
      public: false,
    });
    if (createErr && !isAlreadyExistsError(createErr)) {
      throw new Error(`Failed to initialize cron lock storage: ${createErr.message}`);
    }
  }

  cronBucketEnsured = true;
}

/**
 * Acquires an atomic per-slot distributed lock in Supabase Storage so concurrent
 * cron callers (Vercel Cron, GitHub Actions, GAS monitor, AppShell) cannot double-send
 * for the same scheduled time, while allowing new time slots configured later the same day.
 */
export async function acquireWeeklyCronLock(
  supabase: SupabaseClient,
  slotKey: string
): Promise<CronLockResult> {
  await ensureCronLockBucket(supabase);

  const lockPath = `weekly-${slotKey}.json`;
  const acquiredAt = Date.now();
  const payload: CronLockPayload = {
    acquiredAt,
    completedAt: null,
    sentCount: 0,
  };
  const body = new TextEncoder().encode(JSON.stringify(payload));

  const { error: uploadErr } = await supabase.storage
    .from(CRON_LOCK_BUCKET)
    .upload(lockPath, body, {
      upsert: false,
      contentType: "application/json",
    });

  if (!uploadErr) {
    return { acquired: true, lockPath, acquiredAt };
  }

  if (!isAlreadyExistsError(uploadErr)) {
    throw new Error(`Failed to acquire cron lock: ${uploadErr.message}`);
  }

  const { data: existingBlob, error: downloadErr } = await supabase.storage
    .from(CRON_LOCK_BUCKET)
    .download(lockPath);

  if (!downloadErr && existingBlob) {
    try {
      const existing = JSON.parse(await existingBlob.text()) as Partial<CronLockPayload>;
      if (existing.completedAt && (existing.sentCount ?? 0) > 0) {
        return { acquired: false, reason: "already_completed", lockPath, acquiredAt };
      }
      if (typeof existing.acquiredAt === "number" && Date.now() - existing.acquiredAt < LOCK_STALE_MS) {
        return { acquired: false, reason: "in_progress", lockPath, acquiredAt };
      }
    } catch {
      // Corrupt lock file; treat as stale and reclaim below
    }
  } else {
    // Another worker may have just deleted a stale lock; report contention safely
    return { acquired: false, reason: "in_progress", lockPath, acquiredAt };
  }

  // Reclaim stale incomplete lock after TTL expiry
  await supabase.storage.from(CRON_LOCK_BUCKET).remove([lockPath]);

  const { error: retryErr } = await supabase.storage
    .from(CRON_LOCK_BUCKET)
    .upload(lockPath, body, {
      upsert: false,
      contentType: "application/json",
    });

  if (!retryErr) {
    return { acquired: true, lockPath, acquiredAt };
  }

  return { acquired: false, reason: "in_progress", lockPath, acquiredAt };
}

/**
 * Marks today's cron lock as completed when emails were delivered, or removes
 * it when 0 emails succeeded so a subsequent trigger can retry.
 */
export async function completeWeeklyCronLock(
  supabase: SupabaseClient,
  lockPath: string,
  acquiredAt: number,
  sentCount: number
): Promise<void> {
  if (sentCount > 0) {
    const body = new TextEncoder().encode(
      JSON.stringify({
        acquiredAt,
        completedAt: Date.now(),
        sentCount,
      } satisfies CronLockPayload)
    );
    await supabase.storage.from(CRON_LOCK_BUCKET).upload(lockPath, body, {
      upsert: true,
      contentType: "application/json",
    });
    return;
  }

  await releaseWeeklyCronLock(supabase, lockPath);
}

/**
 * Releases an uncompleted cron lock after an unexpected error.
 */
export async function releaseWeeklyCronLock(
  supabase: SupabaseClient,
  lockPath: string
): Promise<void> {
  try {
    await supabase.storage.from(CRON_LOCK_BUCKET).remove([lockPath]);
  } catch {
    // Best-effort cleanup
  }
}
