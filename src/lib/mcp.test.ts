import { describe, expect, test } from 'vitest'
import { mcpUrl } from './mcp'

describe('mcpUrl', () => {
  test('swaps the client host for the HTTP actions host', () => {
    expect(mcpUrl('https://admired-rabbit-570.convex.cloud')).toBe(
      'https://admired-rabbit-570.convex.site/mcp',
    )
  })

  test('keeps a trailing slash from turning into a double one', () => {
    expect(mcpUrl('https://x.convex.cloud/')).toBe('https://x.convex.site/mcp')
  })

  test('is null without a Convex URL', () => {
    expect(mcpUrl(undefined)).toBeNull()
    expect(mcpUrl('')).toBeNull()
  })
})
