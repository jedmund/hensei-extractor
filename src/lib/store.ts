/**
 * Where to get the Chrome Web Store version, and whether this copy came from
 * the store. Copies installed by hand from GitHub never update themselves.
 */

/**
 * Redirects to the listing. Installed copies can't be changed, so they go
 * through our site, which can follow the listing if it moves.
 */
export const STORE_URL = 'https://granblue.team/extension/chrome'

/** Set when the release workflow builds the copy it sends to the store */
export function isStoreBuild(): boolean {
  return import.meta.env.WXT_STORE_BUILD === 'true'
}
