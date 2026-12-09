import { ConvexError } from 'convex/values'
import { parseIngredientLine, type ParsedIngredient } from './ingredientLine'

/*
 * Reading a recipe from a web page. Most recipe sites publish a schema.org
 * Recipe as JSON-LD for search engines, and that is the only thing read
 * here: no scraping of the visible page, which breaks whenever a site
 * redesigns. A page without it gets a plain "no recipe found" rather than a
 * guess.
 *
 * The result is a draft for a person to check, so every field is a best
 * effort and none is required except the title.
 */

export type ImportedRecipe = {
  title: string
  description?: string
  servings?: number
  prepTimeMinutes?: number
  cookTimeMinutes?: number
  tags: string[]
  ingredients: ParsedIngredient[]
  steps: string[]
  sourceUrl: string
}

export const IMPORT_ERRORS = {
  notALink: 'That does not look like a web link.',
  notWeb: 'Only http and https links can be imported.',
  private: 'That link points at a private network address.',
  unreachable: 'Mealy could not open that page. Check the link and try again.',
  blocked:
    'That site does not let apps read its pages, so this one needs typing in.',
  notHtml: 'That link is not a web page.',
  tooBig: 'That page is too large to read.',
  noRecipe:
    'That page has no recipe Mealy can read. Some sites hide theirs, so you may need to type this one in.',
} as const

const MAX_PAGE_BYTES = 5 * 1024 * 1024
const TIMEOUT_MS = 10_000
const MAX_TAGS = 6
const MAX_TAG_LENGTH = 24

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p))) {
    return false
  }
  const [a = 0, b = 0] = parts
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  )
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    (!host.includes('.') && !host.includes(':'))
  ) {
    return true
  }
  if (host.includes(':')) {
    // IPv6: loopback, unspecified, unique local and link local.
    return (
      host === '::1' ||
      host === '::' ||
      /^f[cd][0-9a-f]{2}:/.test(host) ||
      /^fe[89ab][0-9a-f]:/.test(host) ||
      host.startsWith('::ffff:')
    )
  }
  return isPrivateIpv4(host)
}

/**
 * The link as a URL, or a reason to refuse it. The page is fetched from
 * Convex's servers, so a link at a private address is refused rather than
 * letting anyone point the fetch somewhere it should not go.
 */
export function checkImportUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new ConvexError(IMPORT_ERRORS.notALink)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConvexError(IMPORT_ERRORS.notWeb)
  }
  if (url.username || url.password || isPrivateHost(url.hostname)) {
    throw new ConvexError(IMPORT_ERRORS.private)
  }
  url.hash = ''
  return url
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  hellip: '...',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  deg: '°',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  eacute: 'é',
  egrave: 'è',
  ccedil: 'ç',
}

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi,
    (whole, entity: string) => {
      if (entity.startsWith('#')) {
        const code =
          entity[1]?.toLowerCase() === 'x'
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10)
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole
      }
      return NAMED_ENTITIES[entity.toLowerCase()] ?? whole
    },
  )
}

