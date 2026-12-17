import { vEntryId } from "@convex-dev/rag";
import { machineTimers } from "@convex-dev/state-machines";
import { postEmailStateValidator } from "./mailchimp/campaignState";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const blogPostSchema = v.object({
  slug: v.string(),
  title: v.string(),
  hash: v.string(),
  ragEntryId: vEntryId,
});

export const postEmailCampaignSchema = v.object({
  postId: v.id("blogPosts"),
  slug: v.string(),
  title: v.string(),
  attempts: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
  /** The uploadPostsToConvex run that created this campaign (for the per-run cap). */
  // eslint-disable-next-line machines/no-optional-on-machine-tables -- app data in every state, absent on campaigns from before the per-run cap
  uploadRunId: v.optional(v.string()),
  /**
   * The post's frontmatter date, in ms since the epoch. With the title, it's how a renamed post is
   * recognised as one already emailed (mailchimp/earlierEmail.ts): the slug changes on a rename,
   * these usually don't.
   */
  // eslint-disable-next-line machines/no-optional-on-machine-tables -- app data in every state, absent on campaigns from before it was recorded (production's were filled in by recordMissingPostDates)
  postDate: v.optional(v.number()),
  // The post email machine's state (mailchimp/machine.ts, mailchimp/campaignState.ts) and its
  // timers. Only the machine writes them.
  state: postEmailStateValidator,
  stateTimers: machineTimers,
});

/** Validators for whole documents (with system fields), for `.returns()`. */
export const blogPostDocSchema = v.object({
  _id: v.id("blogPosts"),
  _creationTime: v.number(),
  ...blogPostSchema.fields,
});

export const postEmailCampaignDocSchema = v.object({
  _id: v.id("postEmailCampaigns"),
  _creationTime: v.number(),
  ...postEmailCampaignSchema.fields,
});

export default defineSchema({
  users: defineTable({
    kind: v.literal("anonymous"),
    // SHA-256 (hex) of the secret token the visitor's browser keeps in
    // localStorage; the token itself is never stored. Rows created before tokens
    // existed have no hash and can no longer be signed in to.
    tokenHash: v.optional(v.string()),
  }).index("by_tokenHash", ["tokenHash"]),
  // One row per Mikebot thread that is waiting on a reply, so a visitor can't
  // queue up several expensive replies at once.
  mikebotPendingReplies: defineTable({
    threadId: v.string(),
    promptMessageId: v.string(),
    startedAt: v.number(),
  }).index("by_threadId", ["threadId"]),
  // Tokens and cost used by Mikebot per UTC day ("YYYY-MM-DD"), for the daily budgets.
  mikebotDailyUsage: defineTable({
    day: v.string(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    totalTokens: v.number(),
    // USD as reported by the Convex AI Gateway; absent on rows written before cost was tracked.
    costUsd: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_day", ["day"]),
  // LEGACY: nothing reads or writes this table any more (it backed the removed
  // Mikebot thread-notification emails). It is kept only because production may
  // still hold rows, and removing a table that has documents from the schema can
  // fail a deploy. To drop it: delete all its documents (dashboard > Data >
  // pendingThreadUpdateNotifications > Clear table), then remove this definition.
  pendingThreadUpdateNotifications: defineTable({
    scheduledFunctionId: v.id("_scheduled_functions"),
    threadId: v.string(),
  }).index("by_threadId", ["threadId"]),
  // The blog's admins, one row per Google account that has signed in to the admin pages
  // (admin/auth.ts). Only addresses on BLOG_ADMIN_EMAILS get one.
  admins: defineTable({
    email: v.string(),
    name: v.optional(v.string()),
    picture: v.optional(v.string()),
  }),
  readers: defineTable({
    provider: v.union(v.literal("google"), v.literal("github")),
    name: v.string(),
  }),
  comments: defineTable({
    slug: v.string(),
    postedAt: v.number(),
    name: v.string(),
    body: v.string(),
    author: v.union(
      v.id("readers"),
      v.id("admins"),
      v.object({ issue: v.number(), githubCommentId: v.string() }),
    ),
    parentId: v.optional(v.id("comments")),
    replyTo: v.optional(v.string()),
  })
    .index("by_slug_and_postedAt", ["slug", "postedAt"])
    .index("by_import", ["author.githubCommentId"]),
  blogPosts: defineTable(blogPostSchema).index("by_slug", ["slug"]),
  postEmailCampaigns: defineTable(postEmailCampaignSchema)
    .index("by_slug", ["slug"])
    .index("by_postId", ["postId"])
    .index("by_uploadRunId", ["uploadRunId"])
    .index("by_title", ["title"])
    .index("by_postDate", ["postDate"])
    .index("by_state_and_updatedAt", ["state.kind", "updatedAt"])
    // An alreadyEmailed campaign's earlier email (mailchimp/earlierEmail.ts)
    .index("by_earlierCampaign", ["state.earlierCampaignId"]),
});
