import { CACHE_PREFIXES } from '../constants.js'
import type { InterceptMetadata } from '../intercept-routes.js'
import {
  cacheDetailItem,
  cacheGuildInfo,
  cacheListPage,
  cacheParty,
  cacheSingleItem,
  cacheUnfScores
} from './cache-writes.js'
import { cacheCharacterStats } from './character-stats.js'
import { cacheSupportSummons } from './support-summons.js'
import { cacheWonders } from './wonders.js'
import { cacheSolomonisDeck, cacheSolomonisReport } from '../solomonis/cache.js'
import {
  isSolomonisReportDataType,
  SOLOMONIS_DECK
} from '../solomonis/routes.js'
import type { PageData } from './types.js'
import { createDefaultSparkSync, SPARK_DATA_TYPES } from './spark-sync.js'
import { authenticatedPost } from './api-client.js'

export interface CaptureDependencies {
  cacheParty: typeof cacheParty
  cacheCharacterStats: typeof cacheCharacterStats
  cacheListPage: typeof cacheListPage
  cacheDetailItem: typeof cacheDetailItem
  cacheUnfScores: typeof cacheUnfScores
  cacheGuildInfo: typeof cacheGuildInfo
  cacheSingleItem: typeof cacheSingleItem
  cacheSupportSummons: typeof cacheSupportSummons
  cacheWonders: typeof cacheWonders
  cacheSolomonisReport: typeof cacheSolomonisReport
  cacheSolomonisDeck: typeof cacheSolomonisDeck
  /** Queues a gacha draw or spark points for the player's spark */
  recordSpark: (
    dataType: string,
    data: unknown,
    timestamp: number,
    tabId?: number
  ) => Promise<boolean>
  notifyCaptured: (message: Record<string, unknown>) => Promise<unknown>
}

export function createCaptureHandler(dependencies: CaptureDependencies) {
  return async function handleInterceptedData(
    url: string,
    data: unknown,
    dataType: string,
    metadata: InterceptMetadata,
    timestamp: number,
    tabId?: number
  ): Promise<void> {
    if (!data || !dataType || dataType === 'unknown') {
      return
    }

    const { pageNumber, partyId, masterId, eventNumber } = metadata

    try {
      let actualDataType = dataType
      let cached = false

      if (dataType === 'party' && partyId) {
        cached = await dependencies.cacheParty(
          partyId,
          data as Record<string, unknown>,
          timestamp,
          url
        )
        actualDataType = `party_${partyId}`
      } else if (dataType === 'character_detail' || dataType === 'zenith_npc') {
        cached = await dependencies.cacheCharacterStats(
          dataType,
          data as Record<string, unknown>,
          masterId,
          timestamp,
          url
        )
        actualDataType = 'character_stats'
      } else if (dataType.startsWith('stash_')) {
        const stashNum = metadata.stashNumber ?? '1'
        const prefix = CACHE_PREFIXES[dataType]
        cached = await dependencies.cacheListPage(
          dataType,
          pageNumber,
          data as PageData,
          timestamp,
          prefix ? prefix + stashNum : undefined,
          metadata.stashName ?? undefined
        )
        actualDataType = `${dataType}_${stashNum}`
      } else if (
        dataType.startsWith('list_') ||
        dataType.startsWith('collection_')
      ) {
        cached = await dependencies.cacheListPage(
          dataType,
          pageNumber,
          data as PageData,
          timestamp
        )
      } else if (dataType.startsWith('detail_')) {
        const result = await dependencies.cacheDetailItem(
          dataType,
          data as Record<string, unknown>,
          timestamp
        )
        actualDataType = result.dataType
        cached = result.cached
        if (dataType === 'detail_npc') {
          const detail = data as Record<string, unknown>
          await dependencies.cacheCharacterStats(
            'character_detail',
            detail,
            ((detail.master as Record<string, unknown>)?.id as string) ?? null,
            timestamp,
            url
          )
        }
      } else if (
        (dataType === 'unf_scores' || dataType === 'unf_daily_scores') &&
        eventNumber
      ) {
        cached = await dependencies.cacheUnfScores(
          eventNumber,
          pageNumber,
          data,
          timestamp,
          dataType
        )
        actualDataType = `${dataType}_${eventNumber}`
      } else if (dataType === 'guild_info') {
        cached = await dependencies.cacheGuildInfo(data, timestamp)
        actualDataType = 'guild_info'
      } else if (dataType === 'support_summons') {
        cached = await dependencies.cacheSupportSummons(data, timestamp, url)
      } else if (dataType === 'wonders') {
        // Only the body is kept; the URL (with the player's uid) isn't.
        cached = await dependencies.cacheWonders(data, timestamp)
      } else if (SPARK_DATA_TYPES.has(dataType)) {
        // Only the parsed draw or points are kept; the URL (with the
        // player's uid) isn't.
        // A draw waits for its tab to leave the results screen
        cached = await dependencies.recordSpark(
          dataType,
          data,
          timestamp,
          tabId
        )
        actualDataType = 'spark'
      } else if (dataType === SOLOMONIS_DECK) {
        // Cached by the deck's priority from the body; the URL (with the
        // player's uid in its query) isn't passed on or kept.
        const deckDataType = await dependencies.cacheSolomonisDeck(
          data,
          timestamp
        )
        cached = deckDataType !== null
        if (deckDataType) actualDataType = deckDataType
      } else if (isSolomonisReportDataType(dataType)) {
        // Cached by report ID from the path; the URL itself isn't kept.
        const runDataType = await dependencies.cacheSolomonisReport(
          dataType,
          metadata.reportId,
          data,
          timestamp
        )
        cached = runDataType !== null
        if (runDataType) actualDataType = runDataType
      } else {
        cached = await dependencies.cacheSingleItem(
          dataType,
          data,
          timestamp,
          url
        )
      }

      if (cached) {
        dependencies
          .notifyCaptured({
            action: 'dataCaptured',
            dataType: actualDataType,
            pageNumber,
            timestamp
          })
          .catch(() => {})
      }
    } catch (error) {
      console.error('[Background] Error caching data:', error)
    }
  }
}

/** Sends captured draws; shared so the background can flush it on start */
export const sparkSync = createDefaultSparkSync(authenticatedPost)

export function createDefaultCaptureHandler() {
  return createCaptureHandler({
    cacheParty,
    cacheCharacterStats,
    cacheListPage,
    cacheDetailItem,
    cacheUnfScores,
    cacheGuildInfo,
    cacheSingleItem,
    cacheSupportSummons,
    cacheWonders,
    cacheSolomonisReport,
    cacheSolomonisDeck,
    recordSpark: sparkSync.record,
    notifyCaptured: (message) => chrome.runtime.sendMessage(message)
  })
}
