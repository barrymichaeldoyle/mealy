/**
 * Where an AI assistant connects. Convex serves HTTP actions from the
 * deployment's `.convex.site` host rather than the `.convex.cloud` one the
 * app talks to, so the address is derived from the one the app already has.
 * Null when the app has no Convex URL, which only happens in a broken build.
 */
export function mcpUrl(convexUrl: string | undefined): string | null {
  if (!convexUrl) {
    return null
  }
  const url = new URL(convexUrl)
  url.hostname = url.hostname.replace(/\.convex\.cloud$/, '.convex.site')
  url.pathname = '/mcp'
  return url.toString()
}
