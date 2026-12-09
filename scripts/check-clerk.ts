/**
 * Checks the settings Mealy needs that live in dashboards rather than in
 * this repo, on both Clerk instances and both Convex deployments. Nothing
 * in CI can see them, and each one fails quietly when it drifts: OAuth
 * sign-in breaks, or a deleted account leaves its data behind.
 *
 * Run it with `pnpm check:clerk`. It needs the Clerk CLI signed in and the
 * Convex CLI linked to this project. It changes nothing, and prints no
 * secret, only whether each one is set.
 */
import { execFileSync } from 'node:child_process'
import { Buffer } from 'node:buffer'

type Instance = 'dev' | 'prod'

const CONVEX_SITE: Record<Instance, string> = {
  dev: 'https://ceaseless-puffin-932.convex.site',
  prod: 'https://admired-rabbit-570.convex.site',
}

const CONVEX_ENV = [
  'CLERK_JWT_ISSUER_DOMAIN',
  'CLERK_SECRET_KEY',
  'CLERK_WEBHOOK_SECRET',
]

let failures = 0

function report(ok: boolean, label: string, detail = '') {
  if (!ok) {
    failures += 1
  }
  const suffix = detail ? ` (${detail})` : ''
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${suffix}`)
}

function clerk(instance: Instance, path: string, method = 'GET'): unknown {
  const args = ['api', path, '--instance', instance]
  if (method !== 'GET') {
    args.push('-X', method, '--yes')
  }
  const out = execFileSync('clerk', args, { encoding: 'utf8' })
  return JSON.parse(out)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function checkOAuth(instance: Instance) {
  const settings = clerk(instance, '/instance/oauth_application_settings')
  if (!isRecord(settings)) {
    report(false, 'OAuth settings readable')
    return
  }
  report(
    settings['dynamic_oauth_client_registration'] === true,
    'dynamic client registration on',
  )
  report(
    settings['oauth_jwt_access_tokens'] === false,
    'opaque access tokens (JWT off)',
    'the MCP endpoint verifies oat_ tokens only',
  )
  report(settings['pkce_required'] === true, 'PKCE required')
}

interface SvixEndpoint {
  id: string
  url: string
  disabled?: boolean
  filterTypes?: string[] | null
}

async function checkWebhook(instance: Instance) {
  let link: unknown
  try {
    link = clerk(instance, '/webhooks/svix_url', 'POST')
  } catch {
    report(false, 'webhook app exists', 'POST /webhooks/svix creates one')
    return
  }
  const url = isRecord(link) ? link['svix_url'] : undefined
  if (typeof url !== 'string') {
    report(false, 'webhook app exists')
    return
  }

  // The dashboard link carries a one-time token for the Svix API, which is
  // the only way to read Clerk's webhook endpoints from a script.
  const key = new URLSearchParams(new URL(url).hash.slice(1)).get('key') ?? ''
  const login: unknown = JSON.parse(Buffer.from(key, 'base64').toString())
  if (!isRecord(login)) {
    report(false, 'webhook dashboard link readable')
    return
  }
  const base = `https://api.${String(login['region'])}.svix.com/api/v1`
  const app = String(login['appId'])
  const svix = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(base + path, {
      ...init,
      headers: { 'content-type': 'application/json', ...init.headers },
    })
    if (!response.ok) {
      throw new Error(`Svix ${path} answered ${response.status}`)
    }
    return (await response.json()) as unknown
  }

  const session = await svix('/auth/one-time-token', {
    method: 'POST',
    body: JSON.stringify({ oneTimeToken: login['oneTimeToken'] }),
  })
  const token = isRecord(session) ? String(session['token']) : ''
  const auth = { headers: { authorization: `Bearer ${token}` } }

  const listed = await svix(`/app/${app}/endpoint`, auth)
  const endpoints = (isRecord(listed) ? listed['data'] : []) as SvixEndpoint[]
  const target = `${CONVEX_SITE[instance]}/clerk-webhook`
  const endpoint = endpoints.find((e) => e.url === target)
  report(Boolean(endpoint), 'webhook points at Convex', target)
  if (!endpoint) {
    return
  }
  report(!endpoint.disabled, 'webhook enabled')
  const filter = endpoint.filterTypes ?? []
  report(
    filter.length === 0 || filter.includes('user.deleted'),
    'webhook sends user.deleted',
  )

  const attempts = await svix(
    `/app/${app}/attempt/endpoint/${endpoint.id}?limit=20`,
    auth,
  )
  const recent = (isRecord(attempts) ? attempts['data'] : []) as {
    responseStatusCode: number
  }[]
  const failed = recent.filter(
    (a) => a.responseStatusCode < 200 || a.responseStatusCode >= 300,
  )
  report(
    failed.length === 0,
    'recent deliveries succeeded',
    `${recent.length - failed.length} of ${recent.length} in the last 20`,
  )
}

function checkConvexEnv(instance: Instance) {
  const args = ['convex', 'env', 'list', '--names-only']
  if (instance === 'prod') {
    args.push('--prod')
  }
  const names = new Set(
    execFileSync('npx', args, { encoding: 'utf8' })
      .split('\n')
      .map((line) => line.trim()),
  )
  for (const name of CONVEX_ENV) {
    report(names.has(name), `Convex has ${name}`)
  }
}

for (const instance of ['dev', 'prod'] as const) {
  console.log(`\n${instance === 'prod' ? 'Production' : 'Development'}`)
  checkOAuth(instance)
  // One instance at a time, so each report prints under its own heading.
  // oxlint-disable-next-line no-await-in-loop
  await checkWebhook(instance)
  checkConvexEnv(instance)
}

console.log(failures === 0 ? '\nAll settings look right.' : '')
if (failures > 0) {
  console.log(`${failures} setting(s) need attention. See docs/DEPLOYMENT.md.`)
  process.exitCode = 1
}
