import { ConvexError, v } from 'convex/values'
import { ingredientValidator, visibilityValidator } from './schema'
import { assertHousehold } from './lib/auth'
import { householdMutation, householdQuery } from './lib/functions'
import { validateRecipe } from './lib/validation'
import { defined } from './lib/optional'
import {
  bumpCount,
  canRead,
  linkedHouseholdIds,
  removeRecipeStars,
} from './lib/sharing'

const recipeFields = {
  title: v.string(),
  description: v.optional(v.string()),
  servings: v.number(),
  prepTimeMinutes: v.optional(v.number()),
  cookTimeMinutes: v.optional(v.number()),
  tags: v.array(v.string()),
  ingredients: v.array(ingredientValidator),
  steps: v.array(v.string()),
  sourceUrl: v.optional(v.string()),
}

export const { public: list, forUser: listForUser } = householdQuery({
  args: {},
  handler: async (ctx, caller) => {
    if (!caller) {
      return []
    }
    const { householdId } = caller
    const recipes = await ctx.db
      .query('recipes')
      .withIndex('by_household', (q) => q.eq('householdId', householdId))
      .collect()
    return recipes.toSorted((a, b) => a.title.localeCompare(b.title))
  },
})

export const { public: get, forUser: getForUser } = householdQuery({
  args: { id: v.id('recipes') },
  handler: async (ctx, caller, args) => {
    if (!caller) {
      return null
    }
    const recipe = await ctx.db.get(args.id)
    if (!recipe || recipe.householdId !== caller.householdId) {
      return null
    }
    return recipe
  },
})

export const { public: create, forUser: createForUser } = householdMutation({
  args: recipeFields,
  handler: async (ctx, { householdId }, args) => {
    return await ctx.db.insert('recipes', {
      householdId,
      ...defined(validateRecipe(args)),
    })
  },
})

export const { public: update, forUser: updateForUser } = householdMutation({
  args: { id: v.id('recipes'), ...recipeFields },
  handler: async (ctx, { householdId }, args) => {
    const { id, ...fields } = args
    assertHousehold(await ctx.db.get(id), householdId)
    await ctx.db.patch(id, defined(validateRecipe(fields)))
    return id
  },
})

export const { public: remove, forUser: removeForUser } = householdMutation({
  args: { id: v.id('recipes') },
  handler: async (ctx, { householdId }, args) => {
    assertHousehold(await ctx.db.get(args.id), householdId)

    // Planned meals point at this recipe, so they go with it. Shopping list
    // items are snapshots and deliberately survive.
    const planned = await ctx.db
      .query('plannedMeals')
      .withIndex('by_household', (q) => q.eq('householdId', householdId))
      .collect()
    for (const meal of planned) {
      if (meal.recipeId === args.id) {
        await ctx.db.delete(meal._id)
      }
    }

    // Stars on it go too. Copies other kitchens made are theirs and stay.
    await removeRecipeStars(ctx, args.id)
    await ctx.db.delete(args.id)
  },
})

/** Who can read one of your recipes: this kitchen only, or linked ones too. */
export const { public: setVisibility, forUser: setVisibilityForUser } =
  householdMutation({
    args: { id: v.id('recipes'), visibility: visibilityValidator },
    handler: async (ctx, { householdId }, args) => {
      assertHousehold(await ctx.db.get(args.id), householdId)
      await ctx.db.patch(args.id, { visibility: args.visibility })
    },
  })

/**
 * Copy a recipe you can read into your own kitchen. A snapshot: later edits
 * on either side do not travel. With `reuse`, an existing copy is returned
 * instead of making another, which is what planning a shared recipe wants.
 */
export const { public: copy, forUser: copyForUser } = householdMutation({
  args: { id: v.id('recipes'), reuse: v.optional(v.boolean()) },
  handler: async (ctx, { householdId }, args) => {
    const source = await ctx.db.get(args.id)
    const linked = await linkedHouseholdIds(ctx, householdId)
    if (!source || !canRead(source, householdId, linked)) {
      throw new ConvexError('That recipe is not one you can copy')
    }
    if (source.householdId === householdId) {
      throw new ConvexError('That recipe is already in your kitchen')
    }

    if (args.reuse) {
      const existing = await ctx.db
        .query('recipes')
        .withIndex('by_household_and_source', (q) =>
          q
            .eq('householdId', householdId)
            .eq('copiedFrom.recipeId', source._id),
        )
        .first()
      if (existing) {
        return existing._id
      }
    }

    const sourceKitchen = await ctx.db.get(source.householdId)
    const id = await ctx.db.insert(
      'recipes',
      defined({
        householdId,
        title: source.title,
        description: source.description,
        servings: source.servings,
        prepTimeMinutes: source.prepTimeMinutes,
        cookTimeMinutes: source.cookTimeMinutes,
        tags: source.tags,
        ingredients: source.ingredients,
        steps: source.steps,
        sourceUrl: source.sourceUrl,
        copiedFrom: {
          recipeId: source._id,
          householdId: source.householdId,
          householdName: sourceKitchen?.name ?? 'Another kitchen',
          copiedAt: Date.now(),
        },
      }),
    )
    await bumpCount(ctx, source._id, 'copyCount', 1)
    return id
  },
})

/** Bookmark a recipe from another kitchen for the whole of yours. */
export const { public: star, forUser: starForUser } = householdMutation({
  args: { id: v.id('recipes') },
  handler: async (ctx, { userId, householdId }, args) => {
    const recipe = await ctx.db.get(args.id)
    const linked = await linkedHouseholdIds(ctx, householdId)
    if (!recipe || !canRead(recipe, householdId, linked)) {
      throw new ConvexError('That recipe is not one you can star')
    }
    const existing = await ctx.db
      .query('recipeStars')
      .withIndex('by_household_and_recipe', (q) =>
        q.eq('householdId', householdId).eq('recipeId', args.id),
      )
      .first()
    if (existing) {
      return
    }
    await ctx.db.insert('recipeStars', {
      recipeId: args.id,
      householdId,
      userId,
      createdAt: Date.now(),
    })
    await bumpCount(ctx, args.id, 'starCount', 1)
  },
})

export const { public: unstar, forUser: unstarForUser } = householdMutation({
  args: { id: v.id('recipes') },
  handler: async (ctx, { householdId }, args) => {
    const stars = await ctx.db
      .query('recipeStars')
      .withIndex('by_household_and_recipe', (q) =>
        q.eq('householdId', householdId).eq('recipeId', args.id),
      )
      .collect()
    for (const row of stars) {
      await ctx.db.delete(row._id)
      await bumpCount(ctx, args.id, 'starCount', -1)
    }
  },
})
