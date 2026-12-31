/**
 * Shared constants for the Granblue Fantasy Chrome extension.
 * Centralizes all configuration values, URLs, and data type definitions.
 */

import * as m from '../paraglide/messages.js'
import { safeGet } from './storage.js'
import { isStoreBuild } from './store.js'

// ==========================================
// API CONFIGURATION
// ==========================================

interface EnvironmentConfig {
  apiUrl: string
  siteUrl: string
  apiPath: string
}

export const ENVIRONMENTS: Record<string, EnvironmentConfig> = {
  production: {
    apiUrl: 'https://api.granblue.team',
    siteUrl: 'https://granblue.team',
    apiPath: '/v1'
  },
  development: {
    apiUrl: 'https://api.granblue.team',
    siteUrl: 'https://granblue.team',
    apiPath: '/v1'
  }
}

export const IMG_URL = 'https://siero-img.s3-us-west-2.amazonaws.com'

/**
 * Bucket prefixes for our images. Mirrors BUCKET in hensei-web's
 * src/lib/utils/images.ts; the bucket was reorganized and the old flat
 * prefixes (weapon-square/, ax/, …) no longer exist.
 */
export const BUCKET = {
  placeholders: 'app/placeholders',
  marketing: 'app/marketing',
  characterMain: 'characters/main',
  characterSquare: 'characters/square',
  weaponMain: 'weapons/main',
  weaponGrid: 'weapons/grid',
  weaponSquare: 'weapons/square',
  weaponKeys: 'weapons/keys',
  summonMain: 'summons/main',
  summonGrid: 'summons/grid',
  summonSquare: 'summons/square',
  summonTall: 'summons/tall',
  artifactSquare: 'artifacts/square',
  accessorySquare: 'accessories/square',
  bulletSquare: 'bullets/square',
  jobWide: 'jobs/wide',
  jobSkills: 'icons/job-skills',
  elements: 'icons/elements',
  awakening: 'icons/awakening',
  axSkills: 'icons/ax-skills',
  solomonisSpaces: 'icons/solomonis-spaces',
  blessings: 'blessings',
  wonders: 'wonders/square',
  guideEffects: 'icons/guide-effects',
  raidThumbnail: 'raids/thumbnail'
} as const

// Images whose file names carry an element or proficiency number swapped names
// when those numbers became the game's (October 2026). The query keeps a browser
// from showing a copy it cached under the old numbering.
const RENUMBERED_IMAGE =
  /(?:_\d{2}_0[1-6](?:_[01])?\.jpg|\/gauph-[a-z]+-\d+\.png)$/

export function withRenumberedQuery(url: string): string {
  return RENUMBERED_IMAGE.test(url) ? `${url}?ids=game` : url
}

export function getImageUrl(path: string): string {
  return withRenumberedQuery(`${IMG_URL}/${path}`)
}

export const DEFAULT_ENV = 'development'

export async function getEnvConfig(): Promise<
  EnvironmentConfig & { env: string }
> {
  const { appEnv } = await safeGet<{ appEnv?: string }>('appEnv')
  const env = appEnv ?? DEFAULT_ENV
  return { env, ...ENVIRONMENTS[env]! }
}

export async function getApiUrl(endpoint: string): Promise<string> {
  const config = await getEnvConfig()
  return `${config.apiUrl}${config.apiPath}${endpoint}`
}

export async function getSiteBaseUrl(): Promise<string> {
  const config = await getEnvConfig()
  return config.siteUrl
}

export function apiFetch(
  input: string | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('X-Extension-Version', chrome.runtime.getManifest().version)
  headers.set('X-Extension-Install', isStoreBuild() ? 'store' : 'manual')
  return fetch(input, { ...init, headers })
}

// ==========================================
// CACHE CONFIGURATION
// ==========================================

/** How long cached data is considered fresh (30 minutes) */
export const CACHE_TTL_MS = 30 * 60 * 1000

/** How long raid groups cache is considered fresh (1 day) */
export const RAID_GROUPS_CACHE_TTL_MS = 24 * 60 * 60 * 1000

/** Granblue Fantasy CDN for game assets (new items not yet on S3) */
export const GBF_CDN =
  'https://prd-game-a-granbluefantasy.akamaized.net/assets_en/img/sp/assets'

