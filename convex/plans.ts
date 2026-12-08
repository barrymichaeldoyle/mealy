import { v } from 'convex/values'
import { query } from './_generated/server'
import { slotValidator } from './schema'
import { assertHousehold, getHouseholdId } from './lib/auth'
import { householdMutation, householdQuery } from './lib/functions'
import { validateDate, validateServings } from './lib/validation'

/**
 * Planned meals for a date range, each joined to its recipe. The MVP UI only
 * renders the "dinner" slot, but the query returns every slot so surfacing
 * breakfast/lunch later is a UI-only change.
 */
export const { public: listRange, forUser: listRangeForUser } = householdQuery({
  args: { start: v.string(), end: v.string() },
  handler: async (ctx, caller, args) => {
    if (!caller) {
      return []
    }
    const { householdId } = caller

    const meals = await ctx.db
      .query('plannedMeals')
      .withIndex('by_household_and_date', (q) =>
        q
          .eq('householdId', householdId)
          .gte('date', args.start)
          .lte('date', args.end),
      )
      .collect()

    return await Promise.all(
      meals.map(async (meal) => {
        const recipe = await ctx.db.get(meal.recipeId)
        return {
          ...meal,
          recipe:
            recipe && recipe.householdId === householdId
              ? {
                  _id: recipe._id,
                  title: recipe.title,
                  servings: recipe.servings,
                  tags: recipe.tags,
                  prepTimeMinutes: recipe.prepTimeMinutes,
                  cookTimeMinutes: recipe.cookTimeMinutes,
                }
              : null,
        }
      }),
    )
  },
})

/**
 * When this recipe is next due to be cooked. Deleting a recipe that is on
 * the plan takes the meal with it, and in a shared kitchen that is the fact
 * worth knowing before you confirm.
 */
export const forRecipe = query({
  args: { recipeId: v.id('recipes') },
  handler: async (ctx, args) => {
    const householdId = await getHouseholdId(ctx)
    if (!householdId) {
      return []
    }
    const meals = await ctx.db
      .query('plannedMeals')
      .withIndex('by_household', (q) => q.eq('householdId', householdId))
      .collect()
    return meals
      .filter((meal) => meal.recipeId === args.recipeId)
      .map((meal) => meal.date)
      .toSorted()
  },
})

export const { public: addMeal, forUser: addMealForUser } = householdMutation({
  args: {
    date: v.string(),
    slot: v.optional(slotValidator),
    recipeId: v.id('recipes'),
    servings: v.optional(v.number()),
  },
  handler: async (ctx, { householdId }, args) => {
    const recipe = await ctx.db.get(args.recipeId)
    assertHousehold(recipe, householdId)

    return await ctx.db.insert('plannedMeals', {
      householdId,
      date: validateDate(args.date),
      slot: args.slot ?? 'dinner',
      recipeId: args.recipeId,
      servings: validateServings(args.servings ?? recipe!.servings),
    })
  },
})

export const { public: setServings, forUser: setServingsForUser } =
  householdMutation({
    args: { id: v.id('plannedMeals'), servings: v.number() },
    handler: async (ctx, { householdId }, args) => {
      assertHousehold(await ctx.db.get(args.id), householdId)
      await ctx.db.patch(args.id, { servings: validateServings(args.servings) })
    },
  })

/** Swap the recipe in a slot, keeping the day and servings. */
export const { public: setRecipe, forUser: setRecipeForUser } =
  householdMutation({
    args: { id: v.id('plannedMeals'), recipeId: v.id('recipes') },
    handler: async (ctx, { householdId }, args) => {
      assertHousehold(await ctx.db.get(args.id), householdId)
      assertHousehold(await ctx.db.get(args.recipeId), householdId)
      await ctx.db.patch(args.id, { recipeId: args.recipeId })
    },
  })

export const { public: moveMeal, forUser: moveMealForUser } = householdMutation(
  {
    args: { id: v.id('plannedMeals'), date: v.string() },
    handler: async (ctx, { householdId }, args) => {
      assertHousehold(await ctx.db.get(args.id), householdId)
      await ctx.db.patch(args.id, { date: validateDate(args.date) })
    },
  },
)

export const { public: removeMeal, forUser: removeMealForUser } =
  householdMutation({
    args: { id: v.id('plannedMeals') },
    handler: async (ctx, { householdId }, args) => {
      assertHousehold(await ctx.db.get(args.id), householdId)
      await ctx.db.delete(args.id)
    },
  })
