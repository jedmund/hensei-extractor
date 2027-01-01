<script lang="ts">
  import { onMount } from 'svelte'
  import * as m from '../../paraglide/messages.js'
  import { app } from '../../lib/state/app.svelte.js'
  import { fetchUserInfo } from '../../lib/auth.js'
  import { getImageUrl, getDataTypeName } from '../../lib/constants.js'
  import { extractItems } from '../../lib/detail-helpers.js'
  import { npcDetailDisplayName } from '../../lib/cache.js'
  import { npcStyleOf, npcStyleName } from '../../lib/detail-style.js'
  const WEAPON_KEY_GROUPS = new Set([7, 10, 17, 27, 29, 30])
  const ELEMENT_CLASSES = ['fire', 'water', 'earth', 'wind', 'light', 'dark'] as const
  import { checkExtensionVersion } from '../../lib/services/chrome-messages.js'
  import NavigationBar from '../shared/NavigationBar.svelte'
  import TabNav from './TabNav.svelte'
  import PartyPanel from './PartyPanel.svelte'
  import CollectionPanel from './CollectionPanel.svelte'
  import DatabasePanel from './DatabasePanel.svelte'
  import CrewPanel from './CrewPanel.svelte'
  import ProfilePopover from '../profile/ProfilePopover.svelte'
  import UpdateBanner from '../shared/UpdateBanner.svelte'
  import StoreNotice from '../shared/StoreNotice.svelte'
  import { isStoreBuild } from '../../lib/store.js'
  import Hint from '../shared/Hint.svelte'
  import DetailView from '../detail/DetailView.svelte'
  import Tooltip from '../shared/Tooltip.svelte'
  import DetailActions from '../detail/DetailActions.svelte'
  import CrewActions from '../detail/CrewActions.svelte'
  import RaidPicker from '../pickers/RaidPicker.svelte'
  import PlaylistPicker from '../pickers/PlaylistPicker.svelte'

  const STORE_NOTICE_DISMISSED_KEY = 'storeNoticeDismissed'

  let latestVersion = $state<string | null>(null)
  let showStoreNotice = $state(false)

  function dismissStoreNotice() {
    showStoreNotice = false
    chrome.storage.local.set({ [STORE_NOTICE_DISMISSED_KEY]: true })
  }

  const partyCount = $derived(
    Object.keys(app.cachedStatus).filter(
      (type) => type.startsWith('party_') && app.cachedStatus[type]?.available
    ).length
  )

  function collectionItemType(dataType: string): string | null {
    if (!dataType.startsWith('list_') && !dataType.startsWith('collection_')) return null
    if (dataType.includes('npc')) return m.hint_type_characters()
    if (dataType.includes('weapon')) return m.hint_type_weapons()
    if (dataType.includes('summon')) return m.hint_type_summons()
    if (dataType.includes('artifact')) return m.hint_type_artifacts()
    return null
  }

  const currentHints = $derived.by(() => {
    const hints: string[] = []
    const dt = app.currentDetailDataType ?? ''

    if (app.detailViewActive) {
      const itemType = collectionItemType(dt)
      const itemCount = app.cachedStatus[dt]?.totalItems ?? 0

      if (itemType && itemCount < 60) {
        hints.push(m.hint_collection_pages({ type: itemType }))
      }

      if (dt.includes('weapon') && app.detailData) {
        const items = extractItems(dt, app.detailData as Record<string, unknown>)
        const hasKeyWeapons = items.some((item) => {
          const group = parseInt(String(item.master?.is_group ?? '0'))
          return WEAPON_KEY_GROUPS.has(group)
        })
        if (hasKeyWeapons) {
          hints.push(m.hint_weapon_keys())
        }
      }

      if (dt === 'character_stats') {
        hints.push(m.hint_character_bonuses())
      }

      if (dt.includes('weapon') || dt.includes('summon')) {
        if (dt.startsWith('list_') || dt.startsWith('collection_')) {
          const capitalized = itemType ? itemType.charAt(0).toUpperCase() + itemType.slice(1) : ''
          hints.push(m.hint_collapsed_sections({ type: itemType ?? '' }))
          hints.push(m.hint_level1_unselected({ type: capitalized }))
        }
      }
    } else if (app.activeTab === 'party' && partyCount >= 1 && partyCount <= 5) {
      hints.push(m.hint_party_switch())
    }

    return hints
  })

  const avatarUrl = $derived(
    app.auth?.avatar?.picture
      ? getImageUrl(`profile/${app.auth.avatar.picture}@2x.png`)
      : getImageUrl('profile/npc@2x.png')
  )

  const isCrewDetail = $derived(
    app.currentDetailDataType?.startsWith('unf_scores_') ||
    app.currentDetailDataType?.startsWith('unf_daily_scores_')
  )

  const detailTitle = $derived.by(() => {
    if (app.detailViewActive && app.currentDetailDataType) {
      if (app.currentDetailDataType.startsWith('party_')) {
        return app.partyName || ''
      }
      if (app.currentDetailDataType.startsWith('solomonis_deck_')) {
        return app.partyName || m.solomonis_extension_deck_title()
      }
      if (app.currentDetailDataType.startsWith('solomonis_run_')) {
        return app.partyName || m.solomonis_extension_run_title()
      }
      if (app.currentDetailDataType.startsWith('detail_') && app.detailData) {
        const d = app.detailData as { name?: string; master?: { name?: string } }
        const name = d.name || d.master?.name || getDataTypeName(app.currentDetailDataType)
        if (!app.currentDetailDataType.startsWith('detail_npc_')) return name
        return npcDetailDisplayName(name, npcStyleOf(d), npcStyleName(d))
      }
      if (app.currentDetailDataType.startsWith('unf_scores_')) {
        return m.crew_total_score()
      }
      if (app.currentDetailDataType.startsWith('unf_daily_scores_')) {
        return m.crew_daily_score()
      }
      return getDataTypeName(app.currentDetailDataType)
    }
    return ''
  })

  const detailSubtitle = $derived.by(() => {
    if (!app.detailViewActive || !app.currentDetailDataType) return undefined
    if (app.currentDetailDataType.startsWith('unf_scores_')) {
      const eventNum = app.currentDetailDataType.replace('unf_scores_', '')
      return m.crew_event_label({ eventNumber: eventNum })
    }
    if (app.currentDetailDataType.startsWith('unf_daily_scores_')) {
      const eventNum = app.currentDetailDataType.replace('unf_daily_scores_', '')
      return m.crew_event_label({ eventNumber: eventNum })
    }
    return undefined
  })

  function goBackFromDetail() {
    app.resetDetailState()
  }

  function togglePopover(e: MouseEvent) {
    e.stopPropagation()
    app.profilePopoverOpen = !app.profilePopoverOpen
  }

  onMount(async () => {
    // Check for extension updates
    const versionResponse = await checkExtensionVersion()
    if (versionResponse?.isOutdated && versionResponse.latest) {
      latestVersion = versionResponse.latest
    } else if (!isStoreBuild()) {
      // The update alert links to the store too, so only one shows
      const stored = await chrome.storage.local.get(STORE_NOTICE_DISMISSED_KEY)
      showStoreNotice = !stored[STORE_NOTICE_DISMISSED_KEY]
    }

    // Refresh user info
    if (app.auth?.access_token) {
      try {
        const userInfo = await fetchUserInfo(app.auth.access_token) as {
          avatar?: { picture?: string; element?: string }
          display_name?: string
          language?: string
          role?: number
          simple_portraits?: boolean
          spark_capture?: boolean
          default_import_visibility?: number
          theme?: string
          has_crew?: boolean
          crew_name?: string
          gamertag?: string
          username?: string
        }

        const updated = {
          ...app.auth,
          avatar: userInfo.avatar,
          displayName: userInfo.display_name || undefined,
          language: userInfo.language || app.auth.language,
          role: userInfo.role ?? app.auth.role,
          simplePortraits: userInfo.simple_portraits || false,
          sparkCapture: userInfo.spark_capture ?? true,
          defaultImportVisibility:
            userInfo.default_import_visibility ??
            app.auth.defaultImportVisibility,
          theme: userInfo.theme || app.auth.theme,
          hasCrew: !!(
            userInfo.has_crew ||
            userInfo.crew_name ||
            userInfo.gamertag
          ),
          user: {
            ...app.auth.user,
            username: userInfo.username || app.auth.user?.username
          }
        }

        await chrome.storage.local.set({ gbAuth: updated })
        app.auth = updated
      } catch {
        // Silently fail -- cached data remains usable
      }
    }
  })

  // Apply element color to body when auth changes
  $effect(() => {
    const element = app.auth?.avatar?.element
    document.body.classList.remove(...ELEMENT_CLASSES)
    if (element && (ELEMENT_CLASSES as readonly string[]).includes(element)) {
      document.body.classList.add(element)
    }
  })
