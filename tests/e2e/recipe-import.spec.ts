import { expect, test } from '@playwright/test'
import { clerk, setupClerkTestingToken } from '@clerk/testing/playwright'
import { createTestUser, deleteTestUser } from './clerk-user'
import type { Page } from '@playwright/test'

test.skip(
  !process.env['CLERK_SECRET_KEY'],
  'Needs CLERK_SECRET_KEY so a test account can be made.',
)

test.describe.configure({ mode: 'serial' })

/** Take the metric default if the measurement question is still to be asked. */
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

test.describe('importing a recipe from a link', () => {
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
    await answerSetupIfAsked(page)
  })

  test('explains a link it will not fetch, and leaves the form alone', async ({
    page,
  }) => {
    await page.goto('/recipes/new')
    await page.getByLabel('Recipe name').fill('Half typed')
    await page
      .getByRole('textbox', { name: 'Import from a link' })
      .fill('http://localhost:3000/secret')
    await page.getByRole('button', { name: 'Import', exact: true }).click()

    await expect(page.getByRole('alert')).toContainText(
      'private network address',
    )
    await expect(page.getByLabel('Recipe name')).toHaveValue('Half typed')
  })

  test('a shared link is read as soon as the page opens', async ({ page }) => {
    // What the share sheet sends: the link inside `text`, as Android does.
    await page.goto(
      `/recipes/new?text=${encodeURIComponent('Look at this http://10.0.0.1/x')}`,
    )
    await expect(
      page.getByRole('textbox', { name: 'Import from a link' }),
    ).toHaveValue('http://10.0.0.1/x')
    await expect(page.getByRole('alert')).toContainText(
      'private network address',
    )
  })

  /*
   * A real page needs the public internet and a site that stays put, so it
   * runs only when asked: E2E_IMPORT_URL=https://... pnpm test:e2e
   */
  test('fills the form from a real recipe page', async ({ page }) => {
    const url = process.env['E2E_IMPORT_URL']
    test.skip(!url, 'Set E2E_IMPORT_URL to import a real page.')

    await page.goto('/recipes/new')
    await page
      .getByRole('textbox', { name: 'Import from a link' })
      .fill(url ?? '')
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await expect(page.getByText(/^Read from /)).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByLabel('Recipe name')).not.toHaveValue('')
    await expect(page.getByLabel('Source')).toHaveValue(/^https?:\/\//)

    await page.setViewportSize({ width: 360, height: 800 })
    await page.screenshot({
      path: 'test-results/recipe-import.png',
      fullPage: true,
    })
    await page.setViewportSize({ width: 1280, height: 720 })

    await page.getByRole('button', { name: 'Save recipe' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText(/^From /)).toBeVisible()
  })
})
