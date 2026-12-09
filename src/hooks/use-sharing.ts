import { useMutation, useQuery } from 'convex/react'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'

/*
 * Linked kitchens, copies and stars. See docs/SHARING_Specification.md.
 * None of this is cached for offline use: other kitchens' recipes are read
 * with signal, and caching them would outlive an unlink (spec §13).
 */

export function useLinks() {
  return useQuery(api.links.list)
}

export function useCreateLinkInvite() {
  return useMutation(api.links.createInvite)
}

export function useRevokeLinkInvite() {
  return useMutation(api.links.revokeInvite)
}

export function useLinkInvitePreview(token: string) {
  return useQuery(api.links.invitePreview, { token })
}

export function useAcceptLink() {
  return useMutation(api.links.accept)
}

export function useUnlink() {
  return useMutation(api.links.unlink)
}

export function useKitchen(householdId: Id<'households'>) {
  return useQuery(api.explore.kitchen, { householdId })
}

export function useSharedRecipe(id: Id<'recipes'>) {
  return useQuery(api.explore.recipe, { id })
}

export function useStarred() {
  return useQuery(api.explore.starred)
}

export function useAttribution(id: Id<'recipes'>) {
  return useQuery(api.explore.attribution, { id })
}

export function useSetVisibility() {
  return useMutation(api.recipes.setVisibility)
}

export function useCopyRecipe() {
  return useMutation(api.recipes.copy)
}

export function useStar() {
  return useMutation(api.recipes.star)
}

export function useUnstar() {
  return useMutation(api.recipes.unstar)
}
