import { NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserProfile, invalidateCache } from "@/lib/services";
import { normalizePermissions } from "@/lib/permissions";
import { UserPermissions } from "@/types";

export interface AccessProfileItem {
  userId: string;
  email: string;
  displayName: string;
  displayUsername: string;
  displayPassword: string | null;
  permissions: UserPermissions;
  createdAt: string;
  lastSignInAt: string | null;
}

function isMigrationMissingError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("permissions") ||
    lower.includes("display_name") ||
    lower.includes("profiles_role_check") ||
    lower.includes("violates check constraint")
  );
}

async function requireAdmin() {
  const supabase = await createServerClient();
  const callerProfile = await getCurrentUserProfile(supabase);
  if (!callerProfile || callerProfile.role !== "admin") {
    return {
      callerProfile: null,
      errorResponse: NextResponse.json(
        { error: "Forbidden: Only administrators can manage access profiles." },
        { status: 403 }
      ),
    };
  }
  return { callerProfile, errorResponse: null };
}

function normalizeEmailAndUsername(rawInput: string): {
  cleanUsername: string;
  normalizedEmail: string;
} {
  const trimmed = rawInput.trim();
  const cleanUsername = trimmed.replace(/@mill\.local$/i, "");
  const normalizedEmail = trimmed.includes("@")
    ? trimmed.toLowerCase()
    : `${cleanUsername.toLowerCase()}@mill.local`;
  return { cleanUsername, normalizedEmail };
}

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.errorResponse) return auth.errorResponse;

    const supabaseAdmin = createAdminClient();
    const [{ data: profiles, error: profErr }, { data: userList, error: listErr }] =
      await Promise.all([
        supabaseAdmin
          .from("profiles")
          .select("*")
          .eq("role", "custom")
          .order("created_at", { ascending: false }),
        supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      ]);

    if (profErr) {
      if (isMigrationMissingError(profErr.message)) {
        return NextResponse.json({
          success: true,
          profiles: [],
          migrationRequired: true,
        });
      }
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }
    if (listErr) {
      return NextResponse.json({ error: listErr.message }, { status: 500 });
    }

    const usersById = new Map((userList?.users || []).map((u) => [u.id, u]));

    const items: AccessProfileItem[] = (profiles || []).map((p) => {
      const authUser = usersById.get(p.id);
      const meta = (authUser?.user_metadata || {}) as Record<string, unknown>;
      const rawEmail = authUser?.email || p.email || "";
      const metaUsername =
        typeof meta.display_username === "string" ? meta.display_username : "";
      const metaPassword =
        typeof meta.display_password === "string" && meta.display_password.length > 0
          ? meta.display_password
          : null;
      const metaDisplayName =
        typeof meta.display_name === "string" ? meta.display_name : "";

      const displayUsername =
        metaUsername ||
        (rawEmail.endsWith("@mill.local")
          ? rawEmail.replace(/@mill\.local$/i, "")
          : rawEmail);

      return {
        userId: p.id,
        email: rawEmail,
        displayName: (p.display_name as string | null) || metaDisplayName || displayUsername,
        displayUsername,
        displayPassword: metaPassword,
        permissions: normalizePermissions(p.permissions),
        createdAt: p.created_at || authUser?.created_at || "",
        lastSignInAt: authUser?.last_sign_in_at || null,
      };
    });

    return NextResponse.json({
      success: true,
      profiles: items,
      migrationRequired: false,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal Server Error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const {
      targetUserId,
      displayName,
      username,
      password,
      permissions: rawPermissions,
    } = body as {
      targetUserId?: string;
      displayName?: string;
      username?: string;
      password?: string;
      permissions?: unknown;
    };

    const trimmedName = (displayName || "").trim();
    const trimmedUsername = (username || "").trim();
    const trimmedPassword = typeof password === "string" ? password.trim() : "";
    const permissions = normalizePermissions(rawPermissions);

    if (!trimmedName) {
      return NextResponse.json({ error: "Profile name is required." }, { status: 400 });
    }
    if (Object.keys(permissions).length === 0) {
      return NextResponse.json(
        { error: "Select at least one feature (View or Edit) for this profile." },
        { status: 400 }
      );
    }
    if (trimmedPassword && trimmedPassword.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters long." },
        { status: 400 }
      );
    }

    const supabaseAdmin = createAdminClient();

    // UPDATE EXISTING CUSTOM PROFILE
    if (targetUserId) {
      const { data: existingProfile, error: existingProfErr } = await supabaseAdmin
        .from("profiles")
        .select("id, role, email")
        .eq("id", targetUserId)
        .maybeSingle();

      if (existingProfErr) {
        return NextResponse.json({ error: existingProfErr.message }, { status: 500 });
      }
      if (!existingProfile || existingProfile.role !== "custom") {
        return NextResponse.json(
          { error: "Custom access profile not found." },
          { status: 404 }
        );
      }

      const { data: authData, error: fetchErr } =
        await supabaseAdmin.auth.admin.getUserById(targetUserId);
      if (fetchErr || !authData?.user) {
        return NextResponse.json(
          { error: `Auth user not found: ${fetchErr?.message || targetUserId}` },
          { status: 404 }
        );
      }

      const existingMeta = (authData.user.user_metadata || {}) as Record<string, unknown>;
      const nextMeta: Record<string, unknown> = {
        ...existingMeta,
        display_name: trimmedName,
        updated_at: new Date().toISOString(),
      };
      if (trimmedPassword) {
        nextMeta.display_password = trimmedPassword;
      }

      const updateAuthPayload: {
        email?: string;
        email_confirm?: boolean;
        password?: string;
        user_metadata: Record<string, unknown>;
      } = {
        user_metadata: nextMeta,
      };

      let nextEmail = authData.user.email || existingProfile.email || "";
      if (trimmedUsername) {
        const { cleanUsername, normalizedEmail } = normalizeEmailAndUsername(trimmedUsername);
        nextMeta.display_username = cleanUsername;
        if (normalizedEmail !== nextEmail.toLowerCase()) {
          updateAuthPayload.email = normalizedEmail;
          updateAuthPayload.email_confirm = true;
          nextEmail = normalizedEmail;
        }
      }
      if (trimmedPassword) {
        updateAuthPayload.password = trimmedPassword;
      }

      const { data: updatedAuth, error: updateAuthErr } =
        await supabaseAdmin.auth.admin.updateUserById(targetUserId, updateAuthPayload);
      if (updateAuthErr || !updatedAuth.user) {
        return NextResponse.json(
          { error: `Failed to update login account: ${updateAuthErr?.message}` },
          { status: 500 }
        );
      }

      const { error: updateProfErr } = await supabaseAdmin
        .from("profiles")
        .update({
          email: updatedAuth.user.email || nextEmail,
          display_name: trimmedName,
          permissions,
        })
        .eq("id", targetUserId);

      if (updateProfErr) {
        if (isMigrationMissingError(updateProfErr.message)) {
          return NextResponse.json(
            {
              error:
                "Database migration required: Please run supabase/migrations/008_custom_access_profiles.sql in Supabase SQL Editor first.",
            },
            { status: 400 }
          );
        }
        return NextResponse.json({ error: updateProfErr.message }, { status: 500 });
      }

      invalidateCache("user_profile_");

      const displayPassword =
        typeof updatedAuth.user.user_metadata?.display_password === "string"
          ? updatedAuth.user.user_metadata.display_password
          : null;
      const displayUsername =
        typeof updatedAuth.user.user_metadata?.display_username === "string"
          ? updatedAuth.user.user_metadata.display_username
          : trimmedUsername;

      return NextResponse.json({
        success: true,
        message: `Access profile "${trimmedName}" updated successfully.`,
        profile: {
          userId: updatedAuth.user.id,
          email: updatedAuth.user.email || nextEmail,
          displayName: trimmedName,
          displayUsername,
          displayPassword,
          permissions,
          createdAt: updatedAuth.user.created_at,
          lastSignInAt: updatedAuth.user.last_sign_in_at || null,
        } satisfies AccessProfileItem,
      });
    }

    // CREATE NEW CUSTOM PROFILE
    if (!trimmedUsername) {
      return NextResponse.json({ error: "Username or email is required." }, { status: 400 });
    }
    if (!trimmedPassword) {
      return NextResponse.json(
        { error: "Password (at least 6 characters) is required for a new profile." },
        { status: 400 }
      );
    }

    const { cleanUsername, normalizedEmail } = normalizeEmailAndUsername(trimmedUsername);

    const { data: userList } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    const duplicate = userList?.users.find(
      (u) => u.email?.toLowerCase() === normalizedEmail.toLowerCase()
    );
    if (duplicate) {
      return NextResponse.json(
        {
          error: `An account with "${cleanUsername}" already exists. Choose a different username or email.`,
        },
        { status: 409 }
      );
    }

    const { data: createData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail,
      password: trimmedPassword,
      email_confirm: true,
      user_metadata: {
        display_name: trimmedName,
        display_username: cleanUsername,
        display_password: trimmedPassword,
        created_at: new Date().toISOString(),
      },
    });

    if (createErr || !createData.user) {
      return NextResponse.json(
        { error: `Failed to create login account: ${createErr?.message}` },
        { status: 500 }
      );
    }

    const { error: profErr } = await supabaseAdmin.from("profiles").upsert({
      id: createData.user.id,
      email: createData.user.email,
      role: "custom",
      display_name: trimmedName,
      permissions,
      member_id: null,
    });

    if (profErr) {
      // Rollback auth user so no orphaned login account remains
      await supabaseAdmin.auth.admin.deleteUser(createData.user.id).catch(() => {});
      if (isMigrationMissingError(profErr.message)) {
        return NextResponse.json(
          {
            error:
              "Database migration required: Please run supabase/migrations/008_custom_access_profiles.sql in Supabase SQL Editor first.",
          },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: `Failed to save access profile: ${profErr.message}` },
        { status: 500 }
      );
    }

    invalidateCache("user_profile_");

    return NextResponse.json({
      success: true,
      message: `Access profile "${trimmedName}" created successfully!`,
      profile: {
        userId: createData.user.id,
        email: createData.user.email || normalizedEmail,
        displayName: trimmedName,
        displayUsername: cleanUsername,
        displayPassword: trimmedPassword,
        permissions,
        createdAt: createData.user.created_at,
        lastSignInAt: null,
      } satisfies AccessProfileItem,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal Server Error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.errorResponse || !auth.callerProfile) return auth.errorResponse!;

    const url = new URL(req.url);
    const userId = (url.searchParams.get("userId") || "").trim();
    if (!userId) {
      return NextResponse.json({ error: "Missing 'userId' parameter." }, { status: 400 });
    }
    if (userId === auth.callerProfile.id) {
      return NextResponse.json(
        { error: "You cannot delete your own administrator account." },
        { status: 400 }
      );
    }

    const supabaseAdmin = createAdminClient();
    const { data: targetProfile, error: profErr } = await supabaseAdmin
      .from("profiles")
      .select("id, role, email, display_name")
      .eq("id", userId)
      .maybeSingle();

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }
    if (!targetProfile || targetProfile.role !== "custom") {
      return NextResponse.json(
        { error: "Only custom access profiles can be deleted here." },
        { status: 400 }
      );
    }

    const { error: deleteErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteErr) {
      return NextResponse.json(
        { error: `Failed to delete login account: ${deleteErr.message}` },
        { status: 500 }
      );
    }

    await supabaseAdmin.from("profiles").delete().eq("id", userId);
    invalidateCache("user_profile_");

    return NextResponse.json({
      success: true,
      message: `Access profile "${targetProfile.display_name || targetProfile.email}" deleted successfully.`,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal Server Error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
