import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

const CHANNEL_ID = 'work-session'
const DAILY_REMINDER_ID_KEY = 'tracker.notifications.dailyReminderId'
const LONG_SESSION_ID_KEY = 'tracker.notifications.longSessionId'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

let permissionRequest: Promise<boolean> | null = null

async function ensurePermission(): Promise<boolean> {
  if (permissionRequest) return permissionRequest
  permissionRequest = (async () => {
    try {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
          name: 'Work session updates',
          importance: Notifications.AndroidImportance.DEFAULT,
          vibrationPattern: [0, 180],
          lightColor: '#E94B9B',
        })
      }
      const current = await Notifications.getPermissionsAsync()
      if (current.granted || current.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) {
        return true
      }
      const requested = await Notifications.requestPermissionsAsync()
      return requested.granted || requested.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    } catch {
      return false
    } finally {
      permissionRequest = null
    }
  })()
  return permissionRequest
}

async function send(title: string, body: string, data?: Record<string, string>) {
  try {
    if (!(await ensurePermission())) return
    await Notifications.scheduleNotificationAsync({
      content: {
      title,
      body,
      data,
      sound: false,
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
      trigger: null,
    })
  } catch {
    // A notification failure must never turn a successful work action into an app error.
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
  await send(
    'Work session started',
    `${input.mode === 'office' ? 'Office' : 'WFH'} tracking began at ${input.startedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Already completed today: ${formatWorkDuration(input.completedTodaySeconds)}.`,
    { type: 'work-started' }
  )
}

export async function notifyWorkFinished(input: {
  sessionSeconds: number
  completedTodaySeconds: number
}) {
  await send(
    'Work session completed',
    `This session: ${formatWorkDuration(input.sessionSeconds)}. Total completed today: ${formatWorkDuration(input.completedTodaySeconds)}.`,
    { type: 'work-finished' }
  )
}

export async function scheduleLongSessionReminder(startedAt: string, sessionId: string, elapsedSeconds = 0) {
  try {
    if (!(await ensurePermission())) return
    await cancelLongSessionReminder()
    const elapsedSinceSegmentStart = Math.max(0, (Date.now() - new Date(startedAt).getTime()) / 1000)
    const remainingMs = Math.max(0, 10 * 60 * 60 * 1000 - (Math.max(0, elapsedSeconds) + elapsedSinceSegmentStart) * 1000)
    if (remainingMs <= 0) return
    const triggerDate = new Date(Date.now() + remainingMs)
    const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Work timer is still running',
        body: 'Your work session has been running for 10 hours. Check Tracker to make sure it is still active.',
        data: { type: 'long-session-reminder', sessionId },
        sound: false,
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
      },
    })
    await SecureStore.setItemAsync(LONG_SESSION_ID_KEY, id)
  } catch {
    // Reminder scheduling is best-effort and must not block session actions.
  }
}

export async function cancelLongSessionReminder() {
  try {
    const id = await SecureStore.getItemAsync(LONG_SESSION_ID_KEY)
    if (id) await Notifications.cancelScheduledNotificationAsync(id)
    await SecureStore.deleteItemAsync(LONG_SESSION_ID_KEY)
  } catch {
    // Notification cleanup must never block a work-session mutation.
  }
}

export async function scheduleDailyWorkReminder(enabled: boolean, time = '20:30') {
  try {
    const previousId = await SecureStore.getItemAsync(DAILY_REMINDER_ID_KEY)
    if (previousId) await Notifications.cancelScheduledNotificationAsync(previousId)
    await SecureStore.deleteItemAsync(DAILY_REMINDER_ID_KEY)
    if (!enabled || !(await ensurePermission())) return
    const [hour, minute] = time.split(':').map(Number)
    const safeHour = Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 20
    const safeMinute = Number.isInteger(minute) && minute >= 0 && minute <= 59 ? minute : 30
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Tracker daily check-in',
        body: "Take a moment to review today's completed work hours.",
        data: { type: 'daily-work-reminder' },
        sound: false,
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: safeHour,
        minute: safeMinute,
      },
    })
    await SecureStore.setItemAsync(DAILY_REMINDER_ID_KEY, id)
  } catch {
    // Settings remain usable if notifications are unavailable.
  }
}
