import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { CalendarPlus, FileQuestion, Pencil, Plus } from 'lucide-react'
import { AppHeader } from '../../../components/app-header'
import { EmptyState } from '../../../components/ui/empty-state'
import { SkeletonList } from '../../../components/ui/skeleton'
import { buttonClass } from '../../../components/ui/button'
import { ConfirmButton } from '../../../components/ui/confirm-button'
import { useDeleteRecipe, useRecipe } from '../../../hooks/use-recipes'
import { useAttribution, useSetVisibility } from '../../../hooks/use-sharing'
import { RecipeView } from '../../../components/recipe-view'
import { cn } from '../../../lib/cn'
import { usePlannedDatesForRecipe } from '../../../hooks/use-plan'
import { weekdayLongLabel, type IsoDate } from '../../../lib/dates'
import { useOnlineStatus } from '../../../hooks/use-online-status'
import { useWakeLock } from '../../../hooks/use-wake-lock'
import type { Id } from '../../../../convex/_generated/dataModel'

type RecipeSearch = { servings?: number; created?: boolean }

export const Route = createFileRoute('/_app/recipes/$id/')({
  component: RecipeDetail,
  /*
   * The plan knows you scaled Thursday to six. Without this the recipe page
   * showed the serves-four quantities anyway and left the arithmetic to you,
   * at the stove, with floury hands.
   */
  validateSearch: (search: Record<string, unknown>): RecipeSearch => {
    const servings = Number(search['servings'])
    return {
      ...(Number.isFinite(servings) && servings >= 1 && servings <= 100
        ? { servings }
        : {}),
      // Set by the save that just happened, so the next steps show once.
      ...(search['created'] === true || search['created'] === 'true'
        ? { created: true }
        : {}),
    }
  },
})

function RecipeDetail() {
  const { id } = Route.useParams()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const recipe = useRecipe(id as Id<'recipes'>)
  const deleteRecipe = useDeleteRecipe()
  const online = useOnlineStatus()
  // Cook mode: the screen stays on while a recipe is open.
  useWakeLock(recipe !== undefined && recipe !== null)
  const plannedDates = usePlannedDatesForRecipe(id as Id<'recipes'>)

  if (recipe === undefined) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-3xl px-4 pt-4 pb-nav">
          <SkeletonList rows={3} />
        </main>
      </>
    )
  }

  if (recipe === null) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-3xl px-4 pt-4 pb-nav">
          <EmptyState
            icon={FileQuestion}
            title="That recipe isn’t here"
            body="It may have been deleted."
            action={
              <Link to="/recipes" className={buttonClass('secondary', 'md')}>
                Back to recipes
              </Link>
            }
          />
        </main>
      </>
    )
  }

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-3xl px-4 pt-4 pb-nav">
        {search.created && <JustSaved recipeId={recipe._id} />}
        <RecipeView
          recipe={recipe}
          initialServings={search.servings}
          aside={
            online && (
              <Link
                to="/recipes/$id/edit"
                params={{ id: recipe._id }}
                className={buttonClass('secondary', 'md', 'mt-1 shrink-0')}
              >
                <Pencil className="size-4" aria-hidden="true" />
                Edit
              </Link>
            )
          }
          byline={
            <>
              <CopiedFromLine recipeId={recipe._id} />
              {recipe.sourceUrl && <SourceLine url={recipe.sourceUrl} />}
              <SharingCounts recipe={recipe} />
            </>
          }
          notice={
            !online && (
              <output className="mt-4 block rounded-card border border-line bg-paper-100 px-4 py-3 text-meta font-medium text-ink-600">
                Offline. This is your saved copy, so you can read and cook from
                it. Editing needs a connection.
              </output>
            )
          }
          actions={
            /*
             * What a recipe is for, next to what ends it. Delete used to be
             * the only thing you could do from the bottom of this page.
             */
            <>
              {online && (
                <Link
                  to="/plan"
                  search={{ add: recipe._id }}
                  className={buttonClass('secondary', 'md')}
                >
                  <CalendarPlus className="size-4" aria-hidden="true" />
                  Add to the plan
                </Link>
              )}
              <ConfirmButton
                disabled={!online}
                title="Delete this recipe?"
                description={plannedDescription(recipe.title, plannedDates)}
                confirmLabel="Delete recipe"
                onConfirm={async () => {
                  /*
                   * Leave first. Deleting while still on this route makes
                   * the detail query return null, which swaps this screen
                   * for the "isn't here" empty state and tears down the
                   * confirm sheet before navigate can run, so you stay
                   * stuck there. Replace so Back cannot reopen the dead URL.
                   */
                  const recipeId = recipe._id
                  await navigate({ to: '/recipes', replace: true })
                  await deleteRecipe({ id: recipeId })
                }}
              >
                Delete recipe
              </ConfirmButton>
            </>
          }
        />
        {online && (
          <VisibilityControl
            recipeId={recipe._id}
            visibility={recipe.visibility ?? 'linked'}
          />
        )}
      </main>
    </>
  )
}

/**
 * Where to go now the recipe is saved. Two things people do next: cook it,
 * which means putting it on a day, or keep typing while the book is open.
 * The recipe itself is underneath, so this says what happened and gets out
 * of the way rather than confirming in a dialog.
 */
