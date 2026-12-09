import { Link, createFileRoute } from '@tanstack/react-router'
import { BookOpen, Unlink } from 'lucide-react'
import { AppHeader } from '../../../../components/app-header'
import { EmptyState } from '../../../../components/ui/empty-state'
import { PageHeader } from '../../../../components/ui/page-header'
import { SkeletonList } from '../../../../components/ui/skeleton'
import { buttonClass } from '../../../../components/ui/button'
import { RecipeCard } from '../../../../components/recipe-card'
import { useKitchen } from '../../../../hooks/use-sharing'
import type { Id } from '../../../../../convex/_generated/dataModel'

export const Route = createFileRoute('/_app/explore/kitchens/$id')({
  component: KitchenScreen,
})

/** One linked kitchen's shared recipes, A to Z. */
function KitchenScreen() {
  const { id } = Route.useParams()
  const kitchen = useKitchen(id as Id<'households'>)

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-4 pt-4 pb-nav">
        {kitchen === undefined ? (
          <SkeletonList rows={3} />
        ) : kitchen === null ? (
          <EmptyState
            icon={Unlink}
            title="You are not linked with that kitchen"
            body="They may have unlinked, or the link was never made."
            action={
              <Link to="/explore" className={buttonClass('secondary', 'md')}>
                Back to Explore
              </Link>
            }
          />
        ) : (
          <>
            <PageHeader
              title={kitchen.name}
              meta={
                kitchen.recipes.length === 1
                  ? '1 shared recipe'
                  : `${kitchen.recipes.length} shared recipes`
              }
            />
            {kitchen.recipes.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title="Nothing shared yet"
                body="When they add a recipe, it shows up here."
              />
            ) : (
              <ul className="grid gap-3 lg:grid-cols-2">
                {kitchen.recipes.map((recipe) => (
                  <li key={recipe._id}>
                    <Link
                      to="/explore/recipes/$id"
                      params={{ id: recipe._id }}
                      className="block rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-basil-700"
                    >
                      <RecipeCard recipe={recipe} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>
    </>
  )
}
