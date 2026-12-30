import type { WorkSession, WorkSessionResponse } from '@/api/client'
import { calculateSessionHours, getWeekDates, isWeekend } from '@/domain/work'

export const MAX_HOURS_PER_DAY_THRESHOLD = 24

export function computeWorkProgressSegments(
  completedOfficeHours: number,
  currentOfficeHours: number,
  weeklyGoal: number
): { completedPercent: number; currentPercent: number; totalPercent: number } {
  if (!Number.isFinite(weeklyGoal) || weeklyGoal <= 0) {
    return { completedPercent: 0, currentPercent: 0, totalPercent: 0 }
  }
  const safeCompleted = Math.max(0, Number.isFinite(completedOfficeHours) ? completedOfficeHours : 0)
  const safeCurrent = Math.max(0, Number.isFinite(currentOfficeHours) ? currentOfficeHours : 0)
  const completedPercent = Math.min(100, (safeCompleted / weeklyGoal) * 100)
  const currentPercent = Math.min(
    Math.max(0, 100 - completedPercent),
    (safeCurrent / weeklyGoal) * 100
  )
  return {
    completedPercent,
    currentPercent,
    totalPercent: Math.min(100, completedPercent + currentPercent),
  }
}

export function formatWeekRangeLabel(startDate: string, endDate: string): string {
  const [startYear, startMonth, startDay] = startDate.split('-').map(Number)
  const [endYear, endMonth, endDay] = endDate.split('-').map(Number)
  const start = new Date(Date.UTC(startYear || 2026, (startMonth || 1) - 1, startDay || 1))
  const end = new Date(Date.UTC(endYear || 2026, (endMonth || 1) - 1, endDay || 1))

  const startLabel = start.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    timeZone: 'UTC',
  })
  const endLabel = end.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    timeZone: 'UTC',
  })

  if (startYear === endYear) {
    return `${startLabel} – ${endLabel}, ${startYear}`
  }
  return `${startLabel}, ${startYear} – ${endLabel}, ${endYear}`
}

export function getAuthoritativeSessionHours(
  session: Pick<WorkSession, 'status' | 'startedAt' | 'elapsedSeconds' | 'durationSeconds' | 'durationMinutes'>,
  nowMs?: number
): number {
  if (typeof session.elapsedSeconds === 'number' && Number.isFinite(session.elapsedSeconds) && session.elapsedSeconds >= 0) {
    return session.elapsedSeconds / 3600
  }
  return calculateSessionHours(session, nowMs)
}

export interface AnomalousWorkDate {
  date: string
  hours: number
  sessionCount: number
}

export interface WorkAnomalyReport {
  hasAnomalies: boolean
  anomalousDates: AnomalousWorkDate[]
  anomalousDateSet: Set<string>
  maxDailyHours: number
  summaryMessage: string | null
}

/**
 * Audits sessions per date and flags suspicious daily totals exceeding 24 hours
 * without mutating, capping, or rewriting canonical WorkSession values.
 */
export function detectWorkAnomalies(
  sessions: WorkSession[],
  activeSession?: WorkSession | null,
  liveTickDeltaSec = 0
): WorkAnomalyReport {
  const byDate = new Map<string, { hours: number; count: number }>()

  for (const s of sessions) {
    let h = getAuthoritativeSessionHours(s)
    if (activeSession && s.id === activeSession.id && activeSession.status === 'ACTIVE' && liveTickDeltaSec > 0) {
      h += liveTickDeltaSec / 3600
    }
    const prev = byDate.get(s.date) ?? { hours: 0, count: 0 }
    byDate.set(s.date, { hours: prev.hours + h, count: prev.count + 1 })
  }

  const anomalousDates: AnomalousWorkDate[] = []
  let maxDailyHours = 0

  for (const [date, agg] of byDate.entries()) {
    if (agg.hours > maxDailyHours) maxDailyHours = agg.hours
    if (agg.hours > MAX_HOURS_PER_DAY_THRESHOLD) {
      anomalousDates.push({
        date,
        hours: agg.hours,
        sessionCount: agg.count,
      })
    }
  }

  anomalousDates.sort((a, b) => b.hours - a.hours)
  const anomalousDateSet = new Set(anomalousDates.map((d) => d.date))
  const hasAnomalies = anomalousDates.length > 0
  const top = anomalousDates[0]
  const summaryMessage = top
    ? `${top.date} shows ${top.hours.toFixed(2)}h across ${top.sessionCount} session${top.sessionCount === 1 ? '' : 's'} (>24h/day). Inspect recorded sessions to audit.`
    : null

  return {
    hasAnomalies,
    anomalousDates,
    anomalousDateSet,
    maxDailyHours,
    summaryMessage,
  }
}

export interface PeriodWorkMetrics {
  totalHours: number
  officeHours: number
  wfhHours: number
  compOffHours: number
  daysWorked: number
  avgDailyHours: number
}

