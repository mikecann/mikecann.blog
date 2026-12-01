import { v } from "convex/values";
import { convex } from "../../builder";
import { postEmailCampaignDocSchema } from "../../schema";
import { listSlugsToCheck } from "../earlierEmail";

export const getPostEmailCampaign = convex
  .query()
  .input({
    campaignId: v.id("postEmailCampaigns"),
  })
  .returns(v.union(v.null(), postEmailCampaignDocSchema))
  .handler(async (ctx, { campaignId }) => {
    return await ctx.db.get("postEmailCampaigns", campaignId);
  })
  .internal();

/**
 * The post's title as it is now. The campaign keeps the title from when the post was first
 * uploaded (for rename matching), but a typo fixed by a deploy during the wait should be fixed in
 * the email too.
 */
export const getCurrentPostTitle = convex
  .query()
  .input({ postId: v.id("blogPosts") })
  .returns(v.union(v.null(), v.string()))
  .handler(async (ctx, { postId }) => (await ctx.db.get("blogPosts", postId))?.title ?? null)
  .internal();

/** The slugs the send action asks the live site about, for rename detection (earlierEmail.ts). */
export const listEarlierEmailSlugsToCheck = convex
  .query()
  .input({ campaignId: v.id("postEmailCampaigns") })
  .returns(v.array(v.object({ campaignId: v.id("postEmailCampaigns"), slug: v.string() })))
  .handler(async (ctx, { campaignId }) => {
    const campaign = await ctx.db.get("postEmailCampaigns", campaignId);
    const state = campaign?.state;
    if (!campaign || state?.kind !== "checkingLive") return [];
    if (state.allowEarlierEmail || state.mailchimpCampaignId) return [];
    return await listSlugsToCheck(ctx.db, campaign);
  })
  .internal();
