import { initDebugger } from '../debugger.js'
import { createDefaultCaptureHandler, sparkSync } from './capture.js'
import { rememberSparkCapture } from './spark-sync.js'
import { removeLegacyDetailCache } from './database-queue.js'
import { createDefaultMessageListener } from './message-router.js'
import { createDefaultWindowManager } from './window-manager.js'

let initialized = false

export function initializeBackground(): void {
  if (initialized) return
  initialized = true

  initDebugger(createDefaultCaptureHandler(), (tabId) => {
    void sparkSync.release(tabId)
  })

  const windowManager = createDefaultWindowManager()
  windowManager.registerListeners()

  chrome.runtime.onMessage.addListener(
    createDefaultMessageListener(windowManager)
  )

  // Draws captured while signed out or offline go out on start, and again
  // when the player signs in
  void sparkSync.flush()
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.gbAuth) return
    const { oldValue, newValue } = changes.gbAuth
    if (newValue) void sparkSync.flush()
    else if (oldValue) void rememberSparkCapture(oldValue)
  })

  removeLegacyDetailCache().catch((error: unknown) => {
    console.error('Failed to remove old detail captures:', error)
  })
}
