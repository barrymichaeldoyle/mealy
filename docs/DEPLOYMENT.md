# Production deployment

Mealy runs on a Cloudflare Worker at
`https://mealy.barrymichaeldoyle.com`. Its data and server functions run on
the Convex project's default production deployment. Clerk uses a separate
production instance.

## One-time setup

### Clerk

Activate the Clerk production instance and set its domain to
`mealy.barrymichaeldoyle.com`. Restrict its subdomain allowlist to
`mealy.barrymichaeldoyle.com`, then configure the production Google OAuth
credentials.

Pull the production keys into the ignored production environment file:

```bash
clerk env pull --instance prod
```

The file must contain a `pk_live_` publishable key. Keep the development
`pk_test_` and `sk_test_` keys in `.env.local`.

Point Clerk's legal links at the deployed pages, under **Customization >
Legal**. Clerk then shows them under the sign-up form and records consent:

| Field            | Value                                         |
| ---------------- | --------------------------------------------- |
| Terms of service | `https://mealy.barrymichaeldoyle.com/terms`   |
| Privacy policy   | `https://mealy.barrymichaeldoyle.com/privacy` |

Turn on the requirement to accept them at sign-up if you want the tick box.
Both URLs must be live before Clerk will save them.

Create the `convex` JWT template in the Clerk production instance. Use the
claims documented in the Clerk section of the README. Copy its issuer domain
from Clerk's Frontend API setting.

### Google

The Google OAuth credentials behind Clerk's Google sign-in are reviewed
against the app's own domain. Fill these in on the OAuth consent screen for
the project that owns the production client, under **APIs & Services > OAuth
consent screen**:

| Field                        | Value                                         |
| ---------------------------- | --------------------------------------------- |
| Application home page        | `https://mealy.barrymichaeldoyle.com`         |
| Application privacy policy   | `https://mealy.barrymichaeldoyle.com/privacy` |
| Application terms of service | `https://mealy.barrymichaeldoyle.com/terms`   |
| Authorised domain            | `barrymichaeldoyle.com`                       |
| Support email                | `barry@barrymichaeldoyle.com`                 |

Google checks that each URL is reachable, sits on the authorised domain and
is linked from the page that starts sign-in. `SiteFooter` puts all three
links on the landing page and on `/sign-in` and `/sign-up`, so that holds as
long as those links stay there.

Mealy only asks for the `email`, `profile` and `openid` scopes, which are not
sensitive, so verification is the basic form. Adding a sensitive scope later
means a full review and a demo video.

### Clerk webhook (account deletion)

Clerk has to tell Convex when a user is deleted, or the account goes from
Clerk and its household data stays behind, which would make the deletion
promise on `/privacy` untrue.

Add an endpoint under **Configure > Webhooks** on each Clerk instance,
subscribed to the `user.deleted` event only:

| Instance    | Endpoint URL                                             |
| ----------- | -------------------------------------------------------- |
| Production  | `https://admired-rabbit-570.convex.site/clerk-webhook`   |
| Development | `https://ceaseless-puffin-932.convex.site/clerk-webhook` |

Note the `.convex.site` domain. HTTP actions are served there, not from the
`.convex.cloud` URL the browser client uses.

Copy the signing secret Clerk generates and set it on the matching Convex
deployment. The command prompts for the value, keeping it out of shell
history:

```bash
npx convex env set --prod CLERK_WEBHOOK_SECRET
npx convex env set CLERK_WEBHOOK_SECRET
```

The handler returns 500 while that variable is unset. Svix retries a 500, so
events queued before the secret is set are not lost.

Svix only retries events it was asked to send. Until an endpoint exists,
Clerk sends nothing, and deletions in that time leave their data behind.

To check it end to end, delete a throwaway user in the Clerk dashboard and
watch the delivery succeed in Clerk's webhook log. What the mutation does
once it runs is covered by the tests in `convex/__tests__/`.

Both instances were set up on 8 December 2026. Each endpoint is subscribed
to `user.deleted` only, and both secrets are set. A real deletion on dev and
a signed example event on production both returned 200. Before that date
neither instance had a webhook app, so deletions sent nothing.

### Convex

Set the production Clerk issuer on the default production deployment. The
command prompts for the value, which keeps it out of shell history:

```bash
npx convex env set --prod CLERK_JWT_ISSUER_DOMAIN
```

Confirm the variable name without printing its value:

