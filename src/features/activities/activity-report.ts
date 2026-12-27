import type { ActivityLog, ActivityTemplate } from '@/api/client'

export interface ActivityReportPoint {
  key: string
  label: string
  value: number
  count: number
}

export interface ActivityReportHistoryItem {
  id: string
  date: string
  status: string
  value: number
  note: string | null
}

export interface ActivityReportSummary {
  isMoney: boolean
  year: number
  yearTotal: number
  activeDays: number
  avgPerMonth: number
  currentMonthTotal: number
  totalEntriesAllTime: number
  totalValueAllTime: number
  monthlyData: ActivityReportPoint[]
  yearlyData: ActivityReportPoint[]
  history: ActivityReportHistoryItem[]
  availableYears: number[]
}

export interface HeatmapCell {
  date: string | null
  value: number
  count: number
  intensity: 0 | 1 | 2 | 3 | 4
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

const SKIPPED_STATUSES = new Set([
  'canceled',
  'cancelled',
  'postponed',
  'cleared',
  'skipped',
])

const MONEY_NAME_PATTERN =
  /(money|spend|expense|fuel|bill|petrol|diesel|coffee|grocer|food|shop|budget|emi|rent|payment|cash|rupee|inr|amount|salary|invest|saving|tax)/i

/**
 * Determine whether an activity tracks numeric/monetary amounts rather than pure habit completion counts.
 */
export function isMoneyActivity(template: Pick<ActivityTemplate, 'name' | 'category' | 'amount'>): boolean {
  if (template.category.toLowerCase() === 'finance') return true
  if (typeof template.amount === 'number' && Number.isFinite(template.amount) && template.amount > 0) {
    return true
  }
  return MONEY_NAME_PATTERN.test(template.name)
}

/**
 * Normalize a log date string into YYYY-MM-DD format.
 */
export function normalizeDateKey(rawDate: string | Date | null | undefined): string {
  if (!rawDate) return ''
  if (typeof rawDate === 'string') {
    const match = rawDate.match(/^(\d{4}-\d{2}-\d{2})/)
    if (match) return match[1]
    const parsed = new Date(rawDate)
    if (Number.isFinite(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10)
    }
    return ''
  }
  if (Number.isFinite(rawDate.getTime())) {
    return rawDate.toISOString().slice(0, 10)
  }
  return ''
}

/**
 * Format numeric amounts neatly without trailing unnecessary decimals.
 */
export function formatMoneyAmount(amount: number): string {
  if (!Number.isFinite(amount)) return '0'
  const rounded = Math.round(amount * 100) / 100
  if (Math.abs(rounded - Math.round(rounded)) < 0.005) {
    return String(Math.round(rounded))
  }
  return rounded.toFixed(2).replace(/\.?0+$/, '')
}

/**
 * Determine whether a log represents a skipped/non-completed occurrence.
 */
export function isSkippedLogStatus(status: string | null | undefined): boolean {
  if (!status) return false
  return SKIPPED_STATUSES.has(status.trim().toLowerCase())
}

/**
 * Read numeric value from an ActivityLog (money amount when numeric/finance, or 1 per done entry).
 */
export function readReportAmount(log: ActivityLog, moneyMode: boolean): number {
  if (log.amount !== null && log.amount !== undefined) {
    const numeric = Number(log.amount)
    if (Number.isFinite(numeric) && numeric >= 0) {
      return numeric
    }
  }

  if (log.payload && typeof log.payload === 'object' && !Array.isArray(log.payload)) {
    const record = log.payload as Record<string, unknown>
    for (const key of ['amount', 'spent', 'cost', 'value']) {
      const candidate = Number(record[key])
      if (Number.isFinite(candidate) && candidate >= 0) {
        return candidate
      }
    }
  }

  if (!moneyMode) {
    return isSkippedLogStatus(log.status) ? 0 : 1
  }

  return 0
}

/**
 * Compute whole days since the last completed log entry for an activity.
 */
export function computeDaysSinceLast(
  logs: ActivityLog[],
  todayKey: string
): number | null {
  let latestKey: string | null = null
  for (const log of logs) {
    if (isSkippedLogStatus(log.status)) continue
    const key = normalizeDateKey(log.date)
    if (!key) continue
    if (!latestKey || key > latestKey) {
      latestKey = key
    }
  }
  if (!latestKey) return null
  const todayMs = Date.parse(`${todayKey}T00:00:00.000Z`)
  const lastMs = Date.parse(`${latestKey}T00:00:00.000Z`)
  if (!Number.isFinite(todayMs) || !Number.isFinite(lastMs)) return null
  return Math.max(0, Math.round((todayMs - lastMs) / (24 * 60 * 60 * 1000)))
}

/**
 * Build KPI stats, monthly/yearly chart series, and chronological history from logs.
 */
export function buildActivityReportSummary(
  template: Pick<ActivityTemplate, 'name' | 'category' | 'amount'>,
  logs: ActivityLog[],
  selectedYear: number,
  now: Date = new Date()
): ActivityReportSummary {
  const isMoney = isMoneyActivity(template)
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth()

  const monthlyTotals = Array.from({ length: 12 }, () => ({ value: 0, count: 0 }))
  const activeDatesInYear = new Set<string>()
  const yearlyMap = new Map<number, { value: number; count: number }>()
  yearlyMap.set(currentYear, { value: 0, count: 0 })
  yearlyMap.set(selectedYear, { value: 0, count: 0 })

  const history: ActivityReportHistoryItem[] = []
  let totalEntriesAllTime = 0
  let totalValueAllTime = 0

  for (const log of logs) {
    if (isSkippedLogStatus(log.status)) continue
    const key = normalizeDateKey(log.date)
    if (!key) continue

    const yearNum = Number(key.slice(0, 4))
    const monthNum = Number(key.slice(5, 7)) - 1
    if (!Number.isFinite(yearNum) || monthNum < 0 || monthNum > 11) continue

    const value = readReportAmount(log, isMoney)
    totalEntriesAllTime += 1
    totalValueAllTime += value

    const yearBucket = yearlyMap.get(yearNum) ?? { value: 0, count: 0 }
    yearBucket.value += value
    yearBucket.count += 1
    yearlyMap.set(yearNum, yearBucket)

    if (yearNum === selectedYear) {
      monthlyTotals[monthNum].value += value
      monthlyTotals[monthNum].count += 1
      activeDatesInYear.add(key)
    }

    history.push({
      id: log.id,
      date: key,
      status: log.status,
      value,
      note: log.note ?? null,
    })
  }

  history.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date)
    return b.id.localeCompare(a.id)
  })

  const monthlyData: ActivityReportPoint[] = MONTH_LABELS.map((label, idx) => ({
    key: `${selectedYear}-${String(idx + 1).padStart(2, '0')}`,
    label,
    value: monthlyTotals[idx].value,
    count: monthlyTotals[idx].count,
  }))

  const availableYears = Array.from(yearlyMap.keys()).sort((a, b) => a - b)
  const yearlyData: ActivityReportPoint[] = availableYears.map((yr) => {
    const bucket = yearlyMap.get(yr) ?? { value: 0, count: 0 }
    return {
      key: String(yr),
      label: String(yr),
      value: bucket.value,
      count: bucket.count,
    }
  })

  const yearTotal = monthlyData.reduce((sum, pt) => sum + pt.value, 0)
  const activeMonths = monthlyData.filter((pt) => pt.value > 0).length
  const avgPerMonth = activeMonths > 0 ? yearTotal / activeMonths : 0
  const currentMonthTotal =
    selectedYear === currentYear
      ? monthlyData[currentMonth]?.value ?? 0
      : Math.max(...monthlyData.map((pt) => pt.value), 0)

  return {
    isMoney,
    year: selectedYear,
    yearTotal,
    activeDays: activeDatesInYear.size,
    avgPerMonth,
    currentMonthTotal,
    totalEntriesAllTime,
    totalValueAllTime,
    monthlyData,
    yearlyData,
    history,
    availableYears,
  }
}

