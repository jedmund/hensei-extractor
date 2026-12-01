<!--
  Whether the extension builds sparks from the player's draws (GBF-329). Off
  until turned on; it saves to the account's spark_capture setting, which the
  site shares. Turning it off drops draws still waiting to be sent.
-->
<script lang="ts">
  import * as m from '../../paraglide/messages.js'
  import { app } from '../../lib/state/app.svelte.js'
  import { updateUserSettings } from '../../lib/auth.js'
  import { SPARK_OUTBOX_KEY } from '../../lib/background/spark-sync.js'
  import MenuSwitch from './MenuSwitch.svelte'

  async function handleToggle(checked: boolean) {
    if (!app.auth) return
    app.auth = { ...app.auth, sparkCapture: checked }

    const result = await chrome.storage.local.get('gbAuth')
    const gbAuth = result.gbAuth as Record<string, unknown> | undefined
    if (!gbAuth?.access_token) return

    gbAuth.sparkCapture = checked
    await chrome.storage.local.set({ gbAuth })
    if (!checked) await chrome.storage.local.set({ [SPARK_OUTBOX_KEY]: [] })
    try {
      await updateUserSettings(gbAuth.access_token as string, { spark_capture: checked })
    } catch {
      // The account keeps its old setting; the next sign-in reads it back
    }
  }
</script>

<MenuSwitch
  label={m.profile_spark_capture()}
  checked={app.auth?.sparkCapture ?? false}
  onCheckedChange={handleToggle}
>
  {#snippet left()}{m.switch_on()}{/snippet}
  {#snippet right()}{m.switch_off()}{/snippet}
</MenuSwitch>
