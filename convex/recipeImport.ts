import { ConvexError, v } from 'convex/values'
import { action } from './_generated/server'
import { importRecipe, type ImportedRecipe } from './lib/recipeImport'

/**
 * Reads the recipe on a web page into a draft for the new-recipe form.
 * Nothing is saved: the person checks the draft and saves it themselves.
 *
 * Signed-in only, so the fetch is not an open proxy for anyone on the
 * internet. The page is fetched from Convex rather than the browser because
 * recipe sites do not allow cross-origin reads.
 */
export const fromUrl = action({
  args: { url: v.string() },
  handler: async (ctx, args): Promise<ImportedRecipe> => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) {
      throw new ConvexError('Not signed in')
    }
    return await importRecipe(args.url)
  },
})
