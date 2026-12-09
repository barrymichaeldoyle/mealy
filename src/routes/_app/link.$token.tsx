import { useState } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { ConvexError } from 'convex/values'
import { CheckCheck, Hourglass, House, Link2, Unlink } from 'lucide-react'
import { AppHeader } from '../../components/app-header'
import { Button, buttonClass } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import { EmptyState } from '../../components/ui/empty-state'
import { SkeletonList } from '../../components/ui/skeleton'
import { useAcceptLink, useLinkInvitePreview } from '../../hooks/use-sharing'
import type { Id } from '../../../convex/_generated/dataModel'

export const Route = createFileRoute('/_app/link/$token')({
  component: LinkScreen,
})

const DEAD_ENDS = {
  unknown: {
    icon: Unlink,
    title: 'That link is not valid',
    body: 'Ask for a fresh link and try again.',
  },
  expired: {
    icon: Hourglass,
    title: 'That link has expired',
    body: 'Links to link kitchens last a week. Ask for a new one.',
  },
  used: {
    icon: CheckCheck,
    title: 'That link has already been used',
    body: 'Each one works once. Ask for a new one.',
  },
  'own-household': {
    icon: House,
    title: 'That link is from your own kitchen',
    body: 'It is meant for someone else. Send it to the kitchen you want to link with.',
  },
} as const

function LinkScreen() {
  const { token } = Route.useParams()
  const preview = useLinkInvitePreview(token)

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-3xl px-4 pt-4 pb-nav">
        {preview === undefined || preview === null ? (
          <SkeletonList rows={2} />
        ) : preview.status === 'already-linked' && preview.kitchen ? (
          <EmptyState
            icon={Link2}
            title={`You are already linked with ${preview.kitchen.name}`}
            body="Nothing to do. Their recipes are in Explore."
            action={
              <Link
                to="/explore/kitchens/$id"
                params={{ id: preview.kitchen.householdId }}
                className={buttonClass('secondary', 'md')}
              >
                See their recipes
              </Link>
            }
          />
        ) : preview.status !== 'valid' || !preview.kitchen ? (
          <EmptyState
            {...DEAD_ENDS[preview.status as keyof typeof DEAD_ENDS]}
            action={
              <Link to="/explore" className={buttonClass('secondary', 'md')}>
                Go to Explore
              </Link>
            }
          />
        ) : (
          <LinkForm token={token} kitchen={preview.kitchen} />
        )}
      </main>
    </>
  )
}

function LinkForm({
  token,
  kitchen,
}: {
  token: string
  kitchen: {
    householdId: Id<'households'>
    name: string
    memberNames: string[]
    recipeCount: number
  }
}) {
  const navigate = useNavigate()
  const accept = useAcceptLink()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const recipes =
    kitchen.recipeCount === 1 ? '1 recipe' : `${kitchen.recipeCount} recipes`

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h1 className="font-serif text-display font-semibold text-ink-900">
          {kitchen.name}
        </h1>
        <p className="mt-1 text-body text-ink-600">
          {kitchen.memberNames.join(' and ')} would like to link kitchens. They
          share {recipes}.
        </p>
      </Card>

      <Card className="p-5">
        <h2 className="font-serif text-title font-medium text-ink-900">
          What linking does
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-body text-ink-600">
          <li>You can each read and copy the other’s recipes.</li>
          <li>Your plans and shopping lists stay your own.</li>
          <li>
            A recipe set to “Only this kitchen” stays private, on either side.
          </li>
          <li>Either of you can unlink at any time.</li>
        </ul>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            variant="accent"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setError(null)
              try {
                await accept({ token })
                await navigate({
                  to: '/explore/kitchens/$id',
                  params: { id: kitchen.householdId },
                })
              } catch (thrown) {
                setError(
                  thrown instanceof ConvexError
                    ? String(thrown.data)
                    : 'Could not link. Check your connection and try again.',
                )
              } finally {
                setBusy(false)
              }
            }}
          >
            <Link2 className="size-4" aria-hidden="true" />
            {busy ? 'Linking…' : `Link with ${kitchen.name}`}
          </Button>
          <Link to="/explore" className={buttonClass('secondary', 'md')}>
            Not now
          </Link>
        </div>
        {error && (
          <p
            role="alert"
            className="mt-3 text-meta font-medium text-danger-text"
          >
            {error}
          </p>
        )}
      </Card>
    </div>
  )
}
