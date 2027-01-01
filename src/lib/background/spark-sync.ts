/**
 * Sends the draws and spark points the extension reads to the player's
 * account (GBF-329), where they build one spark per spark window.
 *
 * Everything goes through an outbox in chrome.storage.local, sent in order:
 * a draw read while signed out, offline or with the API down waits there and
 * goes out on the next capture, sign-in or start of the service worker. The
 * API counts a draw once, so sending one twice is harmless. A draw the API
 * rejects as invalid is dropped rather than retried forever.
 *
 * Only parsed fields are kept, never the request URL (it carries the
 * player's uid) or the raw response.
 */

import type { ApiResult } from './types.js'
import { fetchUserInfo } from '../auth.js'
import {
  parseDrawResult,
  parsePointsReading,
  windowKey,
  type SparkDraw,
  type SparkPointsReading
} from '../spark/parse.js'
import {
  SPARK_CAPTURE_SIGNED_OUT_KEY,
  SPARK_CURRENT_KEY,
  SPARK_OUTBOX_KEY,
  type SparkCurrent
} from '../spark/storage.js'

/** Spark points last seen per window, so an unchanged page sends nothing */
const LAST_POINTS_KEY = 'sparkLastPoints'

/** Kept small: a long offline stretch is a few hundred draws at most */
const MAX_OUTBOX = 500
const MAX_WINDOWS = 10

/**
 * How long a draw waits for the player to leave its results before it goes
 * out anyway: long enough for the slowest animation, for a player who
 * leaves the results open
 */
export const HOLD_MS = 2 * 60 * 1000

export type SparkOutgoing = (
  | { kind: 'draw'; draw: SparkDraw; observedAt: string }
  | { kind: 'points'; reading: SparkPointsReading; observedAt: string }
) & {
  /**
   * The game tab whose results screen is showing this draw. It waits until
   * that tab moves on, so the site doesn't show the draw before the game
   * has; heldAt starts the HOLD_MS fallback.
   */
  heldTab?: number
  heldAt?: number
  /**
   * The granblue.team account signed in when it was captured. It's only
   * sent as that account: after a switch to another, it's dropped. Captured
   * signed out, it has none and goes to the next account that signs in.
   */
  userId?: string
}

/** Errors worth trying again later; anything else drops the entry */
const RETRYABLE = new Set([
  'not_logged_in',
  'invalid_token',
  'request_failed',
  'server_error',
  'rate_limited',
  'request_timeout'
])

/** The data types whose responses feed a spark (intercept-routes.ts) */
export const SPARK_DATA_TYPES = new Set([
  'gacha_result',
  'gacha_list',
  'gacha_classic_top'
])

export interface SparkSyncDependencies {
  post: (endpoint: string, body: unknown) => Promise<ApiResult>
  get: <T>(key: string) => Promise<T | undefined>
  set: (values: Record<string, unknown>) => Promise<void>
  /** The player's spark capture setting; nothing is queued while it's off */
  enabled: () => Promise<boolean>
  /** The signed-in granblue.team account, if any */
  userId: () => Promise<string | undefined>
  now?: () => number
}

