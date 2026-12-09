import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { clerk, setupClerkTestingToken } from '@clerk/testing/playwright'
import { createTestUser, deleteTestUser } from './clerk-user'
import type { Browser, Page } from '@playwright/test'

test.skip(
  !process.env['CLERK_SECRET_KEY'],
  'Needs CLERK_SECRET_KEY so test accounts can be made.',
)

/*
 * The "done when" of phase 1 in docs/SHARING_Specification.md: two
 * accounts in separate kitchens swap a link, see each other's recipes,
 * copy one, plan the copy, see where it came from, unlink, and keep the
 * copy with its attribution intact as plain text. Two browser contexts,
 * because two people are the point.
 */

const CURRY = 'Sipho’s lamb curry'
const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// The sharing screens get an axe pass in both themes, since themes.spec.ts
// cannot reach them without a second kitchen.
async function expectAccessible(page: Page, name: string) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.dataset['theme']),
      )
      .toBe(theme)
    // Buttons ease between colours, so wait for the swap to settle.
    await expect
      .poll(() => page.evaluate(() => document.getAnimations().length))
      .toBe(0)
    await page.screenshot({ path: `test-results/sharing-${theme}-${name}.png` })
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze()
    expect(
      results.violations.map((violation) => ({
        id: violation.id,
        nodes: violation.nodes.map((node) => node.failureSummary ?? node.html),
      })),
      `${name} in ${theme}`,
    ).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

async function signedIn(browser: Browser, identifier: string): Promise<Page> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await setupClerkTestingToken({ page })
  await page.goto('/')
  await clerk.loaded({ page })
  await clerk.signIn({
    page,
    signInParams: { strategy: 'email_code', identifier },
  })
  const setup = page.getByRole('button', { name: 'Save and carry on' })
  const app = page.getByRole('heading', { name: 'Recipes', exact: true })
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.goto('/recipes')
    await expect(setup.or(app)).toBeVisible()
    if (await app.isVisible()) {
      break
    }
    await setup.click()
  }
  await expect(app).toBeVisible()
  return page
}

test.describe('linking two kitchens', () => {
  const users: { id: string; email: string }[] = []

  test.beforeAll(async () => {
    users.push(await createTestUser(), await createTestUser())
  })

  test.afterAll(async () => {
    for (const user of users) {
      await deleteTestUser(user.id)
    }
  })

  test('link, read, star, copy, plan, unlink', async ({ browser }) => {
    test.setTimeout(240_000)
    const [sipho, barry] = users
    if (!sipho || !barry) {
      throw new Error('Test users were not made')
    }

    // Sipho writes a recipe and makes a link.
    const s = await signedIn(browser, sipho.email)
    await s.goto('/recipes/new')
    await s.getByLabel('Recipe name').fill(CURRY)
    await s.getByLabel('Serves').fill('6')
    await s.getByRole('button', { name: 'Save recipe' }).click()
    await expect(
      s.getByRole('heading', { name: CURRY, level: 1 }),
    ).toBeVisible()

    await s.goto('/household')
    await s.getByRole('button', { name: 'Link a kitchen' }).click()
    const sent = await s
      .getByRole('textbox', { name: 'Link to send' })
      .inputValue()
    expect(sent).toMatch(/\/link\/[a-f0-9]+$/)
    await s.setViewportSize({ width: 360, height: 800 })
    await s.locator('#linked-kitchens').scrollIntoViewIfNeeded()
    await expectAccessible(s, 'link-card')

    // Barry opens it and links.
    const b = await signedIn(browser, barry.email)
    await b.goto(new URL(sent).pathname)
    await b.setViewportSize({ width: 360, height: 800 })
    await expect(
      b.getByText('would like to link kitchens', { exact: false }),
    ).toBeVisible()
    await expectAccessible(b, 'accept')
    await b.getByRole('button', { name: /^Link with / }).click()

    // He lands in Sipho's kitchen and opens the curry.
    await expect(b).toHaveURL(/\/explore\/kitchens\//)
    await b.getByRole('link', { name: new RegExp(CURRY) }).click()
    await expect(
      b.getByRole('heading', { name: CURRY, level: 1 }),
    ).toBeVisible()
    await expect(b.getByRole('link', { name: 'Edit' })).toHaveCount(0)
    await expectAccessible(b, 'recipe')

    // Star it, and it is under Starred in Explore.
    await b.getByRole('button', { name: 'Star', exact: true }).click()
    await expect(
      b.getByRole('button', { name: 'Starred', exact: true }),
    ).toBeVisible()
    await b.goto('/explore')
    await expect(
      b.getByRole('heading', { name: 'Linked kitchens' }),
    ).toBeVisible()
    await expect(b.getByRole('link', { name: new RegExp(CURRY) })).toBeVisible()
    await expectAccessible(b, 'explore')

    // Planning it copies it first, then asks for the day.
    await b.getByRole('link', { name: new RegExp(CURRY) }).click()
    await b.getByRole('button', { name: 'Add to the plan' }).click()
    await expect(b).toHaveURL(/\/plan\?add=/)

    // The copy is his, and says where it came from.
    await b.goto('/recipes')
    await b.getByRole('link', { name: new RegExp(CURRY) }).click()
    const from = b.getByText(/^From .*kitchen$/)
    await expect(from).toBeVisible()
    await expect(b.getByRole('link', { name: /^From / })).toBeVisible()
    await expect(b.getByRole('link', { name: 'Edit' })).toBeVisible()

    // Sipho sees the copy counted, but not who made it.
    await s.goto('/recipes')
    await s.getByRole('link', { name: new RegExp(CURRY) }).click()
    await expect(s.getByText('Copied once, starred by 1 kitchen')).toBeVisible()

    // Sipho unlinks. Barry keeps the copy, and the line turns to plain text.
    await s.goto('/household')
    await s.getByRole('button', { name: 'Unlink', exact: true }).click()
    await s
      .getByRole('dialog')
      .getByRole('button', { name: 'Unlink', exact: true })
      .click()
    await expect(
      s.getByRole('button', { name: 'Unlink', exact: true }),
    ).toHaveCount(0)

    await b.reload()
    await expect(
      b.getByRole('heading', { name: CURRY, level: 1 }),
    ).toBeVisible()
    await expect(b.getByText(/^From .*kitchen$/)).toBeVisible()
    await expect(b.getByRole('link', { name: /^From / })).toHaveCount(0)

    await b.goto('/explore')
    await expect(b.getByText('No linked kitchens yet')).toBeVisible()
    await expect(
      b.getByText('Nothing starred yet', { exact: false }),
    ).toBeVisible()
  })
})
