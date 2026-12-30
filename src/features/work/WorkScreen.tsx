import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useAuth } from '@/auth/AuthProvider'
import { Card } from '@/components/Card'
import { ErrorView } from '@/components/ErrorView'
import { InlineNotice } from '@/components/InlineNotice'
import { LoadingState } from '@/components/LoadingState'
import { Screen } from '@/components/Screen'
import { TrackerIcon } from '@/components/TrackerIcon'
import { WorkProgressBar } from '@/components/WorkProgressBar'
import { trackerApi, type WorkSession, type WorkSessionResponse } from '@/api/client'
import { ContributionHeatmap } from '@/components/ContributionHeatmap'
import type { HeatmapCell } from '@/features/activities/activity-report'
import { WorkSessionEditModal } from './components/WorkSessionEditModal'
import {
  formatHoursTwoDecimals,
  getDayOfMonth,
  getDayShortName,
  getWeekDates,
  isWeekend,
} from '@/domain/work'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import { fastCache } from '@/utils/dataCache'
import { todayYmd } from '@/utils/date'
import { appEvents } from '@/utils/events'
import {
  WORK_ANALYTICS_CACHE_TTL_MS,
  fetchWorkAnalyticsCached,
  invalidateWorkSessionCache,
  workAnalyticsCacheKey,
} from '@/utils/workSessionCache'
import {
  computeCurrentWeekSummary,
  computePeriodMetrics,
  detectWorkAnomalies,
  formatWeekRangeLabel,
  getAuthoritativeSessionHours,
} from './workSummary'

type PeriodType = 'week' | 'month' | 'year'

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

function getDeviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}


function formatSessionTimeRange(session: WorkSession): string | null {
  const format = (value: string) =>
    new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (session.startedAt && session.endedAt) {
    return `${format(session.startedAt)} – ${format(session.endedAt)}`
  }
  if (session.inTime && session.outTime) return `${session.inTime} – ${session.outTime}`
  if (session.startedAt) return `Started ${format(session.startedAt)}`
  return null
}

