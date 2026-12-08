import { useAction, useMutation, useQuery } from 'convex/react'
import { api } from '../../convex/_generated/api'

/** The signed-in person's tokens for AI assistants, newest first. */
export function useAccessTokens() {
  return useQuery(api.accessTokens.list)
}

/** Resolves to the token itself, which is the only time anyone sees it. */
export function useCreateAccessToken() {
  return useAction(api.accessTokens.create)
}

export function useRevokeAccessToken() {
  return useMutation(api.accessTokens.revoke)
}
