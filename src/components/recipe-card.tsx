import { Card } from './ui/card'
import { Chip } from './ui/chip'
import type { Doc } from '../../convex/_generated/dataModel'

/**
 * Title-forward, with no thumbnail slot. The MVP has no images, so the card
 * is built to look complete rather than to look like something is missing.
 */
export function RecipeCard({
  recipe,
  needle = '',
  kitchenName,
}: {
  recipe: Doc<'recipes'>
  needle?: string
  /** Whose kitchen it is from, when it is not yours. */
  kitchenName?: string
}) {
  /*
   * Why this one came back. A recipe matching on an ingredient otherwise
   * appears with nothing on the card mentioning the word that was typed,
   * which reads like the search is broken.
   */
  const matchedIngredients =
    needle && !recipe.title.toLowerCase().includes(needle)
      ? recipe.ingredients
          .map((ingredient) => ingredient.name)
          .filter((name) => name.toLowerCase().includes(needle))
      : []
  const totalTime =
    (recipe.prepTimeMinutes ?? 0) + (recipe.cookTimeMinutes ?? 0)
  const meta = [
    kitchenName ?? null,
    totalTime > 0 ? `${totalTime} min` : null,
    `serves ${recipe.servings}`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Card className="px-5 py-4 transition-colors duration-150 ease-out hover:border-paper-300">
      <h2 className="font-serif text-title font-medium text-ink-900">
        {recipe.title}
      </h2>
      <p className="mt-1 text-meta font-medium text-ink-400 tabular-nums">
        {meta}
      </p>
      {matchedIngredients.length > 0 && (
        <p className="mt-1 text-meta text-basil-700">
          has {matchedIngredients.join(', ')}
        </p>
      )}
      {recipe.description && (
        <p className="mt-2 line-clamp-2 text-body text-ink-600">
          {recipe.description}
        </p>
      )}
      {recipe.tags.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {recipe.tags.map((tag) => (
            <li key={tag}>
              <Chip>{tag}</Chip>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
