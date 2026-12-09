import { describe, expect, test } from 'vitest'
import { ConvexError } from 'convex/values'
import {
  IMPORT_ERRORS,
  checkImportUrl,
  decodeEntities,
  durationMinutes,
  findRecipeJsonLd,
  importRecipe,
  recipeFromHtml,
  servingsFrom,
} from '../recipeImport'

const PAGE = new URL('https://example.com/recipes/bobotie')

function page(...jsonLd: unknown[]): string {
  const scripts = jsonLd
    .map(
      (data) =>
        `<script type="application/ld+json">${JSON.stringify(data)}</script>`,
    )
    .join('\n')
  return `<!doctype html><html><head><title>x</title>${scripts}</head><body>Hi</body></html>`
}

const BOBOTIE = {
  '@context': 'https://schema.org',
  '@type': 'Recipe',
  name: 'Bobotie',
  description: 'Spiced mince baked under a savoury egg custard.',
  recipeYield: ['6', '6 servings'],
  prepTime: 'PT20M',
  cookTime: 'PT1H',
  recipeCategory: 'Dinner',
  recipeCuisine: 'South African',
  keywords: 'mince, curry, comfort food',
  recipeIngredient: [
    '1 kg beef mince',
    '2 onions, finely chopped',
    '2 tbsp medium curry powder',
    'Salt, to taste',
  ],
  recipeInstructions: [
    { '@type': 'HowToStep', text: 'Fry the onions until soft.' },
    { '@type': 'HowToStep', text: 'Add the mince and brown it.' },
  ],
  url: 'https://example.com/recipes/bobotie?ref=feed',
}

function message(error: unknown): string {
  return error instanceof ConvexError ? String(error.data) : String(error)
}

describe('checkImportUrl', () => {
  test('accepts an ordinary web link and drops the fragment', () => {
    expect(checkImportUrl(' https://example.com/a#method ').toString()).toBe(
      'https://example.com/a',
    )
  })

  test.each([
    ['not a link', IMPORT_ERRORS.notALink],
    ['ftp://example.com/x', IMPORT_ERRORS.notWeb],
    ['javascript:alert(1)', IMPORT_ERRORS.notWeb],
    ['http://localhost:3000/', IMPORT_ERRORS.private],
    ['http://127.0.0.1/', IMPORT_ERRORS.private],
    ['http://10.0.0.5/', IMPORT_ERRORS.private],
    ['http://172.20.1.1/', IMPORT_ERRORS.private],
    ['http://192.168.1.1/', IMPORT_ERRORS.private],
    ['http://169.254.169.254/latest/meta-data', IMPORT_ERRORS.private],
    ['http://[::1]/', IMPORT_ERRORS.private],
    ['http://[fd00::1]/', IMPORT_ERRORS.private],
    ['http://intranet/', IMPORT_ERRORS.private],
    ['http://printer.local/', IMPORT_ERRORS.private],
    ['https://user:pw@example.com/', IMPORT_ERRORS.private],
  ])('refuses %s', (raw, expected) => {
    expect(() => checkImportUrl(raw)).toThrow(
      expect.objectContaining({ data: expected }),
    )
  })

  test('does not mistake a public address in the 172 range for private', () => {
    expect(() => checkImportUrl('http://172.67.1.1/')).not.toThrow()
  })
})

describe('durationMinutes', () => {
  test.each([
    ['PT20M', 20],
    ['PT1H', 60],
    ['PT1H30M', 90],
    ['P0DT0H45M', 45],
    ['PT90S', 2],
    ['P1D', 1440],
  ])('reads %s as %d minutes', (text, expected) => {
    expect(durationMinutes(text)).toBe(expected)
  })

  test('ignores nonsense and zero', () => {
    expect(durationMinutes('20 minutes')).toBeUndefined()
    expect(durationMinutes('PT0M')).toBeUndefined()
    expect(durationMinutes(20)).toBeUndefined()
  })
})

