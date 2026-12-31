import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createDefaultSparkSync,
  createSparkSync,
  HOLD_MS,
  rememberSparkCapture
} from './spark-sync.js'
import { SPARK_CURRENT_KEY, SPARK_OUTBOX_KEY } from '../spark/storage.js'
import type { ApiResult } from './types.js'

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(`../spark/__fixtures__/${name}`, import.meta.url),
      'utf8'
    )
  )

function setup(
  results: ApiResult[] = [],
  enabled = true,
  clock = { now: TIME_NOW },
  account: { id: string | undefined } = { id: 'user-1' }
) {
  const store: Record<string, unknown> = {}
  const post = vi.fn(
    async (_endpoint: string, _body: unknown): Promise<ApiResult> =>
      results.shift() ?? { data: { spark: { id: 'spark-1', draws: 10 } } }
  )
  const sync = createSparkSync({
    post,
    get: async <T>(key: string) => store[key] as T | undefined,
    set: async (values) => void Object.assign(store, values),
    enabled: async () => enabled,
    userId: async () => account.id,
    now: () => clock.now
  })
  return { sync, post, store }
}

const TIME = Date.parse('2026-12-01T21:17:47Z')
const TIME_NOW = 1_000_000

describe('spark sync', () => {
  it('sends a draw and keeps the spark the API returns', async () => {
    const { sync, post, store } = setup()

    await expect(
      sync.record('gacha_result', fixture('result-legend-10.json'), TIME)
    ).resolves.toBe(true)
    await sync.flush()

    expect(post).toHaveBeenCalledWith('/sparks/draws', {
      window: {
        gacha: 'legend',
        starts: '2026/11/30 12:00',
        ends: '2026/12/3 18:59'
      },
      draw: expect.objectContaining({
        points: 10,
        count: 10,
        observed_at: '2026-12-01T21:17:47.000Z'
      })
    })
    expect(store[SPARK_OUTBOX_KEY]).toEqual([])
    expect(store[SPARK_CURRENT_KEY]).toMatchObject({ spark: { id: 'spark-1' } })
  })

  it('keeps draws while signed out or offline, and sends them in order later', async () => {
    const { sync, post, store } = setup([{ error: 'not_logged_in' }])

    await sync.record('gacha_result', fixture('result-legend-10.json'), TIME)
    await sync.flush()
    expect(store[SPARK_OUTBOX_KEY]).toHaveLength(1)

    await sync.record(
      'gacha_result',
      fixture('result-legend-ticket.json'),
      TIME + 1000
    )
    await sync.flush()

    const points = post.mock.calls.map(
      ([, body]) => (body as { draw: { points: number } }).draw.points
    )
    expect(points).toEqual([10, 10, 11])
    expect(store[SPARK_OUTBOX_KEY]).toEqual([])
  })

  it('drops a draw the API rejects instead of retrying it forever', async () => {
    const { sync, store } = setup([{ error: 'invalid_data' }])

    await sync.record('gacha_result', fixture('result-legend-10.json'), TIME)
    await sync.flush()

    expect(store[SPARK_OUTBOX_KEY]).toEqual([])
  })

  it('sends gacha page points only when they change', async () => {
    const { sync, post } = setup()

    await sync.record('gacha_list', fixture('gacha-list.json'), TIME)
    await sync.flush()
    await expect(
      sync.record('gacha_list', fixture('gacha-list.json'), TIME + 1000)
    ).resolves.toBe(false)
    await sync.flush()

    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith('/sparks/points', {
      window: {
        gacha: 'legend',
        starts: '2026/11/30 12:00',
        ends: '2026/12/3 18:59'
      },
      points: { points: 11, observed_at: '2026-12-01T21:17:47.000Z' }
    })
  })

  it('takes the points after a draw as seen, so the page that follows sends nothing', async () => {
    const { sync, post } = setup()

    await sync.record(
      'gacha_result',
      fixture('result-legend-ticket.json'),
      TIME
    )
    await sync.flush()
    await expect(
      sync.record('gacha_list', fixture('gacha-list.json'), TIME + 1000)
    ).resolves.toBe(false)

    expect(post).toHaveBeenCalledTimes(1)
  })

  it('queues nothing while the player has spark capture off', async () => {
    const { sync, post, store } = setup([], false)

    await expect(
      sync.record('gacha_result', fixture('result-legend-10.json'), TIME)
    ).resolves.toBe(false)
    await sync.flush()

    expect(store[SPARK_OUTBOX_KEY]).toBeUndefined()
    expect(post).not.toHaveBeenCalled()
  })

  describe('a draw on its results screen', () => {
    // Only draws carry items; the count goes out on its own straight away
    const drawsSent = (post: { mock: { calls: unknown[][] } }) =>
      post.mock.calls.filter(([endpoint]) => endpoint === '/sparks/draws')
    const GAME_TAB = 7

    it('sends the count now and the items once the game tab leaves the results', async () => {
      const { sync, post } = setup()

      await sync.record(
        'gacha_result',
        fixture('result-legend-10.json'),
        TIME,
        GAME_TAB
      )
      await sync.flush()
      expect(post.mock.calls.map(([endpoint]) => endpoint)).toEqual([
        '/sparks/points'
      ])
      expect(post.mock.calls[0]![1]).toMatchObject({ points: { points: 10 } })

      await sync.release(GAME_TAB)
      expect(post.mock.calls.map(([endpoint]) => endpoint)).toEqual([
        '/sparks/points',
        '/sparks/draws'
      ])
    })

    it('goes out when the player draws again', async () => {
      const { sync, post } = setup()

      await sync.record(
        'gacha_result',
        fixture('result-legend-10.json'),
        TIME,
        GAME_TAB
      )
      await sync.record(
        'gacha_result',
        fixture('result-legend-ticket.json'),
        TIME,
        GAME_TAB
      )
      await sync.flush()

      const points = drawsSent(post).map(
        ([, body]) => (body as { draw: { points: number } }).draw.points
      )
      expect(points).toEqual([10])
    })

    it('holds back what came after it, so draws arrive in order', async () => {
      const { sync, post } = setup()

      await sync.record(
        'gacha_result',
        fixture('result-legend-ticket.json'),
        TIME,
        GAME_TAB
      )
      await sync.record(
        'gacha_result',
        fixture('result-classic-10.json'),
        TIME,
        8
      )
      await sync.release(8)

      expect(drawsSent(post)).toHaveLength(0)
    })

    it('goes out anyway once results are left open long enough', async () => {
      const clock = { now: TIME_NOW }
      const { sync, post } = setup([], true, clock)

      await sync.record(
        'gacha_result',
        fixture('result-legend-10.json'),
        TIME,
        GAME_TAB
      )
      clock.now += HOLD_MS
      await sync.flush()

      expect(drawsSent(post)).toHaveLength(1)
    })

    it('leaves other tabs alone', async () => {
      const { sync, post } = setup()

      await sync.record(
        'gacha_result',
        fixture('result-legend-10.json'),
        TIME,
        GAME_TAB
      )
      await sync.release(99)

      expect(drawsSent(post)).toHaveLength(0)
    })
  })

  describe('accounts', () => {
    it('keeps draws while signed out and sends them on sign-in', async () => {
      const account: { id: string | undefined } = { id: 'user-1' }
      const { sync, post, store } = setup([], true, { now: TIME_NOW }, account)

      account.id = 'user-1'
      await sync.record('gacha_result', fixture('result-legend-10.json'), TIME)
      account.id = undefined
      await sync.flush()
      expect(post).not.toHaveBeenCalled()
      expect(store[SPARK_OUTBOX_KEY]).toHaveLength(1)

      account.id = 'user-1'
      await sync.flush()
      expect(post).toHaveBeenCalledTimes(1)
      expect(store[SPARK_CURRENT_KEY]).toMatchObject({ userId: 'user-1' })
    })

    it('drops draws captured for another account instead of sending them as this one', async () => {
      const account: { id: string | undefined } = { id: 'user-1' }
      const { sync, post, store } = setup(
        [{ error: 'not_logged_in' }],
        true,
        { now: TIME_NOW },
        account
      )

      await sync.record('gacha_result', fixture('result-legend-10.json'), TIME)
      await sync.flush()
      account.id = 'user-2'
      await sync.flush()

      expect(post).toHaveBeenCalledTimes(1)
      expect(store[SPARK_OUTBOX_KEY]).toEqual([])
    })

    it('sends draws captured signed out to the next account, in order', async () => {
      const account: { id: string | undefined } = { id: undefined }
      const { sync, post, store } = setup([], true, { now: TIME_NOW }, account)

      await expect(
        sync.record('gacha_result', fixture('result-legend-10.json'), TIME)
      ).resolves.toBe(true)
      await sync.flush()
      expect(post).not.toHaveBeenCalled()

      account.id = 'user-1'
      await sync.record(
        'gacha_result',
        fixture('result-legend-ticket.json'),
        TIME + 1000
      )
      await sync.flush()

      expect(post.mock.calls.map(([, body]) => body)).toMatchObject([
        { draw: { points: 10, observed_at: '2026-12-01T21:17:47.000Z' } },
        { draw: { points: 11, observed_at: '2026-12-01T21:17:48.000Z' } }
      ])
      expect(store[SPARK_OUTBOX_KEY]).toEqual([])
    })

    it('queues nothing signed out when the last account had capture off', async () => {
      const { sync, store } = setup(
        [],
        false,
        { now: TIME_NOW },
        { id: undefined }
      )

      await expect(
        sync.record('gacha_result', fixture('result-legend-10.json'), TIME)
      ).resolves.toBe(false)
      expect(store[SPARK_OUTBOX_KEY]).toBeUndefined()
    })
  })

  it('keeps a draw captured while another is being sent', async () => {
    const { sync, post } = setup()

    await Promise.all([
      sync.record('gacha_result', fixture('result-legend-10.json'), TIME),
      sync.record('gacha_result', fixture('result-legend-ticket.json'), TIME),
      sync.record('gacha_result', fixture('result-classic-10.json'), TIME)
    ])
    await sync.flush()
    await sync.flush()

    expect(post).toHaveBeenCalledTimes(3)
  })

  describe('the setting while signed out', () => {
    const useStorage = (stored: Record<string, unknown>) => {
      vi.stubGlobal('chrome', {
        storage: {
          local: {
            get: async (keys: string | string[]) =>
              Object.fromEntries(
                [keys].flat().map((key) => [key, stored[key]])
              ),
            set: async (values: Record<string, unknown>) =>
              void Object.assign(stored, values)
          }
        }
      })
      return createDefaultSparkSync(async () => ({}))
    }
    const draw = (sync: ReturnType<typeof useStorage>) =>
      sync.record('gacha_result', fixture('result-legend-10.json'), TIME)

    afterEach(() => vi.unstubAllGlobals())

    it('captures by default, and stays off after an account that turned it off', async () => {
      await expect(draw(useStorage({}))).resolves.toBe(true)

      const stored = {}
      const sync = useStorage(stored)
      await rememberSparkCapture({ access_token: 'a', sparkCapture: false })
      await expect(draw(sync)).resolves.toBe(false)

      await rememberSparkCapture({ access_token: 'b' })
      await expect(draw(sync)).resolves.toBe(true)
    })
  })

  it('ignores responses that are not draws or spark points', async () => {
    const { sync, post } = setup()
    await expect(
      sync.record('gacha_result', { error: 'x' }, TIME)
    ).resolves.toBe(false)
    expect(post).not.toHaveBeenCalled()
  })
})
