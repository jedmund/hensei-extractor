/**
 * Reads the game's gacha responses into what the API's spark capture takes
 * (GBF-329): each draw's items with the spark points after it, and the spark
 * points the gacha pages show without a draw. Pure; nothing here touches
 * chrome APIs.
 *
 * The draw result (`/gacha/result//legend/<id>`, `/gacha/result//classic/<id>`)
 * carries the spark window it counts toward in `ceiling`. Premium, Flash Gala
 * and Legend Festival all report as `legend`; the API tells them apart.
 */

/** The game's spark window a draw or reading belongs to */
export interface SparkWindow {
  /** The game's gacha kind: `legend` (Premium-type) or `classic` */
  gacha: string
  /** JST, as the game writes it: "2026/11/30 12:00" */
  starts: string
  ends: string
  /** A Classic series (`classic_series_id`) and its number (1, 2, 3) */
  series_id?: string
  series_number?: string
  collaboration?: boolean
}

export interface SparkDrawItem {
  /** The game's id, which is the catalogue's granblue_id */
  id: string
  type: 'weapon' | 'summon'
  /** 4 SSR, 3 SR, 2 R */
  rarity: number
  /** The game turned it into a Gold Moon: its character was already owned */
  moon: boolean
}

export interface SparkDraw {
  window: SparkWindow
  /** Spark points after the draw */
  points: number
  count: number
  items: SparkDrawItem[]
}

export interface SparkPointsReading {
  window: SparkWindow
  points: number
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function toInteger(value: unknown): number | null {
  const number =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value)
        : NaN
  return Number.isInteger(number) && number >= 0 ? number : null
}

const GAME_TIME = /^\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}$/

/**
 * The window from a response's `ceiling`, or null when the gacha earns no
 * spark points. `seriesNumber` comes from the response's classic_series_data.
 */
function readWindow(
  gacha: string,
  ceiling: unknown,
  seriesNumber: unknown,
  collaboration: boolean
): SparkWindow | null {
  if (!isObject(ceiling) || ceiling.is_available === false) return null
  const { start, end } = ceiling
  if (typeof start !== 'string' || typeof end !== 'string') return null
  if (!GAME_TIME.test(start) || !GAME_TIME.test(end)) return null

  const window: SparkWindow = { gacha, starts: start, ends: end }
  const seriesId = toInteger(ceiling.classic_series_id)
  if (seriesId !== null) window.series_id = String(seriesId)
  const number = toInteger(seriesNumber)
  if (number !== null) window.series_number = String(number)
  if (collaboration) window.collaboration = true
  return window
}

function readItem(raw: unknown): SparkDrawItem | null {
  if (!isObject(raw)) return null
  const id =
    typeof raw.reward_id === 'string'
      ? raw.reward_id
      : String(raw.reward_id ?? '')
  const type = raw.reward_type
  const rarity = toInteger(raw.reward_rare_val)
  if (
    !/^[12]\d{9}$/.test(id) ||
    (type !== 'weapon' && type !== 'summon') ||
    rarity === null
  ) {
    return null
  }
  // The game sends the moon's rarity ("2", "3", "4") or false
  const moon =
    raw.moon_rarity !== false &&
    raw.moon_rarity != null &&
    raw.moon_rarity !== ''
  return { id, type, rarity, moon }
}

/** A draw result, or null when it isn't one the spark counts */
export function parseDrawResult(data: unknown): SparkDraw | null {
  if (!isObject(data) || !Array.isArray(data.result)) return null
  const gacha = typeof data.type === 'string' ? data.type : null
  if (!gacha) return null

  const seriesNumber = isObject(data.classic_series_data)
    ? data.classic_series_data.classic_display_num
    : undefined
  const window = readWindow(
    gacha,
    data.ceiling,
    seriesNumber,
    data.is_collaboration === true
  )
  const points = isObject(data.ceiling)
    ? toInteger(data.ceiling.use_count)
    : null
  if (!window || points === null) return null

  const items = data.result.map(readItem)
  if (items.length === 0 || items.some((item) => item === null)) return null
  const count = toInteger(data.count) ?? items.length

  return { window, points, count, items: items as SparkDrawItem[] }
}

/**
 * The spark points the gacha list (`/gacha/list`, the Premium-type window)
 * or a Classic series' page shows, without a draw
 */
export function parsePointsReading(
  data: unknown,
  gacha: 'legend' | 'classic'
): SparkPointsReading | null {
  if (!isObject(data)) return null
  const seriesNumber = isObject(data.classic_series_data)
    ? data.classic_series_data.classic_display_num
    : undefined
  const window = readWindow(gacha, data.ceiling, seriesNumber, false)
  const points = isObject(data.ceiling)
    ? toInteger(data.ceiling.use_count)
    : null
  if (!window || points === null) return null
  return { window, points }
}

/** A stable key for a window, matching how the API groups draws */
export function windowKey(window: SparkWindow): string {
  return [window.gacha, window.series_id, window.starts]
    .filter(Boolean)
    .join(':')
}
