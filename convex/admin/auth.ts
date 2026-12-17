import { getAuthUserId, setupConvexAuth } from "@convex-dev/auth/server";
import { setupGithub, vGithubProfile } from "@convex-dev/auth/methods/github/server";
import { setupGoogle, vGoogleProfile } from "@convex-dev/auth/methods/google/server";
import type { Id } from "../_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import { internalMutation, type QueryCtx } from "../_generated/server";

// Keep existing admin IDs and sessions. New readers have a separate table and
// never get admin access by matching a GitHub name or email.
const auth = setupConvexAuth<"admins" | "readers">({
  component: components.auth,
  usersTable: "admins",
});
export const { signOut, refreshSession, isAuthenticated } = auth;

// Sign-in returns to the same article or the admin page.
const allowedRedirectOrigins = [
  "https://mikecann.blog",
  "https://www.mikecann.blog",
  "https://mikecann-blog.mikeysee.workers.dev",
  "http://localhost:4321",
];

export const { startSignInWithGoogle, completeSignInWithGoogle } = setupGoogle(auth, {
  component: components.authGoogle,
  allowedRedirectOrigins,
}).attachUserCallbacks({
  createUser: internal.admin.auth.createAccount,
  onSignIn: internal.admin.auth.updateAccount,
});

export const { startSignInWithGithub, completeSignInWithGithub } = setupGithub(auth, {
  component: components.authGithub,
  allowedRedirectOrigins,
}).attachUserCallbacks({
  createUser: internal.admin.auth.createAccount,
  onSignIn: internal.admin.auth.updateAccount,
});

const vGoogle = v.object({
  name: v.literal("google"),
  accountId: v.string(),
  profile: vGoogleProfile,
});

const adminEmails = () =>
  (process.env.BLOG_ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

/** Whether Google vouches for this address and it's one of the blog's admins. */
const isAdminEmail = (email: string | undefined, emailVerified: boolean) =>
  emailVerified && !!email && adminEmails().includes(email.toLowerCase());

const provider = v.union(
  vGoogle,
  v.object({
    name: v.literal("github"),
    accountId: v.string(),
    profile: vGithubProfile,
  }),
);
const accountId = v.union(v.id("admins"), v.id("readers"));

export const createAccount = internalMutation({
  args: { provider },
  returns: accountId,
  handler: async (ctx, { provider }): Promise<Id<"admins"> | Id<"readers">> => {
    if (
      provider.name === "google" &&
      isAdminEmail(provider.profile.email, provider.profile.emailVerified)
    )
      return await ctx.runMutation(internal.admin.auth.createAdmin, { provider });
    return await ctx.db.insert("readers", {
      provider: provider.name,
      name:
        provider.name === "github"
          ? provider.profile.login
          : provider.profile.name?.trim() || "Google user",
    });
  },
});

export const updateAccount = internalMutation({
  args: { provider, userId: accountId },
  returns: v.null(),
  handler: async (ctx, { userId, provider }): Promise<null> => {
    const adminId = ctx.db.normalizeId("admins", userId);
    if (adminId && provider.name === "google")
      return await ctx.runMutation(internal.admin.auth.onAdminSignIn, {
        userId: adminId,
        provider,
      });
    const id = ctx.db.normalizeId("readers", userId);
    const reader = id && (await ctx.db.get("readers", id));
    if (!reader || reader.provider !== provider.name) throw new ConvexError("Account not found.");
    await ctx.db.patch("readers", reader._id, {
      name:
        provider.name === "github"
          ? provider.profile.login
          : provider.profile.name?.trim() || "Google user",
    });
    return null;
  },
});

/** The first sign-in of an admin's Google account makes their row. Nobody else gets one. */
export const createAdmin = internalMutation({
  args: { provider: vGoogle },
  returns: v.id("admins"),
  handler: async (ctx, { provider: { profile } }) => {
    if (!isAdminEmail(profile.email, profile.emailVerified))
      throw new ConvexError("That Google account isn't one of the blog's admins.");
    return await ctx.db.insert("admins", {
      email: profile.email!,
      name: profile.name,
      picture: profile.picture,
    });
  },
});

/**
 * Later sign-ins keep the email, name and photo up to date. Convex Auth finds a returning account
 * by Google's account id, not its email, so the address saved here is the one the list is checked
 * against: a Google account whose address changed is judged by the new one.
 */
export const onAdminSignIn = internalMutation({
  args: { provider: vGoogle, userId: v.id("admins") },
  returns: v.null(),
  handler: async (ctx, { provider: { profile }, userId }) => {
    if (!isAdminEmail(profile.email, profile.emailVerified))
      throw new ConvexError("That Google account isn't one of the blog's admins.");
    await ctx.db.patch("admins", userId, {
      email: profile.email!,
      name: profile.name,
      picture: profile.picture,
    });
    return null;
  },
});

/**
 * The signed-in admin, or null. Checked against BLOG_ADMIN_EMAILS on every call, so taking an
 * address off the list locks it out at once, even with a session still open.
 */
export async function currentAdmin(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) return null;
  const adminId = ctx.db.normalizeId("admins", userId);
  const admin = adminId === null ? null : await ctx.db.get("admins", adminId);
  return admin !== null && isAdminEmail(admin.email, true) ? admin : null;
}
