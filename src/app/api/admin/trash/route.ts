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
import { TrashCategory } from "@/types";

async function authorizeAdmin() {
  const supabase = await createServerClient();
  const callerProfile = await getCurrentUserProfile(supabase);

  if (!callerProfile || callerProfile.role !== "admin") {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: Only administrators can manage Trash." },
        { status: 403 }
      ),
      callerProfile: null,
    };
  }

  return { errorResponse: null, callerProfile };
}

export async function GET(req: Request) {
  try {
    const auth = await authorizeAdmin();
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
    const auth = await authorizeAdmin();
    if (auth.errorResponse || !auth.callerProfile) return auth.errorResponse!;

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
