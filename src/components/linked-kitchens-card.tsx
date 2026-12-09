import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ConvexError } from 'convex/values'
import { Check, Copy, Link2, Share2 } from 'lucide-react'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { ConfirmButton } from './ui/confirm-button'
import {
  useCreateLinkInvite,
  useLinks,
  useRevokeLinkInvite,
  useUnlink,
} from '../hooks/use-sharing'

function linkUrl(token: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  return `${origin}/link/${token}`
}

/**
 * Linking with another kitchen: you each read the other's recipes, and
 * nothing else moves. It sits next to "Invite someone" on purpose, because
 * the two are easy to confuse and the copy has to say which is which.
 */
export function LinkedKitchensCard() {
  const links = useLinks()
  const createInvite = useCreateLinkInvite()
  const revokeInvite = useRevokeLinkInvite()
  const unlink = useUnlink()
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [canShare, setCanShare] = useState(false)
  useEffect(() => {
    setCanShare(typeof navigator !== 'undefined' && 'share' in navigator)
  }, [])

  if (!links) {
    return null
  }

  const invite = links.invite
  const full = links.kitchens.length >= links.max

  return (
    <Card className="p-5" id="linked-kitchens">
      <h2 className="flex items-center gap-2 font-serif text-title font-medium text-ink-900">
        <Link2 className="size-5 text-basil-700" aria-hidden="true" />
        Linked kitchens
      </h2>
      <p className="mt-1 text-body text-ink-600">
        Link with another kitchen to read and copy each other’s recipes. Unlike
        an invite, nobody joins: your plans and lists stay your own.
      </p>

      {links.kitchens.length > 0 && (
        <ul className="mt-4 divide-y divide-paper-200">
          {links.kitchens.map((kitchen) => (
            <li
              key={kitchen.householdId}
              className="flex items-center gap-3 py-3"
            >
              <span className="min-w-0 flex-1">
                <Link
                  to="/explore/kitchens/$id"
                  params={{ id: kitchen.householdId }}
                  className="block font-medium text-ink-900 underline-offset-2 hover:underline"
                >
                  {kitchen.name}
                </Link>
                <span className="text-meta text-ink-400">
                  {kitchen.memberNames.join(', ')}
                </span>
              </span>
              <ConfirmButton
                size="sm"
                title={`Unlink ${kitchen.name}?`}
                description="You each keep the recipes you have copied. Neither of you can see the other’s book any more."
                confirmLabel="Unlink"
                onConfirm={() => unlink({ householdId: kitchen.householdId })}
              >
                Unlink
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}

      {invite ? (
        <div className="mt-4 space-y-3">
          <input
            readOnly
            value={linkUrl(invite.token)}
            aria-label="Link to send"
            onFocus={(event) => event.currentTarget.select()}
            className="w-full rounded-card border border-line bg-paper-50 px-3 py-2.5 font-mono text-meta text-ink-600"
          />
          <div className="flex flex-wrap gap-2">
            {canShare && (
              <Button
                variant="secondary"
                onClick={() =>
                  void navigator
                    .share({
                      title: 'Link kitchens on Mealy',
                      url: linkUrl(invite.token),
                    })
                    .catch(() => undefined)
                }
              >
                <Share2 className="size-4" aria-hidden="true" />
                Share link
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(linkUrl(invite.token))
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              }}
            >
              {copied ? (
                <Check className="size-4" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            <Button variant="secondary" onClick={() => void revokeInvite({})}>
              Cancel link
            </Button>
          </div>
          <p className="text-meta text-ink-400">
            Works once, for one kitchen, until{' '}
            {new Date(invite.expiresAt).toLocaleDateString('en-ZA', {
              day: 'numeric',
              month: 'long',
            })}
            .
          </p>
        </div>
      ) : full ? (
        <p className="mt-4 text-meta text-ink-400">
          A kitchen can link with {links.max} others. Unlink one to add another.
        </p>
      ) : (
        <Button
          variant="secondary"
          className="mt-4"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              await createInvite({})
            } catch (thrown) {
              setError(
                thrown instanceof ConvexError
                  ? String(thrown.data)
                  : 'Could not make a link. Try again.',
              )
            } finally {
              setBusy(false)
            }
          }}
        >
          <Link2 className="size-4" aria-hidden="true" />
          Link a kitchen
        </Button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-meta font-medium text-danger-text">
          {error}
        </p>
      )}
    </Card>
  )
}
