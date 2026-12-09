import { useEffect, useRef, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Link2 } from 'lucide-react'
import { AppHeader } from '../../../components/app-header'
import {
  RecipeForm,
  emptyRecipeDraft,
  recipeToDraft,
  type RecipeDraft,
} from '../../../components/recipe-form'
import { Button } from '../../../components/ui/button'
import { Card } from '../../../components/ui/card'
import { Field, Input } from '../../../components/ui/field'
import { SaveNotice } from '../../../components/ui/save-notice'
import { useCreateRecipe, useImportRecipe } from '../../../hooks/use-recipes'
import { useSaveState } from '../../../hooks/use-save-state'
import { defined } from '../../../../convex/lib/optional'

type NewRecipeSearch = { url?: string }

export const Route = createFileRoute('/_app/recipes/new')({
  /*
   * `url` arrives from the share sheet (see `share_target` in the web app
   * manifest), or from a link someone made by hand. Either way it is only
   * read into the form, never saved without the person pressing Save.
   */
  validateSearch: (search: Record<string, unknown>): NewRecipeSearch => {
    for (const key of ['url', 'text']) {
      const value = search[key]
      const found =
        typeof value === 'string' ? /https?:\/\/\S+/.exec(value) : null
      if (found) {
        return { url: found[0] }
      }
    }
    return {}
  },
  component: NewRecipe,
})

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function NewRecipe() {
  const navigate = useNavigate()
  const createRecipe = useCreateRecipe()
  const search = Route.useSearch()
  const [draft, setDraft] = useState<RecipeDraft>(emptyRecipeDraft)
  // Bumped on import, so the form starts again from the imported draft.
  const [formKey, setFormKey] = useState(0)

  return (
    <>
      <AppHeader title="New recipe" />
      <main className="mx-auto max-w-3xl space-y-6 px-4 pt-4 pb-nav">
        <ImportFromLink
          initialUrl={search.url ?? ''}
          onImported={(imported) => {
            setDraft(imported)
            setFormKey((key) => key + 1)
          }}
        />
        <RecipeForm
          key={formKey}
          initial={draft}
          submitLabel="Save recipe"
          onCancel={() => navigate({ to: '/recipes' })}
          onSubmit={async (payload) => {
            const id = await createRecipe(defined(payload))
            /*
             * `created` is what puts the next steps on the recipe. Saving
             * used to land you on a page whose only action was Delete.
             */
            await navigate({
              to: '/recipes/$id',
              params: { id },
              search: { created: true },
            })
          }}
        />
      </main>
    </>
  )
}

/**
 * Fills the form from a recipe page. It reads the schema.org data most
 * recipe sites publish, so it works on the big sites and not on a blog that
 * leaves it out. The form below is the review step: nothing is saved here.
 */
function ImportFromLink({
  initialUrl,
  onImported,
}: {
  initialUrl: string
  onImported: (draft: RecipeDraft) => void
}) {
  const importRecipe = useImportRecipe()
  const [url, setUrl] = useState(initialUrl)
  const [importedFrom, setImportedFrom] = useState<string | null>(null)
  const { status, error, save, reset } = useSaveState()

  const run = (link: string) =>
    save(async () => {
      const recipe = await importRecipe({ url: link })
      onImported(recipeToDraft(recipe))
      setImportedFrom(hostOf(recipe.sourceUrl))
    })

  // A shared link is imported straight away: sharing it was the ask.
  const started = useRef(false)
  useEffect(() => {
    if (initialUrl && !started.current) {
      started.current = true
      void run(initialUrl)
    }
  })

  return (
    <Card className="p-4">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (url.trim()) {
            void run(url)
          }
        }}
      >
        <Field
          label="Import from a link"
          hint="Paste a recipe page. Most big recipe sites work."
        >
          {(id) => (
            <div className="flex gap-2">
              <Input
                id={id}
                type="url"
                inputMode="url"
                value={url}
                placeholder="https://"
                autoComplete="off"
                onChange={(event) => {
                  reset()
                  setImportedFrom(null)
                  setUrl(event.target.value)
                }}
              />
              <Button
                type="submit"
                variant="secondary"
                disabled={status === 'saving' || !url.trim()}
              >
                <Link2 className="size-4" aria-hidden="true" />
                {status === 'saving' ? 'Reading…' : 'Import'}
              </Button>
            </div>
          )}
        </Field>
        {status === 'error' && <SaveNotice status={status} error={error} />}
        {status === 'saved' && importedFrom && (
          <output className="mt-2 block text-meta font-medium text-basil-700">
            Read from {importedFrom}. Check the amounts before you save: they
            come from the page’s text, and a few may need fixing.
          </output>
        )}
      </form>
    </Card>
  )
}
