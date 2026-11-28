import { describe, expect, it } from 'bun:test'

function formatRangeDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function computeWorkStats(
  workRes: {
    weekDates: string[]
    weeklyOfficeHours: number
    weeklyWfhHours: number
    weeklyGoal?: number
    activeSession?: {
      status: string
      date: string
      mode: 'office' | 'wfh'
      startedAt: string | null
    } | null
  },
  nowMs: number = Date.now()
) {
  const weekDates = workRes.weekDates || []
  const startLabel = weekDates[0] ? formatRangeDate(weekDates[0]) : ''
  const endLabel = weekDates[6] ? formatRangeDate(weekDates[6]) : ''
  const rangeLabel = startLabel && endLabel ? `${startLabel} – ${endLabel}` : 'This Week'

  let officeSec = (workRes.weeklyOfficeHours || 0) * 3600
  let wfhSec = (workRes.weeklyWfhHours || 0) * 3600

  if (workRes.activeSession && workRes.activeSession.status === 'ACTIVE' && workRes.activeSession.startedAt) {
    const isTodayInWeek = weekDates.includes(workRes.activeSession.date)
    if (isTodayInWeek) {
      const seg = Math.max(0, Math.floor((nowMs - new Date(workRes.activeSession.startedAt).getTime()) / 1000))
      if (workRes.activeSession.mode === 'office') {
        officeSec += seg
      } else {
        wfhSec += seg
      }
    }
  }

  const officeHours = parseFloat((officeSec / 3600).toFixed(2))
  const wfhHours = parseFloat((wfhSec / 3600).toFixed(2))
  const totalHours = parseFloat(((officeSec + wfhSec) / 3600).toFixed(2))
  const weeklyGoal = workRes.weeklyGoal || 40.0
  const goalMet = officeHours >= weeklyGoal
  const remaining = Math.max(0, weeklyGoal - officeHours)
  const progressPercent = Math.min(100, Math.max(0, (officeHours / weeklyGoal) * 100))

  return {
    rangeLabel,
    officeHours,
    wfhHours,
    totalHours,
    weeklyGoal,
    goalMet,
    remaining,
    progressPercent,
  }
}

describe('Calendar Weekly Work Summary Banner Logic', () => {
  it('formats week range labels with exact month and day names', () => {
    const weekDates = [
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
    ]
    const stats = computeWorkStats({
      weekDates,
      weeklyOfficeHours: 24.5,
      weeklyWfhHours: 8.0,
      weeklyGoal: 40.0,
    })

    expect(stats.rangeLabel).toBe('Nov 23 – Nov 29')
    expect(stats.officeHours).toBe(24.5)
    expect(stats.wfhHours).toBe(8.0)
    expect(stats.totalHours).toBe(32.5)
    expect(stats.weeklyGoal).toBe(40.0)
    expect(stats.goalMet).toBe(false)
    expect(stats.remaining).toBe(15.5)
    expect(stats.progressPercent).toBeCloseTo(61.25, 2)
  })

  it('incorporates live active office session elapsed time into weekly office hours', () => {
    const t0 = new Date('2026-11-28T10:00:00.000Z')
    const tNow = new Date('2026-11-28T11:30:00.000Z').getTime() // +5400s (1.5h)

    const stats = computeWorkStats(
      {
        weekDates: ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'],
        weeklyOfficeHours: 20.0,
        weeklyWfhHours: 0,
        weeklyGoal: 40.0,
        activeSession: {
          status: 'ACTIVE',
          date: '2026-11-28',
          mode: 'office',
          startedAt: t0.toISOString(),
        },
      },
      tNow
    )

    expect(stats.officeHours).toBe(21.5)
    expect(stats.remaining).toBe(18.5)
    expect(stats.goalMet).toBe(false)
    expect(stats.progressPercent).toBeCloseTo(53.75, 2)
  })

  it('detects when weekly goal is reached and clamps progress bar to 100%', () => {
    const stats = computeWorkStats({
      weekDates: ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'],
      weeklyOfficeHours: 42.5,
      weeklyWfhHours: 5.0,
      weeklyGoal: 40.0,
    })

    expect(stats.goalMet).toBe(true)
    expect(stats.remaining).toBe(0)
    expect(stats.progressPercent).toBe(100)
  })
})
