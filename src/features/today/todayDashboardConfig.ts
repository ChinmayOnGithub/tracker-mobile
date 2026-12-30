import * as SecureStore from 'expo-secure-store'

export type TodayDashboardItemId =
  | 'tasks'
  | 'calendar-events'
  | 'work-session'
  | 'leave'
  | 'journal'
  | 'daily-coding'
  | 'weight'

export interface TodayDashboardWidgetSettings {
  tasks: {
    startCollapsed: boolean
    showProgressBar: boolean
  }
  workSession: {
    defaultMode: 'office' | 'wfh'
  }
  journal: {
    showMoodBadge: boolean
    showPreview: boolean
  }
  dailyCoding: {
    platform: 'leetcode' | 'gfg'
  }
  weight: {
    showTrendBadge: boolean
    defaultHistoryExpanded: boolean
  }
}

export interface TodayDashboardConfig {
  order: TodayDashboardItemId[]
  hidden: TodayDashboardItemId[]
  widgetSettings: TodayDashboardWidgetSettings
}

const DASHBOARD_CONFIG_KEY = 'tracker.today.dashboardConfig.v1'

export const TODAY_DASHBOARD_META: Record<
  TodayDashboardItemId,
  { title: string; description: string }
> = {
  tasks: {
    title: "Today's Tasks",
    description: 'Scheduled habits, quick tasks, and daily completion bar',
  },
  'calendar-events': {
    title: 'Calendar Events',
    description: "Today's meetings and synced calendar schedule",
  },
  'work-session': {
    title: 'Work Hours',
    description: 'Live timer, manual log, and weekly office goal bar',
  },
  leave: {
    title: 'Time Off & Leave',
    description: 'Leave allowances, active status, and quick requests',
  },
  journal: {
    title: 'Daily Reflection',
    description: 'Mood status and quick journal note preview',
  },
  'daily-coding': {
    title: 'Daily Coding Challenge',
    description: 'Problem of the Day shortcut for LeetCode or GFG',
  },
  weight: {
    title: 'Weight Tracker',
    description: 'Current weight, 7-day trend, and recent entries',
  },
}

export const DEFAULT_TODAY_DASHBOARD_CONFIG: TodayDashboardConfig = {
  order: [
    'tasks',
    'calendar-events',
    'work-session',
    'leave',
    'journal',
    'daily-coding',
    'weight',
  ],
  hidden: [],
  widgetSettings: {
    tasks: {
      startCollapsed: false,
      showProgressBar: true,
    },
    workSession: {
      defaultMode: 'office',
    },
    journal: {
      showMoodBadge: true,
      showPreview: true,
    },
    dailyCoding: {
      platform: 'leetcode',
    },
    weight: {
      showTrendBadge: true,
      defaultHistoryExpanded: false,
    },
  },
}

const VALID_IDS = new Set<TodayDashboardItemId>(DEFAULT_TODAY_DASHBOARD_CONFIG.order)

export function normalizeTodayDashboardConfig(
  raw: Partial<TodayDashboardConfig> | null | undefined
): TodayDashboardConfig {
  const rawOrder = Array.isArray(raw?.order) ? raw.order : []
  const seen = new Set<TodayDashboardItemId>()
  const order: TodayDashboardItemId[] = []

  for (const id of rawOrder) {
    if (VALID_IDS.has(id) && !seen.has(id)) {
      seen.add(id)
      order.push(id)
    }
  }
  for (const id of DEFAULT_TODAY_DASHBOARD_CONFIG.order) {
    if (!seen.has(id)) {
      seen.add(id)
      order.push(id)
    }
  }

  const rawHidden = Array.isArray(raw?.hidden) ? raw.hidden : []
  const hidden = rawHidden.filter((id, idx) => VALID_IDS.has(id) && rawHidden.indexOf(id) === idx)

  return {
    order,
    hidden,
    widgetSettings: {
      tasks: {
        startCollapsed:
          raw?.widgetSettings?.tasks?.startCollapsed ??
          DEFAULT_TODAY_DASHBOARD_CONFIG.widgetSettings.tasks.startCollapsed,
        showProgressBar:
          raw?.widgetSettings?.tasks?.showProgressBar ??
          DEFAULT_TODAY_DASHBOARD_CONFIG.widgetSettings.tasks.showProgressBar,
      },
      workSession: {
        defaultMode:
          raw?.widgetSettings?.workSession?.defaultMode === 'wfh' ? 'wfh' : 'office',
      },
      journal: {
        showMoodBadge:
          raw?.widgetSettings?.journal?.showMoodBadge ??
          DEFAULT_TODAY_DASHBOARD_CONFIG.widgetSettings.journal.showMoodBadge,
        showPreview:
          raw?.widgetSettings?.journal?.showPreview ??
          DEFAULT_TODAY_DASHBOARD_CONFIG.widgetSettings.journal.showPreview,
      },
      dailyCoding: {
        platform:
          raw?.widgetSettings?.dailyCoding?.platform === 'gfg' ? 'gfg' : 'leetcode',
      },
      weight: {
        showTrendBadge:
          raw?.widgetSettings?.weight?.showTrendBadge ??
          DEFAULT_TODAY_DASHBOARD_CONFIG.widgetSettings.weight.showTrendBadge,
        defaultHistoryExpanded:
          raw?.widgetSettings?.weight?.defaultHistoryExpanded ??
          DEFAULT_TODAY_DASHBOARD_CONFIG.widgetSettings.weight.defaultHistoryExpanded,
      },
    },
  }
}

export function moveDashboardWidget(
  order: readonly TodayDashboardItemId[],
  id: TodayDashboardItemId,
  direction: 'up' | 'down'
): TodayDashboardItemId[] {
  const index = order.indexOf(id)
  if (index < 0) return [...order]
  const targetIndex = direction === 'up' ? index - 1 : index + 1
  if (targetIndex < 0 || targetIndex >= order.length) return [...order]
  const next = [...order]
  const [item] = next.splice(index, 1)
  next.splice(targetIndex, 0, item)
  return next
}

export function toggleDashboardWidgetVisibility(
  hidden: readonly TodayDashboardItemId[],
  id: TodayDashboardItemId
): TodayDashboardItemId[] {
  return hidden.includes(id)
    ? hidden.filter((entry) => entry !== id)
    : [...hidden, id]
}

export async function loadTodayDashboardConfig(): Promise<TodayDashboardConfig> {
  try {
    const raw = await SecureStore.getItemAsync(DASHBOARD_CONFIG_KEY)
    if (!raw) return DEFAULT_TODAY_DASHBOARD_CONFIG
    return normalizeTodayDashboardConfig(JSON.parse(raw) as Partial<TodayDashboardConfig>)
  } catch {
    return DEFAULT_TODAY_DASHBOARD_CONFIG
  }
}

export async function saveTodayDashboardConfig(
  config: TodayDashboardConfig
): Promise<void> {
  try {
    await SecureStore.setItemAsync(DASHBOARD_CONFIG_KEY, JSON.stringify(config))
  } catch {
    // Non-native fallback skips SecureStore persistence
  }
}
