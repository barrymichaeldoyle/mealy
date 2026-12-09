import { ConvexError } from 'convex/values'
import type { FunctionArgs, FunctionReference } from 'convex/server'
import { httpAction, type ActionCtx } from './_generated/server'
import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { slotValidator, unitValidator } from './schema'
import {
  handleMessage,
  isRecord,
  isSupportedVersionHeader,
  type JsonSchema,
  type McpServer,
  protectedResourceMetadataUrl,
  RPC_ERRORS,
  rpcError,
  stripInternal,
  type ToolDefinition,
  toolError,
  toolJson,
} from './lib/mcp'
import { bearerToken, hashAccessToken, isAccessToken } from './lib/tokens'
import { verifyClerkOAuthToken } from './lib/oauth'
import { NO_HOUSEHOLD } from './lib/functions'
import { importForUser } from './recipeImport'

/*
 * Every tool runs as one person, through the same internal twin of the
 * function the app's own button calls (see `convex/lib/functions.ts`). So a
 * tool can do exactly what that person could do in the app and nothing
 * more. Membership, invites and account deletion are deliberately left out.
 */

type Input = Record<string, unknown>
type Run = (ctx: ActionCtx, userId: string, input: Input) => Promise<unknown>
type Tool = ToolDefinition & { run: Run }

/*
 * The model's arguments go to Convex as they are, with the acting user
 * written last so nothing in them can replace it. Convex validates the rest
 * against the function's own validators and rejects unknown fields, so the
 * JSON schemas below describe the arguments without having to enforce them.
 */
function viaQuery<Q extends FunctionReference<'query', 'internal'>>(
  fn: Q,
): Run {
  return async (ctx, userId, input) =>
    await ctx.runQuery(fn, {
      ...input,
      actingUserId: userId,
    } as FunctionArgs<Q>)
}

function viaMutation<M extends FunctionReference<'mutation', 'internal'>>(
  fn: M,
): Run {
  return async (ctx, userId, input) =>
    await ctx.runMutation(fn, {
      ...input,
      actingUserId: userId,
    } as FunctionArgs<M>)
}

const UNITS = unitValidator.members.map((member) => member.value)
const SLOTS = slotValidator.members.map((member) => member.value)

const text = (description: string): JsonSchema => ({
  type: 'string',
  description,
})
const number = (description: string): JsonSchema => ({
  type: 'number',
  description,
})
const date = (description: string): JsonSchema => ({
  type: 'string',
  description: `${description} As YYYY-MM-DD.`,
})
const unit: JsonSchema = {
  type: 'string',
  enum: UNITS,
  description:
    'Unit for the quantity. "item" counts whole things, "none" is for "to taste" or no amount.',
}

function object(
  properties: Record<string, JsonSchema>,
  required: string[] = [],
): JsonSchema & { type: 'object' } {
  return { type: 'object', properties, required, additionalProperties: false }
}

const ingredient = object(
  {
    name: text('What it is, e.g. "onion" or "chopped tomatoes".'),
    quantity: number('How much, in the unit given. Leave out for "to taste".'),
    unit,
    note: text('Anything else, e.g. "finely diced".'),
  },
  ['name', 'unit'],
)

const recipeFields = {
  title: text('Recipe name.'),
  description: text('A line or two about the dish.'),
  servings: number('How many people the quantities feed.'),
  prepTimeMinutes: number('Preparation time in minutes.'),
  cookTimeMinutes: number('Cooking time in minutes.'),
  tags: {
    type: 'array',
    items: text('A tag.'),
    description: 'Tags, e.g. "quick".',
  },
  ingredients: {
    type: 'array',
    items: ingredient,
    description: 'Ingredients, in the order the recipe uses them.',
  },
  steps: {
    type: 'array',
    items: text('One step.'),
    description: 'Method, one step per entry.',
  },
  sourceUrl: text(
    'The web page the recipe came from, if any. Shown as a link on the recipe.',
  ),
} satisfies Record<string, JsonSchema>
const recipeRequired = ['title', 'servings', 'tags', 'ingredients', 'steps']