/** Markup out, entities decoded, whitespace collapsed. */
function plain(value: unknown): string {
  if (typeof value !== 'string') {
    return ''
  }
  // Decode twice: some sites encode the markup in their JSON-LD.
  const once = decodeEntities(value.replace(/<[^>]*>/g, ' '))
  return decodeEntities(once.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRecipeNode(node: Record<string, unknown>): boolean {
  const type = node['@type']
  const types = Array.isArray(type) ? type : [type]
  return types.some((t) => typeof t === 'string' && /(^|[/:])Recipe$/.test(t))
}

/** The first Recipe anywhere in the JSON-LD, however a site nests it. */
function findRecipeNode(
  value: unknown,
  depth = 0,
): Record<string, unknown> | null {
  if (depth > 8) {
    return null
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findRecipeNode(item, depth + 1)
      if (found) {
        return found
      }
    }
    return null
  }
  if (!isRecord(value)) {
    return null
  }
  if (isRecipeNode(value)) {
    return value
  }
  for (const key of [
    '@graph',
    'mainEntity',
    'mainEntityOfPage',
    'itemListElement',
    'item',
  ]) {
    const found = findRecipeNode(value[key], depth + 1)
    if (found) {
      return found
    }
  }
  return null
}

export function findRecipeJsonLd(html: string): Record<string, unknown> | null {
  const scripts = html.matchAll(
    /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
  )
  for (const [, body] of scripts) {
    let parsed: unknown
    try {
      parsed = JSON.parse(
        (body ?? '').trim().replace(/^<!\[CDATA\[|\]\]>$/g, ''),
      )
    } catch {
      continue
    }
    const found = findRecipeNode(parsed)
    if (found) {
      return found
    }
  }
  return null
}

/** ISO 8601 durations such as "PT1H30M" or "P0DT0H20M", in whole minutes. */
export function durationMinutes(value: unknown): number | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const match =
    /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(
      value.trim(),
    )
  if (!match) {
    return undefined
  }
  const [, days = '0', hours = '0', minutes = '0', seconds = '0'] = match
  const total =
    Number(days) * 1440 +
    Number(hours) * 60 +
    Number(minutes) +
    Number(seconds) / 60
  const rounded = Math.round(total)
  return rounded > 0 ? rounded : undefined
}

/** "4", 4, "Serves 4-6", ["4", "4 servings"]: the first sensible count. */
export function servingsFrom(value: unknown): number | undefined {
  const values = Array.isArray(value) ? value : [value]
  for (const item of values) {
    const text = typeof item === 'number' ? String(item) : plain(item)
    const match = /\d+/.exec(text)
    if (match) {
      const count = Number(match[0])
      if (count >= 1 && count <= 100) {
        return count
      }
    }
  }
  return undefined
}

function textList(value: unknown): string[] {
  if (typeof value === 'string') {
    return value.split(',')
  }
  if (Array.isArray(value)) {
    return value.flatMap(textList)
  }
  return []
}

function tagsFrom(node: Record<string, unknown>): string[] {
  const tags: string[] = []
  for (const key of ['recipeCategory', 'recipeCuisine', 'keywords']) {
    for (const raw of textList(node[key])) {
      const tag = plain(raw).toLowerCase()
      if (tag && tag.length <= MAX_TAG_LENGTH && !tags.includes(tag)) {
        tags.push(tag)
      }
    }
  }
  return tags.slice(0, MAX_TAGS)
}

/** Steps from a string, HowToStep, HowToSection or any mix of them. */
function stepsFrom(value: unknown, depth = 0): string[] {
  if (depth > 5) {
    return []
  }
  if (typeof value === 'string') {
    // One string holding the whole method, a step per line or paragraph.
    return value
      .split(/<\/p>|<br\s*\/?>|\r?\n/i)
      .map(plain)
      .filter(Boolean)
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => stepsFrom(item, depth + 1))
  }
  if (isRecord(value)) {
    if (value['itemListElement'] !== undefined) {
      return stepsFrom(value['itemListElement'], depth + 1)
    }
    const text = plain(value['text']) || plain(value['name'])
    return text ? [text] : []
  }
  return []
}

function firstString(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value
}

