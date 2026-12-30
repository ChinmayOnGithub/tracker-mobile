import { describe, expect, it, mock } from 'bun:test'

mock.module('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}))

const {
  DEFAULT_TODAY_DASHBOARD_CONFIG,
  moveDashboardWidget,
  normalizeTodayDashboardConfig,
  toggleDashboardWidgetVisibility,
} = await import('@/features/today/todayDashboardConfig')

describe('Today Dashboard Customization Config', () => {
  it('reorders widgets cleanly and ignores out-of-bounds moves', () => {
    const movedUp = moveDashboardWidget(DEFAULT_TODAY_DASHBOARD_CONFIG.order, 'work-session', 'up')
    expect(movedUp.indexOf('work-session')).toBe(1)

    const clampTop = moveDashboardWidget(DEFAULT_TODAY_DASHBOARD_CONFIG.order, 'tasks', 'up')
    expect(clampTop).toEqual(DEFAULT_TODAY_DASHBOARD_CONFIG.order)
  })

  it('toggles visibility cleanly for hiding and restoring widgets', () => {
    const hiddenOnce = toggleDashboardWidgetVisibility([], 'daily-coding')
    expect(hiddenOnce).toEqual(['daily-coding'])

    const restored = toggleDashboardWidgetVisibility(hiddenOnce, 'daily-coding')
    expect(restored).toEqual([])
  })

  it('normalizes partial or stale saved configs without dropping new widgets', () => {
    const normalized = normalizeTodayDashboardConfig({
      order: ['weight', 'tasks'],
      hidden: ['daily-coding'],
      widgetSettings: {
        tasks: { startCollapsed: true, showProgressBar: false },
        workSession: { defaultMode: 'wfh' },
        journal: { showMoodBadge: false, showPreview: true },
        dailyCoding: { platform: 'gfg' },
        weight: { showTrendBadge: true, defaultHistoryExpanded: true },
      },
    })

    expect(normalized.order[0]).toBe('weight')
    expect(normalized.order[1]).toBe('tasks')
    expect(normalized.order.length).toBe(DEFAULT_TODAY_DASHBOARD_CONFIG.order.length)
    expect(normalized.hidden).toEqual(['daily-coding'])
    expect(normalized.widgetSettings.dailyCoding.platform).toBe('gfg')
    expect(normalized.widgetSettings.workSession.defaultMode).toBe('wfh')
    expect(normalized.widgetSettings.tasks.startCollapsed).toBe(true)
  })
})