const READ = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
} as const
const DESTRUCTIVE = {
  readOnlyHint: false,
  destructiveHint: true,
  openWorldHint: false,
} as const

const TOOLS: Tool[] = [
  {
    name: 'get_household',
    title: 'Get household',
    description:
      'The household this account belongs to: its name, members, the units its recipes use, and its shops and aisles with their ids. Call this first.',
    inputSchema: object({}),
    annotations: READ,
    run: async (ctx, userId, input) => {
      const summary = await viaQuery(internal.households.summaryForUser)(
        ctx,
        userId,
        input,
      )
      if (!summary) {
        throw new ConvexError(NO_HOUSEHOLD)
      }
      return summary
    },
  },

  // Recipes
  {
    name: 'list_recipes',
    title: 'List recipes',
    description:
      'Every recipe in the household, A to Z, without ingredients or steps. Use get_recipe for the full recipe.',
    inputSchema: object({}),
    annotations: READ,
    run: async (ctx, userId, input) => {
      const recipes = (await viaQuery(internal.recipes.listForUser)(
        ctx,
        userId,
        input,
      )) as {
        _id: string
        title: string
        servings: number
        tags: string[]
        prepTimeMinutes?: number
        cookTimeMinutes?: number
      }[]
      return recipes.map((recipe) => ({
        _id: recipe._id,
        title: recipe.title,
        servings: recipe.servings,
        tags: recipe.tags,
        prepTimeMinutes: recipe.prepTimeMinutes ?? null,
        cookTimeMinutes: recipe.cookTimeMinutes ?? null,
      }))
    },
  },
  {
    name: 'get_recipe',
    title: 'Get recipe',
    description: 'One recipe with its ingredients and steps.',
    inputSchema: object({ id: text('Recipe id.') }, ['id']),
    annotations: READ,
    run: viaQuery(internal.recipes.getForUser),
  },
  {
    name: 'create_recipe',
    title: 'Create recipe',
    description:
      'Add a recipe to the household. Returns the new recipe id. Prefer units from get_household.',
    inputSchema: object(recipeFields, recipeRequired),
    annotations: WRITE,
    run: viaMutation(internal.recipes.createForUser),
  },
  {
    name: 'update_recipe',
    title: 'Update recipe',
    description:
      'Replace a recipe. Send every field, not only the changed ones: fetch it with get_recipe first and edit that.',
    inputSchema: object({ id: text('Recipe id.'), ...recipeFields }, [
      'id',
      ...recipeRequired,
    ]),
    annotations: { ...WRITE, idempotentHint: true },
    run: viaMutation(internal.recipes.updateForUser),
  },
  {
    name: 'import_recipe_from_url',
    title: 'Import recipe from a web page',
    description:
      'Read the recipe on a web page and save it to the household, with a link back to the page. Works with sites that publish schema.org Recipe data, which most large recipe sites do. Returns the saved recipe: show the person what was imported, since amounts are read from text and can be wrong, and fix it with update_recipe.',
    inputSchema: object(
      {
        url: text('The recipe page, http or https.'),
        servings: number(
          'How many it serves. Only needed when the page does not say.',
        ),
      },
      ['url'],
    ),
    annotations: { ...WRITE, openWorldHint: true },
    run: async (ctx, userId, input) => {
      const imported = await importForUser(
        ctx,
        userId,
        String(input['url'] ?? ''),
      )
      const given = input['servings']
      const servings =
        imported.servings ?? (typeof given === 'number' ? given : undefined)
      if (servings === undefined) {
        throw new ConvexError(
          'The page does not say how many it serves. Ask the person and call again with servings.',
        )
      }
      const id = await ctx.runMutation(internal.recipes.createForUser, {
        ...imported,
        servings,
        actingUserId: userId,
      })
      return await ctx.runQuery(internal.recipes.getForUser, {
        id,
        actingUserId: userId,
      })
    },
  },
  // Linked kitchens
  {
    name: 'list_linked_recipes',
    title: 'List recipes from linked kitchens',
    description:
      'Every recipe that kitchens linked to this household share with it, A to Z, with which kitchen it is from and the names of its ingredients. Empty if the household has no linked kitchens: linking is done in the app, on the Household screen. These recipes are read-only. Use copy_linked_recipe to cook or plan one.',
    inputSchema: object({}),
    annotations: READ,
    run: viaQuery(internal.explore.linkedRecipesForUser),
  },
  {
    name: 'get_linked_recipe',
    title: 'Get recipe from a linked kitchen',
    description:
      'One recipe from a linked kitchen, with its ingredients and steps. Says whether the household already has a copy, and its id.',
    inputSchema: object({ id: text('Recipe id, from list_linked_recipes.') }, [
      'id',
    ]),
    annotations: READ,
    run: async (ctx, userId, input) => {
      const found = await ctx.runQuery(internal.explore.recipeForUser, {
        id: input['id'] as Id<'recipes'>,
        actingUserId: userId,
      })
      if (!found) {
        throw new ConvexError(
          'No recipe with that id is shared with this household.',
        )
      }
      if (found.owned) {
        throw new ConvexError(
          'That recipe is this household’s own. Use get_recipe.',
        )
      }
      const { recipe, kitchenName, copyId } = found
      return {
        _id: recipe._id,
        kitchen: kitchenName,
        title: recipe.title,
        description: recipe.description ?? null,
        servings: recipe.servings,
        prepTimeMinutes: recipe.prepTimeMinutes ?? null,
        cookTimeMinutes: recipe.cookTimeMinutes ?? null,
        tags: recipe.tags,
        ingredients: recipe.ingredients,
        steps: recipe.steps,
        sourceUrl: recipe.sourceUrl ?? null,
        yourCopyId: copyId,
      }
    },
  },
  {
    name: 'copy_linked_recipe',
    title: 'Copy recipe from a linked kitchen',
    description:
      'Copy a linked kitchen’s recipe into this household, so it can be planned, shopped for and edited. The copy notes where it came from and stays if the kitchens unlink. If the household already has a copy, returns that one instead of making another. Returns the household’s recipe: plan it with its _id.',
    inputSchema: object({ id: text('Recipe id, from list_linked_recipes.') }, [
      'id',
    ]),
    annotations: WRITE,
    run: async (ctx, userId, input) => {
      const id = await ctx.runMutation(internal.recipes.copyForUser, {
        id: input['id'] as Id<'recipes'>,
        reuse: true,
        actingUserId: userId,
      })
      return await ctx.runQuery(internal.recipes.getForUser, {
        id,
        actingUserId: userId,
      })
    },
  },
  {
    name: 'delete_recipe',
    title: 'Delete recipe',
    description:
      'Delete a recipe. Every planned meal that uses it is removed too. Shopping lists keep their items.',
    inputSchema: object({ id: text('Recipe id.') }, ['id']),
    annotations: DESTRUCTIVE,
    run: viaMutation(internal.recipes.removeForUser),
  },

  // Meal plan
  {
    name: 'get_meal_plan',
    title: 'Get meal plan',
    description:
      'Planned meals between two dates, both included, each with its recipe.',
    inputSchema: object({ start: date('First day.'), end: date('Last day.') }, [
      'start',
      'end',
    ]),
    annotations: READ,
    run: viaQuery(internal.plans.listRangeForUser),
  },
  {
    name: 'plan_meal',
    title: 'Plan a meal',
    description:
      'Put a recipe on the plan for a day. The app shows dinner, so use that unless asked otherwise. Servings default to the recipe’s own.',
    inputSchema: object(
      {
        date: date('The day.'),
        recipeId: text('Recipe id.'),
        servings: number('How many to cook for.'),
        slot: { type: 'string', enum: SLOTS, description: 'Which meal.' },
      },
      ['date', 'recipeId'],
    ),
    annotations: WRITE,
    run: viaMutation(internal.plans.addMealForUser),
  },
  {
    name: 'update_planned_meal',
    title: 'Update planned meal',
    description:
      'Move a planned meal to another day, change how many it serves, or swap its recipe. Send only what changes.',
    inputSchema: object(
      {
        id: text('Planned meal id, from get_meal_plan.'),
        date: date('The new day.'),
        servings: number('The new number of servings.'),
        recipeId: text('The recipe to cook instead.'),
      },
      ['id'],
    ),
    annotations: { ...WRITE, idempotentHint: true },
    run: async (ctx, userId, input) => {
      const { id, date: day, servings, recipeId, ...rest } = input
      if (Object.keys(rest).length > 0) {
        throw new ConvexError(`Unknown fields: ${Object.keys(rest).join(', ')}`)
      }
      if (day !== undefined) {
        await viaMutation(internal.plans.moveMealForUser)(ctx, userId, {
          id,
          date: day,
        })
      }
      if (servings !== undefined) {
        await viaMutation(internal.plans.setServingsForUser)(ctx, userId, {
          id,
          servings,
        })
      }
      if (recipeId !== undefined) {
        await viaMutation(internal.plans.setRecipeForUser)(ctx, userId, {
          id,
          recipeId,
        })
      }
      return { id }
    },
  },
  {
    name: 'remove_planned_meal',
    title: 'Remove planned meal',
    description: 'Take a meal off the plan. The recipe stays.',
    inputSchema: object({ id: text('Planned meal id.') }, ['id']),
    annotations: DESTRUCTIVE,
    run: viaMutation(internal.plans.removeMealForUser),
  },

  // Shopping lists
  {
    name: 'list_shopping_lists',
    title: 'List shopping lists',
    description:
      'Every shopping list, newest first, with its shop and how many items are ticked.',
    inputSchema: object({}),
    annotations: READ,
    run: viaQuery(internal.lists.listForUser),
  },
  {
    name: 'get_shopping_list',
    title: 'Get shopping list',
    description:
      'One list with its items. Quantities are in grams, millilitres or a count, whatever unit the recipe used.',
    inputSchema: object({ id: text('Shopping list id.') }, ['id']),
    annotations: READ,
    run: viaQuery(internal.lists.getForUser),
  },
  {
    name: 'create_shopping_list',
    title: 'Create shopping list',
    description:
      'Start an empty list, optionally for one shop. Named after the shop if no name is given.',
    inputSchema: object({
      name: text('List name.'),
      storeId: text('Shop id, from get_household.'),
    }),
    annotations: WRITE,
    run: viaMutation(internal.lists.createForUser),
  },
  {
    name: 'generate_shopping_list_from_plan',
    title: 'Shopping list from plan',
    description:
      'Build lists from every meal planned between two dates. Ingredients are added up across recipes, and items are split into one list per shop the household buys them at. Returns the new list ids.',
    inputSchema: object(
      {
        start: date('First day.'),
        end: date('Last day.'),
        name: text('List name. Defaults to "Week of ...".'),
      },
      ['start', 'end'],
    ),
    annotations: WRITE,
    run: viaMutation(internal.lists.generateFromPlanForUser),
  },
  {
    name: 'generate_shopping_list_from_recipes',
    title: 'Shopping list from recipes',
    description:
      'Build lists from some recipes at their own servings, added up and split by shop like generate_shopping_list_from_plan.',
    inputSchema: object(
      {
        recipeIds: {
          type: 'array',
          items: text('Recipe id.'),
          description: 'The recipes to shop for.',
        },
        name: text('List name.'),
      },
      ['recipeIds'],
    ),
    annotations: WRITE,
    run: viaMutation(internal.lists.generateFromRecipesForUser),
  },
  {
    name: 'rename_shopping_list',
    title: 'Rename shopping list',
    description: 'Give a list a new name.',
    inputSchema: object(
      { id: text('Shopping list id.'), name: text('New name.') },
      ['id', 'name'],
    ),
    annotations: { ...WRITE, idempotentHint: true },
    run: viaMutation(internal.lists.renameForUser),
  },
  {
    name: 'delete_shopping_list',
    title: 'Delete shopping list',
    description: 'Delete a list and everything on it.',
    inputSchema: object({ id: text('Shopping list id.') }, ['id']),
    annotations: DESTRUCTIVE,
    run: viaMutation(internal.lists.removeForUser),
  },
  {
    name: 'add_shopping_list_item',
    title: 'Add item',
    description:
      'Add something to a list. It lands in the aisle the household filed it under before, if any.',
    inputSchema: object(
      {
        listId: text('Shopping list id.'),
        name: text('What to buy.'),
        quantity: number('How much.'),
        unit,
      },
      ['listId', 'name'],
    ),
    annotations: WRITE,
    run: viaMutation(internal.lists.addItemForUser),
  },
  {
    name: 'update_shopping_list_item',
    title: 'Update item',
    description:
      'Change an item’s name, quantity or unit. Send quantity as null to clear the amount.',
    inputSchema: object(
      {
        id: text('Item id, from get_shopping_list.'),
        name: text('New name.'),
        quantity: {
          anyOf: [{ type: 'number' }, { type: 'null' }],
          description: 'New amount, or null for none.',
        },
        unit,
      },
      ['id'],
    ),
    annotations: { ...WRITE, idempotentHint: true },
    run: viaMutation(internal.lists.updateItemForUser),
  },
  {
    name: 'check_shopping_list_item',
    title: 'Tick or untick item',
    description: 'Mark an item as in the basket, or not.',
    inputSchema: object(
      {
        id: text('Item id.'),
        checked: { type: 'boolean', description: 'True once it is bought.' },
      },
      ['id', 'checked'],
    ),
    annotations: { ...WRITE, idempotentHint: true },
    run: viaMutation(internal.lists.toggleItemForUser),
  },
  {
    name: 'remove_shopping_list_item',
    title: 'Remove item',
    description: 'Take one item off a list.',
    inputSchema: object({ id: text('Item id.') }, ['id']),
    annotations: DESTRUCTIVE,
    run: viaMutation(internal.lists.removeItemForUser),
  },
  {
    name: 'clear_checked_items',
    title: 'Clear ticked items',
    description: 'Remove every ticked item from a list.',
    inputSchema: object({ listId: text('Shopping list id.') }, ['listId']),
    annotations: DESTRUCTIVE,
    run: viaMutation(internal.lists.clearCheckedForUser),
  },
]

