import { getAuthUserId } from "@convex-dev/auth/server";
import { MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { currentAdmin } from "./admin/auth";

const limits = new RateLimiter(components.rateLimiter, {
  comment: { kind: "token bucket", rate: 3, period: MINUTE, capacity: 5 },
});

async function findCommenter(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const readerId = ctx.db.normalizeId("readers", userId);
  if (readerId) {
    const reader = await ctx.db.get("readers", readerId);
    return reader && { id: readerId, name: reader.name, isAdmin: false };
  }
  const admin = await currentAdmin(ctx);
  return admin && { id: admin._id, name: "Mike Cann", isAdmin: true };
}

export const findViewer = query({
  args: {},
  returns: v.union(v.null(), v.object({ name: v.string(), isAdmin: v.boolean() })),
  handler: async (ctx) => {
    const viewer = await findCommenter(ctx);
    return viewer && { name: viewer.name, isAdmin: viewer.isAdmin };
  },
});

export const listComments = query({
  args: { slug: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { slug, paginationOpts }) => {
    const result = await ctx.db
      .query("comments")
      .withIndex("by_slug_and_postedAt", (q) => q.eq("slug", slug))
      .order("desc")
      .paginate({ ...paginationOpts, numItems: Math.min(50, paginationOpts.numItems) });
    return {
      ...result,
      page: result.page.map(({ _id, name, body, parentId, replyTo, postedAt, author }) => ({
        _id,
        name,
        body,
        parentId,
        replyTo,
        postedAt,
        isAuthor: typeof author === "string" && ctx.db.normalizeId("admins", author) !== null,
        source:
          typeof author === "object"
            ? "https://github.com/mikecann/mikecann.blog/issues/" +
              author.issue +
              "#issuecomment-" +
              author.githubCommentId
            : null,
      })),
    };
  },
});

export const createComment = mutation({
  args: { slug: v.string(), body: v.string(), replyToId: v.optional(v.id("comments")) },
  returns: v.id("comments"),
  handler: async (ctx, { slug, body, replyToId }) => {
    const viewer = await findCommenter(ctx);
    if (!viewer) throw new ConvexError("Sign in to comment.");
    const text = body.trim();
    if (!text || text.length > 3000) throw new ConvexError("Write between 1 and 3,000 characters.");
    const post = await ctx.db
      .query("blogPosts")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!post) throw new ConvexError("This post is unavailable.");
    const reply = replyToId ? await ctx.db.get("comments", replyToId) : null;
    if (replyToId && reply?.slug !== slug) throw new ConvexError("That comment is unavailable.");
    const result = await limits.limit(ctx, "comment", { key: viewer.id });
    if (!result.ok) throw new ConvexError("Please wait a minute before commenting again.");
    return await ctx.db.insert("comments", {
      slug,
      postedAt: Date.now(),
      body: text,
      author: viewer.id,
      name: viewer.name,
      parentId: reply?.parentId ?? reply?._id,
      replyTo: reply?.name,
    });
  },
});

// Removing one comment leaves other people's replies intact.
export const deleteComment = mutation({
  args: { id: v.id("comments") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    if (!(await currentAdmin(ctx)))
      throw new ConvexError("Only the blog admin can remove comments.");
    await ctx.db.delete("comments", id);
    return null;
  },
});

export const importComments = internalMutation({
  args: {
    rows: v.array(
      v.object({
        slug: v.string(),
        postedAt: v.number(),
        body: v.string(),
        name: v.string(),
        issue: v.number(),
        githubCommentId: v.string(),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, { rows }) => {
    if (rows.length > 30) throw new Error("Use batches of at most 30 comments.");
    let added = 0;
    for (const { issue, githubCommentId, ...row } of rows) {
      const existing = await ctx.db
        .query("comments")
        .withIndex("by_import", (q) => q.eq("author.githubCommentId", githubCommentId))
        .unique();
      if (existing) continue;
      const post = await ctx.db
        .query("blogPosts")
        .withIndex("by_slug", (q) => q.eq("slug", row.slug))
        .unique();
      if (!post) throw new Error("Post missing: " + row.slug);
      await ctx.db.insert("comments", { ...row, author: { issue, githubCommentId } });
      added++;
    }
    return added;
  },
});