function JustSaved({ recipeId }: { recipeId: Id<'recipes'> }) {
  return (
    <output className="mb-4 block rounded-card border border-basil-700 bg-basil-100/50 px-5 py-4">
      <p className="font-serif text-title font-medium text-ink-900">
        Saved to your recipes
      </p>
      {/*
       * Two, side by side even on a phone. A third stacked row pushed the
       * recipe itself off the screen, and the way back to all recipes is
       * already in the nav.
       */}
      <div className="mt-3 flex gap-2">
        <Link
          to="/plan"
          search={{ add: recipeId }}
          className={buttonClass('primary', 'md', 'flex-1 whitespace-nowrap')}
        >
          <CalendarPlus className="size-4" aria-hidden="true" />
          Add to the plan
        </Link>
        <Link
          to="/recipes/new"
          className={buttonClass('secondary', 'md', 'flex-1 whitespace-nowrap')}
        >
          <Plus className="size-4" aria-hidden="true" />
          Add another
        </Link>
      </div>
    </output>
  )
}

/**
 * Deleting a recipe takes its planned meals with it. Someone else in the
 * household may have put it on Thursday, so the confirmation says which
 * days go rather than leaving them to find out on the plan.
 */
function plannedDescription(
  title: string,
  dates: string[] | undefined,
): string {
  const base = `“${title}” will be permanently deleted. This cannot be undone.`
  if (!dates || dates.length === 0) {
    return base
  }
  const days = dates.map((date) => weekdayLongLabel(date as IsoDate))
  const listed =
    days.length === 1
      ? days[0]
      : `${days.slice(0, -1).join(', ')} and ${days.at(-1)}`
  return `${base} It is planned for ${listed}, and ${
    days.length === 1 ? 'that meal goes' : 'those meals go'
  } with it.`
}

/** Where an imported recipe came from, as a quiet note under the title. */
function SourceLine({ url }: { url: string }) {
  let host = url
  try {
    host = new URL(url).hostname.replace(/^www\./, '')
  } catch {
    // Show the stored text as it is.
  }
  return (
    <p className="mt-1 text-meta text-ink-400">
      From{' '}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="underline underline-offset-2 hover:text-ink-600"
      >
        {host}
      </a>
    </p>
  )
}

/**
 * "From Sipho's kitchen" on a copy. A link through to the source while you
 * can still read it, plain text once you cannot, and gone with the source.
 */
function CopiedFromLine({ recipeId }: { recipeId: Id<'recipes'> }) {
  const attribution = useAttribution(recipeId)
  if (!attribution) {
    return null
  }
  const label = `From ${attribution.householdName}`
  return (
    <p className="mt-1 text-meta text-ink-400">
      {attribution.readable ? (
        <Link
          to="/explore/recipes/$id"
          params={{ id: attribution.sourceRecipeId }}
          className="underline underline-offset-2 hover:text-ink-600"
        >
          {label}
        </Link>
      ) : (
        label
      )}
    </p>
  )
}

/** Shown only where it means something: never a zero. */
function SharingCounts({
  recipe,
}: {
  recipe: { starCount?: number; copyCount?: number }
}) {
  const parts = [
    recipe.copyCount
      ? `Copied ${recipe.copyCount === 1 ? 'once' : `${recipe.copyCount} times`}`
      : null,
    recipe.starCount
      ? `starred by ${recipe.starCount} ${recipe.starCount === 1 ? 'kitchen' : 'kitchens'}`
      : null,
  ].filter(Boolean)
  if (parts.length === 0) {
    return null
  }
  const text = parts.join(', ')
  return (
    <p className="mt-1 text-meta text-ink-400">
      {text.charAt(0).toUpperCase() + text.slice(1)}
    </p>
  )
}

const VISIBILITY_OPTIONS = [
  {
    value: 'linked',
    label: 'Linked kitchens',
    hint: 'Kitchens you have linked with can read and copy it.',
  },
  {
    value: 'household',
    label: 'Only this kitchen',
    hint: 'Nobody outside your kitchen sees it.',
  },
] as const

/**
 * Who can read this recipe. A quiet control at the foot of the page, not a
 * badge on every card: with no links, both options behave the same.
 */
function VisibilityControl({
  recipeId,
  visibility,
}: {
  recipeId: Id<'recipes'>
  visibility: 'household' | 'linked'
}) {
  const setVisibility = useSetVisibility()
  return (
    <fieldset className="mt-10 border-t border-paper-200 pt-6">
      <legend className="sr-only">Who can see this recipe</legend>
      <p aria-hidden="true" className="text-meta font-semibold text-ink-600">
        Who can see this recipe
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {VISIBILITY_OPTIONS.map((option) => {
          const checked = visibility === option.value
          return (
            <label
              key={option.value}
              className={cn(
                'flex min-h-[44px] cursor-pointer items-center gap-2',
                'rounded-card border px-3',
                'transition-colors duration-150 ease-out',
                checked
                  ? 'border-basil-700 bg-basil-100/40'
                  : 'border-line bg-paper-50 hover:bg-paper-100',
              )}
            >
              <input
                type="radio"
                name="visibility"
                value={option.value}
                checked={checked}
                onChange={() =>
                  void setVisibility({ id: recipeId, visibility: option.value })
                }
                className="size-4 accent-basil-700"
              />
              <span className="text-body text-ink-900">{option.label}</span>
            </label>
          )
        })}
      </div>
      <p className="mt-2 text-meta text-ink-400">
        {VISIBILITY_OPTIONS.find((option) => option.value === visibility)?.hint}
      </p>
    </fieldset>
  )
}
