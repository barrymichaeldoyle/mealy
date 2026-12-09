import { describe, expect, test } from 'vitest'
import { convexTest } from 'convex-test'
import { api, internal } from '../_generated/api'
import schema from '../schema'
import type { Id } from '../_generated/dataModel'

/*
 * Linking and copying move data between kitchens, which puts them with the
 * join flow: a regression is not recoverable from the UI. These are the
 * cases docs/SHARING_Specification.md §17 says must exist.
 */

const modules = import.meta.glob('../**/*.ts')

const BARRY = { subject: 'user_barry', name: 'Barry' }
const SIPHO = { subject: 'user_sipho', name: 'Sipho' }
const STRANGER = { subject: 'user_stranger', name: 'Stranger' }

type Identity = typeof BARRY
type T = ReturnType<typeof setup>

function setup() {
  return convexTest(schema, modules)
}

async function kitchen(t: T, who: Identity) {
  const as = t.withIdentity(who)
  return (await as.mutation(api.households.ensureCurrent, {
    name: who.name,
  })) as Id<'households'>
}

async function recipe(t: T, who: Identity, title: string) {
  return await t.withIdentity(who).mutation(api.recipes.create, {
    title,
    servings: 4,
    tags: ['dinner'],
    ingredients: [{ name: 'mince', quantity: 500, unit: 'g' as const }],
    steps: ['Cook it.'],
  })
}

/** Barry's and Sipho's kitchens, linked, with a recipe each. */
async function linked() {
  const t = setup()
  const barryKitchen = await kitchen(t, BARRY)
  const siphoKitchen = await kitchen(t, SIPHO)
  const bobotie = await recipe(t, BARRY, 'Bobotie')
  const curry = await recipe(t, SIPHO, 'Curry')
  const token = await t.withIdentity(BARRY).mutation(api.links.createInvite, {})
  await t.withIdentity(SIPHO).mutation(api.links.accept, { token })
  return { t, barryKitchen, siphoKitchen, bobotie, curry }
}

async function readAs(t: T, who: Identity, id: Id<'recipes'>) {
  const result = await t.withIdentity(who).query(api.explore.recipe, { id })
  return result && !result.owned ? result.recipe.title : null
}

describe('linking kitchens', () => {
  test('lets each side read the other’s recipes', async () => {
    const { t, bobotie, curry, barryKitchen, siphoKitchen } = await linked()
    expect(await readAs(t, SIPHO, bobotie)).toBe('Bobotie')
    expect(await readAs(t, BARRY, curry)).toBe('Curry')

    const barrySees = await t.withIdentity(BARRY).query(api.links.list, {})
    expect(barrySees?.kitchens.map((k) => k.householdId)).toEqual([
      siphoKitchen,
    ])
    const siphoSees = await t
      .withIdentity(SIPHO)
      .query(api.explore.kitchen, { householdId: barryKitchen })
    expect(siphoSees?.recipes.map((r) => r.title)).toEqual(['Bobotie'])
  })

  test('accepting the same invite twice writes one link', async () => {
    const t = setup()
    await kitchen(t, BARRY)
    await kitchen(t, SIPHO)
    const token = await t
      .withIdentity(BARRY)
      .mutation(api.links.createInvite, {})
    await t.withIdentity(SIPHO).mutation(api.links.accept, { token })
    await t.withIdentity(SIPHO).mutation(api.links.accept, { token })
    const rows = await t.run(
      async (ctx) => await ctx.db.query('householdLinks').collect(),
    )
    expect(rows).toHaveLength(1)
  })

  test('refuses your own kitchen’s invite, and a used one', async () => {
    const t = setup()
    await kitchen(t, BARRY)
    await kitchen(t, SIPHO)
    await kitchen(t, STRANGER)
    const token = await t
      .withIdentity(BARRY)
      .mutation(api.links.createInvite, {})
    await expect(
      t.withIdentity(BARRY).mutation(api.links.accept, { token }),
    ).rejects.toThrow(/your own kitchen/)

    await t.withIdentity(SIPHO).mutation(api.links.accept, { token })
    await expect(
      t.withIdentity(STRANGER).mutation(api.links.accept, { token }),
    ).rejects.toThrow(/has been used/)
  })

  test('a new invite retires the old one', async () => {
    const t = setup()
    await kitchen(t, BARRY)
    await kitchen(t, SIPHO)
    const first = await t
      .withIdentity(BARRY)
      .mutation(api.links.createInvite, {})
    await t.withIdentity(BARRY).mutation(api.links.createInvite, {})
    await expect(
      t.withIdentity(SIPHO).mutation(api.links.accept, { token: first }),
    ).rejects.toThrow(/not valid/)
  })

  test('the preview names the kitchen, and only to someone signed in', async () => {
    const t = setup()
    await kitchen(t, BARRY)
    await kitchen(t, SIPHO)
    await recipe(t, BARRY, 'Bobotie')
    const token = await t
      .withIdentity(BARRY)
      .mutation(api.links.createInvite, {})

    expect(await t.query(api.links.invitePreview, { token })).toBeNull()
    const preview = await t
      .withIdentity(SIPHO)
      .query(api.links.invitePreview, { token })
    expect(preview).toMatchObject({
      status: 'valid',
      kitchen: {
        name: 'Barry’s kitchen',
        memberNames: ['Barry'],
        recipeCount: 1,
      },
    })
    expect(
      (await t.withIdentity(BARRY).query(api.links.invitePreview, { token }))
        ?.status,
    ).toBe('own-household')
  })

  test('unlinking makes the other side unreadable straight away', async () => {
    const { t, bobotie, barryKitchen } = await linked()
    await t
      .withIdentity(SIPHO)
      .mutation(api.links.unlink, { householdId: barryKitchen })
    expect(await readAs(t, SIPHO, bobotie)).toBeNull()
    expect(
      await t
        .withIdentity(SIPHO)
        .query(api.explore.kitchen, { householdId: barryKitchen }),
    ).toBeNull()
  })
})

