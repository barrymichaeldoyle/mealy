import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

/*
 * Convex refuses to deploy a module whose path has anything but letters,
 * digits, underscores and full stops in it. A single `ingredient-names.ts`
 * failed every production deploy for three months without anyone seeing it,
 * because the type checker and the tests are happy with the name. This
 * catches it at commit time instead.
 */

const convexDir = fileURLToPath(new URL('../..', import.meta.url))
const SEGMENT = /^[A-Za-z0-9_.]+$/

/** Files Convex bundles: everything but generated code and tests. */
function modulePaths(): string[] {
  return readdirSync(convexDir, { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => /\.(ts|tsx|js|jsx)$/.test(path))
    .filter((path) => !path.startsWith('_generated/'))
    .filter((path) => !/\.(test|spec)\.[jt]sx?$/.test(path))
}

describe('Convex module paths', () => {
  test('finds the modules it is meant to check', () => {
    expect(modulePaths()).toContain('lib/ingredientNames.ts')
  })

  test('use only characters Convex accepts', () => {
    const bad = modulePaths().filter(
      (path) => !path.split('/').every((segment) => SEGMENT.test(segment)),
    )
    expect(bad).toEqual([])
  })
})
