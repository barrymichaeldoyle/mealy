import { afterEach, describe, expect, test, vi } from 'vitest'
import { convexTest } from 'convex-test'
import { register as registerRateLimiter } from '@convex-dev/rate-limiter/test'
import { api, internal } from '../_generated/api'
import schema from '../schema'
import { hashAccessToken } from '../lib/tokens'
import { NO_HOUSEHOLD } from '../lib/functions'
import { IMPORT_LIMIT } from '../lib/rateLimits'

const modules = import.meta.glob('../**/*.ts')

const BARRY = { subject: 'user_barry', name: 'Barry' }
const SAM = { subject: 'user_sam', name: 'Sam' }

function setup() {
  const t = convexTest(schema, modules)
  registerRateLimiter(t)
  return t
}

type T = ReturnType<typeof setup>

async function tokenFor(t: T, identity: typeof BARRY) {
  const as = t.withIdentity(identity)
  await as.mutation(api.households.ensureCurrent, { name: identity.name })
  return (await as.action(api.accessTokens.create, { name: 'Grok' })).token
}

let nextId = 1

async function rpc(
  t: T,
  token: string | null,
  method: string,
  params?: unknown,
) {
  const response = await t.fetch('/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  })
  return { status: response.status, response, body: await response.json() }
}

/** A tool's result, parsed back out of the text the model would read. */
async function call(
  t: T,
  token: string,
  name: string,
  args: Record<string, unknown> = {},
) {
  const { body } = await rpc(t, token, 'tools/call', { name, arguments: args })
  const result = body.result as {
    content: { text: string }[]
    isError?: boolean
  }
  const text = result.content[0]?.text ?? ''
  return result.isError
    ? { error: text }
    : { value: JSON.parse(text) as unknown }
}

const BOBOTIE = {
  title: 'Bobotie',
  servings: 4,
  tags: ['bake'],
  ingredients: [{ name: 'mince', quantity: 500, unit: 'g' as const }],
  steps: ['Brown the mince.'],
}

describe('MCP endpoint', () => {
  test('refuses a request with no token, pointing at OAuth discovery', async () => {
    const t = setup()
    const { status, response } = await rpc(t, null, 'tools/list')
    expect(status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toMatch(
      /^Bearer resource_metadata=".*\/\.well-known\/oauth-protected-resource\/mcp"$/,
    )
  })

  test('refuses a token it does not know', async () => {
    const t = setup()
    const { status } = await rpc(t, 'mealy_pat_made_up', 'tools/list')
    expect(status).toBe(401)
  })

  test('initialises and lists its tools', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    const init = await rpc(t, token, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    })
    expect(init.body.result.protocolVersion).toBe('2025-06-18')

    const list = await rpc(t, token, 'tools/list')
    const names = (list.body.result.tools as { name: string }[]).map(
      (tool) => tool.name,
    )
    expect(names).toContain('create_recipe')
    expect(names).toContain('generate_shopping_list_from_plan')
    // Nothing that reaches membership or the account.
    expect(names.some((name) => /invite|member|account/.test(name))).toBe(false)
  })

  test('a notification is accepted with no body', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    const response = await t.fetch('/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      }),
    })
    expect(response.status).toBe(202)
  })

  test('plans a week and shops for it, as the token’s owner', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)

    const created = await call(t, token, 'create_recipe', BOBOTIE)
    const recipeId = created.value as string

    await call(t, token, 'plan_meal', { date: '2026-08-18', recipeId })
    const plan = await call(t, token, 'get_meal_plan', {
      start: '2026-08-17',
      end: '2026-08-23',
    })
    expect(plan.value).toMatchObject([
      { date: '2026-08-18', servings: 4, recipe: { title: 'Bobotie' } },
    ])

    const lists = await call(t, token, 'generate_shopping_list_from_plan', {
      start: '2026-08-17',
      end: '2026-08-23',
    })
    const [listId] = lists.value as string[]
    const list = await call(t, token, 'get_shopping_list', { id: listId })
    expect(list.value).toMatchObject({
      items: [{ name: 'mince', quantity: 500, unit: 'g' }],
    })
    // Bookkeeping stays out of what the model reads.
    expect(JSON.stringify(list.value)).not.toContain('householdId')

    // The app sees exactly what the assistant did.
    const seen = await t.withIdentity(BARRY).query(api.recipes.list, {})
    expect(seen.map((recipe) => recipe.title)).toEqual(['Bobotie'])
  })

  test('cannot see or change another household', async () => {
    const t = setup()
    const barry = await tokenFor(t, BARRY)
    const sam = await tokenFor(t, SAM)
    const recipeId = (await call(t, barry, 'create_recipe', BOBOTIE))
      .value as string

    expect((await call(t, sam, 'get_recipe', { id: recipeId })).value).toBe(
      null,
    )
    expect(await call(t, sam, 'delete_recipe', { id: recipeId })).toEqual({
      error: expect.stringContaining('Not found'),
    })
    expect(await call(t, sam, 'list_recipes')).toEqual({ value: [] })
  })

  test('an argument cannot change who the tool acts as', async () => {
    const t = setup()
    const barry = await tokenFor(t, BARRY)
    const sam = await tokenFor(t, SAM)
    await call(t, barry, 'create_recipe', BOBOTIE)

    const sneaky = await call(t, sam, 'list_recipes', {
      actingUserId: BARRY.subject,
    })
    expect(sneaky).toEqual({ value: [] })
  })

  test('bad arguments come back as a tool error the model can read', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    const result = await call(t, token, 'create_recipe', { title: 'No body' })
    expect(result.error).toBeTruthy()

    const unknown = await call(t, token, 'add_shopping_list_item', {
      listId: 'not-an-id',
      name: 'milk',
    })
    expect(unknown.error).toBeTruthy()
  })

  test('update_planned_meal moves and resizes in one call', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    const recipeId = (await call(t, token, 'create_recipe', BOBOTIE))
      .value as string
    const mealId = (
      await call(t, token, 'plan_meal', { date: '2026-08-18', recipeId })
    ).value as string

    await call(t, token, 'update_planned_meal', {
      id: mealId,
      date: '2026-08-20',
      servings: 2,
    })
    const plan = await call(t, token, 'get_meal_plan', {
      start: '2026-08-17',
      end: '2026-08-23',
    })
    expect(plan.value).toMatchObject([{ date: '2026-08-20', servings: 2 }])
  })

  test('get_household lists shops and aisles without invite tokens', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    await t.withIdentity(BARRY).mutation(api.households.createInvite, {})
    const household = await call(t, token, 'get_household')
    expect(household.value).toMatchObject({
      name: 'Barry’s kitchen',
      you: 'Barry',
      members: [{ name: 'Barry', role: 'owner' }],
    })
    expect(JSON.stringify(household.value)).not.toMatch(/token/i)
  })
})