const INSTRUCTIONS = `Mealy is a meal planner shared by a household: recipes, a plan of what to cook on which day, and shopping lists built from that plan.

Start with get_household for the household's units, shops and aisles. Dates are YYYY-MM-DD in the household's own calendar. Ids come from earlier tool results; never make one up.

Generated shopping lists add quantities up across recipes and store them in grams, millilitres or a count. Volume and mass are never converted into one another, so the same ingredient can appear twice.

Every change shows up straight away for everyone in the household. Confirm before deleting anything.`

const SERVER_INFO = {
  name: 'mealy',
  title: 'Mealy',
  version: '1.0.0',
}

function serverFor(ctx: ActionCtx, userId: string): McpServer {
  return {
    info: SERVER_INFO,
    instructions: INSTRUCTIONS,
    tools: TOOLS.map(({ run: _run, ...definition }) => definition),
    callTool: async (name, args) => {
      const tool = TOOLS.find((candidate) => candidate.name === name)
      if (!tool) {
        return toolError(`Unknown tool: ${name}`)
      }
      try {
        return toolJson(stripInternal(await tool.run(ctx, userId, args)))
      } catch (error) {
        return toolError(errorMessage(error))
      }
    },
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    return typeof error.data === 'string'
      ? error.data
      : JSON.stringify(error.data)
  }
  return error instanceof Error ? error.message : String(error)
}