export interface CurrentWeekSummary {
  totalHours: number
  officeHours: number
  wfhHours: number
  weeklyGoal: number
  goalMet: boolean
  hasAnomalies: boolean
  remainingOfficeHours: number
  progressPercent: number
  rangeLabel: string
}

export function isDateInCurrentWeek(
  baseDate: string,
  today: string,
  weekStartDay: 'monday' | 'sunday',
  summaryWeekDates?: string[]
): boolean {
  if (summaryWeekDates && summaryWeekDates.length > 0 && summaryWeekDates.includes(today)) {
    return summaryWeekDates.includes(baseDate)
  }
  return getWeekDates(today, weekStartDay).includes(baseDate)
}

export function computeCurrentWeekSummary(
  summary: WorkSessionResponse | null,
  liveTickDeltaSec = 0
): CurrentWeekSummary {
  const baseOffice = summary?.weeklyOfficeHours ?? 0
  const baseWfh = summary?.weeklyWfhHours ?? 0
  const baseTotal = summary?.weeklyTotalHours ?? baseOffice + baseWfh
  const weeklyGoal = typeof summary?.weeklyGoal === 'number' ? summary.weeklyGoal : 40
  const weekDates = summary?.weekDates ?? []

  const active = summary?.activeSession
  const activeInThisWeek =
    Boolean(active && active.status === 'ACTIVE') &&
    (weekDates.length === 0 || (active ? weekDates.includes(active.date) : false))

  const deltaHours = activeInThisWeek ? Math.max(0, liveTickDeltaSec) / 3600 : 0
  const officeHours = baseOffice + (active?.mode === 'office' ? deltaHours : 0)
  const wfhHours = baseWfh + (active?.mode === 'wfh' ? deltaHours : 0)
  const totalHours = baseTotal + deltaHours

  const anomalies = detectWorkAnomalies(summary?.weekSessions ?? [], active, liveTickDeltaSec)
  const goalMet = officeHours >= weeklyGoal
  const remainingOfficeHours = Math.max(0, weeklyGoal - officeHours)
  const progressPercent = weeklyGoal > 0 ? Math.min(100, Math.max(0, (officeHours / weeklyGoal) * 100)) : 0

  const rangeLabel =
    weekDates.length >= 7 ? formatWeekRangeLabel(weekDates[0], weekDates[6]) : 'Current Week'

  return {
    totalHours,
    officeHours,
    wfhHours,
    weeklyGoal,
    goalMet,
    hasAnomalies: anomalies.hasAnomalies,
    remainingOfficeHours,
    progressPercent,
    rangeLabel,
  }
}

export function computePeriodMetrics(params: {
  period: 'week' | 'month' | 'year'
  baseDate: string
  today: string
  startDate: string
  endDate: string
  weekStartDay: 'monday' | 'sunday'
  sessions: WorkSession[]
  summary: WorkSessionResponse | null
  liveTickDeltaSec?: number
}): PeriodWorkMetrics {
  const {
    period,
    baseDate,
    today,
    startDate,
    endDate,
    weekStartDay,
    sessions,
    summary,
    liveTickDeltaSec = 0,
  } = params

  let officeSec = 0
  let wfhSec = 0
  let compOffSec = 0
  const daysSet = new Set<string>()

  const active = summary?.activeSession
  const activeInSessions = Boolean(active && active.status === 'ACTIVE' && sessions.some((s) => s.id === active.id))

  for (const s of sessions) {
    let hours = getAuthoritativeSessionHours(s)
    if (active && s.id === active.id && active.status === 'ACTIVE' && liveTickDeltaSec > 0) {
      hours += liveTickDeltaSec / 3600
    }
    const sec = hours * 3600
    daysSet.add(s.date)

    if (isWeekend(s.date) && hours > 0) {
      compOffSec += sec
    }

    if (s.mode === 'office') {
      officeSec += sec
    } else {
      wfhSec += sec
    }
  }

  let totalHours = (officeSec + wfhSec) / 3600
  let officeHours = officeSec / 3600
  let wfhHours = wfhSec / 3600
  const compOffHours = compOffSec / 3600

  if (period === 'week' && summary && isDateInCurrentWeek(baseDate, today, weekStartDay, summary.weekDates)) {
    const currentWeek = computeCurrentWeekSummary(summary, liveTickDeltaSec)
    totalHours = currentWeek.totalHours
    officeHours = currentWeek.officeHours
    wfhHours = currentWeek.wfhHours
  } else if (!activeInSessions && active && active.status === 'ACTIVE' && active.date >= startDate && active.date <= endDate && liveTickDeltaSec > 0) {
    const extraHours = liveTickDeltaSec / 3600
    totalHours += extraHours
    if (active.mode === 'office') officeHours += extraHours
    else wfhHours += extraHours
  }

  const daysWorked = daysSet.size
  const avgDailyHours = daysWorked > 0 ? totalHours / daysWorked : 0

  return {
    totalHours,
    officeHours,
    wfhHours,
    compOffHours,
    daysWorked,
    avgDailyHours,
  }
}