```bash
npx convex env list --prod --names-only
```

### MCP endpoint

The MCP endpoint (see [`MCP.md`](MCP.md)) works with personal access tokens
as soon as it is deployed. Nothing needs configuring for those.

OAuth needs two more things on each Clerk instance and Convex deployment.

Give Convex the Clerk secret key, so the endpoint can ask Clerk whether an
OAuth access token is good. It is the same `sk_live_` or `sk_test_` key the
web app uses. The command prompts for it:

```bash
npx convex env set --prod CLERK_SECRET_KEY
npx convex env set CLERK_SECRET_KEY
```

Without it, any bearer token that is not a Mealy token gets a 401.

Then change three OAuth application settings on the Clerk instance. The
Clerk CLI does it in one call. Swap `prod` for `dev` to do the development
instance:

```bash
clerk api /instance/oauth_application_settings -X PATCH --instance prod \
  -d '{"dynamic_oauth_client_registration":true,"oauth_jwt_access_tokens":false,"pkce_required":true}'
```

- Dynamic client registration on. MCP clients register themselves rather
  than being added by hand, so the OAuth flow stops at the first step
  without it.
- JWT access tokens off. Clerk then issues opaque `oat_` tokens, which the
  endpoint checks through Clerk's verify API. Clerk's own SDK only sends
  opaque tokens to that API, and verifies JWTs locally instead.
- PKCE required. MCP clients use it anyway, and it stops a stolen
  authorisation code from being exchanged by anyone else.

All three were set on both instances on 8 December 2026.

The endpoint reads `CLERK_JWT_ISSUER_DOMAIN`, already set above, to tell
clients where Clerk is.

To check it, connect a client that supports OAuth, such as a claude.ai custom
connector, to the production address. Approve the consent screen, then ask
it to list your recipes.

### Cloudflare

Log in to the Cloudflare account that owns `barrymichaeldoyle.com`:

```bash
npx wrangler whoami
```

Set the Clerk production secret on the Worker. Wrangler can create the Worker
record before any application code is published:

```bash
npx wrangler secret put CLERK_SECRET_KEY --name mealy
```

The Worker configuration marks this secret as required, so a release fails
before upload if it is missing. It also declares
`mealy.barrymichaeldoyle.com` as a custom domain. Cloudflare creates its DNS
record and certificate when Wrangler deploys it. Do not add a competing DNS
record for that hostname.

## Release

### Automated releases

Cloudflare Workers Builds owns production releases. Connect the `mealy`
Worker to the GitHub repository and set `main` as its production branch. Use
these commands under **Settings > Build**:

| Setting        | Value                    |
| -------------- | ------------------------ |
| Build command  | `pnpm deploy:build`       |
| Deploy command | `pnpm deploy:cloudflare`  |
| Root directory | `/`                       |

Add these production build variables and secrets in the same section:

| Name                         | Kind     | Value                            |
| ---------------------------- | -------- | -------------------------------- |
| `CONVEX_DEPLOY_KEY`          | Secret   | `admired-rabbit-570` deploy key |
| `VITE_CLERK_PUBLISHABLE_KEY` | Variable | Clerk production `pk_live_` key |
| `PNPM_VERSION`               | Variable | `11`                             |

Keep non-production branch builds disabled. A production Convex deploy key
must never run for a preview branch.

Workers Builds runs the build command before its deploy command. The first
command runs the same lint, format, type, Knip and unit-test checks as the
pre-commit hook. It then asks Convex for the production URL, builds the Worker
against that URL and deploys the Convex schema and functions. Cloudflare
publishes that exact build only after the checks and Convex succeed.

The two providers cannot commit atomically. If Convex succeeds and Cloudflare
fails, the previous frontend remains live against the new backend. Keep
backend changes compatible with the currently deployed frontend, then retry
the failed Cloudflare build. A frontend is never published after a failed
Convex deployment.

Workers Builds reports its result as a check run, and a red check run sends
no email. Every Convex deploy failed from 10 September to 8 December 2026
without anyone noticing. Two guards cover that now:

- `.github/workflows/deploy-check.yml` waits for the Workers Builds result
  on each push to main, then calls the live site, the MCP endpoint, OAuth
  discovery and the deletion webhook. A failure there is a failed Actions
  run, which GitHub emails to whoever pushed.
- `convex/lib/__tests__/modulePaths.test.ts` fails the pre-commit hook on a
  module path Convex would refuse, such as a file name with a hyphen. That
  was the cause last time.

