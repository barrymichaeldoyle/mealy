import { useState } from 'react'
import { Bot, Check, Copy, KeyRound } from 'lucide-react'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { ConfirmButton } from './ui/confirm-button'
import { Field, Input } from './ui/field'
import { SaveNotice } from './ui/save-notice'
import { useSaveState } from '../hooks/use-save-state'
import {
  useAccessTokens,
  useCreateAccessToken,
  useRevokeAccessToken,
} from '../hooks/use-access-tokens'
import { mcpUrl } from '../lib/mcp'

const MCP_URL = mcpUrl(import.meta.env['VITE_CONVEX_URL'] as string | undefined)

function formatDay(time: number): string {
  return new Date(time).toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

/**
 * Connecting an AI assistant over MCP. Tokens belong to the person, not the
 * household, which is why the copy says "as you": an assistant can do what
 * you can do in the app and nothing about who is in the kitchen.
 */
export function AssistantsCard() {
  const tokens = useAccessTokens()
  const create = useCreateAccessToken()
  const revoke = useRevokeAccessToken()
  const [name, setName] = useState('')
  const [fresh, setFresh] = useState<string | null>(null)
  const { status, error, save, reset } = useSaveState()

  if (!MCP_URL) {
    return null
  }

  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 font-serif text-title font-medium text-ink-900">
        <Bot className="size-5 text-basil-700" aria-hidden="true" />
        AI assistants
      </h2>
      <p className="mt-1 text-body text-ink-600">
        Let an assistant such as Grok, Claude or ChatGPT read and change your
        recipes, plan and lists over MCP. It acts as you, in this household. It
        cannot invite or remove anyone.
      </p>

      <div className="mt-4 space-y-2">
        <CopyField label="MCP server address" value={MCP_URL} />
        <p className="text-meta text-ink-400">
          An assistant that signs in with OAuth only needs this address. For any
          other, make a token below and add it as the header{' '}
          <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>
          .
        </p>
      </div>

      {fresh ? (
        <div className="mt-6 space-y-2 border-t border-paper-200 pt-5">
          <CopyField label="Your new token" value={fresh} />
          <p className="text-meta font-medium text-ink-600">
            Copy it now. Mealy only keeps a fingerprint of it, so it cannot show
            you this token again.
          </p>
          <Button variant="secondary" onClick={() => setFresh(null)}>
            Done
          </Button>
        </div>
      ) : (
        <form
          className="mt-6 border-t border-paper-200 pt-5"
          onSubmit={(event) => {
            event.preventDefault()
            void save(async () => {
              const { token } = await create({ name })
              setFresh(token)
              setName('')
            })
          }}
        >
          <Field
            label="New token"
            hint="Name it after the assistant, so you know which one to revoke."
          >
            {(id) => (
              <div className="flex gap-2">
                <Input
                  id={id}
                  value={name}
                  maxLength={60}
                  placeholder="Grok"
                  onChange={(event) => {
                    reset()
                    setName(event.target.value)
                  }}
                />
                <Button type="submit" disabled={status === 'saving'}>
                  <KeyRound className="size-4" aria-hidden="true" />
                  {status === 'saving' ? 'Creating…' : 'Create'}
                </Button>
              </div>
            )}
          </Field>
          {status === 'error' && <SaveNotice status={status} error={error} />}
        </form>
      )}

      {tokens && tokens.length > 0 && (
        <ul className="mt-5 divide-y divide-paper-200">
          {tokens.map((token) => (
            <li key={token._id} className="flex items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium text-ink-900">
                  {token.name}{' '}
                  <span className="font-mono text-meta font-normal text-ink-400">
                    …{token.hint}
                  </span>
                </span>
                <span className="text-meta text-ink-400">
                  Made {formatDay(token.createdAt)}.{' '}
                  {token.lastUsedAt
                    ? `Last used ${formatDay(token.lastUsedAt)}.`
                    : 'Not used yet.'}
                </span>
              </span>
              <ConfirmButton
                size="sm"
                title={`Revoke ${token.name}?`}
                description="Any assistant using this token loses access on its next request. This cannot be undone."
                confirmLabel="Revoke token"
                onConfirm={() => revoke({ id: token._id })}
              >
                Revoke
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/**
 * Read-only so it can be selected on a phone, with a Copy button beside. It
 * wraps rather than scrolls, because a single-line field cut the address off
 * before `/mcp` at phone width, and you should see what you are copying.
 */
function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)

  return (
    <div className="flex items-start gap-2">
      <textarea
        readOnly
        value={value}
        rows={2}
        aria-label={label}
        onFocus={(event) => event.currentTarget.select()}
        className="w-full min-w-0 resize-none rounded-card border border-line bg-paper-50 px-3 py-2.5 font-mono text-meta break-all text-ink-600"
      />
      <Button
        variant="secondary"
        aria-label={copied ? 'Copied' : `Copy ${label.toLowerCase()}`}
        onClick={async () => {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}
      >
        {copied ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
      </Button>
    </div>
  )
}
