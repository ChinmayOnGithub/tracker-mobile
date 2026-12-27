import type { WorkSession, WorkSessionResponse } from '@/api/types'
import { fastCache } from './dataCache'

export const WORK_SESSION_CACHE_TTL_MS = 60_000
export const WORK_ANALYTICS_CACHE_TTL_MS = 60_000

let workCacheEpoch = 0
const inFlightAnalytics = new Map<string, Promise<WorkSessionResponse>>()

export function workSessionCacheKey(date: string): string {
  return `work:session:${date}`
}

export function workAnalyticsCacheKey(params: {
  userId: string
  period: 'week' | 'month' | 'year'
  startDate: string
  endDate: string
  timezone: string
}): string {
  return [
    'work:analytics',
    params.userId || 'anonymous',
    params.period,
    params.startDate,
    params.endDate,
    params.timezone || 'UTC',
  ].join(':')
}

function pickPrimarySession(
  sessions: WorkSession[],
  activeSession: WorkSession | null,
  date: string
): WorkSession | null {
  const activeOnDate = activeSession?.date === date ? activeSession : null
  return (
    activeOnDate ||
    sessions.find((s) => s.status === 'ACTIVE') ||
    sessions.find((s) => s.status === 'PAUSED') ||
    sessions[sessions.length - 1] ||
    null
  )
}

export function seedWorkSessionCache(res: WorkSessionResponse, primaryDate?: string): void {
  const weekDates = res.weekDates ?? []
  const weekSessions = res.weekSessions ?? []

  if (primaryDate) {
    fastCache.set(workSessionCacheKey(primaryDate), res, WORK_SESSION_CACHE_TTL_MS)
  }

  for (const d of weekDates) {
    if (d === primaryDate) continue
    const sessionsForDate = weekSessions.filter((s) => s.date === d)
    const synthesized: WorkSessionResponse = {
      ...res,
      sessionsForDate,
      sessionForDate: pickPrimarySession(sessionsForDate, res.activeSession, d),
    }
    fastCache.set(workSessionCacheKey(d), synthesized, WORK_SESSION_CACHE_TTL_MS)
  }
}

export function fetchWorkAnalyticsCached(
  key: string,
  fetcher: () => Promise<WorkSessionResponse>,
  options: { force?: boolean } = {}
): Promise<WorkSessionResponse> {
  if (!options.force) {
    const existing = inFlightAnalytics.get(key)
    if (existing) return existing
  }

  const epochAtStart = workCacheEpoch
  const promise = fetcher()
    .then((res) => {
      // Only seed the cache if no mutation invalidated Work cache mid-flight.
      if (epochAtStart === workCacheEpoch) {
        fastCache.set(key, res, WORK_ANALYTICS_CACHE_TTL_MS)
      }
      return res
    })
    .finally(() => {
      if (inFlightAnalytics.get(key) === promise) {
        inFlightAnalytics.delete(key)
      }
    })

  inFlightAnalytics.set(key, promise)
  return promise
}

export function invalidateWorkSessionCache(): void {
  workCacheEpoch += 1
  inFlightAnalytics.clear()
  fastCache.invalidate('work:session:')
  fastCache.invalidate('work:analytics:')
}

export function getWorkCacheEpoch(): number {
  return workCacheEpoch
}