describe('access tokens', () => {
  test('only a hash is stored', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    const rows = await t.run(
      async (ctx) => await ctx.db.query('accessTokens').collect(),
    )
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain(token)
    expect(rows[0]?.hint).toBe(token.slice(-4))
  })

  test('a revoked token stops working', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    const [row] = await t.withIdentity(BARRY).query(api.accessTokens.list, {})
    await t
      .withIdentity(BARRY)
      .mutation(api.accessTokens.revoke, { id: row!._id })
    expect((await rpc(t, token, 'tools/list')).status).toBe(401)
  })

  test('nobody else can revoke yours', async () => {
    const t = setup()
    await tokenFor(t, BARRY)
    const [row] = await t.withIdentity(BARRY).query(api.accessTokens.list, {})
    await expect(
      t.withIdentity(SAM).mutation(api.accessTokens.revoke, { id: row!._id }),
    ).rejects.toThrow('Not found')
  })

  test('the list shows names and hints, never hashes', async () => {
    const t = setup()
    await tokenFor(t, BARRY)
    const rows = await t.withIdentity(BARRY).query(api.accessTokens.list, {})
    expect(rows).toEqual([
      expect.objectContaining({ name: 'Grok', lastUsedAt: null }),
    ])
    expect(rows[0]).not.toHaveProperty('hash')
  })

  test('using a token records when', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    await rpc(t, token, 'ping')
    const [row] = await t.withIdentity(BARRY).query(api.accessTokens.list, {})
    expect(row?.lastUsedAt).toEqual(expect.any(Number))
  })

  test('deleting the account deletes its tokens', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    await t.mutation(internal.households.deleteAccount, {
      userId: BARRY.subject,
    })
    expect((await rpc(t, token, 'tools/list')).status).toBe(401)
    const rows = await t.run(
      async (ctx) => await ctx.db.query('accessTokens').collect(),
    )
    expect(rows).toEqual([])
  })
})

