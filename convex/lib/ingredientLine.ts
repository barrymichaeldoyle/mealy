import type { Unit } from './units'

/**
 * Turns one written ingredient line, as recipe sites publish them, into the
 * shape Mealy stores: "500g beef mince, browned" becomes 500 g of "beef
 * mince" with the note "browned".
 *
 * It is a best guess for a form someone checks before saving, not a parser
 * that must be right. When it cannot find an amount, the whole line becomes
 * the name with no quantity, which is what a person would type for "salt to
 * taste" anyway. It never invents a unit: a number with no unit after it is
 * a count ("2 onions"), and centilitres and decilitres are converted to
 * millilitres because Mealy has no unit for them.
 */
export type ParsedIngredient = {
  name: string
  quantity?: number
  unit: Unit
  note?: string
}

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 1 / 4,
  '½': 1 / 2,
  '¾': 3 / 4,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅕': 1 / 5,
  '⅖': 2 / 5,
  '⅗': 3 / 5,
  '⅘': 4 / 5,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 1 / 8,
  '⅜': 3 / 8,
  '⅝': 5 / 8,
  '⅞': 7 / 8,
}

/** Written unit, lower case, to Mealy's unit and a factor into it. */
const UNIT_WORDS: Record<string, [Unit, number]> = {
  g: ['g', 1],
  gr: ['g', 1],
  gram: ['g', 1],
  grams: ['g', 1],
  gramme: ['g', 1],
  grammes: ['g', 1],
  kg: ['kg', 1],
  kgs: ['kg', 1],
  kilo: ['kg', 1],
  kilos: ['kg', 1],
  kilogram: ['kg', 1],
  kilograms: ['kg', 1],
  kilogramme: ['kg', 1],
  kilogrammes: ['kg', 1],
  oz: ['oz', 1],
  ounce: ['oz', 1],
  ounces: ['oz', 1],
  lb: ['lb', 1],
  lbs: ['lb', 1],
  pound: ['lb', 1],
  pounds: ['lb', 1],
  ml: ['ml', 1],
  millilitre: ['ml', 1],
  millilitres: ['ml', 1],
  milliliter: ['ml', 1],
  milliliters: ['ml', 1],
  cl: ['ml', 10],
  centilitre: ['ml', 10],
  centilitres: ['ml', 10],
  centiliter: ['ml', 10],
  centiliters: ['ml', 10],
  dl: ['ml', 100],
  decilitre: ['ml', 100],
  decilitres: ['ml', 100],
  deciliter: ['ml', 100],
  deciliters: ['ml', 100],
  l: ['l', 1],
  litre: ['l', 1],
  litres: ['l', 1],
  liter: ['l', 1],
  liters: ['l', 1],
  tsp: ['tsp', 1],
  tsps: ['tsp', 1],
  teaspoon: ['tsp', 1],
  teaspoons: ['tsp', 1],
  tbsp: ['tbsp', 1],
  tbsps: ['tbsp', 1],
  tbs: ['tbsp', 1],
  tbl: ['tbsp', 1],
  tablespoon: ['tbsp', 1],
  tablespoons: ['tbsp', 1],
  cup: ['cup', 1],
  cups: ['cup', 1],
  'fl oz': ['fl oz', 1],
  'fl. oz': ['fl oz', 1],
  'fl. oz.': ['fl oz', 1],
  floz: ['fl oz', 1],
  'fluid ounce': ['fl oz', 1],
  'fluid ounces': ['fl oz', 1],
  pint: ['pint', 1],
  pints: ['pint', 1],
  pt: ['pint', 1],
  tin: ['tin', 1],
  tins: ['tin', 1],
  can: ['tin', 1],
  cans: ['tin', 1],
  pack: ['pack', 1],
  packs: ['pack', 1],
  packet: ['pack', 1],
  packets: ['pack', 1],
  pkt: ['pack', 1],
}

// Longest first, so "fluid ounces" wins over "fl" and "tbsp" over "t".
const UNIT_PATTERN = Object.keys(UNIT_WORDS)
  .toSorted((a, b) => b.length - a.length)
  .map((word) => word.replaceAll('.', '\\.'))
  .join('|')

const NUMBER = String.raw`\d+(?:[.,]\d+)?`
const FRACTION_CHARS = Object.keys(UNICODE_FRACTIONS).join('')
/** "1 1/2", "1½", "1/2", "½", "1.5", "1,5" or "2". */
const AMOUNT = String.raw`(?:\d+\s*[${FRACTION_CHARS}]|\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|[${FRACTION_CHARS}]|${NUMBER})`

const LEADING = new RegExp(
  String.raw`^(${AMOUNT})(?:\s*(?:-|–|to)\s*(${AMOUNT}))?\s*(?:x\s+)?`,
  'i',
)
const UNIT_AFTER = new RegExp(
  String.raw`^(${UNIT_PATTERN})(?=$|[\s.,;:)(])\.?\s*`,
  'i',
)

