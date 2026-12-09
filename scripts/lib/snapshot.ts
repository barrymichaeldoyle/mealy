/**
 * Checks on an unzipped `npx convex export`, so a backup that came out
 * empty or half-written fails loudly the day it is taken rather than the day
 * it is needed.
 */

/** Tables that hold someone's kitchen. Each must be in every snapshot. */
export const KITCHEN_TABLES = [
  'households',
  'householdMembers',
  'recipes',
  'plannedMeals',
  'shoppingLists',
  'shoppingListItems',
  'categories',
]

/**
 * Production always has at least one kitchen. A snapshot with none means the
 * export went wrong, or something wiped the database, and either way
 * somebody should look.
 */
const NEVER_EMPTY = ['households', 'householdMembers']

/** Table name to its document lines, as read from `<table>/documents.jsonl`. */
export type Snapshot = Record<string, string[]>

export function snapshotProblems(snapshot: Snapshot): string[] {
  const problems: string[] = []
  for (const table of KITCHEN_TABLES) {
    if (!(table in snapshot)) {
      problems.push(`${table} is missing`)
    }
  }
  for (const table of NEVER_EMPTY) {
    if ((snapshot[table]?.length ?? 0) === 0) {
      problems.push(`${table} has no documents`)
    }
  }
  for (const [table, lines] of Object.entries(snapshot)) {
    const bad = lines.findIndex((line) => !isDocument(line))
    if (bad !== -1) {
      problems.push(`${table} line ${bad + 1} is not a document`)
    }
  }
  return problems
}

function isDocument(line: string): boolean {
  try {
    const parsed: unknown = JSON.parse(line)
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as { _id?: unknown })._id === 'string'
    )
  } catch {
    return false
  }
}

/**
 * Where two snapshots differ, table by table. Order is ignored, since an
 * export lists documents in whatever order the database hands them over.
 * Used by the restore drill: what went in must come back out unchanged.
 */
export function snapshotDifferences(a: Snapshot, b: Snapshot): string[] {
  const differences: string[] = []
  const tables = [...new Set([...Object.keys(a), ...Object.keys(b)])].toSorted()
  for (const table of tables) {
    const left = (a[table] ?? []).toSorted()
    const right = (b[table] ?? []).toSorted()
    if (left.length !== right.length) {
      differences.push(
        `${table}: ${left.length} documents, then ${right.length}`,
      )
    } else if (left.some((line, index) => line !== right[index])) {
      differences.push(`${table}: same count, different documents`)
    }
  }
  return differences
}

export function countLine(snapshot: Snapshot): string {
  return Object.entries(snapshot)
    .toSorted(([x], [y]) => x.localeCompare(y))
    .map(([table, lines]) => `${table} ${lines.length}`)
    .join(', ')
}