describe('OAuth discovery', () => {
  test('names the resource and the bearer method', async () => {
    const t = setup()
    const response = await t.fetch('/.well-known/oauth-protected-resource/mcp')
    const body = await response.json()
    expect(body).toMatchObject({
      resource: expect.stringMatching(/\/mcp$/),
      bearer_methods_supported: ['header'],
    })
  })
})

/** A token for a user with no membership, as an OAuth sign-in can be. */
async function strangerToken(t: T) {
  await t.run(async (ctx) => {
    await ctx.db.insert('accessTokens', {
      userId: 'user_stranger',
      name: 'Grok',
      hash: await hashAccessToken('mealy_pat_stranger'),
      hint: 'nger',
      createdAt: Date.now(),
    })
  })
  return 'mealy_pat_stranger'
}

describe('someone who has never opened Mealy', () => {
  test('is told to open the app, by reads and writes alike', async () => {
    const t = setup()
    const token = await strangerToken(t)
    for (const [name, args] of [
      ['get_household', {}],
      ['create_recipe', BOBOTIE],
    ] as const) {
      expect(await call(t, token, name, args)).toEqual({
        error: NO_HOUSEHOLD,
      })
    }
  })

  test('does not get a household made for them', async () => {
    const t = setup()
    const token = await strangerToken(t)
    await call(t, token, 'create_recipe', BOBOTIE)
    const households = await t.run(
      async (ctx) => await ctx.db.query('households').collect(),
    )
    expect(households).toEqual([])
  })
})

describe('importing a recipe from a web page', () => {
  const PAGE_URL = 'https://recipes.example/bobotie'
  const PAGE = `<html><head><script type="application/ld+json">${JSON.stringify(
    {
      '@type': 'Recipe',
      name: 'Bobotie',
      recipeYield: '6',
      recipeIngredient: ['1 kg beef mince', '2 onions, chopped'],
      recipeInstructions: [{ '@type': 'HowToStep', text: 'Brown it.' }],
    },
  )}</script></head></html>`

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function servePage(body: string) {
    vi.stubGlobal('fetch', async (url: string) => {
      expect(url).toBe(PAGE_URL)
      return new Response(body, { headers: { 'content-type': 'text/html' } })
    })
  }

  test('saves it to the caller’s household with a link back', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    servePage(PAGE)

    const result = await call(t, token, 'import_recipe_from_url', {
      url: PAGE_URL,
    })
    expect(result.value).toMatchObject({
      title: 'Bobotie',
      servings: 6,
      sourceUrl: PAGE_URL,
      ingredients: [
        { name: 'beef mince', quantity: 1, unit: 'kg' },
        { name: 'onions', quantity: 2, unit: 'item', note: 'chopped' },
      ],
      steps: ['Brown it.'],
    })

    const listed = await t.withIdentity(BARRY).query(api.recipes.list, {})
    expect(listed.map((recipe) => recipe.title)).toEqual(['Bobotie'])
  })

  test('stops a household that imports too much, before fetching', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    await tokenFor(t, SAM)
    for (let i = 0; i < IMPORT_LIMIT.capacity; i += 1) {
      await t.mutation(internal.recipeImport.takeImport, {
        userId: BARRY.subject,
      })
    }
    const fetched = vi.fn<() => Promise<Response>>()
    vi.stubGlobal('fetch', fetched)

    const refused = await call(t, token, 'import_recipe_from_url', {
      url: PAGE_URL,
    })
    expect(refused).toEqual({ error: expect.stringContaining('Try again') })
    expect(fetched).not.toHaveBeenCalled()

    // Another kitchen has its own allowance.
    await expect(
      t.mutation(internal.recipeImport.takeImport, { userId: SAM.subject }),
    ).resolves.toBeNull()
  })

  test('asks for servings when the page does not say', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    servePage(PAGE.replace('"recipeYield":"6",', ''))

    const refused = await call(t, token, 'import_recipe_from_url', {
      url: PAGE_URL,
    })
    expect(refused).toEqual({ error: expect.stringContaining('servings') })

    const saved = await call(t, token, 'import_recipe_from_url', {
      url: PAGE_URL,
      servings: 4,
    })
    expect(saved.value).toMatchObject({ title: 'Bobotie', servings: 4 })
  })

  test('refuses a private address without fetching it', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    const fetched = vi.fn<() => Promise<Response>>()
    vi.stubGlobal('fetch', fetched)

    const result = await call(t, token, 'import_recipe_from_url', {
      url: 'http://169.254.169.254/latest/meta-data',
    })
    expect(result).toEqual({ error: expect.stringContaining('private') })
    expect(fetched).not.toHaveBeenCalled()
  })
})

