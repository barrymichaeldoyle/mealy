import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronRight, Link2, Star } from 'lucide-react'
import { AppHeader } from '../../../components/app-header'
import { Card } from '../../../components/ui/card'
import { EmptyState } from '../../../components/ui/empty-state'
import { PageHeader } from '../../../components/ui/page-header'
import { SkeletonList } from '../../../components/ui/skeleton'
import { buttonClass } from '../../../components/ui/button'
import { RecipeCard } from '../../../components/recipe-card'
import { useLinks, useStarred } from '../../../hooks/use-sharing'

export const Route = createFileRoute('/_app/explore/')({
  component: ExploreScreen,
})

/**
 * Other kitchens. Linked kitchens sit at the top because for most people
 * they are the whole feature. Nothing here is kept for offline: other
 * people's recipes are read with signal.
 */
function ExploreScreen() {
  const links = useLinks()
  const starred = useStarred()

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-3xl space-y-10 px-4 pt-4 pb-nav">
        <PageHeader
          title="Explore"
          meta="Recipes from the kitchens you have linked with."
        />

        <section aria-labelledby="kitchens-heading">
          <h2
            id="kitchens-heading"
            className="font-serif text-title font-medium text-ink-900"
          >
            Linked kitchens
          </h2>
          {links === undefined ? (
            <SkeletonList rows={2} />
          ) : !links || links.kitchens.length === 0 ? (
            <EmptyState
              icon={Link2}
              title="No linked kitchens yet"
              body="Link with family or friends to read and copy each other’s recipes. Your plans and lists stay your own."
              action={
                <Link
                  to="/household"
                  hash="linked-kitchens"
                  className={buttonClass('primary', 'md')}
                >
                  <Link2 className="size-4" aria-hidden="true" />
                  Link a kitchen
                </Link>
              }
            />
          ) : (
            <ul className="mt-3 space-y-3">
              {links.kitchens.map((kitchen) => (
                <li key={kitchen.householdId}>
                  <Link
                    to="/explore/kitchens/$id"
                    params={{ id: kitchen.householdId }}
                    className="block rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-basil-700"
                  >
                    <Card className="flex items-center gap-3 px-5 py-4 transition-colors duration-150 ease-out hover:border-paper-300">
                      <span className="min-w-0 flex-1">
                        <span className="block font-serif text-title font-medium text-ink-900">
                          {kitchen.name}
                        </span>
                        <span className="mt-1 block text-meta font-medium text-ink-400">
                          {kitchen.memberNames.join(', ')} ·{' '}
                          {kitchen.recipeCount === 1
                            ? '1 recipe'
                            : `${kitchen.recipeCount} recipes`}
                        </span>
                      </span>
                      <ChevronRight
                        className="size-5 shrink-0 text-ink-400"
                        aria-hidden="true"
                      />
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="starred-heading">
          <h2
            id="starred-heading"
            className="font-serif text-title font-medium text-ink-900"
          >
            Starred
          </h2>
          {starred === undefined ? (
            <SkeletonList rows={2} />
          ) : starred.length === 0 ? (
            <p className="mt-2 flex items-center gap-2 text-body text-ink-400">
              <Star className="size-4 shrink-0" aria-hidden="true" />
              Nothing starred yet. Star a recipe to keep it here without copying
              it.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {starred.map(({ recipe, kitchenName }) => (
                <li key={recipe._id}>
                  <Link
                    to="/explore/recipes/$id"
                    params={{ id: recipe._id }}
                    className="block rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-basil-700"
                  >
                    <RecipeCard recipe={recipe} kitchenName={kitchenName} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  )
}
