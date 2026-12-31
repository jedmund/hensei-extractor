/**
 * The extension's Chrome Web Store listing, and whether this copy came from
 * it. Copies installed by hand from GitHub never update themselves.
 */

export const STORE_URL =
  'https://chromewebstore.google.com/detail/granblueteam/cfgjckcpmohlnfcjnmeijffkghhfkbfn'

/** Set when the release workflow builds the copy it sends to the store */
export function isStoreBuild(): boolean {
  return import.meta.env.WXT_STORE_BUILD === 'true'
}
