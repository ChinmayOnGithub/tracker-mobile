import type { WorkSession, WorkSessionResponse } from '@/api/types'
import { fastCache } from './dataCache'

export const WORK_SESSION_CACHE_TTL_MS = 60_000

export function workSessionCacheKey(date: string): string {
  return `work:session:${date}`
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

export function invalidateWorkSessionCache(): void {
  fastCache.invalidate('work:session:')
}