### Checking dashboard settings

Some settings live only in the Clerk dashboard and on Convex deployments,
where no test can see them. This checks them on both instances:

```bash
pnpm check:clerk
```

It needs the Clerk CLI signed in and changes nothing. It prints whether each
secret is set, never its value. Run it after touching anything in the Clerk
dashboard, and when OAuth sign-in or account deletion misbehaves.

### Manual release

Load the Clerk production keys, run the full check suite, then deploy:

```bash
pnpm check
pnpm deploy
```

The manual command follows the same ordered release path as CI. It does not
copy development data into production.

Later releases only need `pnpm deploy` unless the Clerk secret changes.

## Smoke test

Check these paths on a phone-sized viewport and a desktop browser:

- `/` loads over HTTPS, and its footer links to `/privacy` and `/terms`.
- `/privacy` and `/terms` load signed out, and each links back to `/`.
- `/sign-up` creates a production Clerk user.
- A signed-in user can create a recipe and see it after a reload.
- `/household` creates an invite URL on the production hostname.
- The invite opens in a separate account and joins the same household.
- `/household` downloads a JSON file holding that account's recipes.
- Deleting a throwaway Clerk user empties its household in Convex.
- `/household` makes an assistant token, and `list_recipes` over `/mcp`
  with that token returns the recipe created above.

Keep the development and production accounts visibly different while testing.
Production starts with an empty Convex database.

## Backups

`.github/workflows/backup.yml` exports the production database every night
at 02:17 UTC, and on demand from the Actions tab. It checks the export
before keeping it (`scripts/check-backup.ts`): every kitchen table must be
there, there must be at least one household, and every line must be a
document. A failed check fails the run, and GitHub emails you about it.

The export is encrypted with [age](https://age-encryption.org) to the key
in `.github/backup-recipient.txt`, then kept as a run artifact for 30 days.
The repository is public, so anyone can download those files. Only the
private key opens them. It lives in `~/.config/mealy/backup-age-key.txt` on
the machine that made it and belongs in a password manager too: **without
it, every backup is useless**. File storage is not included, because Mealy
stores no files.

The export uses a production deploy key held in the GitHub secret
`CONVEX_BACKUP_DEPLOY_KEY`. It was made with
`npx convex deployment token create github-backup --prod`. Delete it in the
Convex dashboard and make a new one if it ever leaks.

So a lost day is the most a restore can lose: anything written after the
latest backup is gone. Deleted accounts sit in old backups until they roll
off, which the privacy policy says.

### Getting a backup out

```bash
gh run download <run id> -n production-backup -D ~/mealy-restore
age -d -i ~/.config/mealy/backup-age-key.txt \
  -o ~/mealy-restore/snapshot.zip ~/mealy-restore/mealy-*.zip.age
```

Keep it out of the repository. It is real people's data.

### Rehearsing a restore

A backup nobody has restored is a guess. Rehearse into a throwaway
deployment, never production. The first drill, on 9 December 2026, brought
back all 54 documents unchanged.

```bash
npx convex deployment create restore-drill --type dev --expiration "in 1 day"
npx convex deployment token create drill --deployment <its name> \
  --save-env /private/tmp/drill.env
export CONVEX_DEPLOY_KEY='<the key from that file>'
npx convex env set CLERK_JWT_ISSUER_DOMAIN <the dev issuer>
npx convex deploy -y
npx convex import --replace-all -y ~/mealy-restore/snapshot.zip
npx convex export --path ~/mealy-restore/restored.zip
unzip -q ~/mealy-restore/snapshot.zip -d ~/mealy-restore/a
unzip -q ~/mealy-restore/restored.zip -d ~/mealy-restore/b
node scripts/check-backup.ts ~/mealy-restore/a --same-as ~/mealy-restore/b
```

The last line must say the restored data matches. A restore that succeeds
and lands no rows is a failed drill. The deployment deletes itself after a
day. Remove `~/mealy-restore` and the drill key file when done.

### Restoring production

Only for a real loss, and only after a rehearsal with the same file:

```bash
npx convex import --replace-all --prod ~/mealy-restore/snapshot.zip
```

This replaces every table. Anything written since the backup was taken,
including new accounts, is lost. Clerk
accounts are not in the backup, so a person who deleted their Clerk account
after the backup comes back as a kitchen nobody can sign in to. Delete
those by hand.
