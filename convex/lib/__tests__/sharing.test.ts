import { describe, expect, test } from 'vitest'
import { canRead, pairKey, visibilityOf } from '../sharing'
import type { Id } from '../../_generated/dataModel'

const MINE = 'h_mine' as Id<'households'>
const THEIRS = 'h_theirs' as Id<'households'>
const STRANGER = 'h_stranger' as Id<'households'>

describe('pairKey', () => {
  test('is the same whichever side asks', () => {
    expect(pairKey(MINE, THEIRS)).toEqual(pairKey(THEIRS, MINE))
    expect(
      pairKey(MINE, THEIRS).householdA < pairKey(MINE, THEIRS).householdB,
    ).toBe(true)
  })
})

describe('visibilityOf', () => {
  test('treats a recipe from before sharing as linked', () => {
    expect(visibilityOf({})).toBe('linked')
    expect(visibilityOf({ visibility: 'household' })).toBe('household')
  })
})

describe('canRead', () => {
  const linked = new Set([THEIRS])

  test('always reads its own kitchen, whatever the visibility', () => {
    expect(
      canRead({ householdId: MINE, visibility: 'household' }, MINE, new Set()),
    ).toBe(true)
  })

  test('reads a linked recipe from a linked kitchen', () => {
    expect(canRead({ householdId: THEIRS }, MINE, linked)).toBe(true)
    expect(
      canRead({ householdId: THEIRS, visibility: 'linked' }, MINE, linked),
    ).toBe(true)
  })

  test('never reads a household-only recipe from elsewhere', () => {
    expect(
      canRead({ householdId: THEIRS, visibility: 'household' }, MINE, linked),
    ).toBe(false)
  })

  test('never reads a kitchen it is not linked to', () => {
    expect(canRead({ householdId: STRANGER }, MINE, linked)).toBe(false)
  })
})
