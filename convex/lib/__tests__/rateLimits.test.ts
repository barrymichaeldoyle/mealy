import { describe, expect, test } from 'vitest'
import { retryWording } from '../rateLimits'

describe('retryWording', () => {
  test('rounds up to whole minutes, never below one', () => {
    expect(retryWording(0)).toBe('in a minute')
    expect(retryWording(5_000)).toBe('in a minute')
    expect(retryWording(60_001)).toBe('in 2 minutes')
    expect(retryWording(59 * 60_000)).toBe('in 59 minutes')
  })

  test('says an hour for anything longer', () => {
    expect(retryWording(60 * 60_000)).toBe('in an hour')
    expect(retryWording(3 * 60 * 60_000)).toBe('in an hour')
  })
})