/**
 * The Clerk user a request is acting for, or null. A Mealy personal access
 * token is looked up by its hash. Anything else is offered to Clerk as an
 * OAuth access token.
 */
async function authenticate(
  ctx: ActionCtx,
  request: Request,
): Promise<string | null> {
  const token = bearerToken(request.headers.get('Authorization'))
  if (!token) {
    return null
  }
  if (isAccessToken(token)) {
    return await ctx.runMutation(internal.accessTokens.authenticate, {
      hash: await hashAccessToken(token),
    })
  }
  const secretKey = process.env['CLERK_SECRET_KEY']
  if (!secretKey) {
    return null
  }
  return await verifyClerkOAuthToken(token, secretKey)
}

/*
 * Browser-based clients, such as the MCP Inspector, need CORS. Credentials
 * travel in the Authorization header rather than in cookies, so allowing
 * any origin gives a page nothing it did not already hold.
 */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers': 'WWW-Authenticate',
}

function json(body: unknown, status = 200, headers = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS, ...headers },
  })
}

function resourceUrl(request: Request): string {
  return `${new URL(request.url).origin}/mcp`
}

export const handlePost = httpAction(async (ctx, request) => {
  const userId = await authenticate(ctx, request)
  if (!userId) {
    // The pointer to the discovery document is what starts an OAuth
    // client's sign-in. A client holding a token just sees the 401.
    const metadata = protectedResourceMetadataUrl(resourceUrl(request))
    return json(
      rpcError(null, RPC_ERRORS.invalidRequest, 'Missing or invalid token'),
      401,
      { 'WWW-Authenticate': `Bearer resource_metadata="${metadata}"` },
    )
  }

  if (!isSupportedVersionHeader(request.headers.get('MCP-Protocol-Version'))) {
    return json(
      rpcError(null, RPC_ERRORS.invalidRequest, 'Unsupported protocol version'),
      400,
    )
  }

  let message: unknown
  try {
    message = await request.json()
  } catch {
    return json(rpcError(null, RPC_ERRORS.parse, 'Invalid JSON'), 400)
  }
  if (Array.isArray(message)) {
    return json(
      rpcError(null, RPC_ERRORS.invalidRequest, 'Batches are not supported'),
      400,
    )
  }

  const response = await handleMessage(message, serverFor(ctx, userId))
  if (response === null) {
    return new Response(null, { status: 202, headers: CORS })
  }
  return json(response)
})