describe('servingsFrom', () => {
  test.each([
    [4, 4],
    ['4', 4],
    ['Serves 4-6', 4],
    [['6', '6 servings'], 6],
    ['Makes 24 cookies', 24],
  ])('reads %j as %d', (value, expected) => {
    expect(servingsFrom(value)).toBe(expected)
  })

  test('gives up rather than guess', () => {
    expect(servingsFrom('a crowd')).toBeUndefined()
    expect(servingsFrom('500')).toBeUndefined()
    expect(servingsFrom(undefined)).toBeUndefined()
  })
})

describe('decodeEntities', () => {
  test('decodes named, decimal and hex entities', () => {
    expect(decodeEntities('Mac &amp; cheese &#8211; &#x2019;s &frac12;')).toBe(
      'Mac & cheese – ’s ½',
    )
  })

  test('leaves unknown entities alone', () => {
    expect(decodeEntities('&bogus; &#0;')).toBe('&bogus; &#0;')
  })
})

describe('findRecipeJsonLd', () => {
  test('finds a recipe inside an @graph next to other things', () => {
    const html = page({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Example' },
        { '@type': 'BreadcrumbList' },
        { ...BOBOTIE, '@context': undefined },
      ],
    })
    expect(findRecipeJsonLd(html)?.['name']).toBe('Bobotie')
  })

  test('finds a recipe whose @type is a list', () => {
    const html = page({ ...BOBOTIE, '@type': ['Recipe', 'NewsArticle'] })
    expect(findRecipeJsonLd(html)?.['name']).toBe('Bobotie')
  })

  test('skips a broken block and reads the next one', () => {
    const html = `<script type="application/ld+json">{ not json</script>${page(BOBOTIE)}`
    expect(findRecipeJsonLd(html)?.['name']).toBe('Bobotie')
  })

  test('returns null for a page with no recipe', () => {
    expect(findRecipeJsonLd(page({ '@type': 'Article' }))).toBeNull()
    expect(findRecipeJsonLd('<html></html>')).toBeNull()
  })
})

describe('recipeFromHtml', () => {
  test('reads every field Mealy keeps', () => {
    expect(recipeFromHtml(page(BOBOTIE), PAGE)).toEqual({
      title: 'Bobotie',
      description: 'Spiced mince baked under a savoury egg custard.',
      servings: 6,
      prepTimeMinutes: 20,
      cookTimeMinutes: 60,
      tags: ['dinner', 'south african', 'mince', 'curry', 'comfort food'],
      ingredients: [
        { name: 'beef mince', quantity: 1, unit: 'kg' },
        {
          name: 'onions',
          quantity: 2,
          unit: 'item',
          note: 'finely chopped',
        },
        { name: 'medium curry powder', quantity: 2, unit: 'tbsp' },
        { name: 'Salt', unit: 'none', note: 'to taste' },
      ],
      steps: ['Fry the onions until soft.', 'Add the mince and brown it.'],
      sourceUrl: 'https://example.com/recipes/bobotie?ref=feed',
    })
  })

  test('flattens sections of steps', () => {
    const recipe = recipeFromHtml(
      page({
        ...BOBOTIE,
        recipeInstructions: [
          {
            '@type': 'HowToSection',
            name: 'Filling',
            itemListElement: [
              { '@type': 'HowToStep', text: 'Fry.' },
              { '@type': 'HowToStep', text: 'Simmer.' },
            ],
          },
          {
            '@type': 'HowToSection',
            name: 'Topping',
            itemListElement: [{ '@type': 'HowToStep', text: 'Bake.' }],
          },
        ],
      }),
      PAGE,
    )
    expect(recipe.steps).toEqual(['Fry.', 'Simmer.', 'Bake.'])
  })

  test('splits a method written as one block of HTML', () => {
    const recipe = recipeFromHtml(
      page({
        ...BOBOTIE,
        recipeInstructions: '<p>Fry &amp; stir.</p><p>Bake.</p>',
      }),
      PAGE,
    )
    expect(recipe.steps).toEqual(['Fry & stir.', 'Bake.'])
  })

  test('works out cooking time from the total when it is missing', () => {
    const recipe = recipeFromHtml(
      page({ ...BOBOTIE, cookTime: undefined, totalTime: 'PT1H30M' }),
      PAGE,
    )
    expect(recipe.cookTimeMinutes).toBe(70)
  })

  test('leaves out what the page does not say', () => {
    const recipe = recipeFromHtml(
      page({ '@type': 'Recipe', name: 'Toast' }),
      PAGE,
    )
    expect(recipe).toEqual({
      title: 'Toast',
      tags: [],
      ingredients: [],
      steps: [],
      sourceUrl: PAGE.toString(),
    })
  })

  test('keeps tags short and few', () => {
    const recipe = recipeFromHtml(
      page({
        ...BOBOTIE,
        keywords:
          'a, b, c, d, e, f, g, a keyword far too long to be a useful tag',
      }),
      PAGE,
    )
    expect(recipe.tags).toHaveLength(6)
    expect(recipe.tags.every((tag) => tag.length <= 24)).toBe(true)
  })

  test('refuses a page with no recipe on it', () => {
    expect(() => recipeFromHtml(page({ '@type': 'Article' }), PAGE)).toThrow(
      expect.objectContaining({ data: IMPORT_ERRORS.noRecipe }),
    )
  })
})

