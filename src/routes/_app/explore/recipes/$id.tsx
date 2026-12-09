import { useEffect, useState } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { ConvexError } from 'convex/values'
import { CalendarPlus, Copy, FileQuestion, Star } from 'lucide-react'
import { AppHeader } from '../../../../components/app-header'
import { Button, buttonClass } from '../../../../components/ui/button'
import { EmptyState } from '../../../../components/ui/empty-state'
import { SkeletonList } from '../../../../components/ui/skeleton'
import { RecipeView } from '../../../../components/recipe-view'
import {
  useCopyRecipe,
  useSharedRecipe,
  useStar,
  useUnstar,
} from '../../../../hooks/use-sharing'
import { cn } from '../../../../lib/cn'
import type { Id } from '../../../../../convex/_generated/dataModel'

export const Route = createFileRoute('/_app/explore/recipes/$id')({
  component: SharedRecipeScreen,
})

/**
 * Another kitchen's recipe, read-only. It renders through the same view as
 * your own, so it looks the same, minus Edit and Delete. What you can do
 * with it: plan it, copy it, or star it.
 */
function SharedRecipeScreen() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const shared = useSharedRecipe(id as Id<'recipes'>)
  const copy = useCopyRecipe()
  const star = useStar()
  const unstar = useUnstar()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'plan' | 'copy' | null>(null)

  // Your own recipe has a real page, with Edit on it.
  const owned = shared?.owned === true
  useEffect(() => {
    if (owned) {
      void navigate({ to: '/recipes/$id', params: { id }, replace: true })
    }
  }, [owned, id, navigate])

  if (shared === undefined || owned) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-3xl px-4 pt-4 pb-nav">
          <SkeletonList rows={3} />
        </main>
      </>
    )
  }

  if (shared === null) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-3xl px-4 pt-4 pb-nav">
          <EmptyState
            icon={FileQuestion}
            title="You cannot see that recipe"
            body="It may have been deleted or made private, or the kitchens are no longer linked."
            action={
              <Link to="/explore" className={buttonClass('secondary', 'md')}>
                Back to Explore
              </Link>
            }
          />
        </main>
      </>
    )
  }

  const { recipe, kitchenName, starred, copyId } = shared

  async function run(kind: 'plan' | 'copy') {
    setBusy(kind)
    setError(null)
    try {
      if (kind === 'plan') {
        /*
         * Plans only ever point at your own recipes, so planning this one
         * copies it first, or reuses the copy you already have.
         */
        const mine = await copy({ id: recipe._id, reuse: true })
        await navigate({ to: '/plan', search: { add: mine } })
      } else {
        const mine = await copy({ id: recipe._id })
        await navigate({ to: '/recipes/$id', params: { id: mine } })
      }
    } catch (thrown) {
      setError(
        thrown instanceof ConvexError
          ? String(thrown.data)
          : 'That did not work. Check your connection and try again.',
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-3xl px-4 pt-4 pb-nav">
        <RecipeView
          recipe={recipe}
          aside={
            <button
              type="button"
              aria-pressed={starred}
              onClick={() => void (starred ? unstar : star)({ id: recipe._id })}
              className={cn(
                buttonClass('secondary', 'md', 'mt-1 shrink-0'),
                starred && 'border-basil-700 bg-basil-100 text-basil-800',
              )}
            >
              <Star
                className={cn('size-4', starred && 'fill-current')}
                aria-hidden="true"
              />
              {starred ? 'Starred' : 'Star'}
            </button>
          }
          byline={
            <p className="mt-1 text-meta text-ink-400">
              From{' '}
              <Link
                to="/explore/kitchens/$id"
                params={{ id: recipe.householdId }}
                className="underline underline-offset-2 hover:text-ink-600"
              >
                {kitchenName}
              </Link>
              {copyId && (
                <>
                  {' · '}
                  <Link
                    to="/recipes/$id"
                    params={{ id: copyId }}
                    className="underline underline-offset-2 hover:text-ink-600"
                  >
                    you copied this before
                  </Link>
                </>
              )}
            </p>
          }
          actions={
            <>
              {/* The one loud button here: planning is the point. */}
              <Button
                variant="accent"
                disabled={busy !== null}
                onClick={() => void run('plan')}
              >
                <CalendarPlus className="size-4" aria-hidden="true" />
                {busy === 'plan' ? 'Copying…' : 'Add to the plan'}
              </Button>
              <Button
                variant="secondary"
                disabled={busy !== null}
                onClick={() => void run('copy')}
              >
                <Copy className="size-4" aria-hidden="true" />
                {busy === 'copy'
                  ? 'Copying…'
                  : copyId
                    ? 'Copy again'
                    : 'Copy to my recipes'}
              </Button>
            </>
          }
        />
        {error && (
          <p
            role="alert"
            className="mt-3 text-meta font-medium text-danger-text"
          >
            {error}
          </p>
        )}
        <p className="mt-6 text-meta text-ink-400">
          A copy is yours to change. Later edits on either side do not travel.
        </p>
      </main>
    </>
  )
}
