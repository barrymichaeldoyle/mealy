import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { clerk, setupClerkTestingToken } from '@clerk/testing/playwright'
import { createTestUser, deleteTestUser } from './clerk-user'
import type { Page } from '@playwright/test'

test.skip(
  !process.env['CLERK_SECRET_KEY'],
  'Needs CLERK_SECRET_KEY so a test account can be made.',
)

test.describe.configure({ mode: 'serial' })

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const RECIPE = 'Theme check stew'
const LIST = 'Theme check shop'

/*
 * The public pages get an axe scan in both themes from the a11y suite. The
 * signed-in screens are where most of the colour pairings live (ticked
 * rows, chips, sheets, the nav), so they get the same scan here, light and
 * dark, with real data on them.
 */
const screens = [
  { name: 'recipes', path: '/recipes', ready: RECIPE },
  { name: 'new recipe', path: '/recipes/new', ready: 'New recipe' },
  { name: 'plan', path: '/plan', ready: 'Plan' },
  { name: 'lists', path: '/lists', ready: 'Lists' },
  { name: 'household', path: '/household', ready: 'Appearance' },
  { name: 'explore', path: '/explore', ready: 'No linked kitchens yet' },
]

async function answerSetupIfAsked(page: Page) {
  const setup = page.getByRole('button', { name: 'Save and carry on' })
  const app = page.getByRole('heading', { name: 'Recipes', exact: true })
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.goto('/recipes')
    await expect(setup.or(app)).toBeVisible()
    if (await app.isVisible()) {
      return
    }
    await setup.click()
    await expect(setup.or(app)).toBeVisible()
  }
  await expect(app).toBeVisible()
}

async function scan(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze()
  return results.violations.map((violation) => ({
    id: violation.id,
    nodes: violation.nodes.map((node) => node.failureSummary ?? node.html),
  }))
}

test.describe('both themes', () => {
  let identifier = ''
  let userId = ''

  test.beforeAll(async () => {
    const user = await createTestUser()
    identifier = user.email
    userId = user.id
  })

  test.afterAll(async () => {
    if (userId) {
      await deleteTestUser(userId)
    }
  })

  test.beforeEach(async ({ page }) => {
    await setupClerkTestingToken({ page })
    await page.goto('/')
    await clerk.loaded({ page })
    await clerk.signIn({
      page,
      signInParams: { strategy: 'email_code', identifier },
    })
  })

  test('set up a recipe and a list to look at', async ({ page }) => {
    await answerSetupIfAsked(page)
    await page.goto('/recipes/new')
    await page.getByLabel('Recipe name').fill(RECIPE)
    await page.getByLabel('Serves').fill('4')
    await page.getByLabel('Tags').fill('stew, winter')
    await page.getByRole('button', { name: 'Save recipe' }).click()
    await expect(
      page.getByRole('heading', { name: RECIPE, level: 1 }),
    ).toBeVisible()

    await page.goto('/lists')
    await page
      .getByRole('button', { name: 'New list', exact: true })
      .first()
      .click()
    const sheet = page.getByRole('dialog', { name: 'New list' })
    await sheet.getByLabel('Name').fill(LIST)
    await sheet.getByRole('button', { name: 'Create list' }).click()
    await expect(page.getByRole('heading', { name: LIST })).toBeVisible()
    for (const item of ['Onions', 'Stock']) {
      await page.getByRole('button', { name: 'Add', exact: true }).click()
      const add = page.getByRole('dialog', { name: 'Add an item' })
      await add.getByLabel('Item').fill(item)
      await add.getByRole('button', { name: 'Add to list' }).click()
      await expect(add).toBeHidden()
    }
    // A ticked row is one of the tighter pairings, so have one on screen.
    await page.getByRole('checkbox', { name: 'Onions' }).check()
    // The tick is written in the background, so wait for it to land.
    await expect(page.getByText('1 of 2 ticked')).toBeVisible()
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`signed-in screens pass axe in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.setViewportSize({ width: 390, height: 844 })
      const failures: Record<string, unknown> = {}

      const visit = async (name: string, path: string, ready: string) => {
        await page.goto(path)
        await expect(page.getByText(ready).first()).toBeVisible()
        await page.waitForLoadState('networkidle')
        expect(
          await page.evaluate(() => document.documentElement.dataset['theme']),
        ).toBe(theme)
        await page.screenshot({
          path: `test-results/theme-${theme}-${name.replaceAll(' ', '-')}.png`,
        })
        const violations = await scan(page)
        if (violations.length > 0) {
          failures[name] = violations
        }
      }

      for (const screen of screens) {
        await visit(screen.name, screen.path, screen.ready)
      }

      await page.goto('/recipes')
      await page.getByRole('link', { name: new RegExp(RECIPE) }).click()
      await visit('recipe', page.url(), RECIPE)

      await page.goto('/lists')
      await page.getByRole('link', { name: LIST }).click()
      await visit('list', page.url(), LIST)

      expect(failures).toEqual({})
    })
  }
})