/** No server-sent event stream: every answer comes back on its POST. */
export const handleGet = httpAction(async () => {
  return new Response('Method Not Allowed', {
    status: 405,
    headers: { Allow: 'POST', ...CORS },
  })
})

export const handleOptions = httpAction(async () => {
  return new Response(null, { status: 204, headers: CORS })
})

/**
 * RFC 9728 protected resource metadata. It tells an OAuth client that Clerk
 * is the authorisation server for `/mcp`. Without Clerk's issuer configured
 * there is nothing to point at, so tokens are the only way in.
 */
export const protectedResource = httpAction(async (_ctx, request) => {
  const issuer = process.env['CLERK_JWT_ISSUER_DOMAIN']
  return json({
    resource: resourceUrl(request),
    resource_name: 'Mealy',
    authorization_servers: issuer ? [issuer] : [],
    bearer_methods_supported: ['header'],
    scopes_supported: ['profile', 'email'],
  })
})

/**
 * Clients written against the March 2025 spec look for the authorisation
 * server's metadata on the resource's own origin. Passing Clerk's through
 * keeps them working.
 */
export const authorizationServer = httpAction(async () => {
  const issuer = process.env['CLERK_JWT_ISSUER_DOMAIN']
  if (!issuer) {
    return json({ error: 'OAuth is not configured' }, 404)
  }
  const response = await fetch(
    `${issuer}/.well-known/oauth-authorization-server`,
  )
  if (!response.ok) {
    return json({ error: 'Authorisation server unavailable' }, 502)
  }
  const body: unknown = await response.json()
  return json(isRecord(body) ? body : {})
})
