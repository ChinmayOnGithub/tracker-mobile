export const RECURRENCE_TYPES = [
  'daily',
  'weekly',
  'monthly',
  'yearly',
  'custom',
  'milestone',
  'one_time',
] as const

export type RecurrenceType = (typeof RECURRENCE_TYPES)[number]

export const ACTIVITY_TYPES = [
  'PERSONAL',
  'WORKOUT',
  'MEETING',
  'BILL',
  'MEDICINE',
  'LEAVE',
  'JOURNAL',
  'LEARNING',
  'REMINDER',
  'TASK',
  'CUSTOM',
] as const

export type ActivityType = (typeof ACTIVITY_TYPES)[number]

export const PRIORITIES = ['LOW', 'MEDIUM', 'NORMAL', 'HIGH', 'CRITICAL'] as const
export type Priority = (typeof PRIORITIES)[number]

export type ActivityStatus = 'cleared' | 'done' | 'canceled' | 'postponed'

/**
 * Deterministic Activity Status Cycling Machine
 *
 * Daily activities:
 *   cleared -> done -> canceled -> cleared (Postpone is skipped)
 *
 * Non-daily activities:
 *   cleared -> done -> canceled -> postponed -> cleared
 */
export function getNextActivityStatus(
  currentStatus: ActivityStatus | string,
  recurrenceType: string
): ActivityStatus {
  const normalized = (currentStatus || 'cleared').toLowerCase() as ActivityStatus
  const isDaily = recurrenceType.toLowerCase() === 'daily'

  if (isDaily) {
    switch (normalized) {
      case 'cleared':
        return 'done'
      case 'done':
        return 'canceled'
      case 'canceled':
      case 'postponed':
      default:
        return 'cleared'
    }
  }

  // Non-daily
  switch (normalized) {
    case 'cleared':
      return 'done'
    case 'done':
      return 'canceled'
    case 'canceled':
      return 'postponed'
    case 'postponed':
    default:
      return 'cleared'
  }
}

export interface ActivityTemplateShape {
  id?: string
  type?: string | null
  category?: string | null
  recurrenceType?: string | null
  metadata?: string | Record<string, unknown> | null
}

/**
 * Hard invariant: recurring ActivityTemplates produce tasks on Today,
 * NEVER the reverse. Any ad-hoc quick task (`type === 'TASK'`,
 * `recurrenceType === 'one_time'`, quick/temporary metadata, or temp ID)
 * is strictly excluded from Activities lists and Activity pickers.
 */
export function isAdhocTask(template: ActivityTemplateShape): boolean {
  const rawType = (template.type || '').toUpperCase()
  const rawRecurrence = (template.recurrenceType || '').toLowerCase()

  if (rawType === 'TASK' || rawRecurrence === 'one_time') {
    return true
  }

  let meta: Record<string, unknown> | null = null
  if (typeof template.metadata === 'string') {
    try {
      const parsed: unknown = JSON.parse(template.metadata)
      if (parsed && typeof parsed === 'object') {
        meta = parsed as Record<string, unknown>
      }
    } catch {
      meta = null
    }
  } else if (template.metadata && typeof template.metadata === 'object') {
    meta = template.metadata
  }

  if (meta?.isQuickTask === true || meta?.temporary === true) {
    return true
  }

  if (template.id && template.id.startsWith('temp-template-')) {
    return true
  }

  return false
}

export function filterPersistentActivities<T extends ActivityTemplateShape>(templates: readonly T[]): T[] {
  return templates.filter((t) => !isAdhocTask(t))
}