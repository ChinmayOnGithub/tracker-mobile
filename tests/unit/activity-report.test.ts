import { describe, expect, it } from 'bun:test'
import type { ActivityLog, ActivityTemplate } from '@/api/types'
import {
  buildActivityHeatmapGrid,
  buildActivityReportSummary,
  computeDaysSinceLast,
  formatMoneyAmount,
  isMoneyActivity,
  readReportAmount,
} from '@/features/activities/activity-report'

const habitTemplate: Pick<ActivityTemplate, 'name' | 'category' | 'amount'> = {
  name: 'Morning Run',
  category: 'fitness',
  amount: null,
}

const financeTemplate: Pick<ActivityTemplate, 'name' | 'category' | 'amount'> = {
  name: 'Fuel Refill',
  category: 'finance',
  amount: 500,
}

function makeLog(overrides: Partial<ActivityLog> = {}): ActivityLog {
  return {
    id: overrides.id ?? 'log-1',
    activityId: overrides.activityId ?? 'act-1',
    date: overrides.date ?? '2026-04-10',
    status: overrides.status ?? 'done',
    note: overrides.note ?? null,
    amount: overrides.amount ?? null,
    payload: overrides.payload,
    version: overrides.version ?? 1,
    createdAt: overrides.createdAt ?? '2026-04-10T08:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-04-10T08:00:00.000Z',
  }
}

describe('Activity Report & Heatmap Engine', () => {
  it('detects money vs habit activities accurately', () => {
    expect(isMoneyActivity(habitTemplate)).toBe(false)
    expect(isMoneyActivity(financeTemplate)).toBe(true)
    expect(isMoneyActivity({ name: 'Coffee Spend', category: 'personal', amount: null })).toBe(true)
    expect(isMoneyActivity({ name: 'Water Intake', category: 'health', amount: null })).toBe(false)
  })

  it('extracts numeric amounts from top-level amount, payload, or completion count', () => {
    expect(readReportAmount(makeLog({ amount: 450 }), true)).toBe(450)
    expect(readReportAmount(makeLog({ payload: { spent: 120.5 } }), true)).toBe(120.5)
    expect(readReportAmount(makeLog({ status: 'done', amount: null }), false)).toBe(1)
    expect(readReportAmount(makeLog({ status: 'canceled', amount: null }), false)).toBe(0)
  })

  it('builds monthly and yearly summary while ignoring skipped entries', () => {
    const logs: ActivityLog[] = [
      makeLog({ id: 'l1', date: '2026-01-05', status: 'done', amount: 300 }),
      makeLog({ id: 'l2', date: '2026-01-20', status: 'done', amount: 200 }),
      makeLog({ id: 'l3', date: '2026-03-11', status: 'canceled', amount: 999 }),
      makeLog({ id: 'l4', date: '2026-04-10', status: 'done', amount: 500 }),
      makeLog({ id: 'l5', date: '2025-11-02', status: 'done', amount: 750 }),
    ]

    const summary = buildActivityReportSummary(
      financeTemplate,
      logs,
      2026,
      new Date('2026-04-15T10:00:00.000Z')
    )

    expect(summary.isMoney).toBe(true)
    expect(summary.yearTotal).toBe(1000)
    expect(summary.activeDays).toBe(3)
    expect(summary.avgPerMonth).toBe(500) // Jan (500) + Apr (500) across 2 active months
    expect(summary.currentMonthTotal).toBe(500) // April
    expect(summary.totalEntriesAllTime).toBe(4) // excludes canceled entry l3
    expect(summary.history.map((h) => h.id)).toEqual(['l4', 'l2', 'l1', 'l5'])
    expect(summary.yearlyData.find((y) => y.key === '2025')?.value).toBe(750)
    expect(summary.yearlyData.find((y) => y.key === '2026')?.value).toBe(1000)
  })

  it('builds a Monday-first calendar heatmap grid with 0..4 intensity scale', () => {
    const logs: ActivityLog[] = [
      makeLog({ id: 'a1', date: '2026-01-01', status: 'done', amount: 50 }),
      makeLog({ id: 'a2', date: '2026-03-10', status: 'done', amount: 120 }),
      makeLog({ id: 'a3', date: '2026-06-15', status: 'done', amount: 400 }),
      makeLog({ id: 'a4', date: '2026-12-31', status: 'done', amount: 250 }),
    ]
    const columns = buildActivityHeatmapGrid(logs, 2026, true)

    expect(columns.length).toBeGreaterThanOrEqual(52)
    expect(columns.every((col) => col.length === 7)).toBe(true)

    const cells = columns.flat()
    const jan1 = cells.find((c) => c.date === '2026-01-01')
    const mar10 = cells.find((c) => c.date === '2026-03-10')
    const jun15 = cells.find((c) => c.date === '2026-06-15')
    const dec31 = cells.find((c) => c.date === '2026-12-31')

    expect(jan1?.intensity).toBe(1)
    expect(mar10?.intensity).toBe(2)
    expect(jun15?.intensity).toBe(4)
    expect(dec31?.value).toBe(250)
  })

  it('computes days since last completed log and formats currency strings cleanly', () => {
    const logs: ActivityLog[] = [
      makeLog({ id: '1', date: '2026-04-05', status: 'done' }),
      makeLog({ id: '2', date: '2026-04-12', status: 'canceled' }),
    ]
    expect(computeDaysSinceLast(logs, '2026-04-15')).toBe(10)
    expect(formatMoneyAmount(500.0)).toBe('500')
    expect(formatMoneyAmount(125.5)).toBe('125.5')
  })
})
