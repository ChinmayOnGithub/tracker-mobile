import type { Href } from 'expo-router'
import type { TrackerIconName } from '@/components/TrackerIcon'

export const TAB_CONTENT_HEIGHT = 66
export const TAB_TOP_PADDING = 8
export const TAB_BOTTOM_BREATHING_ROOM = 4
export const TAB_ICON_SIZE = 24

export interface TabBarLayoutMetrics {
  height: number
  paddingTop: number
  paddingBottom: number
}

/**
 * Computes Android/iOS bottom tab bar geometry anchored dynamically to the
 * OS window bottom inset (gesture handle or 3-button navigation bar).
 */
export function computeTabBarLayout(bottomInset: number): TabBarLayoutMetrics {
  const safeBottom = Math.max(0, Number.isFinite(bottomInset) ? bottomInset : 0)
  return {
    height: TAB_CONTENT_HEIGHT + safeBottom,
    paddingTop: TAB_TOP_PADDING,
    paddingBottom: safeBottom + TAB_BOTTOM_BREATHING_ROOM,
  }
}

export interface PrimaryTabConfig {
  key: 'index' | 'calendar' | 'work' | 'search' | 'notes' | 'more' | 'settings'
  label: string
  icon: TrackerIconName
  kind: 'route' | 'search' | 'more'
}

export const PRIMARY_TABS: readonly PrimaryTabConfig[] = [
  { key: 'index', label: 'Today', icon: 'home', kind: 'route' },
  { key: 'calendar', label: 'Calendar', icon: 'calendar', kind: 'route' },
  { key: 'work', label: 'Work', icon: 'clock', kind: 'route' },
  { key: 'search', label: 'Search', icon: 'search', kind: 'search' },
  { key: 'notes', label: 'Notes', icon: 'notes', kind: 'route' },
  { key: 'more', label: 'More', icon: 'menu', kind: 'more' },
  { key: 'settings', label: 'Settings', icon: 'settings', kind: 'route' },
]

export const HIDDEN_TAB_ROUTES = new Set<string>(['activities', 'journal'])

export interface MoreModuleItem {
  id: string
  label: string
  description: string
  icon: TrackerIconName
  implemented: boolean
  route?: Href
  activeSegment?: string
}

export const MORE_MODULES: readonly MoreModuleItem[] = [
  {
    id: 'activities',
    label: 'Activities',
    description: 'Habits & schedules',
    icon: 'task',
    implemented: true,
    route: '/(app)/(tabs)/activities',
    activeSegment: 'activities',
  },
  {
    id: 'journal',
    label: 'Journal',
    description: 'Daily reflections',
    icon: 'journal',
    implemented: true,
    route: '/(app)/(tabs)/journal',
    activeSegment: 'journal',
  },
  {
    id: 'vault',
    label: 'Secure Vault',
    description: 'Encrypted secrets',
    icon: 'vault',
    implemented: true,
    route: '/(app)/vault',
    activeSegment: 'vault',
  },
  {
    id: 'bin',
    label: 'Recycle Bin',
    description: 'Restore deleted items',
    icon: 'trash',
    implemented: true,
    route: '/(app)/bin',
    activeSegment: 'bin',
  },
  {
    id: 'billing',
    label: 'Subscription',
    description: 'Plans & entitlements',
    icon: 'crown',
    implemented: true,
    route: '/(app)/billing',
    activeSegment: 'billing',
  },
  {
    id: 'links',
    label: 'Link Library',
    description: 'Saved bookmarks',
    icon: 'link',
    implemented: false,
  },
  {
    id: 'weight',
    label: 'Weight',
    description: 'Bodyweight trends',
    icon: 'weight',
    implemented: false,
  },
  {
    id: 'leave',
    label: 'Time Off',
    description: 'Leave & allowances',
    icon: 'calendar-x',
    implemented: false,
  },
]
