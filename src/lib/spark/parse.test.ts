import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawResult, parsePointsReading, windowKey } from './parse.js'

// Trimmed from real captures (2026-12-01, a Legend Festival and Classic III):
// only the fields read here, with no tokens, uid or random keys
const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')
  )

const legendWindow = {
  gacha: 'legend',
  starts: '2026/11/30 12:00',
  ends: '2026/12/3 18:59'
}

describe('parseDrawResult', () => {
  it('reads a 10-part draw with the spark points after it', () => {
    const draw = parseDrawResult(fixture('result-legend-10.json'))

    expect(draw).toMatchObject({ window: legendWindow, points: 10, count: 10 })
    expect(draw?.items).toHaveLength(10)
    expect(draw?.items.filter((item) => item.rarity === 4)).toEqual([
      { id: '1040029200', type: 'weapon', rarity: 4, moon: false }
    ])
  })

  it("reads the game's Gold Moon flag", () => {
    const draw = parseDrawResult(fixture('result-legend-10.json'))
    expect(draw?.items.find((item) => item.id === '1020002200')?.moon).toBe(
      true
    )
    expect(draw?.items.find((item) => item.id === '1020301600')?.moon).toBe(
      false
    )
  })

  it('reads a ticket draw on the same window', () => {
    const draw = parseDrawResult(fixture('result-legend-ticket.json'))
    expect(draw).toMatchObject({ window: legendWindow, points: 11, count: 1 })
    expect(draw?.items).toEqual([
      { id: '2020031000', type: 'summon', rarity: 2, moon: false }
    ])
  })

  it("keys a Classic draw on its series' window", () => {
    const draw = parseDrawResult(fixture('result-classic-10.json'))
    expect(draw?.window).toEqual({
      gacha: 'classic',
      starts: '2026/3/10 19:00',
      ends: '2027/3/10 18:59',
      series_id: '502041',
      series_number: '3'
    })
    expect(draw?.points).toBe(10)
  })

  it('reads nothing from a gacha that earns no spark points', () => {
    const data = fixture('result-legend-10.json') as Record<string, unknown>
    expect(
      parseDrawResult({ ...data, ceiling: { is_available: false } })
    ).toBeNull()
    expect(parseDrawResult({ ...data, ceiling: undefined })).toBeNull()
  })

  it('reads nothing from an item it does not recognize', () => {
    const data = fixture('result-legend-ticket.json') as Record<string, unknown>
    expect(
      parseDrawResult({
        ...data,
        result: [{ reward_id: 'x', reward_type: 'item' }]
      })
    ).toBeNull()
    expect(parseDrawResult({ error: 'x' })).toBeNull()
  })
})

describe('parsePointsReading', () => {
  it('reads the Premium-type points from the gacha list', () => {
    expect(parsePointsReading(fixture('gacha-list.json'), 'legend')).toEqual({
      window: legendWindow,
      points: 11
    })
  })

  it("reads a Classic series' points from its page", () => {
    expect(
      parsePointsReading(fixture('classic-top.json'), 'classic')
    ).toMatchObject({
      window: { gacha: 'classic', series_id: '502041', series_number: '3' },
      points: 10
    })
  })
})

describe('windowKey', () => {
  it('keys on the start, so an extended end is the same window', () => {
    expect(windowKey(legendWindow)).toBe(
      windowKey({ ...legendWindow, ends: '2026/12/4 18:59' })
    )
    expect(windowKey({ ...legendWindow, series_id: '502041' })).not.toBe(
      windowKey(legendWindow)
    )
  })
})
