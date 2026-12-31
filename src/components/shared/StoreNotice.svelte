<!--
  Asks a player on a copy installed by hand to switch to the Chrome Web Store
  one, which updates itself. Dismissed for good; the profile menu keeps the
  link.
-->
<script lang="ts">
  import * as m from '../../paraglide/messages.js'
  import { STORE_URL } from '../../lib/store.js'
  import Button from './Button.svelte'
  import Icon from './Icon.svelte'

  interface Props {
    onDismiss: () => void
  }

  let { onDismiss }: Props = $props()
</script>

<div class="update-banner store-notice update-banner-enter" id="storeNotice">
  <div class="update-banner-text">
    <span>{m.store_notice_title()}</span>
    <span class="update-banner-subtitle">{m.store_notice_body()}</span>
  </div>
  <Button variant="element-ghost" element="water" size="small" class="update-link" onclick={() => window.open(STORE_URL, '_blank')}>
    {m.store_notice_link()}
  </Button>
  <button type="button" class="update-banner-close" aria-label={m.aria_close()} onclick={onDismiss}>
    <Icon name="close" size={12} />
  </button>
</div>
