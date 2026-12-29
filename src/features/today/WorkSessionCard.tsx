import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  AppState,
  LayoutAnimation,
  Platform,
  UIManager,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Card } from '@/components/Card'
import { Button } from '@/components/Button'
import { TrackerIcon } from '@/components/TrackerIcon'
import { createWorkSessionRequestId, trackerApi, type WorkSession, type WorkSessionResponse } from '@/api/client'
import {
  calculateOptimisticFinishSeconds,
  formatHoursTwoDecimals,
  formatTimer,
  getDayOfMonth,
  getDayShortName,
  getWeekDates,
  isWeekend,
} from '@/domain/work'
import { detectWorkAnomalies } from '@/features/work/workSummary'
import { useTheme } from '@/theme/ThemeContext'
import { radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import { fastCache } from '@/utils/dataCache'
import { addDays, todayYmd } from '@/utils/date'
import { appEvents } from '@/utils/events'
import { WidgetService } from '@/services/widget/WidgetService'
import {
  cancelLongSessionReminder,
  clearActiveWorkNotification,
  formatWorkDuration,
  notifyWorkFinished,
  notifyWorkStarted,
  scheduleLongSessionReminder,
  syncActiveWorkNotification,
} from '@/services/workNotifications'
import { HapticsService } from '@/shared/interaction/haptics'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import {
  invalidateWorkSessionCache,
  seedWorkSessionCache,
  workSessionCacheKey,
} from '@/utils/workSessionCache'

interface WorkSessionCardProps {
  date: string
  onSelectDate?: (date: string) => void
}

function to24hClock(value: string, format: '12h' | '24h'): string | null {
  const input = value.trim()
  if (format === '24h') return /^([01]\d|2[0-3]):[0-5]\d$/.test(input) ? input : null
  const match = input.match(/^(0?[1-9]|1[0-2]):([0-5]\d)\s*(AM|PM)$/i)
  if (!match) return null
  const hour = (Number(match[1]) % 12) + (match[3].toUpperCase() === 'PM' ? 12 : 0)
  return String(hour).padStart(2, '0') + ':' + match[2]
}

function from24hClock(value: string | null | undefined, format: '12h' | '24h'): string {
  if (!value || format === '24h') return value || ''
  const match = value.match(/^([01]\d|2[0-3]):([0-5]\d)$/)
  if (!match) return value
  const hour = Number(match[1])
  return String(hour % 12 || 12) + ':' + match[2] + ' ' + (hour >= 12 ? 'PM' : 'AM')
}

function formatClockTimestamp(value: string | null | undefined, format: '12h' | '24h'): string {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: format === '12h' }).format(date)
}

function getStoredSessionSeconds(s: WorkSession): number {
  if (typeof s.elapsedSeconds === 'number' && s.elapsedSeconds >= 0) {
    return s.elapsedSeconds
  }
  if (typeof s.durationSeconds === 'number' && s.durationSeconds > 0) {
    return s.durationSeconds
  }
  return Math.max(0, (s.durationMinutes || 0) * 60)
}