export function createSparkSync(deps: SparkSyncDependencies) {
  let flushing: Promise<void> | null = null
  let updating: Promise<void> = Promise.resolve()
  const now = deps.now ?? Date.now

  const held = (entry: SparkOutgoing) =>
    entry.heldTab !== undefined && now() - (entry.heldAt ?? 0) < HOLD_MS

  async function outbox(): Promise<SparkOutgoing[]> {
    return (await deps.get<SparkOutgoing[]>(SPARK_OUTBOX_KEY)) ?? []
  }

  async function lastPoints(): Promise<Record<string, number>> {
    return (await deps.get<Record<string, number>>(LAST_POINTS_KEY)) ?? {}
  }

  async function rememberPoints(key: string, points: number): Promise<void> {
    const seen = await lastPoints()
    delete seen[key]
    const entries = [...Object.entries(seen), [key, points] as const].slice(
      -MAX_WINDOWS
    )
    await deps.set({ [LAST_POINTS_KEY]: Object.fromEntries(entries) })
  }

  /**
   * Changes the outbox, one change at a time: storage has no transactions,
   * so a draw captured while another is sent could otherwise be overwritten
   */
  function updateOutbox(
    change: (queued: SparkOutgoing[]) => SparkOutgoing[]
  ): Promise<void> {
    const update = updating.then(async () => {
      const next = change(await outbox())
      await deps.set({ [SPARK_OUTBOX_KEY]: next.slice(-MAX_OUTBOX) })
    })
    updating = update.catch(() => {})
    return update
  }

  function enqueue(entry: SparkOutgoing): Promise<void> {
    return updateOutbox((queued) => [...queued, entry])
  }

  /** Queues ahead of the first held draw, so it isn't kept waiting */
  function enqueueUnheld(entry: SparkOutgoing): Promise<void> {
    return updateOutbox((queued) => {
      const at = queued.findIndex(held)
      return at === -1
        ? [...queued, entry]
        : [...queued.slice(0, at), entry, ...queued.slice(at)]
    })
  }

  function request(entry: SparkOutgoing): [string, unknown] {
    if (entry.kind === 'draw') {
      const { window, points, count, items } = entry.draw
      return [
        '/sparks/draws',
        {
          window,
          draw: { points, count, items, observed_at: entry.observedAt }
        }
      ]
    }
    const { window, points } = entry.reading
    return [
      '/sparks/points',
      { window, points: { points, observed_at: entry.observedAt } }
    ]
  }

  function windowOf(entry: SparkOutgoing) {
    return entry.kind === 'draw' ? entry.draw.window : entry.reading.window
  }

  async function sendAll(): Promise<void> {
    for (;;) {
      const queued = await outbox()
      const entry = queued[0]
      // Everything after a draw still on its results screen waits with it,
      // so the account sees draws in order
      if (!entry || held(entry)) return
      // Signed out, it waits for the player to sign back in
      const userId = await deps.userId()
      if (!userId) return
      if (entry.userId && entry.userId !== userId) {
        await updateOutbox((entries) => entries.slice(1))
        continue
      }

      const [endpoint, body] = request(entry)
      const result = await deps.post(endpoint, body)
      if (result.error && RETRYABLE.has(result.error)) return

      // Sent, or rejected for good; either way it leaves the outbox
      await updateOutbox((entries) => entries.slice(1))

      const spark = result.error
        ? null
        : (result.data?.spark as Record<string, unknown> | null | undefined)
      if (spark) {
        const current: SparkCurrent = {
          userId,
          windowKey: windowKey(windowOf(entry)),
          spark,
          updatedAt: Date.now()
        }
        await deps.set({ [SPARK_CURRENT_KEY]: current })
      }
    }
  }

  /** Sends what's waiting; one send runs at a time */
  function flush(): Promise<void> {
    flushing ??= sendAll()
      .catch((error: unknown) =>
        console.error('[Spark] Sending failed:', error)
      )
      .finally(() => {
        flushing = null
      })
    return flushing
  }

  /**
   * Reads a captured gacha response and queues what it says. True when
   * something was queued.
   */
  async function record(
    dataType: string,
    data: unknown,
    timestamp: number,
    tabId?: number
  ): Promise<boolean> {
    if (!(await deps.enabled())) return false
    const userId = await deps.userId()
    const observedAt = new Date(timestamp).toISOString()
    if (dataType === 'gacha_result') {
      const draw = parseDrawResult(data)
      if (!draw) return false
      await rememberPoints(windowKey(draw.window), draw.points)
      // Drawing again means the last results were seen
      if (tabId !== undefined) await unhold(tabId)
      // The count isn't a spoiler: it goes out now, and the items once the
      // player has seen them. Until then the account counts these draws
      // without their items.
      if (tabId !== undefined) {
        await enqueueUnheld({
          kind: 'points',
          reading: { window: draw.window, points: draw.points },
          observedAt,
          userId
        })
      }
      await enqueue({
        kind: 'draw',
        draw,
        observedAt,
        userId,
        ...(tabId === undefined ? {} : { heldTab: tabId, heldAt: now() })
      })
      // The fallback for results left open; best-effort, since the service
      // worker may sleep, and the next flush checks the time again
      if (tabId !== undefined) setTimeout(() => void flush(), HOLD_MS + 1000)
    } else {
      const reading = parsePointsReading(
        data,
        dataType === 'gacha_classic_top' ? 'classic' : 'legend'
      )
      if (!reading) return false
      const key = windowKey(reading.window)
      // The page shows the same points on every visit; only a change is news
      if ((await lastPoints())[key] === reading.points) return false
      await rememberPoints(key, reading.points)
      await enqueue({ kind: 'points', reading, observedAt, userId })
    }
    void flush()
    return true
  }

  async function unhold(tabId: number): Promise<boolean> {
    let found = false
    await updateOutbox((queued) =>
      queued.map((entry) => {
        if (entry.heldTab !== tabId) return entry
        found = true
        const { heldTab: _tab, heldAt: _at, ...rest } = entry
        return rest
      })
    )
    return found
  }

  /**
   * The game tab moved on from its results (another page, another tab URL,
   * closed): its draws have been seen and can go out
   */
  async function release(tabId: number): Promise<void> {
    if (await unhold(tabId)) await flush()
  }

  return { record, flush, release }
}

