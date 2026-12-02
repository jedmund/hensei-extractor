import type { FormattedCacheStatus } from '../types/cache.js'
import { toastDuration } from '../toast.js'
import { importVisibility } from '../visibility.js'

interface AuthAvatar {
  picture?: string
  element?: string
}

export interface AuthData {
  access_token?: string
  role?: number
  language?: string
  username?: string
  avatar?: AuthAvatar
  displayName?: string
  defaultImportVisibility?: number
  /** The account's theme setting: 'system', 'light' or 'dark' */
  theme?: string
  hasCrew?: boolean
  simplePortraits?: boolean
  /** Build sparks from the player's draws (the account's spark_capture) */
  sparkCapture?: boolean
  user?: {
    id?: string
    username?: string
  }
}

export interface RaidSelection {
  id?: string | number
  slug?: string
  name?: string | { en?: string; ja?: string }
  level?: number
  group?: unknown
}

interface PlaylistSelection {
  id: string
  title: string
}

class AppState {
  // Locale (reactive mirror of paraglide locale)
  locale = $state<'en' | 'ja'>('en')

  // Auth
  auth = $state<AuthData | null>(null)
  noticeAcknowledged = $state(false)

  // Navigation
  activeTab = $state<'party' | 'collection' | 'database' | 'crew'>('party')
  detailViewActive = $state(false)
  currentDetailDataType = $state<string | null>(null)

  // Cache
  cachedStatus = $state<Record<string, FormattedCacheStatus>>({})

  // Detail view data
  detailData = $state<unknown>(null)

  // Selection
  selectedItems = $state(new Set<number>())
  manuallyUnchecked = $state(new Set<number>())

  // Filters
  activeRarityFilters = $state(new Set(['4']))
  enableFullSync = $state(false)

  // Party import meta
  /** The visibility picked for this import, or null for the account default */
  private visibilityChoice = $state<number | null>(null)
  get selectedVisibility(): number {
    return importVisibility(
      this.visibilityChoice,
      this.auth?.defaultImportVisibility
    )
  }
  set selectedVisibility(value: number) {
    this.visibilityChoice = value
  }
  shareWithCrew = $state(false)
  partyName = $state('')
  selectedRaid = $state<RaidSelection | null>(null)
  /** Bumped by every manual pick, so a pending auto-suggestion can tell */
  manualRaidSelections = $state(0)
  selectedPlaylists = $state<PlaylistSelection[]>([])

  // Conflict resolution
  pendingConflicts = $state<unknown[] | null>(null)
  conflictResolutions = $state<Record<string, 'import' | 'skip'> | null>(null)

  /** A Solomonis report that was already imported: the party to update */
  solomonisDuplicate = $state<{ shortcode: string; url: string } | null>(null)
  /**
   * The captured deck (`solomonis_deck_<priority>`) to send with a Solomonis
   * report as its current setup, or null to import the report without one
   */
  solomonisSetupDataType = $state<string | null>(null)

  // Crew import
  crewImportRound = $state<string>('preliminaries')

  // UI state
  showingDisclaimer = $state(false)
  profilePopoverOpen = $state(false)
  hintsEnabled = $state(true)
  toastMessage = $state('')
  toastVisible = $state(false)
  /** Bumped on every showToast so a repeated message is announced again. */
  toastCount = $state(0)

  // Picker visibility
  raidPickerOpen = $state(false)
  playlistPickerOpen = $state(false)

  // Modal visibility
  syncModalOpen = $state(false)
  conflictModalOpen = $state(false)

  // Sync preview data
  syncPreview = $state<{
    count: number
    willDelete: Array<{ name?: string; granblue_id?: string }>
  } | null>(null)

  // Import button state
  importState = $state<
    'idle' | 'importing' | 'imported' | 'checking' | 'review'
  >('idle')

  // Toast timer
  private toastTimer: ReturnType<typeof setTimeout> | undefined

  resetDetailState() {
    this.detailViewActive = false
    this.currentDetailDataType = null
    this.detailData = null
    this.selectedItems = new Set()
    this.manuallyUnchecked = new Set()
    this.enableFullSync = false
    this.partyName = ''
    this.visibilityChoice = null
    this.selectedRaid = null
    this.selectedPlaylists = []
    this.pendingConflicts = null
    this.conflictResolutions = null
    this.solomonisDuplicate = null
    this.solomonisSetupDataType = null
    this.importState = 'idle'
  }

  /** Sets the raid the user picked (or cleared) in the raid picker. */
  chooseRaid(raid: RaidSelection | null) {
    this.selectedRaid = raid
    this.manualRaidSelections++
  }

  /**
   * Shows a toast. It stays up long enough to read the message unless an
   * explicit duration (ms) is given.
   */
  showToast(message: string, duration?: number) {
    this.toastMessage = message
    this.toastVisible = true
    this.toastCount++
    const visibleFor = duration ?? toastDuration(message)
    clearTimeout(this.toastTimer)
    this.toastTimer = setTimeout(() => {
      this.toastVisible = false
    }, visibleFor)
  }
}

export const app = new AppState()
