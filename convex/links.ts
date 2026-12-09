import { ConvexError, v } from 'convex/values'
import { mutation, query } from './_generated/server'
import type { QueryCtx } from './_generated/server'
import type { Id } from './_generated/dataModel'
import { getMembership, getUserId, requireHousehold } from './lib/auth'
import {
  LINK_INVITE_TTL_MS,
  MAX_LINKS,
  findLink,
  linksOf,
  pairKey,
  visibilityOf,
} from './lib/sharing'

/*
 * Linked kitchens: two households that can each read the other's linked
 * recipes, and nothing else. See docs/SHARING_Specification.md §4. This
 * mirrors household invites on purpose, so it behaves the way people have
 * already learned, but it never touches membership.
 */

async function memberNames(
  ctx: QueryCtx,
  householdId: Id<'households'>,
): Promise<string[]> {
  const rows = await ctx.db
    .query('householdMembers')
    .withIndex('by_household', (q) => q.eq('householdId', householdId))
    .collect()
  return rows.map((row) => row.name)
}

/** How many recipes a linked kitchen would see. */
async function sharedRecipeCount(
  ctx: QueryCtx,
  householdId: Id<'households'>,
): Promise<number> {
  const recipes = await ctx.db
    .query('recipes')
    .withIndex('by_household', (q) => q.eq('householdId', householdId))
    .collect()
  return recipes.filter((recipe) => visibilityOf(recipe) === 'linked').length
}

async function kitchenSummary(ctx: QueryCtx, householdId: Id<'households'>) {
  const household = await ctx.db.get(householdId)
  if (!household) {
    return null
  }
  return {
    householdId,
    name: household.name,
    memberNames: await memberNames(ctx, householdId),
    recipeCount: await sharedRecipeCount(ctx, householdId),
  }
}

/** The kitchens yours is linked to, and the live link invite if any. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const membership = await getMembership(ctx)
    if (!membership) {
      return null
    }
    const { householdId } = membership

    const kitchens = []
    for (const link of await linksOf(ctx, householdId)) {
      const summary = await kitchenSummary(ctx, link.householdId)
      if (summary) {
        kitchens.push({ ...summary, linkedAt: link.linkedAt })
      }
    }
    kitchens.sort((a, b) => a.name.localeCompare(b.name))

    const invites = await ctx.db
      .query('householdLinkInvites')
      .withIndex('by_household', (q) => q.eq('householdId', householdId))
      .collect()
    const live = invites.find(
      (invite) => !invite.acceptedBy && invite.expiresAt > Date.now(),
    )

    return {
      kitchens,
      invite: live ? { token: live.token, expiresAt: live.expiresAt } : null,
      max: MAX_LINKS,
    }
  },
})

/**
 * One live link invite per household: making a new one retires the old,
 * so a link sent to the wrong person stops working once you make another.
 */
export const createInvite = mutation({
  args: {},
  handler: async (ctx) => {
    const { userId, householdId } = await requireHousehold(ctx)
    if ((await linksOf(ctx, householdId)).length >= MAX_LINKS) {
      throw new ConvexError(
        `A kitchen can link to ${MAX_LINKS} others at most. Unlink one first.`,
      )
    }

    const existing = await ctx.db
      .query('householdLinkInvites')
      .withIndex('by_household', (q) => q.eq('householdId', householdId))
      .collect()
    for (const invite of existing) {
      if (!invite.acceptedBy) {
        await ctx.db.delete(invite._id)
      }
    }

    const token = crypto.randomUUID().replaceAll('-', '')
    await ctx.db.insert('householdLinkInvites', {
      householdId,
      token,
      createdBy: userId,
      createdAt: Date.now(),
      expiresAt: Date.now() + LINK_INVITE_TTL_MS,
    })
    return token
  },
})

export const revokeInvite = mutation({
  args: {},
  handler: async (ctx) => {
    const { householdId } = await requireHousehold(ctx)
    const invites = await ctx.db
      .query('householdLinkInvites')
      .withIndex('by_household', (q) => q.eq('householdId', householdId))
      .collect()
    for (const invite of invites) {
      if (!invite.acceptedBy) {
        await ctx.db.delete(invite._id)
      }
    }
  },
})

export type LinkInviteStatus =
  | 'valid'
  | 'unknown'
  | 'expired'
  | 'used'
  | 'own-household'
  | 'already-linked'

/** Who is asking to link, before you say yes. */
export const invitePreview = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    // Member names are not for anyone who merely holds the token.
    if (!(await getUserId(ctx))) {
      return null
    }
    const membership = await getMembership(ctx)
    const found = await ctx.db
      .query('householdLinkInvites')
      .withIndex('by_token', (q) => q.eq('token', args.token))
      .unique()

    const status = async (): Promise<LinkInviteStatus> => {
      if (!found) {
        return 'unknown'
      }
      if (membership?.householdId === found.householdId) {
        return 'own-household'
      }
      if (
        membership &&
        (await findLink(ctx, membership.householdId, found.householdId))
      ) {
        return 'already-linked'
      }
      if (found.acceptedBy) {
        return 'used'
      }
      if (found.expiresAt < Date.now()) {
        return 'expired'
      }
      return 'valid'
    }

    const result = await status()
    const kitchen =
      found && (result === 'valid' || result === 'already-linked')
        ? await kitchenSummary(ctx, found.householdId)
        : null
    // A valid token whose kitchen has since gone reads as unknown.
    if (result === 'valid' && !kitchen) {
      return { status: 'unknown' as LinkInviteStatus, kitchen: null }
    }
    return { status: result, kitchen }
  },
})

export const accept = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const { userId, householdId } = await requireHousehold(ctx)
    const found = await ctx.db
      .query('householdLinkInvites')
      .withIndex('by_token', (q) => q.eq('token', args.token))
      .unique()
    if (!found) {
      throw new ConvexError('That link is not valid')
    }
    if (found.householdId === householdId) {
      throw new ConvexError(
        'That link is from your own kitchen. Send it to someone else.',
      )
    }
    // A second tap on Link, or the other side reopening it: already done.
    if (await findLink(ctx, householdId, found.householdId)) {
      return found.householdId
    }
    if (found.acceptedBy) {
      throw new ConvexError('That link has been used')
    }
    if (found.expiresAt < Date.now()) {
      throw new ConvexError('That link has expired')
    }
    if (!(await ctx.db.get(found.householdId))) {
      throw new ConvexError('That kitchen no longer exists')
    }
    for (const side of [householdId, found.householdId]) {
      if ((await linksOf(ctx, side)).length >= MAX_LINKS) {
        throw new ConvexError(
          side === householdId
            ? `Your kitchen already has ${MAX_LINKS} links. Unlink one first.`
            : `That kitchen already has ${MAX_LINKS} links.`,
        )
      }
    }

    await ctx.db.insert('householdLinks', {
      ...pairKey(householdId, found.householdId),
      createdAt: Date.now(),
      createdBy: userId,
    })
    await ctx.db.patch(found._id, {
      acceptedBy: userId,
      acceptedByHouseholdId: householdId,
      acceptedAt: Date.now(),
    })
    return found.householdId
  },
})

/**
 * Either side can unlink, straight away. Copies each kitchen made stay
 * with it. Stars on the other side's recipes stay in the table but stop
 * showing, because the read rule no longer passes.
 */
export const unlink = mutation({
  args: { householdId: v.id('households') },
  handler: async (ctx, args) => {
    const { householdId } = await requireHousehold(ctx)
    const link = await findLink(ctx, householdId, args.householdId)
    if (link) {
      await ctx.db.delete(link._id)
    }
  },
})
