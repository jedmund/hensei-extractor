import { describe, expect, it } from 'vitest'
import { sparkIsLive, type SparkCurrent } from './storage.js'

const NOW = Date.parse('2026-12-02T00:00:00Z')

const current = (
  spark: Record<string, unknown>,
  userId = 'user-1'
): SparkCurrent => ({
  userId,
  windowKey: 'legend:2026/11/30 12:00',
  spark: {
    id: 'spark-1',
    in_progress: true,
    ends_at: '2026-12-03T09:59:00Z',
    ...spark
  },
  updatedAt: NOW
})

describe('sparkIsLive', () => {
  it("shows the signed-in account's spark while its window is open", () => {
    expect(sparkIsLive(current({}), 'user-1', NOW)).toBe(true)
  })

  it("hides another account's spark", () => {
    expect(sparkIsLive(current({}), 'user-2', NOW)).toBe(false)
    expect(sparkIsLive(current({}), undefined, NOW)).toBe(false)
  })

  it('hides a spark whose window has ended, even if the API last said in progress', () => {
    expect(
      sparkIsLive(current({}), 'user-1', Date.parse('2026-12-03T10:00:00Z'))
    ).toBe(false)
  })

  it('hides a spark that is over or missing', () => {
    expect(sparkIsLive(current({ in_progress: false }), 'user-1', NOW)).toBe(
      false
    )
    expect(sparkIsLive(null, 'user-1', NOW)).toBe(false)
  })
})
