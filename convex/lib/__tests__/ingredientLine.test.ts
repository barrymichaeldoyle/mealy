import { describe, expect, test } from 'vitest'
import { parseAmount, parseIngredientLine } from '../ingredientLine'

describe('parseAmount', () => {
  test.each([
    ['2', 2],
    ['1.5', 1.5],
    ['1,5', 1.5],
    ['1/2', 0.5],
    ['1 1/2', 1.5],
    ['½', 0.5],
    ['1½', 1.5],
    ['1 ½', 1.5],
    ['¾', 0.75],
  ])('reads %s as %d', (text, expected) => {
    expect(parseAmount(text)).toBeCloseTo(expected)
  })

  test('refuses a zero denominator and words', () => {
    expect(parseAmount('1/0')).toBeUndefined()
    expect(parseAmount('some')).toBeUndefined()
  })
})

describe('parseIngredientLine', () => {
  test.each([
    ['500g beef mince', { name: 'beef mince', quantity: 500, unit: 'g' }],
    ['500 g beef mince', { name: 'beef mince', quantity: 500, unit: 'g' }],
    ['1 kg potatoes', { name: 'potatoes', quantity: 1, unit: 'kg' }],
    ['2 tbsp olive oil', { name: 'olive oil', quantity: 2, unit: 'tbsp' }],
    ['2 Tbsp. olive oil', { name: 'olive oil', quantity: 2, unit: 'tbsp' }],
    ['1 tablespoon honey', { name: 'honey', quantity: 1, unit: 'tbsp' }],
    ['½ tsp salt', { name: 'salt', quantity: 0.5, unit: 'tsp' }],
    ['1 1/2 cups flour', { name: 'flour', quantity: 1.5, unit: 'cup' }],
    ['2 cups of rice', { name: 'rice', quantity: 2, unit: 'cup' }],
    ['250ml milk', { name: 'milk', quantity: 250, unit: 'ml' }],
    ['2 litres stock', { name: 'stock', quantity: 2, unit: 'l' }],
    ['8 fl oz cream', { name: 'cream', quantity: 8, unit: 'fl oz' }],
    ['1 pint milk', { name: 'milk', quantity: 1, unit: 'pint' }],
    ['1 lb ground beef', { name: 'ground beef', quantity: 1, unit: 'lb' }],
    ['4 oz cheddar', { name: 'cheddar', quantity: 4, unit: 'oz' }],
    ['2 onions', { name: 'onions', quantity: 2, unit: 'item' }],
    ['3 eggs', { name: 'eggs', quantity: 3, unit: 'item' }],
    ['1 can coconut milk', { name: 'coconut milk', quantity: 1, unit: 'tin' }],
    ['1 packet yeast', { name: 'yeast', quantity: 1, unit: 'pack' }],
  ] as const)('reads %s', (line, expected) => {
    expect(parseIngredientLine(line)).toEqual(expected)
  })

  test('converts centilitres and decilitres to millilitres', () => {
    expect(parseIngredientLine('5cl gin')).toEqual({
      name: 'gin',
      quantity: 50,
      unit: 'ml',
    })
    expect(parseIngredientLine('2 dl cream')).toEqual({
      name: 'cream',
      quantity: 200,
      unit: 'ml',
    })
  })

  test('puts what follows a comma, and anything bracketed, in the note', () => {
    expect(parseIngredientLine('1 onion, finely chopped')).toEqual({
      name: 'onion',
      quantity: 1,
      unit: 'item',
      note: 'finely chopped',
    })
    expect(parseIngredientLine('200g spinach (fresh or frozen)')).toEqual({
      name: 'spinach',
      quantity: 200,
      unit: 'g',
      note: 'fresh or frozen',
    })
  })

  test('counts tins, and keeps the weight on the tin as a note', () => {
    expect(parseIngredientLine('1 x 400g tin chopped tomatoes')).toEqual({
      name: 'chopped tomatoes',
      quantity: 1,
      unit: 'tin',
      note: '400g',
    })
    expect(parseIngredientLine('2 (400 g) cans chickpeas, drained')).toEqual({
      name: 'chickpeas',
      quantity: 2,
      unit: 'tin',
      note: '400 g, drained',
    })
  })

  test('takes the low end of a range and says so', () => {
    expect(parseIngredientLine('2-3 garlic cloves')).toEqual({
      name: 'garlic cloves',
      quantity: 2,
      unit: 'item',
      note: '2 to 3',
    })
    expect(parseIngredientLine('1 to 2 tsp chilli flakes')).toEqual({
      name: 'chilli flakes',
      quantity: 1,
      unit: 'tsp',
      note: '1 to 2',
    })
  })

  test('leaves a line with no amount as a name with no quantity', () => {
    expect(parseIngredientLine('Salt and pepper, to taste')).toEqual({
      name: 'Salt and pepper',
      unit: 'none',
      note: 'to taste',
    })
    expect(parseIngredientLine('  fresh coriander  ')).toEqual({
      name: 'fresh coriander',
      unit: 'none',
    })
  })

  test('does not mistake a word starting with a unit for the unit', () => {
    expect(parseIngredientLine('2 large carrots')).toEqual({
      name: 'large carrots',
      quantity: 2,
      unit: 'item',
    })
    expect(parseIngredientLine('3 garlic cloves')).toEqual({
      name: 'garlic cloves',
      quantity: 3,
      unit: 'item',
    })
    expect(parseIngredientLine('1 tomato')).toEqual({
      name: 'tomato',
      quantity: 1,
      unit: 'item',
    })
  })

  test('keeps a bare amount rather than dropping the line', () => {
    expect(parseIngredientLine('2 tbsp')).toEqual({
      name: '2 tbsp',
      unit: 'none',
    })
  })

  test('copes with non-breaking spaces from HTML', () => {
    expect(parseIngredientLine('100 g butter')).toEqual({
      name: 'butter',
      quantity: 100,
      unit: 'g',
    })
  })

  test('reads the nested brackets some sites write', () => {
    expect(
      parseIngredientLine(
        '200g /6 oz  chicken breast or thigh fillets (, thinly sliced (Note 1 tenderise option))',
      ),
    ).toEqual({
      name: 'chicken breast or thigh fillets',
      quantity: 200,
      unit: 'g',
      note: 'thinly sliced (Note 1 tenderise option)',
    })
    expect(
      parseIngredientLine('1 1/2 tbsp peanut oil ((or other cooking oil))'),
    ).toEqual({
      name: 'peanut oil',
      quantity: 1.5,
      unit: 'tbsp',
      note: 'or other cooking oil',
    })
    expect(parseIngredientLine('1  carrot (, julienned)')).toEqual({
      name: 'carrot',
      quantity: 1,
      unit: 'item',
      note: 'julienned',
    })
  })

  test('drops footnote pointers that only make sense on the source page', () => {
    expect(
      parseIngredientLine('200g /6 oz  chow mein noodles  ((Note 2))'),
    ).toEqual({
      name: 'chow mein noodles',
      quantity: 200,
      unit: 'g',
    })
  })

  test('drops the prices budget sites print beside each ingredient', () => {
    expect(parseIngredientLine('2 tsp smoked paprika ($0.17)')).toEqual({
      name: 'smoked paprika',
      quantity: 2,
      unit: 'tsp',
    })
  })

  test('keeps an unclosed bracket as a note', () => {
    expect(parseIngredientLine('2 eggs (beaten')).toEqual({
      name: 'eggs',
      quantity: 2,
      unit: 'item',
      note: 'beaten',
    })
  })
})