describe('visibility', () => {
  test('a household recipe is not readable by a linked kitchen', async () => {
    const { t, bobotie } = await linked()
    await t.withIdentity(BARRY).mutation(api.recipes.setVisibility, {
      id: bobotie,
      visibility: 'household',
    })
    expect(await readAs(t, SIPHO, bobotie)).toBeNull()
  })

  test('a linked recipe is not readable by an unlinked kitchen', async () => {
    const { t, bobotie } = await linked()
    await kitchen(t, STRANGER)
    expect(await readAs(t, STRANGER, bobotie)).toBeNull()
  })

  test('the household-only page still refuses other kitchens', async () => {
    const { t, bobotie } = await linked()
    expect(
      await t.withIdentity(SIPHO).query(api.recipes.get, { id: bobotie }),
    ).toBeNull()
  })
})

describe('copying', () => {
  test('writes into the copier’s kitchen with attribution', async () => {
    const { t, bobotie, siphoKitchen, barryKitchen } = await linked()
    const copyId = await t
      .withIdentity(SIPHO)
      .mutation(api.recipes.copy, { id: bobotie })

    const copy = await t.run(async (ctx) => await ctx.db.get(copyId))
    expect(copy).toMatchObject({
      householdId: siphoKitchen,
      title: 'Bobotie',
      copiedFrom: {
        recipeId: bobotie,
        householdId: barryKitchen,
        householdName: 'Barry’s kitchen',
      },
    })
    const source = await t.run(async (ctx) => await ctx.db.get(bobotie))
    expect(source?.copyCount).toBe(1)
    expect(source?.householdId).toBe(barryKitchen)

    const shown = await t
      .withIdentity(SIPHO)
      .query(api.explore.recipe, { id: bobotie })
    expect(shown).toMatchObject({ owned: false, copyId })
  })

  test('reuse returns the copy already made', async () => {
    const { t, bobotie } = await linked()
    const first = await t
      .withIdentity(SIPHO)
      .mutation(api.recipes.copy, { id: bobotie })
    const again = await t
      .withIdentity(SIPHO)
      .mutation(api.recipes.copy, { id: bobotie, reuse: true })
    expect(again).toBe(first)
  })

  test('refuses a recipe the copier cannot read', async () => {
    const { t, bobotie } = await linked()
    await kitchen(t, STRANGER)
    await expect(
      t.withIdentity(STRANGER).mutation(api.recipes.copy, { id: bobotie }),
    ).rejects.toThrow(/not one you can copy/)
  })

  test('a reader cannot edit or delete what it does not own', async () => {
    const { t, bobotie } = await linked()
    const as = t.withIdentity(SIPHO)
    await expect(
      as.mutation(api.recipes.update, {
        id: bobotie,
        title: 'Mine now',
        servings: 4,
        tags: [],
        ingredients: [],
        steps: [],
      }),
    ).rejects.toThrow(/Not found/)
    await expect(
      as.mutation(api.recipes.remove, { id: bobotie }),
    ).rejects.toThrow(/Not found/)
    await expect(
      as.mutation(api.recipes.setVisibility, {
        id: bobotie,
        visibility: 'household',
      }),
    ).rejects.toThrow(/Not found/)
    await expect(
      as.mutation(api.plans.addMeal, { date: '2026-12-10', recipeId: bobotie }),
    ).rejects.toThrow(/Not found/)
  })

  test('attribution survives unlinking as plain text', async () => {
    const { t, bobotie, barryKitchen } = await linked()
    const copyId = await t
      .withIdentity(SIPHO)
      .mutation(api.recipes.copy, { id: bobotie })
    expect(
      await t
        .withIdentity(SIPHO)
        .query(api.explore.attribution, { id: copyId }),
    ).toMatchObject({ householdName: 'Barry’s kitchen', readable: true })

    await t
      .withIdentity(SIPHO)
      .mutation(api.links.unlink, { householdId: barryKitchen })
    expect(
      await t
        .withIdentity(SIPHO)
        .query(api.explore.attribution, { id: copyId }),
    ).toMatchObject({ householdName: 'Barry’s kitchen', readable: false })

    // The source going takes the line away, and the copy stands alone.
    await t.withIdentity(BARRY).mutation(api.recipes.remove, { id: bobotie })
    expect(
      await t
        .withIdentity(SIPHO)
        .query(api.explore.attribution, { id: copyId }),
    ).toBeNull()
    expect(
      await t.withIdentity(SIPHO).query(api.recipes.get, { id: copyId }),
    ).toMatchObject({ title: 'Bobotie' })
  })
})