/**
 * Build a Monday-first 7-row contribution heatmap matrix for the requested calendar year.
 * Columns represent calendar weeks across the year (Jan 1 - Dec 31).
 */
export function buildActivityHeatmapGrid(
  logs: ActivityLog[],
  year: number,
  isMoney: boolean
): HeatmapCell[][] {
  const dailyMap = new Map<string, { value: number; count: number }>()
  for (const log of logs) {
    if (isSkippedLogStatus(log.status)) continue
    const key = normalizeDateKey(log.date)
    if (!key.startsWith(`${year}-`)) continue
    const prev = dailyMap.get(key) ?? { value: 0, count: 0 }
    prev.value += readReportAmount(log, isMoney)
    prev.count += 1
    dailyMap.set(key, prev)
  }

  let maxVal = 0
  for (const item of dailyMap.values()) {
    const metric = isMoney ? item.value : item.count
    if (metric > maxVal) maxVal = metric
  }

  const jan1 = new Date(Date.UTC(year, 0, 1))
  const dec31 = new Date(Date.UTC(year, 11, 31))
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const leadingEmpty = (jan1.getUTCDay() + 6) % 7

  const flat: HeatmapCell[] = []
  for (let i = 0; i < leadingEmpty; i += 1) {
    flat.push({ date: null, value: 0, count: 0, intensity: 0 })
  }

  for (
    let cursor = new Date(jan1.getTime());
    cursor <= dec31;
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  ) {
    const dateStr = cursor.toISOString().slice(0, 10)
    const entry = dailyMap.get(dateStr) ?? { value: 0, count: 0 }
    const metric = isMoney ? entry.value : entry.count
    let intensity: 0 | 1 | 2 | 3 | 4 = 0
    if (metric > 0 && maxVal > 0) {
      const ratio = metric / maxVal
      if (ratio >= 0.75) intensity = 4
      else if (ratio >= 0.5) intensity = 3
      else if (ratio >= 0.25) intensity = 2
      else intensity = 1
    }
    flat.push({
      date: dateStr,
      value: entry.value,
      count: entry.count,
      intensity,
    })
  }

  while (flat.length % 7 !== 0) {
    flat.push({ date: null, value: 0, count: 0, intensity: 0 })
  }

  const columns: HeatmapCell[][] = []
  for (let i = 0; i < flat.length; i += 7) {
    columns.push(flat.slice(i, i + 7))
  }
  return columns
}