export function WorkScreen() {
  const router = useRouter()
  const { user } = useAuth()
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const today = todayYmd()
  const userId = user?.id ?? 'anonymous'
  const deviceTimezone = useMemo(() => getDeviceTimezone(), [])

  const [period, setPeriod] = useState<PeriodType>('week')
  const [editingSession, setEditingSession] = useState<WorkSession | null>(null)
  const [baseDate, setBaseDate] = useState<string>(today)
  const [weekStartDay, setWeekStartDay] = useState<'monday' | 'sunday'>('monday')
  const [sessions, setSessions] = useState<WorkSession[]>([])
  const [summary, setSummary] = useState<WorkSessionResponse | null>(null)
  const [tickDeltaSec, setTickDeltaSec] = useState<number>(0)
  const fetchedAtRef = useRef<number>(0)
  const requestSeqRef = useRef<number>(0)
  const activeCacheKeyRef = useRef<string>('')
  const wasBackgroundRef = useRef<boolean>(false)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [backgroundRefreshing, setBackgroundRefreshing] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [backgroundError, setBackgroundError] = useState<string | null>(null)

  const { startDate, endDate, label } = useMemo(() => {
    const parts = baseDate.split('-').map(Number)
    const year = parts[0] || 2026
    const month = (parts[1] || 1) - 1

    if (period === 'week') {
      const week = getWeekDates(baseDate, weekStartDay)
      const start = week[0] || baseDate
      const end = week[6] || baseDate
      return {
        startDate: start,
        endDate: end,
        label: formatWeekRangeLabel(start, end),
      }
    }

    if (period === 'month') {
      const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
      const mStr = String(month + 1).padStart(2, '0')
      const start = `${year}-${mStr}-01`
      const end = `${year}-${mStr}-${String(lastDay).padStart(2, '0')}`
      return { startDate: start, endDate: end, label: `${MONTH_NAMES[month]} ${year}` }
    }

    const start = `${year}-01-01`
    const end = `${year}-12-31`
    return { startDate: start, endDate: end, label: `${year}` }
  }, [period, baseDate, weekStartDay])

  const cacheKey = useMemo(
    () =>
      workAnalyticsCacheKey({
        userId,
        period,
        startDate,
        endDate,
        timezone: deviceTimezone,
      }),
    [userId, period, startDate, endDate, deviceTimezone]
  )

  useEffect(() => {
    activeCacheKeyRef.current = cacheKey
  }, [cacheKey])

  const applyServerResponse = useCallback(
    (res: WorkSessionResponse) => {
      fetchedAtRef.current = performance.now()
      setTickDeltaSec(0)
      setSummary(res)
      if (res.weekStartDay && res.weekStartDay !== weekStartDay) {
        setWeekStartDay(res.weekStartDay)
      }
      setSessions(res.rangeSessions ?? res.weekSessions ?? [])
    },
    [weekStartDay]
  )

  const loadData = useCallback(
    async ({ force = false, isPull = false }: { force?: boolean; isPull?: boolean } = {}) => {
      const seq = ++requestSeqRef.current
      const targetKey = cacheKey
      const cached = fastCache.get<WorkSessionResponse>(targetKey)

      setLoadError(null)

      if (cached) {
        applyServerResponse(cached)
        setLoading(false)
        setBackgroundError(null)

        if (!force && fastCache.isFresh(targetKey, WORK_ANALYTICS_CACHE_TTL_MS)) {
          return
        }
      } else if (!isPull) {
        setLoading(true)
      }

      if (isPull) {
        setRefreshing(true)
      } else if (cached) {
        setBackgroundRefreshing(true)
      }

      try {
        const res = await fetchWorkAnalyticsCached(
          targetKey,
          () => trackerApi.getWorkSession(today, startDate, endDate, true),
          { force }
        )
        if (seq !== requestSeqRef.current || activeCacheKeyRef.current !== targetKey) return

        applyServerResponse(res)
        setBackgroundError(null)
        setLoadError(null)
      } catch (err) {
        if (seq !== requestSeqRef.current || activeCacheKeyRef.current !== targetKey) return
        const msg = err instanceof Error ? err.message : 'Unable to refresh work analytics.'
        if (cached) {
          setBackgroundError(msg)
        } else {
          setLoadError(msg)
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false)
          setRefreshing(false)
          setBackgroundRefreshing(false)
        }
      }
    },
    [cacheKey, today, startDate, endDate, applyServerResponse]
  )

  // Single initial/focus data load trigger (avoids duplicate mount + focus fetches).
  useFocusEffect(
    useCallback(() => {
      void loadData({ force: false })
    }, [loadData])
  )

  // Only refresh on app resume when returning from background and cache is stale.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        wasBackgroundRef.current = true
      } else if (state === 'active' && wasBackgroundRef.current) {
        wasBackgroundRef.current = false
        if (!fastCache.isFresh(cacheKey, WORK_ANALYTICS_CACHE_TTL_MS)) {
          void loadData({ force: false })
        }
      }
    })
    return () => sub.remove()
  }, [cacheKey, loadData])

  useEffect(() => {
    return appEvents.on('work_session:changed', () => {
      invalidateWorkSessionCache()
      void loadData({ force: true })
    })
  }, [loadData])

  const activeTickDeltaSec = summary?.activeSession?.status === 'ACTIVE' ? tickDeltaSec : 0

  useEffect(() => {
    if (summary?.activeSession?.status !== 'ACTIVE') {
      return
    }
    const timer = setInterval(() => {
      setTickDeltaSec(Math.max(0, Math.floor((performance.now() - fetchedAtRef.current) / 1000)))
    }, 1000)
    return () => clearInterval(timer)
  }, [summary?.activeSession?.status, summary?.activeSession?.id, summary?.activeSession?.version])

  const handlePrev = () => {
    const parts = baseDate.split('-').map(Number)
    const year = parts[0] || 2026
    const month = (parts[1] || 1) - 1
    const day = parts[2] || 1

    if (period === 'week') {
      const d = new Date(Date.UTC(year, month, day - 7))
      setBaseDate(d.toISOString().slice(0, 10))
    } else if (period === 'month') {
      const d = new Date(Date.UTC(year, month - 1, 1))
      setBaseDate(d.toISOString().slice(0, 10))
    } else {
      setBaseDate(`${year - 1}-01-01`)
    }
  }

  const handleNext = () => {
    const parts = baseDate.split('-').map(Number)
    const year = parts[0] || 2026
    const month = (parts[1] || 1) - 1
    const day = parts[2] || 1

    if (period === 'week') {
      const d = new Date(Date.UTC(year, month, day + 7))
      setBaseDate(d.toISOString().slice(0, 10))
    } else if (period === 'month') {
      const d = new Date(Date.UTC(year, month + 1, 1))
      setBaseDate(d.toISOString().slice(0, 10))
    } else {
      setBaseDate(`${year + 1}-01-01`)
    }
  }

  const handleResetToday = () => {
    setBaseDate(today)
  }

  const currentWeek = useMemo(() => {
    return computeCurrentWeekSummary(summary, activeTickDeltaSec)
  }, [summary, activeTickDeltaSec])

  const metrics = useMemo(() => {
    return computePeriodMetrics({
      period,
      baseDate,
      today,
      startDate,
      endDate,
      weekStartDay,
      sessions,
      summary,
      liveTickDeltaSec: activeTickDeltaSec,
    })
  }, [period, baseDate, today, startDate, endDate, weekStartDay, sessions, summary, activeTickDeltaSec])

  const rangeAnomalies = useMemo(() => {
    return detectWorkAnomalies(sessions, summary?.activeSession, activeTickDeltaSec)
  }, [sessions, summary?.activeSession, activeTickDeltaSec])

  const weekAnomalies = useMemo(() => {
    return detectWorkAnomalies(summary?.weekSessions ?? [], summary?.activeSession, activeTickDeltaSec)
  }, [summary?.weekSessions, summary?.activeSession, activeTickDeltaSec])

  const weekChartData = useMemo(() => {
    if (period !== 'week') return []
    const week = getWeekDates(baseDate, weekStartDay)
    return week.map((d) => {
      const daySessions = sessions.filter((s) => s.date === d)
      let dayHours = 0
      let mode: 'office' | 'wfh' | 'comp-off' = 'office'

      for (const s of daySessions) {
        let h = getAuthoritativeSessionHours(s)
        if (summary?.activeSession?.id === s.id && summary.activeSession.status === 'ACTIVE') {
          h += activeTickDeltaSec / 3600
        }
        dayHours += h
        if (isWeekend(d) && h > 0) {
          mode = 'comp-off'
        } else if (s.mode === 'wfh') {
          mode = 'wfh'
        }
      }

      return {
        date: d,
        dayName: getDayShortName(d),
        dayNum: getDayOfMonth(d),
        hours: dayHours,
        mode,
        isWeekend: isWeekend(d),
      }
    })
  }, [period, baseDate, weekStartDay, sessions, summary?.activeSession?.id, summary?.activeSession?.status, activeTickDeltaSec])

  const workHeatmapColumns = useMemo<HeatmapCell[][]>(() => {
    if (period === 'week') return []
    const year = Number(baseDate.slice(0, 4)) || new Date().getFullYear()
    const dailyMap = new Map<string, { hours: number; count: number }>()
    for (const s of sessions) {
      const prev = dailyMap.get(s.date) ?? { hours: 0, count: 0 }
      let h = getAuthoritativeSessionHours(s)
      if (summary?.activeSession?.id === s.id && summary.activeSession.status === 'ACTIVE') {
        h += activeTickDeltaSec / 3600
      }
      prev.hours += h
      prev.count += 1
      dailyMap.set(s.date, prev)
    }

    let maxHours = 0
    for (const item of dailyMap.values()) {
      if (item.hours > maxHours) maxHours = item.hours
    }

    const startMonth = period === 'month' ? (Number(baseDate.slice(5, 7)) || 1) - 1 : 0
    const endMonth = period === 'month' ? startMonth : 11
    const startDate = new Date(Date.UTC(year, startMonth, 1))
    const endDate = new Date(Date.UTC(year, endMonth + 1, 0))
    const leadingEmpty = (startDate.getUTCDay() + 6) % 7

    const flat: HeatmapCell[] = []
    for (let i = 0; i < leadingEmpty; i += 1) {
      flat.push({ date: null, value: 0, count: 0, intensity: 0 })
    }
    for (
      let cursor = new Date(startDate.getTime());
      cursor <= endDate;
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    ) {
      const dateStr = cursor.toISOString().slice(0, 10)
      const entry = dailyMap.get(dateStr) ?? { hours: 0, count: 0 }
      let intensity: 0 | 1 | 2 | 3 | 4 = 0
      if (entry.hours > 0 && maxHours > 0) {
        const ratio = entry.hours / maxHours
        if (ratio >= 0.75) intensity = 4
        else if (ratio >= 0.5) intensity = 3
        else if (ratio >= 0.25) intensity = 2
        else intensity = 1
      }
      flat.push({ date: dateStr, value: entry.hours, count: entry.count, intensity })
    }
    while (flat.length % 7 !== 0) {
      flat.push({ date: null, value: 0, count: 0, intensity: 0 })
    }
    const cols: HeatmapCell[][] = []
    for (let i = 0; i < flat.length; i += 7) {
      cols.push(flat.slice(i, i + 7))
    }
    return cols
  }, [activeTickDeltaSec, baseDate, period, sessions, summary?.activeSession?.id, summary?.activeSession?.status])

  const monthChartData = useMemo(() => {
    if (period !== 'month') return []
    const parts = baseDate.split('-').map(Number)
    const year = parts[0] || 2026
    const month = (parts[1] || 1) - 1
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()

    const buckets: { label: string; hours: number; officeHours: number; wfhHours: number }[] = []
    let currentBucket = { label: 'W1 (1-7)', hours: 0, officeHours: 0, wfhHours: 0 }

    for (let day = 1; day <= lastDay; day++) {
      const dStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      const daySessions = sessions.filter((s) => s.date === dStr)
      for (const s of daySessions) {
        let h = getAuthoritativeSessionHours(s)
        if (summary?.activeSession?.id === s.id && summary.activeSession.status === 'ACTIVE') {
          h += activeTickDeltaSec / 3600
        }
        currentBucket.hours += h
        if (s.mode === 'office') currentBucket.officeHours += h
        else currentBucket.wfhHours += h
      }

      if (day === 7 || day === 14 || day === 21 || day === 28 || day === lastDay) {
        let bLabel = `W${buckets.length + 1}`
        if (day === 7) bLabel = 'W1 (1-7)'
        else if (day === 14) bLabel = 'W2 (8-14)'
        else if (day === 21) bLabel = 'W3 (15-21)'
        else if (day === 28) bLabel = 'W4 (22-28)'
        else bLabel = `W5 (29-${lastDay})`

        currentBucket.label = bLabel
        buckets.push({ ...currentBucket })
        currentBucket = { label: '', hours: 0, officeHours: 0, wfhHours: 0 }
      }
    }

    return buckets
  }, [period, baseDate, sessions, summary?.activeSession?.id, summary?.activeSession?.status, activeTickDeltaSec])

  const yearChartData = useMemo(() => {
    if (period !== 'year') return []
    const parts = baseDate.split('-').map(Number)
    const year = parts[0] || 2026

    return SHORT_MONTH_NAMES.map((mName, idx) => {
      const mStr = String(idx + 1).padStart(2, '0')
      const prefix = `${year}-${mStr}`
      const monthSessions = sessions.filter((s) => s.date.startsWith(prefix))
      let total = 0
      let office = 0
      let wfh = 0

      for (const s of monthSessions) {
        let h = getAuthoritativeSessionHours(s)
        if (summary?.activeSession?.id === s.id && summary.activeSession.status === 'ACTIVE') {
          h += activeTickDeltaSec / 3600
        }
        total += h
        if (s.mode === 'office') office += h
        else wfh += h
      }

      return {
        month: mName,
        monthIndex: idx,
        hours: total,
        officeHours: office,
        wfhHours: wfh,
      }
    })
  }, [period, baseDate, sessions, summary?.activeSession?.id, summary?.activeSession?.status, activeTickDeltaSec])

  const maxChartHours = useMemo(() => {
    if (period === 'week') {
      const maxH = Math.max(...weekChartData.map((d) => d.hours), 10)
      return Math.ceil(maxH)
    }
    if (period === 'month') {
      const maxH = Math.max(...monthChartData.map((d) => d.hours), 45)
      return Math.ceil(maxH)
    }
    const maxH = Math.max(...yearChartData.map((d) => d.hours), 180)
    return Math.ceil(maxH)
  }, [period, weekChartData, monthChartData, yearChartData])

  const anomalyNoticeMessage = weekAnomalies.summaryMessage ?? rangeAnomalies.summaryMessage

  return (
    <Screen
      scrollToTopRoute="work"
      onRefresh={() => void loadData({ force: true, isPull: true })}
      refreshing={refreshing}
      scrollable
    >
      {/* Top Header */}
      <View style={styles.headerRow}>
        <Pressable
          accessibilityLabel="Back"
          accessibilityRole="button"
          onPress={() => {
            if (router.canGoBack()) router.back()
            else router.navigate('/(app)/(tabs)')
          }}
          style={styles.backBtn}
        >
          <TrackerIcon name="chevron-left" size="sm" color={colors.text} />
        </Pressable>

        <View style={styles.headerTitleGroup}>
          <Text style={styles.screenTitle}>Work Analytics</Text>
          <Text style={styles.screenSubtitle}>Detailed Presence & Comp-off</Text>
        </View>

        <View style={styles.headerRight}>
          {backgroundRefreshing ? (
            <ActivityIndicator size="small" color={colors.primary} accessibilityLabel="Refreshing work analytics" />
          ) : null}
        </View>
      </View>

      {/* Period Tabs: Week | Month | Year */}
      <View style={styles.tabContainer}>
        {(['week', 'month', 'year'] as const).map((p) => (
          <Pressable
            key={p}
            accessibilityRole="tab"
            accessibilityState={{ selected: period === p }}
            onPress={() => setPeriod(p)}
            style={[
              styles.periodTab,
              period === p && styles.periodTabActive,
            ]}
          >
            <Text
              style={[
                styles.periodTabText,
                period === p && styles.periodTabTextActive,
              ]}
            >
              {p.toUpperCase()}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Single Date Navigator */}
      <View style={styles.dateNavigator}>
        <Pressable
          accessibilityLabel="Previous period"
          accessibilityRole="button"
          onPress={handlePrev}
          style={styles.navArrowBtn}
        >
          <TrackerIcon name="chevron-left" size="sm" color={colors.text} />
        </Pressable>

        <View style={styles.navLabelGroup}>
          <Text style={styles.navLabelText}>{label}</Text>
          {baseDate !== today && (
            <Pressable onPress={handleResetToday} style={styles.todayChip}>
              <Text style={styles.todayChipText}>Reset to Today</Text>
            </Pressable>
          )}
        </View>

        <Pressable
          accessibilityLabel="Next period"
          accessibilityRole="button"
          onPress={handleNext}
          style={styles.navArrowBtn}
        >
          <TrackerIcon name="chevron-right" size="sm" color={colors.text} />
        </Pressable>
      </View>

      {backgroundError ? (
        <InlineNotice
          tone="warning"
          title="Showing cached analytics"
          message={backgroundError}
          actionLabel="Retry"
          onAction={() => void loadData({ force: true })}
        />
      ) : null}

      {anomalyNoticeMessage ? (
        <InlineNotice
          tone="danger"
          title="Anomalous work hours detected (>24h/day)"
          message={anomalyNoticeMessage}
        />
      ) : null}

      {loading ? (
        <LoadingState message="Loading work analytics..." />
      ) : loadError ? (
        <ErrorView message={loadError} onRetry={() => void loadData({ force: true })} />
      ) : (
        <>
          {/* Authoritative Current Week Summary Banner */}
          <Card style={styles.weekBannerCard}>
            <View style={styles.weekBannerHeader}>
              <View style={{ flexShrink: 0 }}>
                <Text style={styles.kpiLabel}>TOTAL HOURS THIS WEEK</Text>
                <Text style={[styles.weekBannerValue, { color: colors.primary }]}>
                  {formatHoursTwoDecimals(currentWeek.totalHours)}
                </Text>
              </View>
              <View style={styles.weekBannerRight}>
                <Text style={styles.weekBannerOfficeGoal} numberOfLines={1}>
                  Office {formatHoursTwoDecimals(currentWeek.officeHours)} / {formatHoursTwoDecimals(currentWeek.weeklyGoal)}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[
                    styles.kpiSub,
                    { textAlign: 'right' },
                    currentWeek.hasAnomalies && { color: colors.warning },
                  ]}
                >
                  {currentWeek.wfhHours > 0
                    ? `WFH: ${formatHoursTwoDecimals(currentWeek.wfhHours)} • `
                    : ''}
                  {currentWeek.hasAnomalies && currentWeek.goalMet
                    ? 'Target reached (review >24h anomaly)'
                    : currentWeek.goalMet
                      ? 'Weekly target met'
                      : `${formatHoursTwoDecimals(currentWeek.remainingOfficeHours)} remaining`}
                </Text>
              </View>
            </View>
            {(() => {
              const active = summary?.activeSession
              const ongoingOffice =
                active &&
                (active.status === 'ACTIVE' || active.status === 'PAUSED') &&
                active.mode === 'office'
                  ? getAuthoritativeSessionHours(active) +
                    (active.status === 'ACTIVE' ? activeTickDeltaSec / 3600 : 0)
                  : 0
              const completedOffice = Math.max(0, currentWeek.officeHours - ongoingOffice)
              return (
                <WorkProgressBar
                  completedOfficeHours={completedOffice}
                  currentOfficeHours={ongoingOffice}
                  weeklyGoal={currentWeek.weeklyGoal}
                  hasAnomalies={currentWeek.hasAnomalies}
                  showLegend
                />
              )
            })()}
          </Card>

          {/* KPI Summary Cards Grid */}
          <View style={styles.kpiGrid}>
            <Card style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>TOTAL HOURS</Text>
              <Text style={[styles.kpiValue, { color: colors.primary }]}>
                {formatHoursTwoDecimals(metrics.totalHours)}
              </Text>
              <Text style={styles.kpiSub}>
                {metrics.daysWorked} days logged
              </Text>
            </Card>

            <Card style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>OFFICE HOURS</Text>
              <Text style={[styles.kpiValue, { color: colors.success }]}>
                {formatHoursTwoDecimals(metrics.officeHours)}
              </Text>
              <Text style={styles.kpiSub}>
                {metrics.totalHours > 0
                  ? `${Math.round((metrics.officeHours / metrics.totalHours) * 100)}% of total`
                  : '0% of total'}
              </Text>
            </Card>

            <Card style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>WFH HOURS</Text>
              <Text style={[styles.kpiValue, { color: colors.warning }]}>
                {formatHoursTwoDecimals(metrics.wfhHours)}
              </Text>
              <Text style={styles.kpiSub}>
                {metrics.totalHours > 0
                  ? `${Math.round((metrics.wfhHours / metrics.totalHours) * 100)}% of total`
                  : '0% of total'}
              </Text>
            </Card>

            <Card style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>WEEKEND COMP-OFF</Text>
              <Text style={[styles.kpiValue, { color: colors.sky }]}>
                {formatHoursTwoDecimals(metrics.compOffHours)}
              </Text>
              <Text style={styles.kpiSub}>
                Comp-off eligible
              </Text>
            </Card>
          </View>

          {/* Average & Productivity Card */}
          <Card style={styles.avgCard}>
            <View style={styles.avgRow}>
              <View>
                <Text style={styles.avgLabel}>DAILY AVERAGE</Text>
                <Text style={styles.avgValue}>
                  {formatHoursTwoDecimals(metrics.avgDailyHours)} / day
                </Text>
              </View>
              <View style={styles.avgBadge}>
                <TrackerIcon name="trending-up" size="xs" color={colors.primary} />
                <Text style={styles.avgBadgeText}>
                  {metrics.avgDailyHours >= 8.0 ? 'Target Met (≥8h)' : 'Below 8h Target'}
                </Text>
              </View>
            </View>
          </Card>

          {/* Graphical Visualization Card */}
          <Card style={styles.chartCard}>
            <View style={styles.chartHeader}>
              <View style={styles.chartTitleGroup}>
                <TrackerIcon name="bar-chart-2" size="xs" color={colors.primary} />
                <Text style={styles.chartTitle}>
                  {period === 'week'
                    ? '7-Day Week Breakdown'
                    : period === 'month'
                      ? 'Monthly Weekly Distribution'
                      : '12-Month Annual Trends'}
                </Text>
              </View>
              <Text style={styles.chartLegend}>Hours (2-decimal)</Text>
            </View>

            {period === 'week' && (
              <View style={styles.chartArea}>
                <View style={styles.barsContainer}>
                  {weekChartData.map((d) => {
                    const heightPercent = maxChartHours > 0
                      ? Math.min(100, Math.round((d.hours / maxChartHours) * 100))
                      : 0

                    const barColor = rangeAnomalies.anomalousDateSet.has(d.date)
                      ? colors.danger
                      : d.mode === 'comp-off'
                        ? colors.sky
                        : d.mode === 'wfh'
                          ? colors.warning
                          : colors.success

                    return (
                      <View key={d.date} style={styles.barCol}>
                        <Text style={styles.barValueText}>
                          {formatHoursTwoDecimals(d.hours)}
                        </Text>

                        <View style={styles.barTrack}>
                          <View
                            style={[
                              styles.barFill,
                              {
                                height: `${Math.max(4, heightPercent)}%`,
                                backgroundColor: d.hours > 0 ? barColor : colors.borderMuted,
                              },
                            ]}
                          />
                        </View>

                        <Text style={[styles.barLabel, d.isWeekend && styles.barLabelWeekend]}>
                          {d.dayName}
                        </Text>
                        <Text style={styles.barDateText}>{d.dayNum}</Text>
                      </View>
                    )
                  })}
                </View>

                <View style={styles.targetRefRow}>
                  <View style={styles.targetLine} />
                  <Text style={styles.targetRefText}>8.00h Daily Target Reference</Text>
                </View>
              </View>
            )}

            {period === 'month' && (
              <View style={styles.chartArea}>
                <View style={styles.barsContainer}>
                  {monthChartData.map((b, idx) => {
                    const heightPercent = maxChartHours > 0
                      ? Math.min(100, Math.round((b.hours / maxChartHours) * 100))
                      : 0

                    return (
                      <View key={idx} style={styles.barCol}>
                        <Text style={styles.barValueText}>
                          {formatHoursTwoDecimals(b.hours)}
                        </Text>

                        <View style={styles.barTrack}>
                          <View
                            style={[
                              styles.barFill,
                              {
                                height: `${Math.max(4, heightPercent)}%`,
                                backgroundColor: b.hours > 0 ? colors.primary : colors.borderMuted,
                              },
                            ]}
                          />
                        </View>

                        <Text style={styles.barLabel}>{b.label}</Text>
                      </View>
                    )
                  })}
                </View>
              </View>
            )}

            {period === 'year' && (
              <View style={styles.chartArea}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={[styles.barsContainer, { gap: 12, minWidth: 420 }]}>
                    {yearChartData.map((m) => {
                      const heightPercent = maxChartHours > 0
                        ? Math.min(100, Math.round((m.hours / maxChartHours) * 100))
                        : 0

                      return (
                        <View key={m.month} style={[styles.barCol, { width: 28 }]}>
                          <Text style={[styles.barValueText, { fontSize: 8 }]}>
                            {m.hours > 0 ? `${Math.round(m.hours)}h` : '-'}
                          </Text>

                          <View style={styles.barTrack}>
                            <View
                              style={[
                                styles.barFill,
                                {
                                  height: `${Math.max(4, heightPercent)}%`,
                                  backgroundColor: m.hours > 0 ? colors.primary : colors.borderMuted,
                                },
                              ]}
                            />
                          </View>

                          <Text style={styles.barLabel}>{m.month}</Text>
                        </View>
                      )
                    })}
                  </View>
                </ScrollView>
              </View>
            )}
          </Card>

          {/* Week: Sessions List | Month & Year: Heatmap */}
          {period !== 'week' ? (
            <Card style={styles.historyCard}>
              <ContributionHeatmap
                title={
                  period === 'month'
                    ? `${MONTH_NAMES[(Number(baseDate.slice(5, 7)) || 1) - 1]} ${baseDate.slice(0, 4)} Work Heatmap`
                    : `${baseDate.slice(0, 4)} Work Heatmap`
                }
                columns={workHeatmapColumns}
                accentColor={colors.primary}
              />
            </Card>
          ) : (
          <Card style={styles.historyCard}>
            <View style={styles.historyHeader}>
              <Text style={styles.historyTitle}>Recorded Sessions ({sessions.length})</Text>
              <Text style={styles.historySubtitle}>Sorted chronologically</Text>
            </View>

            {sessions.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyText}>No work sessions recorded for this period.</Text>
              </View>
            ) : (
              <View style={styles.sessionList}>
                {sessions.map((s) => {
                  const hours =
                    getAuthoritativeSessionHours(s) +
                    (summary?.activeSession?.id === s.id && summary.activeSession.status === 'ACTIVE'
                      ? activeTickDeltaSec / 3600
                      : 0)
                  const isWknd = isWeekend(s.date)
                  const isComp = isWknd && hours > 0
                  const isAnomalousDay = rangeAnomalies.anomalousDateSet.has(s.date)

                  return (
                    <Pressable
                      key={s.id}
                      onPress={() => setEditingSession(s)}
                      style={styles.sessionRow}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${s.mode} session on ${s.date}`}
                    >
                      <View style={styles.sessionDateCol}>
                        <Text style={styles.sessionDateText}>{s.date}</Text>
                        <Text style={styles.sessionDayText}>
                          {getDayShortName(s.date)}
                        </Text>
                      </View>

                      <View style={styles.sessionModeCol}>
                        <View style={styles.sessionPillsRow}>
                          <View
                            style={[
                              styles.sessionModePill,
                              isComp
                                ? styles.pillComp
                                : s.mode === 'office'
                                  ? styles.pillOffice
                                  : styles.pillWfh,
                            ]}
                          >
                            <Text
                              style={[
                                styles.sessionModePillText,
                                isComp
                                  ? styles.pillCompText
                                  : s.mode === 'office'
                                    ? styles.pillOfficeText
                                    : styles.pillWfhText,
                              ]}
                            >
                              {isComp ? 'COMP-OFF' : s.mode.toUpperCase()}
                            </Text>
                          </View>

                          {isAnomalousDay ? (
                            <View style={styles.pillAnomaly}>
                              <Text style={styles.pillAnomalyText}>AUDIT &gt;24H</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.sessionMethodText}>
                          {s.loggingMode === 'manual' ? 'Manual entry' : 'Timer tracked'}
                        </Text>
                        {formatSessionTimeRange(s) ? (
                          <Text style={styles.sessionMethodText}>{formatSessionTimeRange(s)}</Text>
                        ) : null}
                      </View>

                      <View style={styles.sessionHoursCol}>
                        <Text
                          style={[
                            styles.sessionHoursText,
                            isAnomalousDay && { color: colors.danger },
                          ]}
                        >
                          {formatHoursTwoDecimals(hours)}
                        </Text>
                        <Text style={styles.sessionStatusText}>
                          {s.status} · Edit
                        </Text>
                      </View>
                    </Pressable>
                  )
                })}
              </View>
            )}
          </Card>
          )}
        </>
      )}
      <WorkSessionEditModal
        visible={!!editingSession}
        session={editingSession}
        onClose={() => setEditingSession(null)}
        onSaved={() => void loadData({ force: true })}
      />
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.xs,
    },
    backBtn: {
      minWidth: layout.minTouchTarget,
      minHeight: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceRaised,
    },
    headerTitleGroup: {
      alignItems: 'center',
    },
    screenTitle: {
      fontSize: typography.md.fontSize,
      lineHeight: typography.md.lineHeight,
      fontWeight: '800',
      color: colors.text,
    },
    screenSubtitle: {
      fontSize: 10,
      fontWeight: '600',
      color: colors.textMuted,
    },
    headerRight: {
      minWidth: layout.minTouchTarget,
      alignItems: 'flex-end',
      justifyContent: 'center',
    },
    tabContainer: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceRaised,
      borderRadius: radius.md,
      padding: 3,
      gap: 3,
    },
    periodTab: {
      flex: 1,
      paddingVertical: 8,
      minHeight: 40,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: radius.sm,
    },
    periodTabActive: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
    },
    periodTabText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
    },
    periodTabTextActive: {
      color: colors.text,
    },
    dateNavigator: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    navArrowBtn: {
      minWidth: 40,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
    },
    navLabelGroup: {
      alignItems: 'center',
      gap: 2,
    },
    navLabelText: {
      fontSize: typography.sm.fontSize,
      fontWeight: '700',
      color: colors.text,
    },
    todayChip: {
      paddingHorizontal: spacing.xs + 2,
      paddingVertical: 1,
      backgroundColor: colors.primarySubtle,
      borderRadius: radius.full,
    },
    todayChipText: {
      fontSize: 9,
      fontWeight: '700',
      color: colors.primary,
    },
    weekBannerCard: {
      padding: spacing.md,
      gap: spacing.xs + 2,
      backgroundColor: colors.surface,
    },
    weekBannerHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-end',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    weekBannerValue: {
      fontSize: 24,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    weekBannerRight: {
      alignItems: 'flex-end',
      gap: 2,
      flex: 1,
      minWidth: 0,
    },
    weekBannerOfficeGoal: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    weekProgressTrack: {
      height: 6,
      borderRadius: radius.full,
      backgroundColor: colors.surfaceRaised,
      overflow: 'hidden',
    },
    weekProgressFill: {
      height: '100%',
      borderRadius: radius.full,
    },
    kpiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    kpiCard: {
      width: '48%',
      padding: spacing.sm,
      gap: 2,
      backgroundColor: colors.surface,
    },
    kpiLabel: {
      fontSize: 9,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.5,
    },
    kpiValue: {
      fontSize: 20,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    kpiSub: {
      fontSize: 10,
      color: colors.textMuted,
      fontWeight: '600',
    },
    avgCard: {
      padding: spacing.md,
      backgroundColor: colors.surface,
    },
    avgRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    avgLabel: {
      fontSize: 9,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.5,
    },
    avgValue: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    avgBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      backgroundColor: colors.surfaceRaised,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: colors.borderMuted,
    },
    avgBadgeText: {
      fontSize: 10,
      fontWeight: '700',
      color: colors.text,
    },
    chartCard: {
      padding: spacing.md,
      gap: spacing.md,
      backgroundColor: colors.surface,
    },
    chartHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    chartTitleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    chartTitle: {
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
      color: colors.text,
    },
    chartLegend: {
      fontSize: 10,
      fontWeight: '600',
      color: colors.textMuted,
    },
    chartArea: {
      gap: spacing.sm,
    },
    barsContainer: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      height: 140,
      paddingTop: 16,
    },
    barCol: {
      flex: 1,
      alignItems: 'center',
      gap: 4,
      height: '100%',
      justifyContent: 'flex-end',
    },
    barValueText: {
      fontSize: 8,
      fontWeight: '700',
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    barTrack: {
      width: 14,
      height: 90,
      backgroundColor: colors.surfaceRaised,
      borderRadius: 7,
      justifyContent: 'flex-end',
      overflow: 'hidden',
    },
    barFill: {
      width: '100%',
      borderRadius: 7,
    },
    barLabel: {
      fontSize: 9,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
    barLabelWeekend: {
      color: colors.sky,
    },
    barDateText: {
      fontSize: 8,
      color: colors.textMuted,
      fontWeight: '600',
    },
    targetRefRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingTop: spacing.xs,
    },
    targetLine: {
      flex: 1,
      height: 1,
      backgroundColor: colors.borderMuted,
    },
    targetRefText: {
      fontSize: 9,
      color: colors.textMuted,
      fontWeight: '600',
    },
    historyCard: {
      padding: spacing.md,
      gap: spacing.sm,
      backgroundColor: colors.surface,
    },
    historyHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderBottomWidth: 1,
      borderBottomColor: colors.borderMuted,
      paddingBottom: spacing.xs,
    },
    historyTitle: {
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
      color: colors.text,
    },
    historySubtitle: {
      fontSize: 10,
      color: colors.textMuted,
    },
    emptyContainer: {
      paddingVertical: spacing.md,
      alignItems: 'center',
    },
    emptyText: {
      fontSize: 11,
      color: colors.textMuted,
    },
    sessionList: {
      gap: spacing.xs,
    },
    sessionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderMuted,
    },
    sessionDateCol: {
      width: 80,
    },
    sessionDateText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.text,
    },
    sessionDayText: {
      fontSize: 9,
      fontWeight: '600',
      color: colors.textMuted,
    },
    sessionModeCol: {
      flex: 1,
      alignItems: 'flex-start',
      gap: 2,
    },
    sessionPillsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    sessionModePill: {
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: radius.full,
    },
    pillOffice: {
      backgroundColor: colors.successSubtle,
    },
    pillOfficeText: {
      color: colors.success,
      fontSize: 8,
      fontWeight: '800',
    },
    pillWfh: {
      backgroundColor: colors.warningSubtle,
    },
    pillWfhText: {
      color: colors.warning,
      fontSize: 8,
      fontWeight: '800',
    },
    pillComp: {
      backgroundColor: colors.skySubtle,
    },
    pillCompText: {
      color: colors.sky,
      fontSize: 8,
      fontWeight: '800',
    },
    pillAnomaly: {
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: radius.full,
      backgroundColor: colors.dangerSubtle,
    },
    pillAnomalyText: {
      color: colors.danger,
      fontSize: 8,
      fontWeight: '800',
    },
    sessionModePillText: {
      fontSize: 8,
      fontWeight: '800',
    },
    sessionMethodText: {
      fontSize: 8,
      color: colors.textMuted,
    },
    sessionHoursCol: {
      alignItems: 'flex-end',
    },
    sessionHoursText: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    sessionStatusText: {
      fontSize: 8,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
  })
}
