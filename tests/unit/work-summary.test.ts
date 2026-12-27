import { describe, it, expect } from 'bun:test'
import {
  computeCurrentWeekSummary,
  computePeriodMetrics,
  getAuthoritativeSessionHours,
} from '@/features/work/workSummary'
import type { WorkSession, WorkSessionResponse } from '@/api/client'

function makeSession(overrides: Partial<WorkSession>): WorkSession {
  return {
    id: 'ws-1',
    userId: 'u-1',
    date: '2026-12-07',
    mode: 'office',
    status: 'COMPLETED',
    startedAt: null,
    endedAt: null,
    durationMinutes: 0,
    durationSeconds: 0,
    elapsedSeconds: 0,
    loggingMode: 'timer',
    manualMinutes: 0,
    version: 1,
    ...overrides,
  }
}

describe('Work Analytics Summary Helpers', () => {
  it('prefers server-computed elapsedSeconds over client clock recalculation', () => {
    const session = makeSession({
      status: 'ACTIVE',
      startedAt: '2026-12-07T08:00:00.000Z',
      durationSeconds: 1800,
      elapsedSeconds: 5400, // 1.5h calculated by server
    })
    expect(getAuthoritativeSessionHours(session)).toBeCloseTo(1.5, 6)
  })

  it('uses authoritative server weekly summary and interpolates active session delta', () => {
    const summary: WorkSessionResponse = {
      activeSession: makeSession({
        id: 'ws-live',
        date: '2026-12-08',
        mode: 'office',
        status: 'ACTIVE',
        elapsedSeconds: 3600,
      }),
      sessionForDate: null,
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
      weeklyTotalHours: 18.5,
      weeklyOfficeHours: 14.5,
      weeklyWfhHours: 4.0,
      weeklyGoal: 27,
    }

    const weekSummary = computeCurrentWeekSummary(summary, 1800) // +0.5h live tick
    expect(weekSummary.weeklyGoal).toBe(27)
    expect(weekSummary.totalHours).toBeCloseTo(19.0, 6)
    expect(weekSummary.officeHours).toBeCloseTo(15.0, 6)
    expect(weekSummary.wfhHours).toBeCloseTo(4.0, 6)
    expect(weekSummary.remainingOfficeHours).toBeCloseTo(12.0, 6)
    expect(weekSummary.goalMet).toBe(false)
    expect(weekSummary.progressPercent).toBeCloseTo((15 / 27) * 100, 4)
  })

  it('uses authoritative weekly totals for current week and range sessions for past periods', () => {
    const active = makeSession({
      id: 'ws-active',
      date: '2026-12-08',
      mode: 'office',
      status: 'ACTIVE',
      elapsedSeconds: 3600,
    })
    const summary: WorkSessionResponse = {
      activeSession: active,
      sessionForDate: active,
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
      weekSessions: [active],
      weeklyTotalHours: 20.25,
      weeklyOfficeHours: 16.25,
      weeklyWfhHours: 4.0,
      weeklyGoal: 27,
    }

    const currentWeekMetrics = computePeriodMetrics({
      period: 'week',
      baseDate: '2026-12-08',
      today: '2026-12-08',
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      weekStartDay: 'monday',
      sessions: [active],
      summary,
      liveTickDeltaSec: 0,
    })
    expect(currentWeekMetrics.totalHours).toBeCloseTo(20.25, 6)
    expect(currentWeekMetrics.officeHours).toBeCloseTo(16.25, 6)
    expect(currentWeekMetrics.wfhHours).toBeCloseTo(4.0, 6)

    const pastSession = makeSession({
      id: 'ws-past',
      date: '2026-12-01',
      mode: 'wfh',
      status: 'COMPLETED',
      elapsedSeconds: 10800, // 3.00h
    })
    const pastWeekMetrics = computePeriodMetrics({
      period: 'week',
      baseDate: '2026-12-01',
      today: '2026-12-08',
      startDate: '2026-11-30',
      endDate: '2026-12-06',
      weekStartDay: 'monday',
      sessions: [pastSession],
      summary,
      liveTickDeltaSec: 3600,
    })
    expect(pastWeekMetrics.totalHours).toBeCloseTo(3.0, 6)
    expect(pastWeekMetrics.wfhHours).toBeCloseTo(3.0, 6)
    expect(pastWeekMetrics.officeHours).toBeCloseTo(0, 6)
  })
})