function respond(
  body: string,
  init: ResponseInit & { headers?: Record<string, string> } = {},
) {
  return new Response(body, {
    status: 200,
    ...init,
    headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers },
  })
}

describe('importRecipe', () => {
  test('fetches the page and reads it', async () => {
    const seen: string[] = []
    const recipe = await importRecipe(PAGE.toString(), async (url) => {
      seen.push(url)
      return respond(page(BOBOTIE))
    })
    expect(recipe.title).toBe('Bobotie')
    expect(seen).toEqual([PAGE.toString()])
  })

  test('follows a redirect to another public page', async () => {
    const seen: string[] = []
    const recipe = await importRecipe(
      'https://short.example/b',
      async (url) => {
        seen.push(url)
        return url === 'https://short.example/b'
          ? respond('', { status: 301, headers: { location: PAGE.toString() } })
          : respond(page(BOBOTIE))
      },
    )
    expect(recipe.title).toBe('Bobotie')
    expect(seen).toEqual(['https://short.example/b', PAGE.toString()])
  })

  test('never fetches a private address a redirect points at', async () => {
    const seen: string[] = []
    const error = await importRecipe(PAGE.toString(), async (url) => {
      seen.push(url)
      return respond('', {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest' },
      })
    }).catch((e: unknown) => e)
    expect(message(error)).toBe(IMPORT_ERRORS.private)
    expect(seen).toEqual([PAGE.toString()])
  })

  test('gives up on a redirect loop', async () => {
    const error = await importRecipe(PAGE.toString(), async () =>
      respond('', { status: 302, headers: { location: PAGE.toString() } }),
    ).catch((e: unknown) => e)
    expect(message(error)).toBe(IMPORT_ERRORS.unreachable)
  })

  test('explains a page that will not load', async () => {
    const failed = await importRecipe(PAGE.toString(), async () => {
      throw new TypeError('network down')
    }).catch((e: unknown) => e)
    expect(message(failed)).toBe(IMPORT_ERRORS.unreachable)

    const missing = await importRecipe(PAGE.toString(), async () =>
      respond('nope', { status: 404 }),
    ).catch((e: unknown) => e)
    expect(message(missing)).toBe(IMPORT_ERRORS.unreachable)
  })

  test('says so when a site turns automated readers away', async () => {
    for (const status of [402, 403]) {
      const error = await importRecipe(PAGE.toString(), async () =>
        respond('', { status }),
      ).catch((e: unknown) => e)
      expect(message(error)).toBe(IMPORT_ERRORS.blocked)
    }
  })

  test('refuses something that is not a web page', async () => {
    const error = await importRecipe(PAGE.toString(), async () =>
      respond('%PDF', { headers: { 'content-type': 'application/pdf' } }),
    ).catch((e: unknown) => e)
    expect(message(error)).toBe(IMPORT_ERRORS.notHtml)
  })

  test('stops reading a page that is too large', async () => {
    const huge = 'x'.repeat(6 * 1024 * 1024)
    const error = await importRecipe(PAGE.toString(), async () =>
      respond(huge),
    ).catch((e: unknown) => e)
    expect(message(error)).toBe(IMPORT_ERRORS.tooBig)
  })
})
