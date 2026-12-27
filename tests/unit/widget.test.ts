import { describe, it, expect, mock } from 'bun:test'

mock.module('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: { TrackerWidgetModule: null },
  useColorScheme: () => 'dark',
  StyleSheet: { create: (s: unknown) => s },
}))

const { sanitizeWidgetSnapshot, createEmptyWidgetSnapshot, createWidgetDeepLink } = await import('@/domain/widget')

describe('Android Work & Today Widget Domain', () => {
  it('sanitizes and preserves rich work tracker widget fields', () => {
    const empty = createEmptyWidgetSnapshot('2026-12-04', 'Asia/Kolkata')
    const sanitized = sanitizeWidgetSnapshot({
      ...empty,
      work: {
        isActive: true,
        sessionId: 'session-123',
        sessionVersion: 7,
        status: 'ACTIVE',
        mode: 'office',
        elapsedSeconds: 3725,
        dailyTotalHours: 4.5,
        weeklyOfficeHours: 18.25,
        weeklyTotalHours: 22.5,
        weeklyGoal: 27,
        activityName: 'Work Tracker',
      },
    })

    expect(sanitized.work?.isActive).toBe(true)
    expect(sanitized.work?.sessionId).toBe('session-123')
    expect(sanitized.work?.sessionVersion).toBe(7)
    expect(sanitized.work?.status).toBe('ACTIVE')
    expect(sanitized.work?.mode).toBe('office')
    expect(sanitized.work?.elapsedSeconds).toBe(3725)
    expect(sanitized.work?.dailyTotalHours).toBe(4.5)
    expect(sanitized.work?.weeklyOfficeHours).toBe(18.25)
    expect(sanitized.work?.weeklyTotalHours).toBe(22.5)
    expect(sanitized.work?.weeklyGoal).toBe(27)
  })

  it('builds snapshot with full work tracker state via WidgetService', async () => {
    const { WidgetService } = await import('@/services/widget/WidgetService')
    const snapshot = WidgetService.buildSnapshot({
      templates: [],
      logs: [],
      dateStr: '2026-12-04',
      timezone: 'Asia/Kolkata',
      workSession: {
        isActive: false,
        status: 'PAUSED',
        mode: 'wfh',
        elapsedSeconds: 5400,
        dailyTotalHours: 1.5,
        weeklyOfficeHours: 12,
        weeklyTotalHours: 13.5,
        weeklyGoal: 40,
        activityName: 'Work Tracker',
      },
    })

    expect(snapshot.work?.status).toBe('PAUSED')
    expect(snapshot.work?.mode).toBe('wfh')
    expect(snapshot.work?.elapsedSeconds).toBe(5400)
    expect(snapshot.work?.weeklyGoal).toBe(40)
  })

  it('builds canonical deep links including tracker:///work for the Work widget', () => {
    expect(createWidgetDeepLink('today')).toBe('tracker:///')
    expect(createWidgetDeepLink('work')).toBe('tracker:///work')
  })
})
