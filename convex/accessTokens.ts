import { ConvexError, v } from 'convex/values'
import { action, internalMutation, mutation, query } from './_generated/server'
import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { getUserId, requireUserId } from './lib/auth'
import {
  cleanTokenName,
  generateAccessToken,
  hashAccessToken,
  tokenHint,
} from './lib/tokens'

/** Plenty for every assistant one person uses, and a ceiling on a leak. */
const MAX_TOKENS = 20

/**
 * `lastUsedAt` is for spotting a token nobody uses any more, so an hour of
 * slack is fine, and it saves a write on every tool call.
 */
const LAST_USED_RESOLUTION_MS = 60 * 60 * 1000

/** The caller's tokens, newest first. The hashes stay on the server. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getUserId(ctx)
    if (!userId) {
      return []
    }
    const rows = await ctx.db
      .query('accessTokens')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .take(MAX_TOKENS)
    return rows
      .map((row) => ({
        _id: row._id,
        name: row.name,
        hint: row.hint,
        createdAt: row.createdAt,
        lastUsedAt: row.lastUsedAt ?? null,
      }))
      .toSorted((a, b) => b.createdAt - a.createdAt)
  },
})

/**
 * Make a token and hand it back, once. An action rather than a mutation so
 * the randomness comes from the real source rather than from a mutation's
 * seeded one.
 */
export const create = action({
  args: { name: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ id: Id<'accessTokens'>; token: string }> => {
    const token = generateAccessToken()
    const id: Id<'accessTokens'> = await ctx.runMutation(
      internal.accessTokens.insert,
      {
        name: cleanTokenName(args.name),
        hash: await hashAccessToken(token),
        hint: tokenHint(token),
      },
    )
    return { id, token }
  },
})

export const insert = internalMutation({
  args: { name: v.string(), hash: v.string(), hint: v.string() },
  handler: async (ctx, args) => {
    // The identity travels with the action that called this.
    const userId = await requireUserId(ctx)
    const existing = await ctx.db
      .query('accessTokens')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .take(MAX_TOKENS)
    if (existing.length >= MAX_TOKENS) {
      throw new ConvexError(
        `You have ${MAX_TOKENS} tokens already. Revoke one you no longer use first.`,
      )
    }
    return await ctx.db.insert('accessTokens', {
      userId,
      name: args.name,
      hash: args.hash,
      hint: args.hint,
      createdAt: Date.now(),
    })
  },
})

/** Revoking takes effect on the assistant's next request. */
export const revoke = mutation({
  args: { id: v.id('accessTokens') },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx)
    const row = await ctx.db.get(args.id)
    if (!row || row.userId !== userId) {
      throw new ConvexError('Not found')
    }
    await ctx.db.delete(args.id)
  },
})

/**
 * Who a token belongs to, or null if it is unknown or revoked. The MCP
 * endpoint hashes what it was sent and asks this.
 */
export const authenticate = internalMutation({
  args: { hash: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('accessTokens')
      .withIndex('by_hash', (q) => q.eq('hash', args.hash))
      .unique()
    if (!row) {
      return null
    }
    const now = Date.now()
    if (!row.lastUsedAt || now - row.lastUsedAt > LAST_USED_RESOLUTION_MS) {
      await ctx.db.patch(row._id, { lastUsedAt: now })
    }
    return row.userId
  },
})
