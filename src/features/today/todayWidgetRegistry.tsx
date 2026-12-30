import type { ReactNode } from 'react'

import { DailyCodingCard } from './DailyCodingCard'
import { JournalWidgetCard } from './JournalWidgetCard'
import { LeaveWidgetCard } from './LeaveWidgetCard'
import { WeightWidgetCard } from './WeightWidgetCard'
import { WorkSessionCard } from './WorkSessionCard'
import type { TodayDashboardWidgetSettings } from './todayDashboardConfig'

export type TodayWidgetId =
  | 'work-session'
  | 'leave'
  | 'journal'
  | 'daily-coding'
  | 'weight'

export interface TodayWidgetContext {
  date: string
  onChanged: () => void
  onSelectDate?: (date: string) => void
  widgetSettings?: TodayDashboardWidgetSettings
}

export interface TodayWidgetDefinition {
  id: TodayWidgetId
  title: string
  render: (context: TodayWidgetContext) => ReactNode
}

/**
 * Single registry for in-app Today widgets.
 *
 * Keep domain logic inside each widget. This registry owns ordering and
 * composition only, so adding/reordering widgets does not grow TodayScreen.
 */
export const TODAY_WIDGETS: readonly TodayWidgetDefinition[] = [
  {
    id: 'work-session',
    title: 'Work session',
    render: ({ date, onSelectDate, widgetSettings }) => (
      <WorkSessionCard
        date={date}
        onSelectDate={onSelectDate}
        defaultMode={widgetSettings?.workSession.defaultMode ?? 'office'}
      />
    ),
  },
  {
    id: 'leave',
    title: 'Leave',
    render: ({ date, onChanged }) => (
      <LeaveWidgetCard selectedDate={date} onLeaveChanged={onChanged} />
    ),
  },
  {
    id: 'journal',
    title: 'Journal',
    render: ({ date, widgetSettings }) => (
      <JournalWidgetCard
        date={date}
        showMoodBadge={widgetSettings?.journal.showMoodBadge ?? true}
        showPreview={widgetSettings?.journal.showPreview ?? true}
      />
    ),
  },
  {
    id: 'daily-coding',
    title: 'Daily coding',
    render: ({ date, widgetSettings }) => (
      <DailyCodingCard
        date={date}
        platform={widgetSettings?.dailyCoding.platform ?? 'leetcode'}
      />
    ),
  },
  {
    id: 'weight',
    title: 'Weight',
    render: ({ date, widgetSettings }) => (
      <WeightWidgetCard
        date={date}
        showTrendBadge={widgetSettings?.weight.showTrendBadge ?? true}
        defaultHistoryExpanded={widgetSettings?.weight.defaultHistoryExpanded ?? false}
      />
    ),
  },
]
