import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { Linking, Platform } from 'react-native'

const DAILY_REMINDER_ID_KEY = 'tracker.notifications.dailyReminderId'
const LONG_SESSION_ID_KEY = 'tracker.notifications.longSessionId'
const LONG_SESSION_META_KEY = 'tracker.notifications.longSessionMeta'
export const WORK_ACTIVE_NOTIFICATION_ID = 'tracker-work-active'
export const WORK_RUNNING_CATEGORY = 'tracker-work-running'
export const WORK_PAUSED_CATEGORY = 'tracker-work-paused'

export type NotificationSound = 'default' | 'silent'

export type NotificationPreferences = {
  workStarted: boolean
  workFinished: boolean
  longSessionReminder: boolean
  longSessionReminderHours: number
  dailyWorkReminder: boolean
  dailyReminderTime: string
  sound: NotificationSound
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  workStarted: true,
  workFinished: true,
  longSessionReminder: true,
  longSessionReminderHours: 10,
  dailyWorkReminder: false,
  dailyReminderTime: '20:30',
  sound: 'default',
}

const preferenceKeys: Record<keyof NotificationPreferences, string> = {
  workStarted: 'tracker.notifications.workStarted',
  workFinished: 'tracker.notifications.workFinished',
  longSessionReminder: 'tracker.notifications.longSessionReminder',
  longSessionReminderHours: 'tracker.notifications.longSessionReminderHours',
  dailyWorkReminder: 'tracker.notifications.dailyWorkReminder',
  dailyReminderTime: 'tracker.notifications.dailyReminderTime',
  sound: 'tracker.notifications.sound',
}

let foregroundSoundEnabled = true

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: foregroundSoundEnabled,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const entries = await Promise.all(
    (Object.keys(preferenceKeys) as (keyof NotificationPreferences)[]).map(async (key) => [
      key,
      await SecureStore.getItemAsync(preferenceKeys[key]),
    ] as const)
  )
  const stored = Object.fromEntries(entries) as Partial<Record<keyof NotificationPreferences, string | null>>
  const time = stored.dailyReminderTime
  const preferences: NotificationPreferences = {
    workStarted: stored.workStarted == null ? DEFAULT_NOTIFICATION_PREFERENCES.workStarted : stored.workStarted === 'true',
    workFinished: stored.workFinished == null ? DEFAULT_NOTIFICATION_PREFERENCES.workFinished : stored.workFinished === 'true',
    longSessionReminder: stored.longSessionReminder == null ? DEFAULT_NOTIFICATION_PREFERENCES.longSessionReminder : stored.longSessionReminder === 'true',
    longSessionReminderHours: stored.longSessionReminderHours && /^\d+$/.test(stored.longSessionReminderHours) && Number(stored.longSessionReminderHours) >= 1 && Number(stored.longSessionReminderHours) <= 24 ? Number(stored.longSessionReminderHours) : DEFAULT_NOTIFICATION_PREFERENCES.longSessionReminderHours,
    dailyWorkReminder: stored.dailyWorkReminder == null ? DEFAULT_NOTIFICATION_PREFERENCES.dailyWorkReminder : stored.dailyWorkReminder === 'true',
    dailyReminderTime: time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : DEFAULT_NOTIFICATION_PREFERENCES.dailyReminderTime,
    sound: stored.sound === 'silent' ? 'silent' : 'default',
  }
  foregroundSoundEnabled = preferences.sound === 'default'
  return preferences
}

export async function saveNotificationPreferences(
  patch: Partial<NotificationPreferences>
): Promise<NotificationPreferences> {
  const current = await getNotificationPreferences()
  const next = { ...current, ...patch }
  foregroundSoundEnabled = next.sound === 'default'
  await Promise.all(
    (Object.keys(patch) as (keyof NotificationPreferences)[]).map((key) =>
      SecureStore.setItemAsync(preferenceKeys[key], String(next[key]))
    )
  )
  if (!next.longSessionReminder) {
    await cancelLongSessionReminder()
  } else if (patch.sound !== undefined || patch.longSessionReminderHours !== undefined) {
    const metadata = await SecureStore.getItemAsync(LONG_SESSION_META_KEY)
    if (metadata) {
      try {
        const active = JSON.parse(metadata) as { startedAt: string; sessionId: string; elapsedSeconds: number }
        await scheduleLongSessionReminder(active.startedAt, active.sessionId, active.elapsedSeconds)
      } catch {
        await cancelLongSessionReminder()
      }
    }
  }
  await scheduleDailyWorkReminder(next.dailyWorkReminder, next.dailyReminderTime)
  return next
}