export function recipeFromJsonLd(
  node: Record<string, unknown>,
  pageUrl: URL,
): ImportedRecipe | null {
  const title = plain(firstString(node['name'])).slice(0, 120)
  if (!title) {
    return null
  }

  const ingredientLines = textListOfLines(
    node['recipeIngredient'] ?? node['ingredients'],
  )
  const prep = durationMinutes(node['prepTime'])
  let cook = durationMinutes(node['cookTime'])
  const total = durationMinutes(node['totalTime'])
  if (cook === undefined && total !== undefined && prep !== undefined) {
    cook = total > prep ? total - prep : undefined
  }

  const canonical = typeof node['url'] === 'string' ? node['url'] : ''
  let sourceUrl = pageUrl.toString()
  try {
    const parsed = new URL(canonical, pageUrl)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      sourceUrl = parsed.toString()
    }
  } catch {
    // Keep the page's own address.
  }

  const description = plain(firstString(node['description'])).slice(0, 1000)
  const servings = servingsFrom(node['recipeYield'])

  return {
    title,
    ...(description ? { description } : {}),
    ...(servings !== undefined ? { servings } : {}),
    ...(prep !== undefined ? { prepTimeMinutes: prep } : {}),
    ...(cook !== undefined ? { cookTimeMinutes: cook } : {}),
    tags: tagsFrom(node),
    ingredients: ingredientLines
      .map(parseIngredientLine)
      .filter((ingredient) => ingredient.name.length > 0),
    steps: stepsFrom(node['recipeInstructions']),
    sourceUrl,
  }
}

function textListOfLines(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value]
  return values
    .map((item) =>
      plain(isRecord(item) ? (item['text'] ?? item['name']) : item),
    )
    .filter(Boolean)
}

export function recipeFromHtml(html: string, pageUrl: URL): ImportedRecipe {
  const node = findRecipeJsonLd(html)
  const recipe = node ? recipeFromJsonLd(node, pageUrl) : null
  if (!recipe) {
    throw new ConvexError(IMPORT_ERRORS.noRecipe)
  }
  return recipe
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

async function readCapped(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '0')
  if (declared > MAX_PAGE_BYTES) {
    throw new ConvexError(IMPORT_ERRORS.tooBig)
  }
  if (!response.body) {
    return await response.text()
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    // Chunks arrive in order, so each read waits for the one before.
    // oxlint-disable-next-line no-await-in-loop
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    size += value.byteLength
    if (size > MAX_PAGE_BYTES) {
      await reader.cancel()
      throw new ConvexError(IMPORT_ERRORS.tooBig)
    }
    chunks.push(value)
  }
  const joined = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(joined)
}

const MAX_REDIRECTS = 5

/**
 * Fetch the page at `raw` and read the recipe on it. Redirects are followed
 * by hand so every hop goes through `checkImportUrl`: a public link must not
 * be able to bounce the fetch on to a private address.
 */
export async function importRecipe(
  raw: string,
  fetchFn: Fetch = fetch,
): Promise<ImportedRecipe> {
  let url = checkImportUrl(raw)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let response: Response
      try {
        // Each hop depends on the Location of the one before.
        // oxlint-disable-next-line no-await-in-loop
        response = await fetchFn(url.toString(), {
          signal: controller.signal,
          redirect: 'manual',
          headers: {
            Accept: 'text/html,application/xhtml+xml',
            'User-Agent':
              'Mozilla/5.0 (compatible; MealyRecipeImport/1.0; +https://mealy.barrymichaeldoyle.com)',
          },
        })
      } catch {
        throw new ConvexError(IMPORT_ERRORS.unreachable)
      }

      const location = response.headers.get('location')
      if (response.status >= 300 && response.status < 400 && location) {
        url = checkImportUrl(new URL(location, url).toString())
        continue
      }
      // Some publishers turn away every automated reader. Mealy says so
      // rather than pretending to be a browser to get past them.
      if ([401, 402, 403, 429].includes(response.status)) {
        throw new ConvexError(IMPORT_ERRORS.blocked)
      }
      if (!response.ok) {
        throw new ConvexError(IMPORT_ERRORS.unreachable)
      }
      const type = response.headers.get('content-type') ?? 'text/html'
      if (!/html|xml/i.test(type)) {
        throw new ConvexError(IMPORT_ERRORS.notHtml)
      }
      // oxlint-disable-next-line no-await-in-loop
      return recipeFromHtml(await readCapped(response), url)
    }
    throw new ConvexError(IMPORT_ERRORS.unreachable)
  } finally {
    clearTimeout(timer)
  }
}