/** Cache storage keys for static (non-dynamic) data types */
export const CACHE_KEYS: Record<string, string> = {
  list_npc: 'gbf_cache_list_npc',
  list_weapon: 'gbf_cache_list_weapon',
  list_summon: 'gbf_cache_list_summon',
  collection_weapon: 'gbf_cache_collection_weapon',
  collection_npc: 'gbf_cache_collection_npc',
  collection_summon: 'gbf_cache_collection_summon',
  collection_artifact: 'gbf_cache_collection_artifact',
  character_stats: 'gbf_cache_character_stats',
  raid_groups: 'gbf_cache_raid_groups',
  guild_info: 'gbf_cache_guild_info',
  support_summons: 'gbf_cache_support_summons',
  wonders: 'gbf_cache_wonders'
}

/** Support summon slots on a GBF profile: 3 per element + 4 misc. */
export const SUPPORT_SUMMON_SLOTS = 22

/** Cache key prefixes for dynamic data types (appended with ID/number) */
export const CACHE_PREFIXES: Record<string, string> = {
  party: 'gbf_cache_party_',
  stash_weapon: 'gbf_cache_stash_weapon_',
  stash_summon: 'gbf_cache_stash_summon_',
  unf_scores: 'gbf_cache_unf_scores_',
  unf_daily_scores: 'gbf_cache_unf_daily_scores_',
  // Evoking Solomonis expedition reports, both logs per report ID
  solomonis_run: 'gbf_cache_solomonis_run_',
  // Evoking Solomonis party decks, one per deck priority
  solomonis_deck: 'gbf_cache_solomonis_deck_'
}

export function resolveCacheKey(dataType: string): string | null {
  if (CACHE_KEYS[dataType]) return CACHE_KEYS[dataType]!

  for (const [prefix, cachePrefix] of Object.entries(CACHE_PREFIXES)) {
    if (dataType.startsWith(prefix + '_')) {
      const suffix = dataType.slice(prefix.length + 1)
      return cachePrefix + suffix
    }
  }

  return null
}

// ==========================================
// RAID SECTIONS
// ==========================================

export const RAID_SECTIONS = {
  FARMING: 0,
  RAID: 1,
  EVENT: 2,
  SOLO: 3
} as const

// ==========================================
// DATA TYPE DEFINITIONS
// ==========================================

const DATA_TYPE_NAMES: Record<string, () => string> = {
  party: m.type_party,
  detail_npc: m.type_character,
  detail_weapon: m.type_weapon,
  detail_summon: m.type_summon,
  list_npc: m.type_character_list,
  list_weapon: m.type_weapon_list,
  list_summon: m.type_summon_list,
  collection_weapon: m.type_weapon_collection,
  collection_npc: m.type_character_collection,
  collection_summon: m.type_summon_collection,
  collection_artifact: m.type_artifact_collection,
  character_stats: m.type_character_stats,
  unf_scores: m.type_unf_scores,
  unf_daily_scores: m.type_unf_daily_scores,
  support_summons: m.type_support_summons,
  wonders: m.type_wonders
}

export function getDataTypeName(dataType: string): string {
  const fn = DATA_TYPE_NAMES[dataType]
  if (fn) return fn()
  if (dataType.startsWith('stash_weapon_')) {
    return m.type_weapon_stash()
  }
  if (dataType.startsWith('stash_summon_')) {
    return m.type_summon_stash()
  }
  if (dataType.startsWith('unf_scores_')) {
    return m.type_unf_scores()
  }
  if (dataType.startsWith('unf_daily_scores_')) {
    return m.type_unf_daily_scores()
  }
  if (dataType.startsWith('solomonis_run_')) {
    return m.solomonis_extension_run_title()
  }
  if (dataType.startsWith('solomonis_deck_')) {
    return m.solomonis_extension_deck_title()
  }
  return dataType
}

export const DATA_TYPE_ORDER = [
  'detail_npc',
  'detail_weapon',
  'detail_summon',
  'collection_npc',
  'collection_weapon',
  'collection_summon',
  'collection_artifact',
  'support_summons',
  'wonders',
  'list_npc',
  'list_weapon',
  'list_summon'
] as const

export const TAB_DATA_TYPES: Record<string, string[]> = {
  party: [],
  collection: [
    'character_stats',
    'collection_npc',
    'collection_weapon',
    'collection_summon',
    'collection_artifact',
    'support_summons',
    'wonders',
    'list_npc',
    'list_weapon',
    'list_summon'
  ],
  database: [],
  crew: []
}

// ==========================================
// TIMING CONSTANTS
// ==========================================

export const TIMEOUTS = {
  statusMessage: 2000,
  loginSuccess: 1500,
  shakeAnimation: 600,
  scriptInitBase: 50,
  scriptInitMaxAttempts: 10
} as const
