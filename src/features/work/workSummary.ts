import type { WorkSession, WorkSessionResponse } from '@/api/client'
import { calculateSessionHours, getWeekDates, isWeekend } from '@/domain/work'

export function getAuthoritativeSessionHours(
  session: Pick<WorkSession, 'status' | 'startedAt' | 'elapsedSeconds' | 'durationSeconds' | 'durationMinutes'>,
  nowMs?: number
): number {
  if (typeof session.elapsedSeconds === 'number' && Number.isFinite(session.elapsedSeconds) && session.elapsedSeconds >= 0) {
    return session.elapsedSeconds / 3600
  }
  return calculateSessionHours(session, nowMs)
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

  const goalMet = officeHours >= weeklyGoal
  const remainingOfficeHours = Math.max(0, weeklyGoal - officeHours)
  const progressPercent = weeklyGoal > 0 ? Math.min(100, Math.max(0, (officeHours / weeklyGoal) * 100)) : 0

  const rangeLabel =
    weekDates.length >= 7 ? `${weekDates[0]} – ${weekDates[6]}` : 'Current Week'

  return {
    totalHours,
    officeHours,
    wfhHours,
    weeklyGoal,
    goalMet,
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

  // When viewing the active current week, use the server's authoritative weekly summary
  // (plus smooth monotonic delta when active) so this KPI always matches Web & Widget.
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
