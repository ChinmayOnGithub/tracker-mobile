import type { SQLiteDatabase } from 'expo-sqlite'
import { trackerApi } from '@/api/client'
import type { WidgetWorkData } from '@/domain/widget'
import { appEvents, type AppEventType } from '@/utils/events'
import {
  TemplateRepository,
  LogRepository,
  CalendarRepository,
} from '@/db/repository'
import { WidgetService } from './WidgetService'
import { todayYmd } from '@/utils/date'

export class WidgetCoordinator {
  private static instance: WidgetCoordinator | null = null
  private unsubs: (() => void)[] = []
  private debounceTimer: ReturnType<typeof setTimeout> | null = null
  private readonly DEBOUNCE_MS = 300

  private constructor(private readonly db: SQLiteDatabase) {}

  static init(db: SQLiteDatabase): WidgetCoordinator {
    if (this.instance) {
      this.instance.destroy()
    }
    this.instance = new WidgetCoordinator(db)
    this.instance.subscribeToEvents()
    // Perform initial snapshot sync in background
    void this.instance.triggerUpdate()
    return this.instance
  }

  static getInstance(): WidgetCoordinator | null {
    return this.instance
  }

  private subscribeToEvents(): void {
    const events: AppEventType[] = [
      'tasks:changed',
      'activities:changed',
      'calendar:changed',
      'work_session:changed',
      'sync:completed',
      'date:changed',
    ]

    for (const evt of events) {
      const unsub = appEvents.subscribe(evt, () => {
        this.scheduleUpdate()
      })
      this.unsubs.push(unsub)
    }
  }

  private scheduleUpdate(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
    }
    this.debounceTimer = setTimeout(() => {
      void this.triggerUpdate()
    }, this.DEBOUNCE_MS)
  }

  async triggerUpdate(): Promise<void> {
    try {
      const dateStr = todayYmd()
      const templateRepo = new TemplateRepository(this.db)
      const logRepo = new LogRepository(this.db)
      const calendarRepo = new CalendarRepository(this.db)

      const [templates, logs, calendarEvents, workSummary] = await Promise.all([
        templateRepo.getActiveTemplates(),
        logRepo.getByDate(dateStr),
        calendarRepo.getByDate(dateStr),
        trackerApi.getWorkSession(dateStr, undefined, undefined, true).catch(() => null),
      ])

      let workSession: WidgetWorkData | null = null
      if (workSummary) {
        const dateSessions =
          workSummary.sessionsForDate ?? (workSummary.sessionForDate ? [workSummary.sessionForDate] : [])
        // The widget must reflect a running session even when it belongs
        // to another date; the server allows only one open session globally.
        const primary =
          workSummary.activeSession ||
          dateSessions.find((s) => s.status === 'ACTIVE') ||
          dateSessions.find((s) => s.status === 'PAUSED') ||
          dateSessions[dateSessions.length - 1] ||
          null
        const totalDaySec = dateSessions.reduce(
          (sum, s) =>
            sum +
            (typeof s.elapsedSeconds === 'number'
              ? s.elapsedSeconds
              : s.durationSeconds && s.durationSeconds > 0
                ? s.durationSeconds
                : (s.durationMinutes || 0) * 60),
          0
        )
        const primaryElapsed =
          primary?.elapsedSeconds ??
          (primary?.durationSeconds && primary.durationSeconds > 0
            ? primary.durationSeconds
            : (primary?.durationMinutes || 0) * 60)

        workSession = {
          sessionId: primary?.id ?? null,
          sessionVersion: primary?.version ?? null,
          isActive: primary?.status === 'ACTIVE',
          status: primary?.status ?? 'IDLE',
          mode: primary?.mode ?? null,
          elapsedSeconds: primaryElapsed,
          dailyTotalHours: parseFloat((totalDaySec / 3600).toFixed(2)),
          weeklyOfficeHours: workSummary.weeklyOfficeHours ?? 0,
          weeklyTotalHours: workSummary.weeklyTotalHours ?? 0,
          weeklyGoal: workSummary.weeklyGoal ?? 40,
          activityName: 'Work Tracker',
        }
      } else {
        const current = await WidgetService.getSnapshot()
        workSession = current.work ?? null
      }

      await WidgetService.refreshAll({
        templates,
        logs,
        calendarEvents,
        workSession,
        dateStr,
      })
    } catch (err) {
      // Must never crash host app if widget update fails
      console.warn('[WidgetCoordinator] Background widget snapshot update failed:', err)
    }
  }

  destroy(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    this.unsubs.forEach((unsub) => unsub())
    this.unsubs = []
    if (WidgetCoordinator.instance === this) {
      WidgetCoordinator.instance = null
    }
  }
}
