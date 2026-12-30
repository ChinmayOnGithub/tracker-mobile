import { beforeEach, describe, expect, it, mock } from 'bun:test'

mock.module('react-native', () => ({
  Platform: { OS: 'android' },
  StyleSheet: { create: (s: unknown) => s },
  useColorScheme: () => 'dark',
  NativeModules: { TrackerWidgetModule: null },
  Linking: { openSettings: async () => {} },
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => false,
    addEventListener: () => ({ remove: () => {} }),
  },
  Easing: {
    bezier: () => (t: number) => t,
  },
}))

mock.module('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}))

mock.module('expo-haptics', () => ({
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  selectionAsync: async () => {},
  impactAsync: async () => {},
  notificationAsync: async () => {},
}))

mock.module('expo-notifications', () => ({
  setNotificationHandler: () => {},
  setNotificationChannelAsync: async () => {},
  setNotificationCategoryAsync: async () => {},
  getPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
  requestPermissionsAsync: async () => ({ granted: true }),
  scheduleNotificationAsync: async () => 'notif-1',
  dismissNotificationAsync: async () => {},
  cancelScheduledNotificationAsync: async () => {},
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily' },
}))

const { HapticsService } = await import('@/shared/interaction/haptics')
const {
  DEFAULT_INTERACTION_SETTINGS,
  parseInteractionSettings,
  resolveReduceMotion,
  setInteractionSettingsSnapshot,
} = await import('@/shared/interaction/interactionSettings')
const {
  getEffectiveDuration,
  getEffectivePressScale,
  getModalAnimationType,
  MOTION_DURATIONS,
} = await import('@/shared/interaction/motion')
const { dispatchIdempotentNotificationAction } = await import('@/services/workNotifications')

describe('Android Polish: Motion, Haptics, Interaction Settings & Notification Guards', () => {
  const calls: string[] = []

  beforeEach(() => {
    calls.length = 0
    setInteractionSettingsSnapshot({ ...DEFAULT_INTERACTION_SETTINGS, hapticFeedback: true })
    HapticsService.setDriver({
      selectionAsync: async () => {
        calls.push('selection')
      },
      impactAsync: async (style) => {
        calls.push(`impact:${style}`)
      },
      notificationAsync: async (type) => {
        calls.push(`notif:${type}`)
      },
    })
  })

  it('maps each interaction action to the specified haptic type', () => {
    HapticsService.triggerAction('workStart')
    HapticsService.resetThrottle()
    HapticsService.triggerAction('workFinish')
    HapticsService.resetThrottle()
    HapticsService.triggerAction('deleteItem')
    HapticsService.resetThrottle()
    HapticsService.triggerAction('toggleSetting')
    HapticsService.resetThrottle()
    HapticsService.triggerAction('error')

    expect(calls).toEqual([
      'impact:light',
      'notif:success',
      'impact:medium',
      'selection',
      'notif:error',
    ])
  })

  it('silences all haptic feedback immediately when hapticFeedback is disabled', () => {
    setInteractionSettingsSnapshot({ hapticFeedback: false })
    HapticsService.triggerAction('workStart')
    HapticsService.triggerAction('workFinish')
    HapticsService.triggerAction('deleteItem')
    HapticsService.triggerAction('error')

    expect(calls).toEqual([])
  })

  it('deduplicates rapid back-to-back haptic calls within the 40ms window', () => {
    HapticsService.triggerAction('workStart')
    HapticsService.triggerAction('saveSuccess')
    expect(calls).toEqual(['impact:light'])
  })

  it('parses interaction settings cleanly and resolves reduced-motion tokens', () => {
    const parsed = parseInteractionSettings({
      hapticFeedback: 'false',
      reduceMotion: 'on',
      undoDurationSeconds: '8',
      defaultLandingScreen: 'work',
      doubleTapTabToTop: 'false',
    })
    expect(parsed.hapticFeedback).toBe(false)
    expect(parsed.reduceMotion).toBe('on')
    expect(parsed.undoDurationSeconds).toBe(8)
    expect(parsed.defaultLandingScreen).toBe('work')
    expect(parsed.doubleTapTabToTop).toBe(false)

    expect(resolveReduceMotion({ reduceMotion: 'on' }, false)).toBe(true)
    expect(resolveReduceMotion({ reduceMotion: 'off' }, true)).toBe(false)
    expect(resolveReduceMotion({ reduceMotion: 'system' }, true)).toBe(true)

    expect(getEffectiveDuration(MOTION_DURATIONS.emphasized, true)).toBe(MOTION_DURATIONS.reducedFade)
    expect(getEffectiveDuration(MOTION_DURATIONS.emphasized, false)).toBe(280)
    expect(getEffectiveDuration(MOTION_DURATIONS.emphasized, false, false)).toBe(0)
    expect(getEffectiveDuration(MOTION_DURATIONS.slow, true, false)).toBe(0)
    expect(getEffectivePressScale(true)).toBe(1.0)
    expect(getEffectivePressScale(false)).toBe(0.96)
    expect(getEffectivePressScale(false, false)).toBe(1.0)
    expect(getModalAnimationType(false, true, 'slide')).toBe('slide')
    expect(getModalAnimationType(true, true, 'slide')).toBe('none')
    expect(getModalAnimationType(false, false, 'fade')).toBe('none')
  })

  it('deduplicates rapid duplicate notification action taps', async () => {
    let executed = 0
    const first = await dispatchIdempotentNotificationAction('PAUSE', async () => {
      executed += 1
    })
    const duplicate = await dispatchIdempotentNotificationAction('PAUSE', async () => {
      executed += 1
    })
    const unknown = await dispatchIdempotentNotificationAction('UNKNOWN', async () => {
      executed += 1
    })

    expect(first).toBe(true)
    expect(duplicate).toBe(false)
    expect(unknown).toBe(false)
    expect(executed).toBe(1)
  })
})