async function ensurePermission(sound: NotificationSound): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      const channelId = sound === 'silent' ? 'work-session-silent' : 'work-session-default'
      await Notifications.setNotificationChannelAsync(channelId, {
        name: sound === 'silent' ? 'Work session updates (silent)' : 'Work session updates',
        importance: 3,
        vibrationPattern: sound === 'silent' ? [] : [0, 180],
        lightColor: '#E94B9B',
        sound: sound === 'silent' ? null : 'default',
      })
    }
    const current = await Notifications.getPermissionsAsync()
    if (current.granted) return true
    const requested = await Notifications.requestPermissionsAsync()
    return requested.granted
  } catch {
    return false
  }
}

export async function requestNotificationPermission(sound: NotificationSound): Promise<boolean> {
  return ensurePermission(sound)
}

async function send(
  title: string,
  body: string,
  data: Record<string, string>,
  sound: NotificationSound
) {
  try {
    if (!(await ensurePermission(sound))) return false
    foregroundSoundEnabled = sound === 'default'
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: sound === 'default' ? 'default' : false,
        ...(Platform.OS === 'android'
          ? { channelId: sound === 'silent' ? 'work-session-silent' : 'work-session-default' }
          : {}),
      },
      trigger: null,
    })
    return true
  } catch {
    // Notification failures must never turn a successful work action into an app error.
    return false
  }
}

