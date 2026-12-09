import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import { action, internalMutation } from './_generated/server'
import type { ActionCtx } from './_generated/server'
import { membershipFor } from './lib/auth'
import { rateLimiter, retryWording } from './lib/rateLimits'
import { importRecipe, type ImportedRecipe } from './lib/recipeImport'

/**
 * Takes one import from the household's allowance, or says when the next
 * one is due. Keyed by household so two people in one kitchen share it, and
 * by user for the rare account with no kitchen yet.
 */
export const takeImport = internalMutation({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const membership = await membershipFor(ctx, args.userId)
    const key = membership?.householdId ?? `user:${args.userId}`
    const status = await rateLimiter.limit(ctx, 'recipeImport', { key })
    if (!status.ok) {
      throw new ConvexError(
        `That is a lot of imports in a short time. Try again ${retryWording(status.retryAfter)}.`,
      )
    }
    return null
  },
})

/** The import both the form and the MCP tool go through. */
export async function importForUser(
  ctx: ActionCtx,
  userId: string,
  url: string,
): Promise<ImportedRecipe> {
  await ctx.runMutation(internal.recipeImport.takeImport, { userId })
  return await importRecipe(url)
}

/**
 * Reads the recipe on a web page into a draft for the new-recipe form.
 * Nothing is saved: the person checks the draft and saves it themselves.
 *
 * Signed-in only, and counted against the household's allowance, so the
 * fetch is not a proxy anyone can turn on another site. The page is fetched
 * from Convex rather than the browser because recipe sites do not allow
 * cross-origin reads.
 */
export const fromUrl = action({
  args: { url: v.string() },
  handler: async (ctx, args): Promise<ImportedRecipe> => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) {
      throw new ConvexError('Not signed in')
    }
    return await importForUser(ctx, identity.subject, args.url)
  },
})