/** "1 1/2", "1½", "½", "1,5" and the rest, as a number. */
export function parseAmount(text: string): number | undefined {
  const cleaned = text.trim()
  const mixedUnicode = /^(\d+)\s*([^\d\s])$/.exec(cleaned)
  if (mixedUnicode) {
    const fraction = UNICODE_FRACTIONS[mixedUnicode[2] ?? '']
    if (fraction !== undefined) {
      return Number(mixedUnicode[1]) + fraction
    }
  }
  const unicode = UNICODE_FRACTIONS[cleaned]
  if (unicode !== undefined) {
    return unicode
  }
  const mixed = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(cleaned)
  if (mixed) {
    const denominator = Number(mixed[3])
    return denominator === 0
      ? undefined
      : Number(mixed[1]) + Number(mixed[2]) / denominator
  }
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(cleaned)
  if (fraction) {
    const denominator = Number(fraction[2])
    return denominator === 0 ? undefined : Number(fraction[1]) / denominator
  }
  if (new RegExp(`^${NUMBER}$`).test(cleaned)) {
    return Number(cleaned.replace(',', '.'))
  }
  return undefined
}

function tidy(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '')
    .trim()
}

/** Brackets taken off the outside, however many layers a site wraps. */
function unwrap(text: string): string {
  let inner = tidy(text)
  while (/^\(.*\)$/.test(inner) && balanced(inner.slice(1, -1))) {
    inner = tidy(inner.slice(1, -1))
  }
  return inner
}

function balanced(text: string): boolean {
  let depth = 0
  for (const char of text) {
    depth += char === '(' ? 1 : char === ')' ? -1 : 0
    if (depth < 0) {
      return false
    }
  }
  return depth === 0
}

/** Each top-level bracketed group out of `text`, and what is left. */
function takeBrackets(text: string): { rest: string; groups: string[] } {
  const groups: string[] = []
  let rest = ''
  let depth = 0
  let group = ''
  for (const char of text) {
    if (char === '(') {
      depth += 1
      if (depth === 1) {
        group = ''
        rest += ' '
        continue
      }
    } else if (char === ')' && depth > 0) {
      depth -= 1
      if (depth === 0) {
        groups.push(group)
        continue
      }
    }
    if (depth > 0) {
      group += char
    } else {
      rest += char
    }
  }
  if (depth > 0) {
    // An unclosed bracket: keep what followed it as a note anyway.
    groups.push(group)
  }
  return { rest, groups }
}

/**
 * Notes that only meant something on the source page: pointers to its
 * footnotes, and the cost per ingredient some budget sites print.
 */
const PAGE_ONLY = [/^(?:see\s+)?notes?\s*\d*$/i, /^[$£€]\s?\d+(?:[.,]\d+)?$/]

/** Splits "onion, finely chopped (about 1 cup)" into name and note. */
function splitNote(text: string): { name: string; note?: string } {
  const { rest, groups } = takeBrackets(text)
  const notes = groups.map(unwrap)
  let name = rest
  const comma = name.indexOf(',')
  if (comma > 0) {
    notes.unshift(name.slice(comma + 1))
    name = name.slice(0, comma)
  }
  const note = tidy(
    notes
      .map(tidy)
      .filter(
        (part) => part && !PAGE_ONLY.some((pattern) => pattern.test(part)),
      )
      .join(', '),
  )
  const cleanName = tidy(name.replace(/^of\s+/i, ''))
  return note ? { name: cleanName, note } : { name: cleanName }
}

function rounded(quantity: number): number {
  return Math.round(quantity * 1000) / 1000
}

export function parseIngredientLine(line: string): ParsedIngredient {
  const text = tidy(line.replace(/ /g, ' '))
  const leading = LEADING.exec(text)
  const first = leading ? parseAmount(leading[1] ?? '') : undefined

  if (!leading || first === undefined || first <= 0) {
    const { name, note } = splitNote(text)
    return note ? { name, unit: 'none', note } : { name, unit: 'none' }
  }

  let rest = text.slice(leading[0].length)
  const notes: string[] = []
  // A range keeps its upper end in the note, so "2 to 3 cloves" is not
  // quietly rounded down without saying so.
  if (leading[2]) {
    notes.push(`${leading[1]?.trim()} to ${leading[2].trim()}`)
  }

  let unit: Unit = 'item'
  let factor = 1
  const unitMatch = UNIT_AFTER.exec(rest)
  if (unitMatch) {
    const entry = UNIT_WORDS[(unitMatch[1] ?? '').toLowerCase()]
    if (entry) {
      ;[unit, factor] = entry
      rest = rest.slice(unitMatch[0].length)
      // "200g / 6 oz chicken": the same amount again in other units.
      rest = rest.replace(
        new RegExp(
          String.raw`^/\s*${AMOUNT}\s*(?:${UNIT_PATTERN})\b\.?\s*`,
          'i',
        ),
        '',
      )
    }
  }

  // "1 x 400g tin tomatoes" and "2 (400g) tins": the count is of tins, and
  // the weight on the tin is worth keeping as a note.
  if (unit === 'item') {
    const packed = new RegExp(
      String.raw`^\(?(${AMOUNT}\s*(?:${UNIT_PATTERN}))\)?\s+(tins?|cans?|packs?|packets?)\b\.?\s*`,
      'i',
    ).exec(rest)
    if (packed) {
      const container = UNIT_WORDS[(packed[2] ?? '').toLowerCase()]
      if (container) {
        notes.push(tidy(packed[1] ?? ''))
        unit = container[0]
        factor = 1
        rest = rest.slice(packed[0].length)
      }
    }
  }

  const { name, note } = splitNote(rest)
  if (note) {
    notes.push(note)
  }
  if (!name) {
    // "2 tbsp" on its own line: better as a name than as nothing.
    return { name: text, unit: 'none' }
  }
  const joined = notes.join(', ')
  return joined
    ? { name, quantity: rounded(first * factor), unit, note: joined }
    : { name, quantity: rounded(first * factor), unit }
}
