import { beforeEach, describe, expect, it } from 'bun:test'
import type { WorkSessionResponse } from '@/api/types'
import { fastCache } from '@/utils/dataCache'
import {
  WORK_ANALYTICS_CACHE_TTL_MS,
  fetchWorkAnalyticsCached,
  getWorkCacheEpoch,
  invalidateWorkSessionCache,
  workAnalyticsCacheKey,
  workSessionCacheKey,
} from '@/utils/workSessionCache'

function makeResponse(weeklyTotalHours: number): WorkSessionResponse {
  return {
    activeSession: null,
    sessionForDate: null,
    sessionsForDate: [],
    weekDates: [
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ],
    weekStartDay: 'monday',
    weekSessions: [],
    weeklyTotalHours,
    weeklyOfficeHours: weeklyTotalHours,
    weeklyWfhHours: 0,
    weeklyGoal: 27,
  }
}

describe('Work Analytics Cache & Request Deduplication', () => {
  beforeEach(() => {
    fastCache.clear()
    invalidateWorkSessionCache()
  })

  it('scopes analytics cache keys by userId, period, startDate, endDate, and timezone', () => {
    const k1 = workAnalyticsCacheKey({
      userId: 'user-a',
      period: 'week',
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      timezone: 'Asia/Kolkata',
    })
    const k2 = workAnalyticsCacheKey({
      userId: 'user-b',
      period: 'week',
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      timezone: 'Asia/Kolkata',
    })
    const k3 = workAnalyticsCacheKey({
      userId: 'user-a',
      period: 'month',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      timezone: 'Asia/Kolkata',
    })
    const k4 = workAnalyticsCacheKey({
      userId: 'user-a',
      period: 'week',
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      timezone: 'UTC',
    })

    expect(new Set([k1, k2, k3, k4]).size).toBe(4)
  })

  it('deduplicates concurrent in-flight analytics fetches and seeds fastCache', async () => {
    const key = workAnalyticsCacheKey({
      userId: 'user-a',
      period: 'week',
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      timezone: 'Asia/Kolkata',
    })

    let calls = 0
    let resolveFetch!: (value: WorkSessionResponse) => void
    const pending = new Promise<WorkSessionResponse>((resolve) => {
      resolveFetch = resolve
    })

    const fetcher = () => {
      calls += 1
      return pending
    }

    const p1 = fetchWorkAnalyticsCached(key, fetcher)
    const p2 = fetchWorkAnalyticsCached(key, fetcher)
    expect(calls).toBe(1)

    resolveFetch(makeResponse(14.5))
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1.weeklyTotalHours).toBe(14.5)
    expect(r2.weeklyTotalHours).toBe(14.5)
    expect(fastCache.get<WorkSessionResponse>(key)?.weeklyTotalHours).toBe(14.5)
    expect(WORK_ANALYTICS_CACHE_TTL_MS).toBe(60_000)
  })

  it('invalidates both work session and analytics caches and prevents stale mid-flight seeding', async () => {
    const analyticsKey = workAnalyticsCacheKey({
      userId: 'user-a',
      period: 'week',
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      timezone: 'Asia/Kolkata',
    })
    const sessionKey = workSessionCacheKey('2026-12-08')
    fastCache.set(sessionKey, makeResponse(10), 60_000)
    fastCache.set(analyticsKey, makeResponse(10), 60_000)

    let resolveStale!: (value: WorkSessionResponse) => void
    const stalePromise = fetchWorkAnalyticsCached(analyticsKey, () => {
      return new Promise<WorkSessionResponse>((resolve) => {
        resolveStale = resolve
      })
    })

    const epochBefore = getWorkCacheEpoch()
    invalidateWorkSessionCache()
    expect(getWorkCacheEpoch()).toBe(epochBefore + 1)
    expect(fastCache.get(sessionKey)).toBeNull()
    expect(fastCache.get(analyticsKey)).toBeNull()

    // Resolving the pre-invalidation in-flight request must NOT write stale data into fastCache.
    resolveStale(makeResponse(10))
    await stalePromise
    expect(fastCache.get(analyticsKey)).toBeNull()
  })

  it('clears all cached work entries when switching accounts', () => {
    const keyUserA = workAnalyticsCacheKey({
      userId: 'user-a',
      period: 'week',
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      timezone: 'UTC',
    })
    fastCache.set(keyUserA, makeResponse(12), 60_000)
    expect(fastCache.get(keyUserA)).not.toBeNull()

    fastCache.clear()
    expect(fastCache.get(keyUserA)).toBeNull()
  })
})
