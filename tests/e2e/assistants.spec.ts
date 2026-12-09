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

/** One MCP tool call, the way an assistant would make it. */
async function callTool(page: Page, url: string, token: string, name: string) {
  return page.request.post(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, text/event-stream',
    },
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: {} },
    },
  })
}

test.describe('the AI assistants card', () => {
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

  test('makes a token that works once and stops when revoked', async ({
    page,
  }) => {
    await answerSetupIfAsked(page)
    await page.goto('/household')
    const card = page.getByRole('heading', { name: 'AI assistants' })
    await expect(card).toBeVisible()

    const address = page.getByRole('textbox', { name: 'MCP server address' })
    const url = await address.inputValue()
    expect(url).toMatch(/^https:\/\/.+\.convex\.site\/mcp$/)

    await page.getByRole('textbox', { name: 'New token' }).fill('Grok')
    await page.getByRole('button', { name: 'Create', exact: true }).click()

    const fresh = page.getByRole('textbox', { name: 'Your new token' })
    await expect(fresh).toBeVisible()
    const token = await fresh.inputValue()
    expect(token).toMatch(/^mealy_pat_/)

    await page.setViewportSize({ width: 360, height: 800 })
    await card.scrollIntoViewIfNeeded()
    await page.screenshot({ path: 'test-results/assistants-fresh-token.png' })

    const used = await callTool(page, url, token, 'list_recipes')
    expect(used.status()).toBe(200)
    expect(await used.text()).not.toContain('"isError":true')

    // Once dismissed, the token is gone from the screen for good.
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(fresh).toBeHidden()
    const row = page.getByRole('listitem').filter({ hasText: 'Grok' })
    await expect(row).toContainText(token.slice(-4))
    await expect(row).toContainText('Last used')
    await expect(page.getByText(token)).toHaveCount(0)
    await page.screenshot({ path: 'test-results/assistants-list.png' })
    await page.setViewportSize({ width: 1280, height: 720 })

    await row.getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('button', { name: 'Revoke token' }).click()
    await expect(row).toHaveCount(0)

    const refused = await callTool(page, url, token, 'list_recipes')
    expect(refused.status()).toBe(401)
  })
})