describe('linked kitchens over MCP', () => {
  async function linkedWithSam() {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    await tokenFor(t, SAM)
    const sam = t.withIdentity(SAM)
    const curry = await sam.mutation(api.recipes.create, {
      title: 'Chickpea curry',
      servings: 4,
      tags: ['quick'],
      ingredients: [{ name: 'chickpeas', quantity: 400, unit: 'g' }],
      steps: ['Simmer.'],
    })
    const secret = await sam.mutation(api.recipes.create, {
      ...BOBOTIE,
      title: 'Gran’s secret stew',
    })
    await sam.mutation(api.recipes.setVisibility, {
      id: secret,
      visibility: 'household',
    })
    const invite = await sam.mutation(api.links.createInvite, {})
    await t.withIdentity(BARRY).mutation(api.links.accept, { token: invite })
    return { t, token, curry, secret }
  }

  test('lists what linked kitchens share, with ingredient names', async () => {
    const { t, token } = await linkedWithSam()
    const result = await call(t, token, 'list_linked_recipes')
    expect(result.value).toEqual([
      expect.objectContaining({
        title: 'Chickpea curry',
        kitchen: expect.stringContaining('Sam'),
        ingredients: ['chickpeas'],
      }),
    ])
  })

  test('is empty with no links', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    expect(await call(t, token, 'list_linked_recipes')).toEqual({ value: [] })
  })

  test('reads one recipe, but never a private one', async () => {
    const { t, token, curry, secret } = await linkedWithSam()
    const read = await call(t, token, 'get_linked_recipe', { id: curry })
    expect(read.value).toMatchObject({
      title: 'Chickpea curry',
      steps: ['Simmer.'],
      yourCopyId: null,
    })
    const refused = await call(t, token, 'get_linked_recipe', { id: secret })
    expect(refused).toEqual({ error: expect.stringContaining('No recipe') })
  })

  test('copies once, then hands back the same copy', async () => {
    const { t, token, curry, secret } = await linkedWithSam()
    const first = await call(t, token, 'copy_linked_recipe', { id: curry })
    expect(first.value).toMatchObject({
      title: 'Chickpea curry',
      copiedFrom: { recipeId: curry },
    })
    const again = await call(t, token, 'copy_linked_recipe', { id: curry })
    expect(again.value).toEqual(first.value)

    const read = await call(t, token, 'get_linked_recipe', { id: curry })
    expect(read.value).toMatchObject({
      yourCopyId: (first.value as { _id: string })._id,
    })
    const mine = await call(t, token, 'list_recipes')
    expect(mine.value).toHaveLength(1)

    const refused = await call(t, token, 'copy_linked_recipe', { id: secret })
    expect(refused).toEqual({ error: expect.stringContaining('not one you') })
  })

  test('sends the household’s own recipes to get_recipe', async () => {
    const t = setup()
    const token = await tokenFor(t, BARRY)
    const own = await t
      .withIdentity(BARRY)
      .mutation(api.recipes.create, BOBOTIE)
    const result = await call(t, token, 'get_linked_recipe', { id: own })
    expect(result).toEqual({ error: expect.stringContaining('get_recipe') })
  })
})
