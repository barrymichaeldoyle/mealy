import {
  ConvexError,
  v,
  type ObjectType,
  type PropertyValidators,
} from 'convex/values'
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server'
import type { Id } from '../_generated/dataModel'
import { getMembership, membershipFor, requireHousehold } from './auth'

/** Who is asking, and which household they are asking about. */
export type Caller = { userId: string; householdId: Id<'households'> }

/**
 * The extra argument the internal twin takes. Named so that no function's
 * own arguments can collide with it.
 */
const ACTING_USER = { actingUserId: v.string() }

/**
 * Someone can hold a Clerk account, and so an OAuth token, without ever
 * having opened Mealy. The app makes their household on that first visit,
 * named after them. A twin has no name to give it, so it asks for the visit
 * rather than making a kitchen called after nobody.
 */
export const NO_HOUSEHOLD =
  'This account has no Mealy kitchen yet. Open Mealy in a browser once to set it up, then try again.'

/**
 * A household function registered twice over the same handler.
 *
 * `public` is what the app calls, with the caller taken from the Clerk
 * session. `forUser` is an internal twin that takes the user id as an
 * argument instead. The MCP endpoint authenticates a token itself and calls
 * the twin, so a tool and a button run the same code and the same household
 * checks, and neither can drift from the other.
 */
export function householdMutation<
  Args extends PropertyValidators,
  Result,
>(definition: {
  args: Args
  handler: (
    ctx: MutationCtx,
    caller: Caller,
    args: ObjectType<Args>,
  ) => Promise<Result>
}) {
  return {
    public: mutation({
      args: definition.args,
      handler: async (ctx, args: ObjectType<Args>) =>
        await definition.handler(ctx, await requireHousehold(ctx), args),
    }),
    forUser: internalMutation({
      args: { ...definition.args, ...ACTING_USER },
      handler: async (ctx, all) => {
        const { actingUserId, args } = splitActingUser<Args>(all)
        const membership = await membershipFor(ctx, actingUserId)
        if (!membership) {
          throw new ConvexError(NO_HOUSEHOLD)
        }
        return await definition.handler(
          ctx,
          { userId: membership.userId, householdId: membership.householdId },
          args,
        )
      },
    }),
  }
}

/**
 * The query version of `householdMutation`. A query cannot create the
 * household, so the handler gets null for someone who has none yet and
 * answers with whatever empty result suits it.
 */
export function householdQuery<
  Args extends PropertyValidators,
  Result,
>(definition: {
  args: Args
  handler: (
    ctx: QueryCtx,
    caller: Caller | null,
    args: ObjectType<Args>,
  ) => Promise<Result>
}) {
  return {
    public: query({
      args: definition.args,
      handler: async (ctx, args: ObjectType<Args>) => {
        const membership = await getMembership(ctx)
        return await definition.handler(ctx, asCaller(membership), args)
      },
    }),
    forUser: internalQuery({
      args: { ...definition.args, ...ACTING_USER },
      handler: async (ctx, all) => {
        const { actingUserId, args } = splitActingUser<Args>(all)
        const membership = await membershipFor(ctx, actingUserId)
        return await definition.handler(ctx, asCaller(membership), args)
      },
    }),
  }
}

/**
 * Convex has already validated these against the merged validators, so the
 * casts only restate what the generic types cannot follow.
 */
function splitActingUser<Args extends PropertyValidators>(
  all: unknown,
): { actingUserId: string; args: ObjectType<Args> } {
  const { actingUserId, ...args } = all as { actingUserId: string }
  return { actingUserId, args: args as ObjectType<Args> }
}

function asCaller(
  membership: { userId: string; householdId: Id<'households'> } | null,
): Caller | null {
  return membership
    ? { userId: membership.userId, householdId: membership.householdId }
    : null
}
