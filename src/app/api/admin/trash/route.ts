import { NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getCurrentUserProfile,
  deleteDeposit,
  deleteDailyMeals,
  deleteMember,
} from "@/lib/services";
import {
  clearTrashRecords,
  deleteTrashRecordPermanently,
  fetchTrashItems,
  restoreTrashRecord,
} from "@/lib/trash";
import { canEditFeature, canViewFeature } from "@/lib/permissions";
import { FeatureKey, TrashCategory } from "@/types";

async function authorizeTrashAccess(
  feature: FeatureKey,
  action: "view" | "edit"
) {
  const supabase = await createServerClient();
  const callerProfile = await getCurrentUserProfile(supabase);

  const allowed =
    callerProfile &&
    (action === "edit"
      ? canEditFeature(callerProfile.role, callerProfile.permissions, feature)
      : canViewFeature(callerProfile.role, callerProfile.permissions, feature));

  if (!allowed) {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: You do not have permission for this action." },
        { status: 403 }
      ),
      callerProfile: null,
    };
  }

  return { errorResponse: null, callerProfile };
}

export async function GET(req: Request) {
  try {
    const auth = await authorizeTrashAccess("trash", "view");
    if (auth.errorResponse) return auth.errorResponse;

    const url = new URL(req.url);
    const categoryParam = (url.searchParams.get("category") || "all") as
      | TrashCategory
      | "all";

    const adminClient = createAdminClient();
    const items = await fetchTrashItems(adminClient, categoryParam);

    return NextResponse.json({
      success: true,
      items,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action, trashId, category, id, mealDate } = body as {
      action?:
        | "restore"
        | "delete_one"
        | "delete_all"
        | "trash_deposit"
        | "trash_meals"
        | "trash_member";
      trashId?: string;
      category?: TrashCategory | "all";
      id?: string;
      mealDate?: string;
    };

    const requiredFeature: FeatureKey =
      action === "trash_meals"
        ? "meals"
        : action === "trash_deposit"
        ? "deposits"
        : action === "trash_member"
        ? "members"
        : "trash";

    const auth = await authorizeTrashAccess(requiredFeature, "edit");
    if (auth.errorResponse || !auth.callerProfile) return auth.errorResponse!;

    const adminClient = createAdminClient();
    const actorId = auth.callerProfile.id;

    if (action === "restore") {
      if (!trashId) {
        return NextResponse.json(
          { error: "Missing required parameter 'trashId'." },
          { status: 400 }
        );
      }
      const item = await restoreTrashRecord(adminClient, trashId);
      return NextResponse.json({ success: true, item });
    }

    if (action === "delete_one") {
      if (!trashId) {
        return NextResponse.json(
          { error: "Missing required parameter 'trashId'." },
          { status: 400 }
        );
      }
      await deleteTrashRecordPermanently(adminClient, trashId);
      return NextResponse.json({ success: true });
    }

    if (action === "delete_all") {
      const deletedCount = await clearTrashRecords(
        adminClient,
        category || "all"
      );
      return NextResponse.json({ success: true, deletedCount });
    }

    if (action === "trash_deposit") {
      if (!id) {
        return NextResponse.json(
          { error: "Missing required parameter 'id'." },
          { status: 400 }
        );
      }
      await deleteDeposit(adminClient, id, actorId);
      return NextResponse.json({ success: true });
    }

    if (action === "trash_meals") {
      if (!mealDate) {
        return NextResponse.json(
          { error: "Missing required parameter 'mealDate'." },
          { status: 400 }
        );
      }
      await deleteDailyMeals(adminClient, mealDate, actorId);
      return NextResponse.json({ success: true });
    }

    if (action === "trash_member") {
      if (!id) {
        return NextResponse.json(
          { error: "Missing required parameter 'id'." },
          { status: 400 }
        );
      }
      await deleteMember(adminClient, id, actorId);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
