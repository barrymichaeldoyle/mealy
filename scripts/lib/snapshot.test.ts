import { describe, expect, test } from 'vitest'
import {
  KITCHEN_TABLES,
  snapshotDifferences,
  snapshotProblems,
  type Snapshot,
} from './snapshot'

const doc = (id: string, extra = '') => `{"_id":"${id}"${extra}}`

function whole(): Snapshot {
  const snapshot: Snapshot = Object.fromEntries(
    KITCHEN_TABLES.map((table) => [table, []]),
  )
  snapshot['households'] = [doc('h1')]
  snapshot['householdMembers'] = [doc('m1')]
  return snapshot
}

describe('snapshotProblems', () => {
  test('passes a snapshot with every kitchen table and a kitchen in it', () => {
    expect(snapshotProblems(whole())).toEqual([])
  })

  test('names a missing table', () => {
    const snapshot = whole()
    delete snapshot['recipes']
    expect(snapshotProblems(snapshot)).toEqual(['recipes is missing'])
  })

  test('fails a database with no kitchens in it', () => {
    const snapshot = whole()
    snapshot['households'] = []
    expect(snapshotProblems(snapshot)).toEqual(['households has no documents'])
  })

  test('points at a line that is not a document', () => {
    const snapshot = whole()
    snapshot['recipes'] = [doc('r1'), '{"title":"no id"}', '{truncated']
    expect(snapshotProblems(snapshot)).toEqual([
      'recipes line 2 is not a document',
    ])
  })
})

describe('snapshotDifferences', () => {
  test('ignores the order documents come out in', () => {
    const a = { recipes: [doc('r1'), doc('r2')] }
    const b = { recipes: [doc('r2'), doc('r1')] }
    expect(snapshotDifferences(a, b)).toEqual([])
  })

  test('names a table that lost documents', () => {
    const a = { recipes: [doc('r1'), doc('r2')], stores: [] }
    const b = { recipes: [doc('r1')] }
    expect(snapshotDifferences(a, b)).toEqual(['recipes: 2 documents, then 1'])
  })

  test('catches a changed document', () => {
    const a = { recipes: [doc('r1', ',"title":"Bobotie"')] }
    const b = { recipes: [doc('r1', ',"title":"Bobotie!"')] }
    expect(snapshotDifferences(a, b)).toEqual([
      'recipes: same count, different documents',
    ])
  })
})
