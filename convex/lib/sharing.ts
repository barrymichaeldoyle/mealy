import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'

/*
 * Sharing between kitchens. See docs/SHARING_Specification.md.
 *
 * Ownership never moves: a recipe belongs to one household for its whole
 * life. Linking only changes who can read it, and every shared read goes
 * through `canRead`. Writes are untouched, so `assertHousehold` still guards
 * every edit and delete.
 */

/** At most this many links per kitchen. Family and a few friends. */
export const MAX_LINKS = 20
export const LINK_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export type Visibility = 'household' | 'linked'

/** Absent means linked: the default, and what older recipes are. */
export function visibilityOf(recipe: Pick<Doc<'recipes'>, 'visibility'>) {
  return recipe.visibility ?? 'linked'
}

/** A pair of households in a fixed order, so a link is stored once. */
export function pairKey(
  a: Id<'households'>,
  b: Id<'households'>,
): { householdA: Id<'households'>; householdB: Id<'households'> } {
  return a < b
    ? { householdA: a, householdB: b }
    : { householdA: b, householdB: a }
}

/** The one read rule. Your own kitchen, or a linked recipe from a link. */
export function canRead(
  recipe: Pick<Doc<'recipes'>, 'householdId' | 'visibility'>,
  viewer: Id<'households'>,
  linked: ReadonlySet<Id<'households'>>,
): boolean {
  if (recipe.householdId === viewer) {
    return true
  }
  return visibilityOf(recipe) === 'linked' && linked.has(recipe.householdId)
}

async function linkRows(ctx: QueryCtx, householdId: Id<'households'>) {
  const [asA, asB] = await Promise.all([
    ctx.db
      .query('householdLinks')
      .withIndex('by_a', (q) => q.eq('householdA', householdId))
      .collect(),
    ctx.db
      .query('householdLinks')
      .withIndex('by_b', (q) => q.eq('householdB', householdId))
      .collect(),
  ])
  return [...asA, ...asB]
}

/** Each kitchen linked to this one, with when the link was made. */
export async function linksOf(
  ctx: QueryCtx,
  householdId: Id<'households'>,
): Promise<{ householdId: Id<'households'>; linkedAt: number }[]> {
  const rows = await linkRows(ctx, householdId)
  return rows.map((row) => ({
    householdId:
      row.householdA === householdId ? row.householdB : row.householdA,
    linkedAt: row.createdAt,
  }))
}

export async function linkedHouseholdIds(
  ctx: QueryCtx,
  householdId: Id<'households'>,
): Promise<Set<Id<'households'>>> {
  return new Set((await linksOf(ctx, householdId)).map((l) => l.householdId))
}

export async function findLink(
  ctx: QueryCtx,
  a: Id<'households'>,
  b: Id<'households'>,
): Promise<Doc<'householdLinks'> | null> {
  const { householdA, householdB } = pairKey(a, b)
  return await ctx.db
    .query('householdLinks')
    .withIndex('by_pair', (q) =>
      q.eq('householdA', householdA).eq('householdB', householdB),
    )
    .unique()
}

/** Add `delta` to a recipe's star or copy count, never below zero. */
export async function bumpCount(
  ctx: MutationCtx,
  recipeId: Id<'recipes'>,
  field: 'starCount' | 'copyCount',
  delta: number,
): Promise<void> {
  const recipe = await ctx.db.get(recipeId)
  if (!recipe) {
    return
  }
  await ctx.db.patch(recipeId, {
    [field]: Math.max(0, (recipe[field] ?? 0) + delta),
  })
}

/** A recipe is going: its stars go with it. Copies of it stay. */
export async function removeRecipeStars(
  ctx: MutationCtx,
  recipeId: Id<'recipes'>,
): Promise<void> {
  const stars = await ctx.db
    .query('recipeStars')
    .withIndex('by_recipe', (q) => q.eq('recipeId', recipeId))
    .collect()
  for (const star of stars) {
    await ctx.db.delete(star._id)
  }
}

/**
 * A household is being deleted: its links, its link invites and its stars
 * go too, and the recipes it starred lose that star. Copies other kitchens
 * made of its recipes are theirs, and are not touched.
 */
export async function discardSharing(
  ctx: MutationCtx,
  householdId: Id<'households'>,
): Promise<void> {
  for (const row of await linkRows(ctx, householdId)) {
    await ctx.db.delete(row._id)
  }

  const invites = await ctx.db
    .query('householdLinkInvites')
    .withIndex('by_household', (q) => q.eq('householdId', householdId))
    .collect()
  for (const row of invites) {
    await ctx.db.delete(row._id)
  }

  const stars = await ctx.db
    .query('recipeStars')
    .withIndex('by_household', (q) => q.eq('householdId', householdId))
    .collect()
  for (const star of stars) {
    await ctx.db.delete(star._id)
    await bumpCount(ctx, star.recipeId, 'starCount', -1)
  }
}
