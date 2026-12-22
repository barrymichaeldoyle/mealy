import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start'

import { clerkMiddleware } from '@clerk/tanstack-react-start/server'

const csrfMiddleware = createCsrfMiddleware({
  filter: (context) => context.handlerType === 'serverFn',
})

// Stops another site laying our pages under a decoy to steal a click.
// The copy is needed because redirect responses have immutable headers.
const frameGuard = createMiddleware().server(async ({ next }) => {
  const result = await next()
  const response = new Response(result.response.body, result.response)
  response.headers.set('Content-Security-Policy', "frame-ancestors 'self'")
  response.headers.set('X-Frame-Options', 'SAMEORIGIN')
  return { ...result, response }
})

export const startInstance = createStart(() => ({
  requestMiddleware: [frameGuard, csrfMiddleware, clerkMiddleware()],
}))
