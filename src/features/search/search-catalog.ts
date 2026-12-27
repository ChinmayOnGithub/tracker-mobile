import type { SearchResult } from '@/db/repository'

export type UnifiedSearchResult = Omit<SearchResult, 'entityType'> & {
  entityType: SearchResult['entityType'] | 'module' | 'setting'
}

export interface StaticSearchEntry {
  id: string
  entityType: 'module' | 'setting'
  title: string
  body: string
  route: string
  keywords: string[]
}

export const STATIC_SEARCH_CATALOG: StaticSearchEntry[] = [
  {
    id: 'mod:today',
    entityType: 'module',
    title: 'Today Dashboard',
    body: 'Daily tasks, habits, work timer, and quick log',
    route: '/(app)/(tabs)',
    keywords: ['today', 'home', 'dashboard', 'tasks', 'habits', 'checklist', 'daily'],
  },
  {
    id: 'mod:calendar',
    entityType: 'module',
    title: 'Calendar',
    body: 'Month, week, and day schedule with work hours',
    route: '/(app)/(tabs)/calendar',
    keywords: ['calendar', 'month', 'week', 'day', 'schedule', 'events', 'google calendar'],
  },
  {
    id: 'mod:work',
    entityType: 'module',
    title: 'Work Tracker',
    body: 'Live timer, manual hours, office vs WFH, weekly goal',
    route: '/(app)/(tabs)/work',
    keywords: ['work', 'timer', 'hours', 'office', 'wfh', 'analytics', 'session', 'weekly goal'],
  },
  {
    id: 'mod:notes',
    entityType: 'module',
    title: 'Notes',
    body: 'Quick notes and daily scratchpad',
    route: '/(app)/(tabs)/notes',
    keywords: ['notes', 'note', 'memo', 'scratchpad', 'write'],
  },
  {
    id: 'mod:activities',
    entityType: 'module',
    title: 'Activities & Habits',
    body: 'Templates, heatmaps, history reports, archive & restore',
    route: '/(app)/activities',
    keywords: ['activities', 'habits', 'templates', 'heatmap', 'archive', 'report', 'fuel', 'workout'],
  },
  {
    id: 'mod:journal',
    entityType: 'module',
    title: 'Journal & Diary',
    body: 'Daily reflections, mood, gratitude, and tomorrow plan',
    route: '/(app)/journal',
    keywords: ['journal', 'diary', 'mood', 'gratitude', 'reflection', 'lessons'],
  },
  {
    id: 'mod:weight',
    entityType: 'module',
    title: 'Weight Tracker',
    body: 'Body weight log, trends, and history',
    route: '/(app)/weight',
    keywords: ['weight', 'kg', 'lb', 'bmi', 'fitness', 'body'],
  },
  {
    id: 'mod:vault',
    entityType: 'module',
    title: 'Secure Vault (Safe)',
    body: 'Encrypted files, bank accounts, and quick info',
    route: '/(app)/vault',
    keywords: ['vault', 'safe', 'secure', 'bank', 'encrypted', 'files', 'documents', 'password'],
  },
  {
    id: 'mod:billing',
    entityType: 'module',
    title: 'Subscription & Billing',
    body: 'Active plan, Razorpay contract details, and payment history',
    route: '/(app)/billing',
    keywords: ['billing', 'subscription', 'pro', 'plan', 'razorpay', 'payment', 'invoice'],
  },
  {
    id: 'mod:bin',
    entityType: 'module',
    title: 'Recycle Bin',
    body: 'Restore or permanently delete soft-deleted items',
    route: '/(app)/bin',
    keywords: ['bin', 'trash', 'recycle', 'deleted', 'restore', 'recover'],
  },
  {
    id: 'mod:settings',
    entityType: 'module',
    title: 'Settings',
    body: 'Appearance, work hours, calendar, leave, notifications, sync',
    route: '/(app)/(tabs)/settings',
    keywords: ['settings', 'preferences', 'config', 'account', 'profile'],
  },
  {
    id: 'set:appearance',
    entityType: 'setting',
    title: 'Appearance & Theme',
    body: 'Dark/light mode, accent color, font size, rounded corners, animations',
    route: '/(app)/(tabs)/settings',
    keywords: ['theme', 'dark', 'light', 'system', 'accent', 'color', 'font', 'rounded', 'animations'],
  },
  {
    id: 'set:work_hours',
    entityType: 'setting',
    title: 'Work Hours & Weekly Goal',
    body: 'Weekly target hours, start of week, working hours',
    route: '/(app)/(tabs)/settings',
    keywords: ['weekly goal', 'start of week', 'monday', 'sunday', 'working hours', 'work settings'],
  },
  {
    id: 'set:leave',
    entityType: 'setting',
    title: 'Leave & Time Off',
    body: 'View leave balances and submit leave requests',
    route: '/(app)/(tabs)/settings',
    keywords: ['leave', 'vacation', 'pto', 'holiday', 'time off', 'sick'],
  },
  {
    id: 'set:sync',
    entityType: 'setting',
    title: 'Offline Sync & Google Calendar',
    body: 'Drain outbox queue, sync Google Calendar, reset cache',
    route: '/(app)/(tabs)/settings',
    keywords: ['sync', 'offline', 'outbox', 'google calendar', 'cache', 'storage'],
  },
]

export function searchStaticCatalog(query: string): UnifiedSearchResult[] {
  const q = query.trim().toLowerCase()
  if (!q) return []

  return STATIC_SEARCH_CATALOG.filter((entry) => {
    if (entry.title.toLowerCase().includes(q)) return true
    if (entry.body.toLowerCase().includes(q)) return true
    return entry.keywords.some((kw) => kw.includes(q))
  }).map((entry) => ({
    entityType: entry.entityType,
    entityId: entry.route,
    title: entry.title,
    body: entry.body,
    updatedAt: '',
    rank: 0,
  }))
}
