import { HOUR, RateLimiter } from '@convex-dev/rate-limiter'
import { components } from '../_generated/api'

/**
 * Importing makes Convex fetch a page someone else chose, so it is the one
 * thing a signed-in account could use to make Mealy hammer another site.
 * A token bucket lets a household import a batch of favourites in one go,
 * then refills at one every two minutes. The web form and the MCP tool
 * draw from the same bucket.
 */
export const IMPORT_LIMIT = { rate: 30, period: HOUR, capacity: 30 }

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  recipeImport: { kind: 'token bucket', ...IMPORT_LIMIT },
})

/** "in 2 minutes", "in an hour": when the next import will be let through. */
export function retryWording(retryAfterMs: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterMs / 60_000))
  if (minutes === 1) {
    return 'in a minute'
  }
  if (minutes < 60) {
    return `in ${minutes} minutes`
  }
  return 'in an hour'
}