describe('stars', () => {
  test('count once per kitchen and leave the list when unlinked', async () => {
    const { t, bobotie, barryKitchen } = await linked()
    const as = t.withIdentity(SIPHO)
    await as.mutation(api.recipes.star, { id: bobotie })
    await as.mutation(api.recipes.star, { id: bobotie })
    let source = await t.run(async (ctx) => await ctx.db.get(bobotie))
    expect(source?.starCount).toBe(1)
    expect(
      (await as.query(api.explore.starred, {})).map((s) => s.recipe.title),
    ).toEqual(['Bobotie'])

    await as.mutation(api.links.unlink, { householdId: barryKitchen })
    expect(await as.query(api.explore.starred, {})).toEqual([])

    await as.mutation(api.recipes.unstar, { id: bobotie })
    source = await t.run(async (ctx) => await ctx.db.get(bobotie))
    expect(source?.starCount).toBe(0)
  })

  test('cannot star a recipe it cannot read', async () => {
    const { t, bobotie } = await linked()
    await kitchen(t, STRANGER)
    await expect(
      t.withIdentity(STRANGER).mutation(api.recipes.star, { id: bobotie }),
    ).rejects.toThrow(/not one you can star/)
  })
})

describe('deleting an account', () => {
  test('takes its links, invites and stars, and leaves copies others made', async () => {
    const { t, bobotie, curry } = await linked()
    await t.withIdentity(SIPHO).mutation(api.recipes.star, { id: bobotie })
    await t.withIdentity(BARRY).mutation(api.recipes.star, { id: curry })
    const copyId = await t
      .withIdentity(SIPHO)
      .mutation(api.recipes.copy, { id: bobotie })
    await t.withIdentity(BARRY).mutation(api.links.createInvite, {})

    await t.mutation(internal.households.deleteAccount, {
      userId: BARRY.subject,
    })

    const left = await t.run(async (ctx) => ({
      links: (await ctx.db.query('householdLinks').collect()).length,
      invites: (await ctx.db.query('householdLinkInvites').collect()).length,
      stars: (await ctx.db.query('recipeStars').collect()).length,
      curry: await ctx.db.get(curry),
      copy: await ctx.db.get(copyId),
    }))
    expect(left.links).toBe(0)
    expect(left.invites).toBe(0)
    // Barry's star on the curry went, and so did Sipho's on the bobotie.
    expect(left.stars).toBe(0)
    expect(left.curry?.starCount).toBe(0)
    expect(left.copy?.title).toBe('Bobotie')
  })
})
