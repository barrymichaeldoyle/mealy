/**
 * Checks an unzipped Convex export.
 *
 *   node scripts/check-backup.ts <dir>
 *   node scripts/check-backup.ts <dir> --same-as <other dir>
 *
 * The first form is what the nightly backup runs before it encrypts
 * anything. The second is the last step of a restore drill: export the
 * deployment you restored into, unzip it, and compare it with the backup.
 * See "Backups" in docs/DEPLOYMENT.md.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  countLine,
  snapshotDifferences,
  snapshotProblems,
  type Snapshot,
} from './lib/snapshot.ts'

function read(dir: string): Snapshot {
  const snapshot: Snapshot = {}
  for (const table of readdirSync(dir)) {
    const file = join(dir, table, 'documents.jsonl')
    // `_tables` and friends describe the export, not the app's data.
    if (table.startsWith('_') || !existsSync(file)) {
      continue
    }
    snapshot[table] = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
  }
  return snapshot
}

const [dir, flag, other] = process.argv.slice(2)
if (!dir || (flag !== undefined && (flag !== '--same-as' || !other))) {
  console.error('Usage: node scripts/check-backup.ts <dir> [--same-as <dir>]')
  process.exit(2)
}

const snapshot = read(dir)
const problems = snapshotProblems(snapshot)
if (other) {
  problems.push(...snapshotDifferences(snapshot, read(other)))
}

console.log(countLine(snapshot))
if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`✗ ${problem}`)
  }
  process.exit(1)
}
console.log(
  other ? '✓ Restored data matches the backup' : '✓ Snapshot looks whole',
)
