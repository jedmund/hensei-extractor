/**
 * Where the background keeps the player's spark capture (GBF-329), shared
 * with the side panel. No imports, so the side panel doesn't bundle the
 * background's sending code to read it.
 */

/** Draws and points readings waiting to be sent, in order */
export const SPARK_OUTBOX_KEY = 'sparkOutbox'
/** The spark the API last returned, for the side panel */
export const SPARK_CURRENT_KEY = 'sparkCurrent'
/** Whether to capture while signed out: the setting of the last account */
export const SPARK_CAPTURE_SIGNED_OUT_KEY = 'sparkCaptureSignedOut'

export interface SparkCurrent {
  /** The granblue.team account the spark belongs to */
  userId?: string
  windowKey: string
  spark: Record<string, unknown>
  updatedAt: number
}

/**
 * Whether the side panel shows the spark: the signed-in account's, still in
 * progress, and with its spark window not yet over (the API's in_progress
 * is as of the last draw sent)
 */
export function sparkIsLive(
  current: SparkCurrent | null | undefined,
  userId: string | undefined,
  now: number = Date.now()
): boolean {
  const spark = current?.spark
  if (!spark?.id || spark.in_progress !== true) return false
  if (!userId || current?.userId !== userId) return false
  const ends =
    typeof spark.ends_at === 'string' ? Date.parse(spark.ends_at) : NaN
  return Number.isNaN(ends) || ends > now
}