</script>

<div class="view main-view">
  <NavigationBar title="granblue.team">
    {#snippet center()}
      <Tooltip content={m.extension_version({ version: chrome.runtime.getManifest().version })}>
        <span>granblue.team</span>
      </Tooltip>
    {/snippet}
    {#snippet right()}
      <button
        class="tab-profile"
        id="profileButton"
        class:active={app.profilePopoverOpen}
        onclick={togglePopover}
      >
        <img class="tab-avatar" id="tabAvatar" src={avatarUrl} alt={m.aria_profile_menu()} />
      </button>
    {/snippet}
  </NavigationBar>

  <TabNav />

  <div class="main-content">
    <UpdateBanner {latestVersion} />
    {#if showStoreNotice}
      <StoreNotice onDismiss={dismissStoreNotice} />
    {/if}
    <Hint hints={currentHints} hasUpdateBanner={(!!latestVersion || showStoreNotice) && !app.detailViewActive} />

    <div class="tab-content">
      <PartyPanel />
      <CollectionPanel />
      <CrewPanel />
      <DatabasePanel />
    </div>
  </div>

  <ProfilePopover />

  <DetailView title={detailTitle} subtitle={detailSubtitle} onBack={goBackFromDetail}>
    {#snippet navRight()}
      {#if isCrewDetail}
        <CrewActions />
      {:else}
        <DetailActions />
      {/if}
    {/snippet}
  </DetailView>

  <RaidPicker />

  <PlaylistPicker />
</div>