export function WorkSessionCard({ date, onSelectDate }: WorkSessionCardProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const router = useRouter()
  const { widgetAction, widgetRequest } = useLocalSearchParams<{ widgetAction?: string; widgetRequest?: string }>()
  const today = todayYmd()
  const [timeFormat, setTimeFormat] = useState<'12h' | '24h'>('24h')
  const processedWidgetActionRef = useRef<string | null>(null)
  const startRequestIdRef = useRef<{ fingerprint: string; id: string } | null>(null)
  const manualRequestIdRef = useRef<{ fingerprint: string; id: string } | null>(null)

  const [session, setSession] = useState<WorkSession | null>(null)
  const [sessionsForDate, setSessionsForDate] = useState<WorkSession[]>([])
  const [weekData, setWeekData] = useState<WorkSessionResponse | null>(null)
  const [fetchedAtMs, setFetchedAtMs] = useState<number>(() => performance.now())
  const [tickDeltaSec, setTickDeltaSec] = useState<number>(0)
  const [loading, setLoading] = useState(true)
  const [isDateLoading, setIsDateLoading] = useState(false)
  const [actionLoading, setActionLoading] = useState(false)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const requestSeqRef = useRef(0)
  const actionInFlightRef = useRef(false)

  // Configuration when starting / logging
  const [loggingType, setLoggingType] = useState<'timer' | 'manual'>('timer')
  const [workMode, setWorkMode] = useState<'office' | 'wfh'>('office')
  const [inTime, setInTime] = useState<string>('')
  const [outTime, setOutTime] = useState<string>('')
  const [manualHours, setManualHours] = useState<string>('8.00')
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [advancedOptionsOpen, setAdvancedOptionsOpen] = useState(false)
  const [showSessionDetails, setShowSessionDetails] = useState(false)

  const { settings: interactionSettings } = useInteractionSettings()

  useEffect(() => {
    if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true)
  }, [])

  // Keep screen awake only while viewing an active running timer if preference is enabled
  useEffect(() => {
    const active = interactionSettings.keepScreenAwakeOnTimer && session?.status === 'ACTIVE'
    let cleanupTag: string | null = null
    if (active) {
      cleanupTag = 'tracker-work-timer'
      void import('expo-keep-awake')
        .then((mod) => mod.activateKeepAwakeAsync?.('tracker-work-timer'))
        .catch(() => {})
    }
    return () => {
      if (cleanupTag) {
        void import('expo-keep-awake')
          .then((mod) => mod.deactivateKeepAwake?.(cleanupTag!))
          .catch(() => {})
      }
    }
  }, [interactionSettings.keepScreenAwakeOnTimer, session?.status])

  useEffect(() => {
    if (date < today) setLoggingType('manual')
  }, [date, today])

  useEffect(() => {
    let mounted = true
    trackerApi.getSettings().then(({ settings }) => {
      if (mounted) setTimeFormat(settings.appearance.timeFormat === '12h' ? '12h' : '24h')
    }).catch(() => {})
    return () => { mounted = false }
  }, [])

  const applyResponse = useCallback(
    (res: WorkSessionResponse, targetDate: string) => {
      // Record local monotonic receipt time so 1s display interpolation is immune to server/device clock skew
      setFetchedAtMs(performance.now())
      setTickDeltaSec(0)
      setWeekData(res)

      const dateSessions =
        res.sessionsForDate ?? (res.sessionForDate ? [res.sessionForDate] : [])
      setSessionsForDate(dateSessions)

      const activeOnDate =
        res.activeSession?.date === targetDate ? res.activeSession : null
      const primary =
        activeOnDate ||
        dateSessions.find((s) => s.status === 'ACTIVE') ||
        dateSessions.find((s) => s.status === 'PAUSED') ||
        dateSessions[dateSessions.length - 1] ||
        null
      setSession(primary)

      if (targetDate === today) {
        const totalDaySec = dateSessions.reduce(
          (sum, s) => sum + getStoredSessionSeconds(s),
          0
        )
        const primarySec = primary ? getStoredSessionSeconds(primary) : 0
        const widgetPrimary = res.activeSession ?? primary
        const widgetElapsed = widgetPrimary ? getStoredSessionSeconds(widgetPrimary) : primarySec
        void WidgetService.refreshWork({
          sessionId: widgetPrimary?.id ?? null,
          sessionVersion: widgetPrimary?.version ?? null,
          isActive: widgetPrimary?.status === 'ACTIVE',
          status: widgetPrimary?.status ?? 'IDLE',
          mode: widgetPrimary?.mode ?? null,
          elapsedSeconds: widgetElapsed,
          dailyTotalHours: parseFloat((totalDaySec / 3600).toFixed(2)),
          weeklyOfficeHours: res.weeklyOfficeHours ?? 0,
          weeklyTotalHours: res.weeklyTotalHours ?? 0,
          weeklyGoal: res.weeklyGoal ?? 40,
          activityName: 'Work Tracker',
        })
      }
    },
    [today]
  )

  // Load session and week data; uses fastCache immediately when switching dates to prevent 00:00:00 flash
  const loadData = useCallback(
    async (fresh = false) => {
      const seq = ++requestSeqRef.current
      let hasCached = false
      if (!fresh) {
        setError(null)
        const cached = fastCache.get<WorkSessionResponse>(workSessionCacheKey(date))
        if (cached) {
          hasCached = true
          applyResponse(cached, date)
          setLoading(false)
          setIsDateLoading(false)
        } else {
          setIsDateLoading(true)
        }
      }
      try {
        const res = await trackerApi.getWorkSession(date, undefined, undefined, fresh)
        if (seq !== requestSeqRef.current) return

        seedWorkSessionCache(res, date)
        applyResponse(res, date)

        // Opportunistically prefetch the previous week so stepping backward feels instant
        const prevWeekDate = addDays(res.weekDates?.[0] ?? date, -1)
        if (!fastCache.get<WorkSessionResponse>(workSessionCacheKey(prevWeekDate))) {
          void trackerApi
            .getWorkSession(prevWeekDate)
            .then((prevRes) => seedWorkSessionCache(prevRes, prevWeekDate))
            .catch(() => {})
        }
      } catch {
        if (!hasCached && seq === requestSeqRef.current) {
          setError('Unable to load work sessions right now.')
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false)
          setIsDateLoading(false)
        }
      }
    },
    [date, applyResponse]
  )

  useEffect(() => {
    void loadData(false)
  }, [loadData])

  // Smooth 1s display interpolation strictly for an active running session (never mutates server state)
  useEffect(() => {
    const activeWeekSession = weekData?.activeSession
    const hasRunningWeekSession = activeWeekSession?.status === 'ACTIVE' && !!activeWeekSession.startedAt
    const hasRunningSelectedSession =
      session && session.date === date && session.status === 'ACTIVE' && !!session.startedAt

    if (!hasRunningSelectedSession) {
      setElapsedSeconds(session ? getStoredSessionSeconds(session) : 0)
    }

    if (!hasRunningSelectedSession && !hasRunningWeekSession) {
      setTickDeltaSec(0)
      return
    }

    const serverBaseElapsedSec = session ? getStoredSessionSeconds(session) : 0

    const updateTick = () => {
      const deltaSec = Math.max(0, Math.floor((performance.now() - fetchedAtMs) / 1000))
      setTickDeltaSec(deltaSec)
      if (hasRunningSelectedSession) {
        setElapsedSeconds(serverBaseElapsedSec + deltaSec)
      }
    }

    updateTick()
    const interval = setInterval(updateTick, 1000)

    return () => {
      clearInterval(interval)
    }
  }, [session, date, weekData?.activeSession, fetchedAtMs, loadData])

  // Refresh from authoritative server when app returns to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void loadData(true)
      }
    })
    return () => sub.remove()
  }, [loadData])

  // 7 days of the week aligned to server's weekStartDay setting
  const weekDays = useMemo(() => {
    if (weekData?.weekDates && weekData.weekDates.length === 7) {
      return weekData.weekDates
    }
    return getWeekDates(date, weekData?.weekStartDay ?? 'monday')
  }, [date, weekData?.weekDates, weekData?.weekStartDay])

  const executeStartTimer = async () => {
    if (actionInFlightRef.current) return
    actionInFlightRef.current = true
    setActionLoading(true)
    setError(null)
    try {
      const normalizedStartTime = inTime.trim() ? to24hClock(inTime, timeFormat) : undefined
      if (inTime.trim() && !normalizedStartTime) {
        setError(timeFormat === '12h' ? 'Enter a valid start time, e.g. 9:30 AM' : 'Enter a valid start time in HH:mm format')
        return
      }
      const fingerprint = JSON.stringify([date, workMode, normalizedStartTime || null])
      const requestId = startRequestIdRef.current?.fingerprint === fingerprint
        ? startRequestIdRef.current.id
        : createWorkSessionRequestId()
      startRequestIdRef.current = { fingerprint, id: requestId }
      const res = await trackerApi.startWorkSession(date, workMode, normalizedStartTime ?? undefined, requestId)
      startRequestIdRef.current = null
      setSession(res.session)
      setInTime('')
      HapticsService.triggerAction('workStart')
      if (res.session.startedAt) void scheduleLongSessionReminder(res.session.startedAt, res.session.id, getStoredSessionSeconds(res.session))
      void syncActiveWorkNotification({
        status: 'ACTIVE',
        mode: res.session.mode,
        startedAt: res.session.startedAt,
        elapsedSeconds: getStoredSessionSeconds(res.session),
      })
      void notifyWorkStarted({ startedAt: res.session.startedAt ? new Date(res.session.startedAt) : new Date(), mode: res.session.mode, completedTodaySeconds: totalDaySeconds })
      invalidateWorkSessionCache()
      await loadData(true)
      appEvents.emit('work_session:changed')
      appEvents.emit('calendar:changed')
    } catch (err) {
      HapticsService.triggerAction('error')
      setError(err instanceof Error ? err.message : 'Failed to start timer')
    } finally {
      actionInFlightRef.current = false
      setActionLoading(false)
    }
  }

  const handleStartTimer = () => {
    if (actionInFlightRef.current || actionLoading) return
    Alert.alert(
      'Start work session?',
      `Start ${workMode === 'office' ? 'Office' : 'WFH'} tracking for ${date}?${inTime.trim() ? `\nStart time: ${inTime.trim()}` : ''}\nAlready completed today: ${formatWorkDuration(totalDaySeconds)}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm and Start', onPress: () => void executeStartTimer() },
      ]
    )
  }

  const handleLogManual = async () => {
    const hasStart = inTime.trim().length > 0
    const hasEnd = outTime.trim().length > 0
    const normalizedInTime = hasStart ? to24hClock(inTime, timeFormat) : null
    const normalizedOutTime = hasEnd ? to24hClock(outTime, timeFormat) : null
    const hasTimeRange = hasStart && hasEnd
    if (hasStart !== hasEnd || (hasTimeRange && (!normalizedInTime || !normalizedOutTime || normalizedOutTime <= normalizedInTime))) {
      setError(timeFormat === '12h' ? 'Enter valid start and end times, with the end later than the start.' : 'Enter valid HH:mm start and end times, with the end later than the start.')
      return
    }
    const hours = Number(manualHours)
    if (!hasTimeRange && (!Number.isFinite(hours) || hours < 0.25 || hours > 24)) {
      setError('Please enter a valid duration between 0.25 and 24 hours, or provide both start and end times.')
      return
    }

    setActionLoading(true)
    setError(null)
    try {
      const durationMinutes = hasTimeRange ? undefined : Math.round(hours * 60)
      const timeRange = hasTimeRange ? { inTime: normalizedInTime!, outTime: normalizedOutTime! } : undefined
      const fingerprint = JSON.stringify([date, workMode, durationMinutes, timeRange])
      const requestId = manualRequestIdRef.current?.fingerprint === fingerprint
        ? manualRequestIdRef.current.id
        : createWorkSessionRequestId()
      manualRequestIdRef.current = { fingerprint, id: requestId }
      const res = await trackerApi.logManualWorkSession(date, workMode, durationMinutes, requestId, timeRange)
      manualRequestIdRef.current = null
      setSession(res.session)
      setInTime('')
      setOutTime('')
      invalidateWorkSessionCache()
      await loadData(true)
      appEvents.emit('work_session:changed')
      appEvents.emit('calendar:changed')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log manual session')
    } finally {
      setActionLoading(false)
    }
  }

  const handlePause = async () => {
    if (!session || session.status !== 'ACTIVE' || actionInFlightRef.current || actionLoading) return
    setActionLoading(true)
    setError(null)
    try {
      const res = await trackerApi.pauseWorkSession(session.id, session.version)
      HapticsService.triggerAction('workPause')
      void cancelLongSessionReminder()
      void syncActiveWorkNotification({
        status: 'PAUSED',
        mode: res.session.mode,
        startedAt: res.session.startedAt,
        elapsedSeconds: getStoredSessionSeconds(res.session),
      })
      setSession(res.session)
      invalidateWorkSessionCache()
      await loadData(true)
      appEvents.emit('work_session:changed')
      appEvents.emit('calendar:changed')
    } catch (err) {
      HapticsService.triggerAction('error')
      await loadData(true)
      setError(err instanceof Error ? err.message : 'Failed to pause session')
    } finally {
      setActionLoading(false)
    }
  }

  const handleResume = async () => {
    if (!session || session.status !== 'PAUSED' || actionInFlightRef.current || actionLoading) return
    setActionLoading(true)
    setError(null)
    try {
      const res = await trackerApi.resumeWorkSession(session.id, session.version)
      HapticsService.triggerAction('workStart')
      if (res.session.startedAt) void scheduleLongSessionReminder(res.session.startedAt, res.session.id, getStoredSessionSeconds(res.session))
      void syncActiveWorkNotification({
        status: 'ACTIVE',
        mode: res.session.mode,
        startedAt: res.session.startedAt,
        elapsedSeconds: getStoredSessionSeconds(res.session),
      })
      setSession(res.session)
      invalidateWorkSessionCache()
      await loadData(true)
      appEvents.emit('work_session:changed')
      appEvents.emit('calendar:changed')
    } catch (err) {
      HapticsService.triggerAction('error')
      await loadData(true)
      setError(err instanceof Error ? err.message : 'Failed to resume session')
    } finally {
      setActionLoading(false)
    }
  }

  const executeFinish = async () => {
    if (!session || actionInFlightRef.current || actionLoading) return
    actionInFlightRef.current = true
    const finishedAt = new Date()
    const finishedAtMonotonicMs = performance.now()
    const previousSession = session
    const finalElapsed = calculateOptimisticFinishSeconds(session, finishedAtMonotonicMs, fetchedAtMs)
    const optimisticSession: WorkSession = {
      ...session,
      status: 'COMPLETED',
      startedAt: null,
      endedAt: finishedAt.toISOString(),
      durationSeconds: finalElapsed,
      durationMinutes: Math.round(finalElapsed / 60),
      elapsedSeconds: finalElapsed,
    }
    setActionLoading(true)
    setError(null)
    setSession(optimisticSession)
    setSessionsForDate((current) => current.map((item) => item.id === session.id ? optimisticSession : item))
    try {
      const res = await trackerApi.finishWorkSession(session.id, session.version, finishedAt)
      HapticsService.triggerAction('workFinish')
      setSession(res.session)
      setSessionsForDate((current) => current.map((item) => item.id === res.session.id ? res.session : item))
      void cancelLongSessionReminder()
      void clearActiveWorkNotification()
      void notifyWorkFinished({ sessionSeconds: finalElapsed, completedTodaySeconds: Math.max(0, totalDaySeconds - getStoredSessionSeconds(previousSession) + finalElapsed) })
      invalidateWorkSessionCache()
      appEvents.emit('work_session:changed')
      appEvents.emit('calendar:changed')
      void loadData(true)
    } catch (err) {
      HapticsService.triggerAction('error')
      setSession(previousSession)
      setSessionsForDate((current) => current.map((item) => item.id === previousSession.id ? previousSession : item))
      await loadData(true)
      setError(err instanceof Error ? err.message : 'Failed to finish session')
    } finally {
      actionInFlightRef.current = false
      setActionLoading(false)
    }
  }

  const handleFinish = () => {
    if (!session || actionInFlightRef.current || actionLoading) return
    const sessionSeconds = isRunning ? elapsedSeconds : getStoredSessionSeconds(session)
    Alert.alert(
      'Finish work session?',
      `Current session: ${formatWorkDuration(sessionSeconds)}.\nCompleted earlier today: ${formatWorkDuration(Math.max(0, totalDaySeconds - sessionSeconds))}.\n\nToday's total after finishing: ${formatWorkDuration(totalDaySeconds)}.`,
      [
        { text: 'Keep Working', style: 'cancel' },
        { text: 'Confirm and Finish', style: 'destructive', onPress: () => void executeFinish() },
      ]
    )
  }

  const handleEditSession = (target: WorkSession) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)
    setAdvancedOptionsOpen(true)
    setEditingSessionId(target.id)
    setWorkMode(target.mode)
    setInTime(from24hClock(target.inTime || (target.startedAt ? new Date(target.startedAt).toTimeString().slice(0, 5) : ''), timeFormat))
    setOutTime(from24hClock(target.outTime || (target.endedAt ? new Date(target.endedAt).toTimeString().slice(0, 5) : ''), timeFormat))
    setManualHours((getStoredSessionSeconds(target) / 3600).toFixed(2))
    setLoggingType('manual')
  }

  const handleSaveSessionEdit = async () => {
    const target = sessionsForDate.find((item) => item.id === editingSessionId)
    if (!target) return

    setError(null)
    const editingTimeRange = target.loggingMode === 'timer' || Boolean(target.startedAt && target.endedAt)
    const normalizedInTime = editingTimeRange ? to24hClock(inTime, timeFormat) : null
    const normalizedOutTime = editingTimeRange ? to24hClock(outTime, timeFormat) : null
    if (editingTimeRange) {
      if (!normalizedInTime || !normalizedOutTime) {
        setError(timeFormat === '12h' ? 'Enter valid times, e.g. 9:30 AM' : 'Enter both in and out times in HH:mm format')
        return
      }
      if (normalizedOutTime <= normalizedInTime) {
        setError('Out time must be later than in time on the same day')
        return
      }
    } else {
      const hours = Number(manualHours)
      if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
        setError('Enter a valid duration between 0 and 24 hours')
        return
      }
    }

    setActionLoading(true)
    try {
      if (editingTimeRange) {
        await trackerApi.updateWorkSession(target.id, {
          mode: workMode,
          inTime: normalizedInTime!,
          outTime: normalizedOutTime!,
        }, target.version)
      } else {
        const hours = Number(manualHours)
        await trackerApi.updateWorkSession(target.id, {
          mode: workMode,
          durationMinutes: Math.round(hours * 60),
        }, target.version)
      }
      setEditingSessionId(null)
      invalidateWorkSessionCache()
      await loadData(true)
      appEvents.emit('work_session:changed')
      appEvents.emit('calendar:changed')
    } catch (err) {
      await loadData(true)
      setError(err instanceof Error ? err.message : 'Failed to update work session')
    } finally {
      setActionLoading(false)
    }
  }

  // Widget controls open the authenticated app and reuse the same server API
  // handlers as the in-app timer. The request token prevents duplicate execution
  // when React renders again while the deep link remains in the route state.
  useEffect(() => {
    const action = typeof widgetAction === 'string' ? widgetAction : ''
    const request = typeof widgetRequest === 'string' ? widgetRequest : ''
    if (!action || !request || loading || actionLoading) return

    const requestKey = `${action}:${request}`
    if (processedWidgetActionRef.current === requestKey) return
    processedWidgetActionRef.current = requestKey

    // Clear widget params from route state so future remounts never replay this action
    try {
      router.setParams({ widgetAction: undefined, widgetRequest: undefined })
    } catch {
      // Safe fallback if router is not ready
    }

    const runWidgetAction = async () => {
      const active = weekData?.activeSession ?? null
      const target = active ?? session
      setActionLoading(true)
      setError(null)
      try {
        if (action === 'start') {
          if (active && (active.status === 'ACTIVE' || active.status === 'PAUSED')) {
            throw new Error('A work session is already open. Resume or finish it first.')
          }
          await trackerApi.startWorkSession(today, workMode, undefined, createWorkSessionRequestId())
        } else if (action === 'pause') {
          if (!target || target.status !== 'ACTIVE') throw new Error('There is no running work session to pause.')
          await trackerApi.pauseWorkSession(target.id, target.version)
        } else if (action === 'resume') {
          if (!target || target.status !== 'PAUSED') throw new Error('There is no paused work session to resume.')
          await trackerApi.resumeWorkSession(target.id, target.version)
        } else if (action === 'finish' || action === 'stop') {
          if (!target || (target.status !== 'ACTIVE' && target.status !== 'PAUSED')) {
            throw new Error('There is no open work session to finish.')
          }
          await trackerApi.finishWorkSession(target.id, target.version)
        } else {
          return
        }

        invalidateWorkSessionCache()
        if (date !== today) {
          onSelectDate?.(today)
        } else {
          await loadData(true)
        }
        appEvents.emit('work_session:changed')
        appEvents.emit('calendar:changed')
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Widget action failed')
      } finally {
        setActionLoading(false)
      }
    }

    void runWidgetAction()
  }, [widgetAction, widgetRequest, loading, actionLoading, weekData?.activeSession, session, today, workMode, loadData])

  const handleClearSession = async (target?: WorkSession) => {
    const targetSession = target ?? session
    if (!targetSession) return
    setActionLoading(true)
    setError(null)
    try {
      await trackerApi.deleteWorkSession(targetSession.id, targetSession.version)
      if (!target || target.id === session?.id) {
        setSession(null)
        setElapsedSeconds(0)
      }
      invalidateWorkSessionCache()
      await loadData(true)
      appEvents.emit('work_session:changed')
      appEvents.emit('calendar:changed')
    } catch (err) {
      await loadData(true)
      setError(err instanceof Error ? err.message : 'Failed to clear session')
    } finally {
      setActionLoading(false)
    }
  }

  const confirmClearSession = (targetSession?: WorkSession) => {
    const target = targetSession ?? session
    if (!target) return
    const hoursStr = formatHoursTwoDecimals(getStoredSessionSeconds(target) / 3600)
    Alert.alert(
      'Permanently Clear Work Session?',
      `This will permanently delete this ${target.mode.toUpperCase()} work session (${hoursStr}) for ${date} and remove it from your calendar and weekly totals. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete Permanently', style: 'destructive', onPress: () => void handleClearSession(target) },
      ]
    )
  }

  const isRunning = session?.date === date && session?.status === 'ACTIVE'
  const isPaused = session?.date === date && session?.status === 'PAUSED'
  const isCompleted = session?.date === date && session?.status === 'COMPLETED'

  const displaySeconds = isRunning
    ? elapsedSeconds
    : session
      ? getStoredSessionSeconds(session)
      : 0

  // Combined total seconds across ALL sessions on the selected date
  const totalDaySeconds = useMemo(() => {
    if (sessionsForDate.length === 0) return displaySeconds
    return sessionsForDate.reduce((sum, s) => {
      if (isRunning && session && s.id === session.id) {
        return sum + elapsedSeconds
      }
      return sum + getStoredSessionSeconds(s)
    }, 0)
  }, [sessionsForDate, isRunning, session, elapsedSeconds, displaySeconds])

  const trackedHours = totalDaySeconds / 3600

  // Authoritative weekly totals from server + smooth live tick delta for an active session in weekDays
  const { weeklyOfficeHours, weeklyTotalHours } = useMemo(() => {
    const baseOffice = weekData?.weeklyOfficeHours ?? 0
    const baseTotal = weekData?.weeklyTotalHours ?? 0
    const active = weekData?.activeSession
    if (active && active.status === 'ACTIVE' && weekDays.includes(active.date)) {
      const deltaHours = tickDeltaSec / 3600
      return {
        weeklyOfficeHours: baseOffice + (active.mode === 'office' ? deltaHours : 0),
        weeklyTotalHours: baseTotal + deltaHours,
      }
    }
    return {
      weeklyOfficeHours: baseOffice,
      weeklyTotalHours: baseTotal,
    }
  }, [weekData?.weeklyOfficeHours, weekData?.weeklyTotalHours, weekData?.activeSession, weekDays, tickDeltaSec])

  const otherDateActiveSession =
    weekData?.activeSession &&
    weekData.activeSession.date !== date &&
    (weekData.activeSession.status === 'ACTIVE' || weekData.activeSession.status === 'PAUSED')
      ? weekData.activeSession
      : null

  if (loading) {
    return (
      <Card style={styles.card}>
        <View style={styles.headerRow}>
          <View style={styles.titleGroup}>
            <TrackerIcon name="briefcase" size="sm" color={colors.primary} />
            <Text style={styles.title}>Work Hours</Text>
          </View>
        </View>
        <View style={styles.loaderBox}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.loaderText}>Loading work sessions...</Text>
        </View>
      </Card>
    )
  }
  const weeklyGoal = weekData?.weeklyGoal ?? 40
  const activeWeeklySession = weekData?.activeSession
  const currentOfficeHours = activeWeeklySession
    && (activeWeeklySession.status === 'ACTIVE' || activeWeeklySession.status === 'PAUSED')
    && activeWeeklySession.mode === 'office'
    && weekDays.includes(activeWeeklySession.date)
      ? (getStoredSessionSeconds(activeWeeklySession) + (activeWeeklySession.status === 'ACTIVE' ? tickDeltaSec : 0)) / 3600
      : 0
  const completedOfficeHours = Math.max(0, weeklyOfficeHours - currentOfficeHours)
  const completedBarWidth = weeklyGoal > 0 ? Math.min(100, (completedOfficeHours / weeklyGoal) * 100) : 0
  const currentBarWidth = weeklyGoal > 0
    ? Math.min(Math.max(0, 100 - completedBarWidth), (currentOfficeHours / weeklyGoal) * 100)
    : 0
  const isGoalMet = weeklyOfficeHours >= weeklyGoal
  const weekAnomalies = detectWorkAnomalies(weekData?.weekSessions ?? [], weekData?.activeSession, tickDeltaSec)

  return (
    <Card style={styles.card}>
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.titleGroup}>
          <TrackerIcon name="briefcase" size="sm" color={colors.primary} />
          <Text style={styles.title}>Work Hours</Text>
        </View>

        <View style={styles.headerActions}>
          {session ? (
            <View
              style={[
                styles.modeBadge,
                isRunning && styles.modeBadgeActive,
                isPaused && styles.modeBadgePaused,
                isCompleted && styles.modeBadgeCompleted,
              ]}
            >
              <Text style={styles.modeText}>
                {session.mode.toUpperCase()} • {session.status}
              </Text>
            </View>
          ) : null}

          {session ? (
            <Pressable
              accessibilityLabel="Clear current work session"
              onPress={() => confirmClearSession()}
              style={styles.clearIconBtn}
            >
              <TrackerIcon name="trash-2" size="xs" color={colors.textMuted} />
            </Pressable>
          ) : null}

        </View>
      </View>

      {/* 7-Day Week Blocks with 2-Decimal Precision (sums ALL sessions per day) */}
      <View style={styles.weekBlocksSection}>
        <View style={styles.weekBlocksHeader}>
          <Text style={styles.sectionSubtitle}>
            {weekData?.weekStartDay === 'sunday'
              ? 'WEEK PRESENCE (SUN – SAT)'
              : 'WEEK PRESENCE (MON – SUN)'}
          </Text>
          <Text style={styles.sectionMeta}>
            Total: {formatHoursTwoDecimals(weeklyTotalHours)}
          </Text>
        </View>

        <View style={styles.weekGrid}>
          {weekDays.map((d) => {
            const isSelected = d === date
            const isCurrentDay = d === today
            const isWknd = isWeekend(d)
            const daySessions = (weekData?.weekSessions ?? []).filter((s) => s.date === d)
            const activeOnDay =
              weekData?.activeSession?.date === d && weekData.activeSession.status === 'ACTIVE'
            const daySec = daySessions.reduce((sum, s) => {
              const base = getStoredSessionSeconds(s)
              if (activeOnDay && s.id === weekData?.activeSession?.id) {
                return sum + base + tickDeltaSec
              }
              return sum + base
            }, 0)
            const baseHours = daySec / 3600
            const hours = isSelected && sessionsForDate.length > 0 ? trackedHours : baseHours
            const primaryDaySession = daySessions[daySessions.length - 1]
            const isCompOff = isWknd && hours > 0

            return (
              <Pressable
                key={d}
                accessibilityLabel={`Day ${d}, worked ${formatHoursTwoDecimals(hours)}`}
                onPress={() => onSelectDate?.(d)}
                style={[
                  styles.dayBlock,
                  isSelected && styles.dayBlockSelected,
                  isCurrentDay && !isSelected && styles.dayBlockToday,
                  isCompOff && styles.dayBlockCompOff,
                ]}
              >
                <Text
                  style={[
                    styles.dayShortName,
                    isWknd && styles.dayShortNameWeekend,
                    isSelected && styles.dayShortNameSelected,
                  ]}
                >
                  {getDayShortName(d)}
                </Text>

                <Text
                  style={[
                    styles.dayNumber,
                    isSelected && styles.dayNumberSelected,
                  ]}
                >
                  {getDayOfMonth(d)}
                </Text>

                {/* Hours worked with exact 2 decimal accuracy */}
                <Text
                  style={[
                    styles.dayHours,
                    hours > 0 && styles.dayHoursWorked,
                    isCompOff && styles.dayHoursCompOff,
                    isSelected && styles.dayHoursSelected,
                  ]}
                >
                  {formatHoursTwoDecimals(hours)}
                </Text>

                {/* Status indicator tag */}
                <View style={styles.statusIndicator}>
                  {isCompOff ? (
                    <Text style={styles.compOffTag}>Comp</Text>
                  ) : primaryDaySession?.mode === 'office' ? (
                    <View style={[styles.modeDot, { backgroundColor: colors.success }]} />
                  ) : primaryDaySession?.mode === 'wfh' ? (
                    <View style={[styles.modeDot, { backgroundColor: colors.warning }]} />
                  ) : (
                    <Text style={styles.dashText}>-</Text>
                  )}
                </View>
              </Pressable>
            )
          })}
        </View>
      </View>

      {otherDateActiveSession ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Jump to open work session on ${otherDateActiveSession.date}`}
          onPress={() => onSelectDate?.(otherDateActiveSession.date)}
          style={styles.activeElsewhereBanner}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.activeElsewhereText}>
              A {otherDateActiveSession.mode.toUpperCase()} session is still{' '}
              {otherDateActiveSession.status.toLowerCase()} on {otherDateActiveSession.date}.
            </Text>
            <Text style={styles.activeElsewhereLinkText}>
              Tap here to go to {otherDateActiveSession.date} and finish it →
            </Text>
          </View>
          <TrackerIcon name="arrow-right" size="xs" color={colors.warning} />
        </Pressable>
      ) : null}

      {error ? (
        <View style={{ gap: spacing.xs }}>
          <Text style={styles.errorText}>{error}</Text>
          {(() => {
            const matched = error.match(/\b(\d{4}-\d{2}-\d{2})\b/)
            const jumpDate = matched?.[1] ?? otherDateActiveSession?.date
            if (!jumpDate || jumpDate === date) return null
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Go to ${jumpDate}`}
                onPress={() => {
                  setError(null)
                  onSelectDate?.(jumpDate)
                }}
                style={styles.activeElsewhereLinkBtn}
              >
                <Text style={styles.activeElsewhereLinkText}>
                  Jump to {jumpDate} to finish or turn it off →
                </Text>
              </Pressable>
            )
          })()}
        </View>
      ) : null}

      {/* Main Timer / Current Day Summary Display */}
      <View style={styles.timerDisplayContainer}>
        {isDateLoading ? (
          <View style={styles.loaderBox}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.loaderText}>Loading work session for {date}...</Text>
          </View>
        ) : isRunning ? (
          <View style={styles.activeDisplayBox}>
            <View style={styles.activeHeaderRow}>
              <View style={styles.livePulseDot} />
              <Text style={styles.activeLabel}>
                ACTIVE SESSION ({session?.mode.toUpperCase()})
              </Text>
              <Text style={styles.inTimeLabel}>
                {session?.startedAt ? `Started at ${formatClockTimestamp(session.startedAt, timeFormat)}` : 'In progress'}
              </Text>
            </View>

            <Text style={styles.timerDigitsActive}>
              {formatTimer(displaySeconds)}
            </Text>
            <Text style={styles.decimalHoursActive}>
              ({formatHoursTwoDecimals(trackedHours)} tracked today)
            </Text>

            <View style={styles.buttonRow}>
              <Button
                disabled={actionLoading}
                label="Pause"
                onPress={handlePause}
                size="sm"
                style={styles.actionBtn}
                variant="outline"
              />
              <Button
                disabled={actionLoading}
                label="Finish Session"
                onPress={handleFinish}
                size="sm"
                style={styles.actionBtn}
                variant="primary"
              />
            </View>
          </View>
        ) : isPaused ? (
          <View style={styles.pausedDisplayBox}>
            <View style={styles.pausedHeaderRow}>
              <TrackerIcon name="clock" size="xs" color={colors.warning} />
              <Text style={styles.pausedLabel}>
                SESSION PAUSED ({session?.mode.toUpperCase()})
              </Text>
            </View>

            <Text style={styles.timerDigitsPaused}>
              {formatTimer(displaySeconds)}
            </Text>
            <Text style={styles.pausedSubtext}>
              Accumulated time preserved ({formatHoursTwoDecimals(trackedHours)})
            </Text>

            <View style={styles.buttonRow}>
              <Button
                disabled={actionLoading}
                label="Resume"
                onPress={handleResume}
                size="sm"
                style={styles.actionBtn}
                variant="primary"
              />
              <Button
                disabled={actionLoading}
                label="Finish Day"
                onPress={handleFinish}
                size="sm"
                style={styles.actionBtn}
                variant="outline"
              />
            </View>
          </View>
        ) : isCompleted ? (
          <View style={styles.completedDisplayBox}>
            <View style={styles.completedHeaderRow}>
              <TrackerIcon name="check" size="xs" color={colors.success} />
              <Text style={styles.completedLabel}>
                COMPLETED DAY ({session?.mode.toUpperCase()})
              </Text>
            </View>

            <Text style={styles.completedHoursDigits}>
              {formatHoursTwoDecimals(trackedHours)}
            </Text>

            <Text style={styles.completedDetails}>
              {sessionsForDate.length > 1
                ? `${sessionsForDate.length} sessions recorded for ${date}`
                : `Recorded for ${date}${session?.inTime || session?.startedAt ? ' • ' + from24hClock(session.inTime || (session.startedAt ? new Date(session.startedAt).toTimeString().slice(0, 5) : ''), timeFormat) + ' – ' + from24hClock(session.outTime || (session.endedAt ? new Date(session.endedAt).toTimeString().slice(0, 5) : ''), timeFormat) : ' • ' + (session?.loggingMode === 'manual' ? 'Manual entry' : 'Timer tracked')}`}
            </Text>

            {sessionsForDate.length === 1 ? (
              <Pressable onPress={() => setShowSessionDetails((value) => !value)} accessibilityRole="button">
                <Text style={[styles.completedDetails, { color: colors.primary }]}>
                  {showSessionDetails ? 'Hide session details' : 'View session details'}
                </Text>
              </Pressable>
            ) : null}
            {showSessionDetails && sessionsForDate.length === 1 && session ? (
              <Text style={styles.completedDetails}>
                Added using: {session.loggingMode === 'manual' ? 'Manual entry' : 'Timer'}
              </Text>
            ) : null}

            {sessionsForDate.length > 1 ? (
              <View style={{ width: '100%', gap: spacing.xs, marginTop: spacing.xs }}>
                {sessionsForDate.map((item) => (
                  <View
                    key={item.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingHorizontal: spacing.sm,
                      paddingVertical: spacing.xs,
                      borderRadius: radius.sm,
                      backgroundColor: colors.surface,
                      borderWidth: 1,
                      borderColor: colors.border,
                    }}
                  >
                    <Text style={[styles.completedDetails, { textAlign: 'left' }]}>
                      {item.mode.toUpperCase()} • {formatHoursTwoDecimals(getStoredSessionSeconds(item) / 3600)}
                    </Text>
                    <Pressable
                      accessibilityLabel={`Edit ${item.mode} session`}
                      hitSlop={8}
                      onPress={() => handleEditSession(item)}
                      style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <TrackerIcon name="edit-2" size="xs" color={colors.textMuted} />
                    </Pressable>
                    <Pressable
                      accessibilityLabel={`Remove ${item.mode} session`}
                      hitSlop={8}
                      onPress={() => confirmClearSession(item)}
                      style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <TrackerIcon name="x" size="xs" color={colors.textMuted} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.completedActionRow}>
                <Button
                  disabled={actionLoading}
                  label="Edit"
                  onPress={() => session && handleEditSession(session)}
                  size="sm"
                  variant="primary"
                />
                <Button
                  disabled={actionLoading}
                  label="Clear Presence"
                  onPress={() => confirmClearSession()}
                  size="sm"
                  style={styles.clearPresenceBtn}
                  variant="destructive"
                />
              </View>
            )}
          </View>
        ) : (
          <View style={styles.idleDisplayBox}>
            <Text style={styles.idleDigits}>00:00:00</Text>
            <Text style={styles.idleLabel}>{date > today ? 'Future dates cannot be logged' : date < today ? 'Add a manual entry for this past date' : 'Ready to track work today'}</Text>
          </View>
        )}
      </View>

      {/* Primary controls stay visible; location and time inputs live in the advanced drawer. */}
      {date <= today && (!session || !isRunning && !isPaused) && (
        <View style={styles.setupContainer}>
          <Text style={styles.controlsHeader}>
            {editingSessionId ? 'Edit Work Session' : isCompleted ? 'Log Additional Session / Hours' : 'Start or Log Work'}
          </Text>
          {!editingSessionId && date === today && (
            <View style={styles.segmentedControl}>
              <Pressable onPress={() => setLoggingType('timer')} style={[styles.segmentTab, loggingType === 'timer' && styles.segmentTabActive]}>
                <TrackerIcon name="clock" size={12} color={loggingType === 'timer' ? colors.primary : colors.textMuted} />
                <Text style={[styles.segmentText, loggingType === 'timer' && styles.segmentTextActive]}>Live Timer</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)
                  setLoggingType('manual')
                  setAdvancedOptionsOpen(true)
                }}
                style={[styles.segmentTab, loggingType === 'manual' && styles.segmentTabActive]}
              >
                <TrackerIcon name="pen-tool" size={12} color={loggingType === 'manual' ? colors.primary : colors.textMuted} />
                <Text style={[styles.segmentText, loggingType === 'manual' && styles.segmentTextActive]}>Manual Log</Text>
              </Pressable>
            </View>
          )}
          {!editingSessionId && date === today && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: advancedOptionsOpen }}
              onPress={() => {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)
                setAdvancedOptionsOpen(open => !open)
              }}
              style={styles.advancedToggle}
            >
              <View style={styles.advancedToggleLabel}>
                <TrackerIcon name="settings" size={16} color={colors.textMuted} />
                <Text style={styles.advancedToggleText}>Advanced options</Text>
              </View>
              <Text style={[styles.advancedChevron, advancedOptionsOpen && styles.advancedChevronOpen]}>⌄</Text>
            </Pressable>
          )}
          {(advancedOptionsOpen || !!editingSessionId) && (
            <View style={styles.advancedContent}>
              <View style={styles.locationRow}>
                <Text style={styles.label}>Work Location:</Text>
                <View style={styles.locationPills}>
                  <Pressable onPress={() => setWorkMode('office')} style={[styles.locationPill, workMode === 'office' && styles.locationPillActive]}>
                    <Text style={[styles.locationPillText, workMode === 'office' && styles.locationPillTextActive]}>Office</Text>
                  </Pressable>
                  <Pressable onPress={() => setWorkMode('wfh')} style={[styles.locationPill, workMode === 'wfh' && styles.locationPillActive]}>
                    <Text style={[styles.locationPillText, workMode === 'wfh' && styles.locationPillTextActive]}>WFH</Text>
                  </Pressable>
                </View>
              </View>
              {editingSessionId ? (
                <View style={styles.manualInputs}>
                  {(sessionsForDate.find(item => item.id === editingSessionId)?.loggingMode === 'timer' || Boolean(sessionsForDate.find(item => item.id === editingSessionId)?.startedAt && sessionsForDate.find(item => item.id === editingSessionId)?.endedAt)) ? (
                    <>
                      <View style={styles.inputRow}>
                        <Text style={styles.label}>In time (HH:mm):</Text>
                        <TextInput keyboardType="numbers-and-punctuation" placeholder={timeFormat === '12h' ? '9:00 AM' : '09:00'} value={inTime} onChangeText={setInTime} maxLength={timeFormat === '12h' ? 8 : 5} style={styles.timeInput} />
                      </View>
                      <View style={styles.inputRow}>
                        <Text style={styles.label}>Out time (HH:mm):</Text>
                        <TextInput keyboardType="numbers-and-punctuation" placeholder={timeFormat === '12h' ? '6:00 PM' : '18:00'} value={outTime} onChangeText={setOutTime} maxLength={timeFormat === '12h' ? 8 : 5} style={styles.timeInput} />
                      </View>
                    </>
                  ) : (
                    <View style={styles.inputRow}>
                      <Text style={styles.label}>Hours worked (2 decimal):</Text>
                      <TextInput keyboardType="numeric" value={manualHours} onChangeText={setManualHours} maxLength={5} style={styles.timeInput} />
                    </View>
                  )}
                  <Button disabled={actionLoading} label={actionLoading ? 'Saving...' : 'Save Changes'} onPress={handleSaveSessionEdit} size="sm" variant="primary" style={styles.fullBtn} />
                  <Button disabled={actionLoading} label="Cancel" onPress={() => setEditingSessionId(null)} size="sm" variant="outline" style={styles.fullBtn} />
                </View>
              ) : loggingType === 'timer' ? (
                <View style={styles.timerInputs}>
                  <View style={styles.inputRow}>
                    <Text style={styles.label}>Start Time (optional):</Text>
                    <TextInput placeholder={timeFormat === '12h' ? 'h:mm AM/PM' : 'HH:mm (e.g. 09:30)'} placeholderTextColor={colors.textMuted} value={inTime} onChangeText={setInTime} maxLength={timeFormat === '12h' ? 8 : 5} style={styles.timeInput} />
                  </View>
                </View>
              ) : (
                <View style={styles.manualInputs}>
                  <Text style={styles.label}>Optional start and end time (otherwise enter hours)</Text>
                  <View style={styles.inputRow}>
                    <Text style={styles.label}>Start time:</Text>
                    <TextInput placeholder={timeFormat === '12h' ? '9:00 AM' : '09:00'} placeholderTextColor={colors.textMuted} value={inTime} onChangeText={setInTime} maxLength={timeFormat === '12h' ? 8 : 5} style={styles.timeInput} />
                  </View>
                  <View style={styles.inputRow}>
                    <Text style={styles.label}>End time:</Text>
                    <TextInput placeholder={timeFormat === '12h' ? '5:30 PM' : '17:30'} placeholderTextColor={colors.textMuted} value={outTime} onChangeText={setOutTime} maxLength={timeFormat === '12h' ? 8 : 5} style={styles.timeInput} />
                  </View>
                  <View style={styles.inputRow}>
                    <Text style={styles.label}>Hours worked (2 decimal):</Text>
                    <TextInput keyboardType="numeric" placeholder="8.00" placeholderTextColor={colors.textMuted} value={manualHours} onChangeText={setManualHours} maxLength={5} style={styles.timeInput} />
                  </View>
                  <View style={styles.presetRow}>
                    {['4.00', '6.00', '8.00', '9.00'].map(h => (
                      <Pressable key={h} onPress={() => setManualHours(h)} style={styles.presetChip}>
                        <Text style={styles.presetText}>{h}h</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Button disabled={actionLoading} label={actionLoading ? 'Logging...' : `Log ${manualHours}h (${workMode.toUpperCase()})`} onPress={handleLogManual} size="sm" variant="primary" style={styles.fullBtn} />
                </View>
              )}
            </View>
          )}
          {!editingSessionId && loggingType === 'timer' && date === today && (
            <Button
              disabled={actionLoading}
              label={actionLoading ? 'Starting...' : sessionsForDate.length > 0 ? `Start New ${workMode.toUpperCase()} Session` : `Start ${workMode.toUpperCase()} Timer`}
              onPress={handleStartTimer}
              size="sm"
              variant="primary"
              style={styles.fullBtn}
            />
          )}
        </View>
      )}

      {/* Weekly Goal Progress Bar */}
      <View style={styles.weeklyProgressContainer}>
        <View style={styles.weeklyHeader}>
          <Text style={styles.weeklyLabel}>Weekly Office Presence</Text>
          <Text style={styles.weeklyValue}>
            {formatHoursTwoDecimals(weeklyOfficeHours)} / {formatHoursTwoDecimals(weeklyGoal)}
          </Text>
        </View>

        <View style={styles.progressBarTrack}>
          <View style={[styles.progressBarFill, { width: `${completedBarWidth}%` }]}>
            {Array.from({ length: 40 }, (_, index) => <View key={`done-${index}`} style={[styles.progressStripe, { left: index * 14 }]} />)}
          </View>
          {currentOfficeHours > 0 && (
            <View style={[styles.progressBarCurrentFill, { left: `${completedBarWidth}%`, width: `${currentBarWidth}%` }]}>
              {Array.from({ length: 24 }, (_, index) => <View key={`ongoing-${index}`} style={[styles.progressStripe, { left: index * 14 }]} />)}
            </View>
          )}
        </View>
        <View style={styles.progressLegend}>
          <View style={styles.progressLegendItem}>
            <View style={[styles.progressLegendDot, { backgroundColor: colors.success }]} />
            <Text style={styles.weeklyStatusText}>Completed</Text>
          </View>
          {currentOfficeHours > 0 && (
            <View style={styles.progressLegendItem}>
              <View style={[styles.progressLegendDot, { backgroundColor: colors.primary }]} />
              <Text style={styles.weeklyStatusText}>Ongoing session</Text>
            </View>
          )}
        </View>

        <View style={styles.weeklyFooter}>
          <Text style={[styles.weeklyStatusText, weekAnomalies.hasAnomalies && { color: colors.warning }]}>
            {weekAnomalies.hasAnomalies && isGoalMet
              ? 'Target reached (review >24h anomaly)'
              : isGoalMet
                ? 'Weekly Office Goal Achieved!'
                : `${formatHoursTwoDecimals(Math.max(0, weeklyGoal - weeklyOfficeHours))} remaining`}
          </Text>

          <Pressable
            accessibilityLabel="Open Work Tracker dedicated screen"
            onPress={() => router.push('/work')}
            style={styles.viewAnalyticsLink}
          >
            <Text style={styles.viewAnalyticsText}>Full Analytics & History</Text>
            <TrackerIcon name="arrow-right" size={10} color={colors.primary} />
          </Pressable>
        </View>
      </View>
    </Card>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  card: {
    padding: spacing.md,
    gap: spacing.md,
    backgroundColor: colors.surface,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  title: {
    fontSize: typography.sm.fontSize,
    lineHeight: typography.sm.lineHeight,
    fontWeight: '700',
    color: colors.text,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  modeBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
  },
  modeBadgeActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  modeBadgePaused: {
    backgroundColor: colors.warningSubtle,
    borderColor: colors.warning,
  },
  modeBadgeCompleted: {
    backgroundColor: colors.successSubtle,
    borderColor: colors.success,
  },
  modeText: {
    fontSize: typography.xs.fontSize,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  clearIconBtn: {
    padding: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderMuted,
  },
  completedActionRow: {
    marginTop: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    width: '100%',
  },
  clearPresenceBtn: {
    paddingHorizontal: spacing.md,
  },
  weekBlocksSection: {
    gap: spacing.xs,
  },
  weekBlocksHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionSubtitle: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.8,
  },
  sectionMeta: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  weekGrid: {
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'space-between',
  },
  dayBlock: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 2,
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    minHeight: 70,
    justifyContent: 'space-between',
  },
  dayBlockSelected: {
    borderColor: colors.primary,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
  },
  dayBlockToday: {
    borderColor: colors.textMuted,
  },
  dayBlockCompOff: {
    borderColor: colors.sky,
    backgroundColor: colors.skySubtle,
  },
  dayShortName: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  dayShortNameWeekend: {
    color: colors.sky,
  },
  dayShortNameSelected: {
    color: colors.primary,
  },
  dayNumber: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
  },
  dayNumberSelected: {
    color: colors.primary,
    fontWeight: '800',
  },
  dayHours: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  dayHoursWorked: {
    color: colors.text,
    fontWeight: '800',
  },
  dayHoursCompOff: {
    color: colors.sky,
    fontWeight: '800',
  },
  dayHoursSelected: {
    color: colors.primary,
  },
  statusIndicator: {
    height: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compOffTag: {
    fontSize: 8,
    fontWeight: '800',
    color: colors.sky,
    textTransform: 'uppercase',
  },
  modeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dashText: {
    fontSize: 8,
    color: colors.textMuted,
  },
  errorText: {
    color: colors.danger,
    fontSize: typography.xs.fontSize,
    paddingHorizontal: spacing.xs,
  },
  timerDisplayContainer: {
    paddingVertical: spacing.xs,
  },
  activeDisplayBox: {
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.primary,
    borderWidth: 1,
    borderRadius: radius.md,
    gap: spacing.xs,
  },
  activeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  livePulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  activeLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.5,
  },
  inTimeLabel: {
    fontSize: 10,
    color: colors.textMuted,
  },
  timerDigitsActive: {
    fontSize: 34,
    fontWeight: '800',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
    letterSpacing: 1,
  },
  decimalHoursActive: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  pausedDisplayBox: {
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: radius.md,
    gap: spacing.xs,
  },
  pausedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pausedLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.warning,
    letterSpacing: 0.5,
  },
  timerDigitsPaused: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.warning,
    fontVariant: ['tabular-nums'],
    letterSpacing: 1,
  },
  pausedSubtext: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  completedDisplayBox: {
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.successSubtle,
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: radius.md,
    gap: 4,
  },
  completedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  completedLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.success,
    letterSpacing: 0.5,
  },
  completedHoursDigits: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.success,
    fontVariant: ['tabular-nums'],
  },
  completedDetails: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  idleDisplayBox: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    gap: 4,
  },
  idleDigits: {
    fontSize: 38,
    fontWeight: '800',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  idleLabel: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    marginTop: spacing.xs,
  },
  actionBtn: {
    flex: 1,
  },
  setupContainer: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderMuted,
    paddingTop: spacing.sm,
  },
  advancedToggle: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderMuted,
  },
  advancedToggleLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  advancedToggleText: {
    fontSize: typography.sm.fontSize,
    fontWeight: '700',
    color: colors.text,
  },
  advancedChevron: {
    fontSize: 24,
    lineHeight: 24,
    color: colors.textMuted,
  },
  advancedChevronOpen: {
    transform: [{ rotate: '180deg' }],
  },
  advancedContent: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  controlsHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
  },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
    padding: 2,
    gap: 2,
  },
  segmentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: radius.sm - 2,
    gap: 6,
  },
  segmentTabActive: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  segmentText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  segmentTextActive: {
    color: colors.text,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: typography.xs.fontSize,
    fontWeight: '600',
    color: colors.textMuted,
  },
  locationPills: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
    padding: 2,
    gap: 2,
  },
  locationPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.sm - 2,
  },
  locationPillActive: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  locationPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  locationPillTextActive: {
    color: colors.text,
  },
  timerInputs: {
    gap: spacing.sm,
  },
  manualInputs: {
    gap: spacing.sm,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  timeInput: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    fontSize: typography.sm.fontSize,
    color: colors.text,
    width: 130,
    textAlign: 'center',
    fontFamily: 'monospace',
  },
  presetRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    justifyContent: 'flex-end',
  },
  presetChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderMuted,
  },
  presetText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
  },
  fullBtn: {
    width: '100%',
  },
  weeklyProgressContainer: {
    borderTopWidth: 1,
    borderTopColor: colors.borderMuted,
    paddingTop: spacing.sm,
    gap: 6,
  },
  weeklyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  weeklyLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  weeklyValue: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  progressBarTrack: {
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderMuted,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: colors.success,
    borderRadius: 7,
    overflow: 'hidden',
  },
  progressBarCurrentFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: colors.primary,
    borderRadius: 7,
    overflow: 'hidden',
  },
  progressStripe: {
    position: 'absolute',
    top: -8,
    width: 6,
    height: 30,
    backgroundColor: 'rgba(255,255,255,0.24)',
    transform: [{ rotate: '35deg' }],
  },
  progressLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  progressLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  progressLegendDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  weeklyFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  weeklyStatusText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
  },
  viewAnalyticsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  viewAnalyticsText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  loaderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderMuted,
  },
  loaderText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  activeElsewhereBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm + 2,
    borderRadius: radius.md,
    backgroundColor: colors.warningSubtle,
    borderWidth: 1,
    borderColor: colors.warning,
    minHeight: 48,
  },
  activeElsewhereText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  activeElsewhereLinkBtn: {
    paddingVertical: spacing.xs,
    minHeight: 36,
    justifyContent: 'center',
  },
  activeElsewhereLinkText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.warning,
    textDecorationLine: 'underline',
  },
  })
}
