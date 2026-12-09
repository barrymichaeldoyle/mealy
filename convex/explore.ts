import { v } from 'convex/values'
import type { QueryCtx } from './_generated/server'
import type { Doc, Id } from './_generated/dataModel'
import { householdQuery } from './lib/functions'
import { canRead, findLink, linkedHouseholdIds, linksOf } from './lib/sharing'

/*
 * Reading other kitchens' recipes. Every function here goes through
 * `canRead`, and none of them returns anything the read rule refuses.
 * `recipes.get` stays household-only on purpose, so the cook-mode page can
 * never start rendering someone else's recipe by accident.
 */

async function kitchenName(
  ctx: QueryCtx,
  householdId: Id<'households'>,
): Promise<string> {
  return (await ctx.db.get(householdId))?.name ?? 'A kitchen'
}

/** Your own copy of a recipe, if you have made one. The newest wins. */
async function yourCopy(
  ctx: QueryCtx,
  viewer: Id<'households'>,
  sourceId: Id<'recipes'>,
): Promise<Id<'recipes'> | null> {
  const copies = await ctx.db
    .query('recipes')
    .withIndex('by_household_and_source', (q) =>
      q.eq('householdId', viewer).eq('copiedFrom.recipeId', sourceId),
    )
    .collect()
  return copies.at(-1)?._id ?? null
}

async function isStarred(
  ctx: QueryCtx,
  viewer: Id<'households'>,
  recipeId: Id<'recipes'>,
): Promise<boolean> {
  const star = await ctx.db
    .query('recipeStars')
    .withIndex('by_household_and_recipe', (q) =>
      q.eq('householdId', viewer).eq('recipeId', recipeId),
    )
    .first()
  return star !== null
}

/** One linked kitchen's shared recipes, A to Z. Null if not linked. */
export const { public: kitchen } = householdQuery({
  args: { householdId: v.id('households') },
  handler: async (ctx, caller, args) => {
    if (!caller || args.householdId === caller.householdId) {
      return null
    }
    if (!(await findLink(ctx, caller.householdId, args.householdId))) {
      return null
    }
    const linked = new Set([args.householdId])
    const recipes = await ctx.db
      .query('recipes')
      .withIndex('by_household', (q) => q.eq('householdId', args.householdId))
      .collect()
    return {
      name: await kitchenName(ctx, args.householdId),
      recipes: recipes
        .filter((recipe) => canRead(recipe, caller.householdId, linked))
        .toSorted((a, b) => a.title.localeCompare(b.title)),
    }
  },
})

/**
 * A recipe someone else owns, read through the rule. Says whether you have
 * starred it and where your copy is, so the page can offer the right
 * buttons. Your own recipes answer with `owned` so the page can send you to
 * the real one.
 */
export const { public: recipe, forUser: recipeForUser } = householdQuery({
  args: { id: v.id('recipes') },
  handler: async (ctx, caller, args) => {
    if (!caller) {
      return null
    }
    const found = await ctx.db.get(args.id)
    if (!found) {
      return null
    }
    if (found.householdId === caller.householdId) {
      return { owned: true as const }
    }
    const linked = await linkedHouseholdIds(ctx, caller.householdId)
    if (!canRead(found, caller.householdId, linked)) {
      return null
    }
    return {
      owned: false as const,
      recipe: found,
      kitchenName: await kitchenName(ctx, found.householdId),
      starred: await isStarred(ctx, caller.householdId, found._id),
      copyId: await yourCopy(ctx, caller.householdId, found._id),
    }
  },
})

/** What your kitchen has starred and can still read. */
export const { public: starred } = householdQuery({
  args: {},
  handler: async (ctx, caller) => {
    if (!caller) {
      return []
    }
    const stars = await ctx.db
      .query('recipeStars')
      .withIndex('by_household', (q) => q.eq('householdId', caller.householdId))
      .collect()
    const linked = await linkedHouseholdIds(ctx, caller.householdId)
    const names = new Map<Id<'households'>, string>()
    const result: { recipe: Doc<'recipes'>; kitchenName: string }[] = []
    for (const star of stars.toReversed()) {
      const found = await ctx.db.get(star.recipeId)
      // Unlinked, made private or deleted: quietly left out, never an error.
      if (!found || !canRead(found, caller.householdId, linked)) {
        continue
      }
      const name =
        names.get(found.householdId) ??
        (await kitchenName(ctx, found.householdId))
      names.set(found.householdId, name)
      result.push({ recipe: found, kitchenName: name })
    }
    return result
  },
})

/**
 * Where your copy came from, for the line under its title. Null when it is
 * not a copy, or the source has been deleted: the copy then stands on its
 * own. `readable` says whether the line can link through to the source.
 */
export const { public: attribution } = householdQuery({
  args: { id: v.id('recipes') },
  handler: async (ctx, caller, args) => {
    if (!caller) {
      return null
    }
    const copy = await ctx.db.get(args.id)
    if (!copy || copy.householdId !== caller.householdId || !copy.copiedFrom) {
      return null
    }
    const source = await ctx.db.get(copy.copiedFrom.recipeId)
    if (!source) {
      return null
    }
    const linked = await linkedHouseholdIds(ctx, caller.householdId)
    return {
      householdName: copy.copiedFrom.householdName,
      sourceRecipeId: source._id,
      readable: canRead(source, caller.householdId, linked),
    }
  },
})

/**
 * Every recipe your linked kitchens share with you, A to Z, with the names
 * of its ingredients. For assistants, which answer "what has my sister got
 * that uses chickpeas?" in one call rather than one per recipe. There is no
 * public twin: the app shows one kitchen at a time.
 */
export const { forUser: linkedRecipesForUser } = householdQuery({
  args: {},
  handler: async (ctx, caller) => {
    if (!caller) {
      return []
    }
    const links = await linksOf(ctx, caller.householdId)
    const linked = new Set(links.map((link) => link.householdId))
    const result = []
    for (const link of links) {
      const name = await kitchenName(ctx, link.householdId)
      const recipes = await ctx.db
        .query('recipes')
        .withIndex('by_household', (q) => q.eq('householdId', link.householdId))
        .collect()
      for (const found of recipes) {
        if (canRead(found, caller.householdId, linked)) {
          result.push({
            _id: found._id,
            title: found.title,
            kitchen: name,
            servings: found.servings,
            tags: found.tags,
            ingredients: found.ingredients.map((ingredient) => ingredient.name),
            prepTimeMinutes: found.prepTimeMinutes ?? null,
            cookTimeMinutes: found.cookTimeMinutes ?? null,
          })
        }
      }
    }
    return result.toSorted((a, b) => a.title.localeCompare(b.title))
  },
})
