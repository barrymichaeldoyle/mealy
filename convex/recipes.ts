import { v } from 'convex/values'
import { ingredientValidator } from './schema'
import { assertHousehold } from './lib/auth'
import { householdMutation, householdQuery } from './lib/functions'
import { validateRecipe } from './lib/validation'
import { defined } from './lib/optional'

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

    await ctx.db.delete(args.id)
  },
})