/** How often the background re-reads the setting, which the site can change */
const SETTING_CHECK_MS = 10 * 60 * 1000
let settingCheckedAt = 0

/**
 * The account's spark capture setting. Kept with the sign-in; read again from
 * the account now and then, so turning it on or off on the site reaches a
 * background that never opened the side panel. Signed out, it's the setting
 * the last account had.
 */
async function sparkCaptureEnabled(): Promise<boolean> {
  const { gbAuth, [SPARK_CAPTURE_SIGNED_OUT_KEY]: signedOut } =
    await chrome.storage.local.get(['gbAuth', SPARK_CAPTURE_SIGNED_OUT_KEY])
  const auth = gbAuth as
    | { access_token?: string; sparkCapture?: boolean }
    | undefined
  if (!auth?.access_token) return signedOut !== false
  if (Date.now() - settingCheckedAt < SETTING_CHECK_MS) {
    return auth.sparkCapture !== false
  }

  settingCheckedAt = Date.now()
  try {
    const info = (await fetchUserInfo(auth.access_token)) as {
      spark_capture?: boolean
    } | null
    if (typeof info?.spark_capture !== 'boolean')
      return auth.sparkCapture !== false
    if (info.spark_capture !== auth.sparkCapture) {
      // Read again: the side panel may have written the sign-in meanwhile
      const latest = (await chrome.storage.local.get('gbAuth')).gbAuth
      if (latest) {
        await chrome.storage.local.set({
          gbAuth: { ...latest, sparkCapture: info.spark_capture }
        })
      }
    }
    return info.spark_capture
  } catch {
    return auth.sparkCapture !== false
  }
}

/**
 * Keeps the account's spark capture setting when it signs out, which clears
 * the stored sign-in, so a player who turned it off isn't captured signed out
 */
export async function rememberSparkCapture(signedOut: unknown): Promise<void> {
  const { sparkCapture } = signedOut as { sparkCapture?: boolean }
  await chrome.storage.local.set({
    [SPARK_CAPTURE_SIGNED_OUT_KEY]: sparkCapture !== false
  })
}

export function createDefaultSparkSync(post: SparkSyncDependencies['post']) {
  return createSparkSync({
    post,
    get: async <T>(key: string) =>
      (await chrome.storage.local.get(key))[key] as T | undefined,
    set: (values) => chrome.storage.local.set(values),
    enabled: sparkCaptureEnabled,
    userId: async () => {
      const { gbAuth } = await chrome.storage.local.get('gbAuth')
      const auth = gbAuth as
        | { access_token?: string; user?: { id?: string } }
        | undefined
      return auth?.access_token ? auth.user?.id : undefined
    }
  })
}
