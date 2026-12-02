<!-- SparkRow - The spark the extension is building from the player's draws (GBF-329); opens it on the site -->

<script lang="ts">
  import { onMount } from 'svelte'
  import * as m from '../../paraglide/messages.js'
  import { getSiteBaseUrl } from '../../lib/constants.js'
  import { formatAge } from '../../lib/cache.js'
  import { app } from '../../lib/state/app.svelte.js'
  import { SPARK_CURRENT_KEY, sparkIsLive, type SparkCurrent } from '../../lib/spark/storage.js'
  import type { FormattedCacheStatus } from '../../lib/types/cache.js'
  import CacheItemRow from './CacheItemRow.svelte'

  let current = $state<SparkCurrent | null>(null)

  onMount(() => {
    chrome.storage.local.get(SPARK_CURRENT_KEY).then((stored) => {
      current = (stored[SPARK_CURRENT_KEY] as SparkCurrent | undefined) ?? null
    })
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && SPARK_CURRENT_KEY in changes) {
        current = (changes[SPARK_CURRENT_KEY]!.newValue as SparkCurrent | undefined) ?? null
      }
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  })

  const spark = $derived(current?.spark as
    | { id?: string; draws?: number; missing_draws?: number; in_progress?: boolean; characters?: string[]; moons?: string[]; summons?: string[] }
    | undefined)

  // The signed-in account's spark, while its spark window is open; checked
  // again each minute, since nothing is sent once the window ends
  let now = $state(Date.now())
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 60_000)
    return () => clearInterval(timer)
  })
  const shown = $derived(sparkIsLive(current, app.auth?.user?.id, now))

  const status = $derived.by((): FormattedCacheStatus => {
    const ssrs = (spark?.characters?.length ?? 0) + (spark?.moons?.length ?? 0) + (spark?.summons?.length ?? 0)
    const parts = [m.spark_draws({ count: spark?.draws ?? 0 }), m.spark_ssrs({ count: ssrs })]
    if (spark?.missing_draws) parts.push(m.spark_missing({ count: spark.missing_draws }))
    const age = Date.now() - (current?.updatedAt ?? Date.now())
    return {
      available: true,
      isStale: false,
      age,
      displayName: m.spark_current(),
      subtitle: parts.join(' · '),
      ageText: formatAge(age),
      statusClass: 'available'
    }
  })

  async function open() {
    const site = await getSiteBaseUrl()
    chrome.tabs.create({ url: `${site}/spark?saved=${encodeURIComponent(spark?.id ?? '')}` })
  }
</script>

{#if shown}
  <CacheItemRow {status} dataType="spark" onclick={open} />
{/if}
