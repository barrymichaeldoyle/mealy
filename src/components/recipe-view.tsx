import { useState, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Card } from './ui/card'
import { Chip } from './ui/chip'
import { ListRow, ListRows } from './ui/list-row'
import { formatEquivalent, formatRecipeQuantity } from '../lib/units'
import { useChosenUnits } from '../hooks/use-household'
import { cn } from '../lib/cn'
import type { Doc } from '../../convex/_generated/dataModel'

type RecipeLike = Pick<
  Doc<'recipes'>,
  | 'title'
  | 'description'
  | 'servings'
  | 'prepTimeMinutes'
  | 'cookTimeMinutes'
  | 'tags'
  | 'ingredients'
  | 'steps'
>

/**
 * A recipe as it is read and cooked from. Your own recipe page and a
 * linked kitchen's both render this, so a shared recipe looks exactly like
 * one of yours, minus what you cannot do to it. The slots carry the
 * difference: Edit or a star beside the title, a source line under it, and
 * the actions at the foot.
 *
 * Cook mode: this gets read from a metre away with floury hands, so the
 * type runs a size up and the method column is capped at about 34ch.
 */
export function RecipeView({
  recipe,
  initialServings,
  aside,
  byline,
  notice,
  actions,
}: {
  recipe: RecipeLike
  /** What the plan scaled this meal to, when it came from the plan. */
  initialServings?: number | undefined
  aside?: ReactNode
  byline?: ReactNode
  notice?: ReactNode
  actions?: ReactNode
}) {
  const chosenUnits = useChosenUnits()
  const [servings, setServings] = useState<number | null>(null)

  const totalTime =
    (recipe.prepTimeMinutes ?? 0) + (recipe.cookTimeMinutes ?? 0)
  const meta = [
    recipe.prepTimeMinutes ? `prep ${recipe.prepTimeMinutes} min` : null,
    recipe.cookTimeMinutes ? `cook ${recipe.cookTimeMinutes} min` : null,
    totalTime > 0 ? `${totalTime} min total` : null,
    `written for ${recipe.servings}`,
  ]
    .filter(Boolean)
    .join(' · ')

  const cooking = servings ?? initialServings ?? recipe.servings
  const scale = cooking / recipe.servings

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif text-display font-semibold text-ink-900">
            {recipe.title}
          </h1>
          <p className="mt-1 text-meta font-medium text-ink-400 tabular-nums">
            {meta}
          </p>
          {byline}
        </div>
        {aside}
      </div>

      {notice}

      {recipe.description && (
        <p className="mt-3 max-w-[34ch] text-cook text-ink-600">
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

      <section aria-labelledby="ingredients" className="mt-8">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="ingredients"
            className="font-serif text-title font-medium text-ink-900"
          >
            Ingredients
          </h2>
          <ServingsStepper
            value={cooking}
            onChange={(next) => setServings(next)}
          />
        </div>
        {scale !== 1 && (
          <p className="mt-2 text-meta text-ink-400">
            Scaled from {recipe.servings}.
          </p>
        )}
        <Card className="mt-3 overflow-hidden">
          {recipe.ingredients.length === 0 ? (
            <p className="px-4 py-4 text-body text-ink-400">
              No ingredients listed.
            </p>
          ) : (
            <ListRows>
              {recipe.ingredients.map((ingredient, index) => {
                const quantity =
                  ingredient.quantity === undefined
                    ? undefined
                    : ingredient.quantity * scale
                const equivalent = formatEquivalent(
                  quantity,
                  ingredient.unit,
                  chosenUnits,
                )
                return (
                  <ListRow key={index} className="justify-between">
                    <span className="text-cook text-ink-900">
                      {ingredient.name}
                      {ingredient.note && (
                        <span className="text-ink-400">
                          , {ingredient.note}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-cook font-semibold text-ink-600 tabular-nums">
                        {formatRecipeQuantity(quantity, ingredient.unit)}
                      </span>
                      {equivalent && (
                        <span className="block text-meta text-ink-400 tabular-nums">
                          {equivalent}
                        </span>
                      )}
                    </span>
                  </ListRow>
                )
              })}
            </ListRows>
          )}
        </Card>
      </section>

      <section aria-labelledby="method" className="mt-10">
        <h2
          id="method"
          className="font-serif text-title font-medium text-ink-900"
        >
          Method
        </h2>
        {recipe.steps.length === 0 ? (
          <p className="mt-3 text-body text-ink-400">No steps listed.</p>
        ) : (
          <ol className="mt-4 space-y-6">
            {recipe.steps.map((step, index) => (
              <li key={index} className="flex gap-4">
                <span
                  className="shrink-0 text-title font-semibold text-basil-700 tabular-nums"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <p className="max-w-[34ch] text-cook text-ink-900">{step}</p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {actions && <div className="mt-12 flex flex-wrap gap-3">{actions}</div>}
    </>
  )
}

/**
 * How many you are cooking for right now, which is not always what the
 * recipe was written for. Scaling lives here rather than in the recipe
 * because it changes per meal, and the plan already tracks it per meal.
 */
function ServingsStepper({
  value,
  onChange,
}: {
  value: number
  onChange: (next: number) => void
}) {
  const step = cn(
    'flex size-11 items-center justify-center rounded-btn text-ink-600',
    'transition-colors duration-150 ease-out hover:bg-paper-200',
    'disabled:opacity-40 disabled:hover:bg-transparent',
    'focus-visible:outline-2 focus-visible:-outline-offset-2',
    'focus-visible:outline-basil-700',
  )
  return (
    <div className="flex shrink-0 items-center rounded-btn border border-line bg-paper-50">
      <button
        type="button"
        aria-label="Cook for fewer"
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
        className={step}
      >
        <Minus className="size-4" aria-hidden="true" />
      </button>
      {/*
       * The number needs saying out loud, since the buttons beside it only
       * say which way they go.
       */}
      <span className="px-1 text-meta font-semibold text-ink-900 tabular-nums">
        serves <span className="text-body">{value}</span>
      </span>
      <button
        type="button"
        aria-label="Cook for more"
        disabled={value >= 100}
        onClick={() => onChange(value + 1)}
        className={step}
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}