export function formatWorkDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  return hours > 0 ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}m`
}

export async function notifyWorkStarted(input: {
  startedAt: Date
  mode: 'office' | 'wfh'
  completedTodaySeconds: number
}) {
  const preferences = await getNotificationPreferences()
  if (!preferences.workStarted) return
  await send(
    'Work session started',
    `${input.mode === 'office' ? 'Office' : 'WFH'} tracking began at ${input.startedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Already completed today: ${formatWorkDuration(input.completedTodaySeconds)}.`,
    { type: 'work-started' },
    preferences.sound
  )
}

export async function notifyWorkFinished(input: {
  sessionSeconds: number
  completedTodaySeconds: number
}) {
  const preferences = await getNotificationPreferences()
  if (!preferences.workFinished) return
  await send(
    'Work session completed',
    `This session: ${formatWorkDuration(input.sessionSeconds)}. Total completed today: ${formatWorkDuration(input.completedTodaySeconds)}.`,
    { type: 'work-finished' },
    preferences.sound
  )
}

export async function scheduleLongSessionReminder(startedAt: string, sessionId: string, elapsedSeconds = 0) {
  try {
    const preferences = await getNotificationPreferences()
    await cancelLongSessionReminder()
    if (!preferences.longSessionReminder || !(await ensurePermission(preferences.sound))) return
    const elapsedSinceSegmentStart = Math.max(0, (Date.now() - new Date(startedAt).getTime()) / 1000)
    const remainingMs = Math.max(0, preferences.longSessionReminderHours * 60 * 60 * 1000 - (Math.max(0, elapsedSeconds) + elapsedSinceSegmentStart) * 1000)
    if (remainingMs <= 0) return
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Work timer is still running',
        body: 'Your work session has reached ' + preferences.longSessionReminderHours + ' hours. Check Tracker to make sure it is still active.',
        data: { type: 'long-session-reminder', sessionId },
        sound: preferences.sound === 'default' ? 'default' : false,
        ...(Platform.OS === 'android'
          ? { channelId: preferences.sound === 'silent' ? 'work-session-silent' : 'work-session-default' }
          : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(Date.now() + remainingMs),
      },
    })
    await SecureStore.setItemAsync(LONG_SESSION_ID_KEY, id)
    await SecureStore.setItemAsync(LONG_SESSION_META_KEY, JSON.stringify({ startedAt, sessionId, elapsedSeconds }))
  } catch {
    // Reminder scheduling is best-effort and must not block session actions.
  }
}

export async function cancelLongSessionReminder() {
  try {
    const id = await SecureStore.getItemAsync(LONG_SESSION_ID_KEY)
    if (id) await Notifications.cancelScheduledNotificationAsync(id)
    await SecureStore.deleteItemAsync(LONG_SESSION_ID_KEY)
    await SecureStore.deleteItemAsync(LONG_SESSION_META_KEY)
  } catch {
    // Notification cleanup must never block a work-session mutation.
  }
}

export async function scheduleDailyWorkReminder(enabled: boolean, time = '20:30') {
  try {
    const previousId = await SecureStore.getItemAsync(DAILY_REMINDER_ID_KEY)
    if (previousId) await Notifications.cancelScheduledNotificationAsync(previousId)
    await SecureStore.deleteItemAsync(DAILY_REMINDER_ID_KEY)
    if (!enabled) return
    const preferences = await getNotificationPreferences()
    if (!(await ensurePermission(preferences.sound))) return
    const [hour, minute] = time.split(':').map(Number)
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Tracker daily check-in',
        body: "Take a moment to review today's completed work hours.",
        data: { type: 'daily-work-reminder' },
        sound: preferences.sound === 'default' ? 'default' : false,
        ...(Platform.OS === 'android'
          ? { channelId: preferences.sound === 'silent' ? 'work-session-silent' : 'work-session-default' }
          : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute,
      },
    })
    await SecureStore.setItemAsync(DAILY_REMINDER_ID_KEY, id)
  } catch {
    // Settings remain usable if notifications are unavailable.
  }
}

export async function sendTestNotification(): Promise<boolean> {
  const preferences = await getNotificationPreferences()
  return send(
    'Tracker notification test',
    `Your notification sound is set to ${preferences.sound === 'default' ? 'system default' : 'silent'}.`,
    { type: 'notification-test' },
    preferences.sound
  )
}

export async function getNotificationPermissionStatus(): Promise<
  'granted' | 'denied' | 'undetermined'
> {
  try {
    const perms = await Notifications.getPermissionsAsync()
    if (perms.granted) return 'granted'
    if (perms.canAskAgain === false) return 'denied'
    return 'undetermined'
  } catch {
    return 'undetermined'
  }
}

export async function openSystemNotificationSettings(): Promise<void> {
  try {
    await Linking.openSettings()
  } catch {
    // Ignore if platform doesn't support settings deep-link
  }
}

export async function registerWorkNotificationCategories(): Promise<void> {
  try {
    await Promise.all([
      Notifications.setNotificationCategoryAsync(WORK_RUNNING_CATEGORY, [
        { identifier: 'PAUSE', buttonTitle: 'Pause', options: { opensAppToForeground: false } },
        { identifier: 'FINISH', buttonTitle: 'Finish', options: { opensAppToForeground: false } },
      ]),
      Notifications.setNotificationCategoryAsync(WORK_PAUSED_CATEGORY, [
        { identifier: 'RESUME', buttonTitle: 'Resume', options: { opensAppToForeground: false } },
        { identifier: 'FINISH', buttonTitle: 'Finish', options: { opensAppToForeground: false } },
      ]),
    ])
  } catch {
    // Non-fatal in unsupported environments
  }
}

/**
 * Maintain a single persistent notification for the active/paused work session
 * using a stable identifier so Android updates it in-place without spam.
 */
export async function syncActiveWorkNotification(input: {
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'IDLE'
  mode?: 'office' | 'wfh'
  startedAt?: string | null
  elapsedSeconds?: number
}): Promise<void> {
  try {
    if (input.status !== 'ACTIVE' && input.status !== 'PAUSED') {
      await clearActiveWorkNotification()
      return
    }
    const preferences = await getNotificationPreferences()
    if (!(await ensurePermission(preferences.sound))) return
    await registerWorkNotificationCategories()

    const isRunning = input.status === 'ACTIVE'
    const modeLabel = input.mode === 'wfh' ? 'WFH' : 'Office'
    const startLabel = input.startedAt
      ? new Date(input.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : ''
    const elapsedText = formatWorkDuration(input.elapsedSeconds ?? 0)

    await Notifications.scheduleNotificationAsync({
      identifier: WORK_ACTIVE_NOTIFICATION_ID,
      content: {
        title: isRunning ? 'Work session running' : 'Work session paused',
        body: isRunning
          ? `${modeLabel}${startLabel ? ` · Started at ${startLabel}` : ''} · ${elapsedText}`
          : `${modeLabel} paused · ${elapsedText} elapsed`,
        sticky: isRunning,
        autoDismiss: !isRunning,
        categoryIdentifier: isRunning ? WORK_RUNNING_CATEGORY : WORK_PAUSED_CATEGORY,
        data: { type: 'work-ongoing', status: input.status },
        sound: false,
        ...(Platform.OS === 'android'
          ? { channelId: 'work-session-silent' }
          : {}),
      },
      trigger: null,
    })
  } catch {
    // Notification sync failures must never affect work session integrity
  }
}

export async function clearActiveWorkNotification(): Promise<void> {
  try {
    await Notifications.dismissNotificationAsync(WORK_ACTIVE_NOTIFICATION_ID).catch(() => {})
    await Notifications.cancelScheduledNotificationAsync(WORK_ACTIVE_NOTIFICATION_ID).catch(() => {})
  } catch {
    // Best-effort cleanup
  }
}

let inFlightNotificationActionKey: string | null = null
let lastNotificationActionAt = 0

/**
 * Idempotent guard for notification action button taps so double taps or stale
 * notifications cannot trigger duplicate transitions.
 */
export async function dispatchIdempotentNotificationAction(
  actionId: string,
  handler: (action: 'PAUSE' | 'RESUME' | 'FINISH') => Promise<void>
): Promise<boolean> {
  const normalized = actionId.trim().toUpperCase()
  if (normalized !== 'PAUSE' && normalized !== 'RESUME' && normalized !== 'FINISH') {
    return false
  }
  const now = Date.now()
  if (inFlightNotificationActionKey === normalized || now - lastNotificationActionAt < 800) {
    return false
  }
  inFlightNotificationActionKey = normalized
  lastNotificationActionAt = now
  try {
    await handler(normalized)
    return true
  } finally {
    inFlightNotificationActionKey = null
  }
}
