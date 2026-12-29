import * as ExpoHaptics from 'expo-haptics'
import { getInteractionSettingsSnapshot } from './interactionSettings'

export type HapticAction =
  | 'workStart'
  | 'workPause'
  | 'workFinish'
  | 'deleteItem'
  | 'saveSuccess'
  | 'toggleSetting'
  | 'longPress'
  | 'error'
  | 'pullToRefresh'
  | 'reorderCard'
  | 'taskComplete'

export interface HapticsDriver {
  selectionAsync: () => Promise<void>
  impactAsync: (style: ExpoHaptics.ImpactFeedbackStyle) => Promise<void>
  notificationAsync: (type: ExpoHaptics.NotificationFeedbackType) => Promise<void>
}

const defaultDriver: HapticsDriver = {
  selectionAsync: () => ExpoHaptics.selectionAsync(),
  impactAsync: (style) => ExpoHaptics.impactAsync(style),
  notificationAsync: (type) => ExpoHaptics.notificationAsync(type),
}

let activeDriver: HapticsDriver = defaultDriver
let lastFiredAtMs = 0
const DEDUPE_WINDOW_MS = 40

function canFire(): boolean {
  if (!getInteractionSettingsSnapshot().hapticFeedback) {
    return false
  }
  const now = Date.now()
  if (now - lastFiredAtMs < DEDUPE_WINDOW_MS) {
    return false
  }
  lastFiredAtMs = now
  return true
}

function safeCall(fn: () => Promise<void>): void {
  try {
    void fn().catch(() => {})
  } catch {
    // Haptics may be unavailable on emulators or unsupported hardware
  }
}

export const HapticsService = {
  /** Override driver in unit tests and reset dedupe timer. */
  setDriver(driver: HapticsDriver | null): void {
    activeDriver = driver ?? defaultDriver
    lastFiredAtMs = 0
  },

  resetThrottle(): void {
    lastFiredAtMs = 0
  },

  selection(): void {
    if (!canFire()) return
    safeCall(() => activeDriver.selectionAsync())
  },

  light(): void {
    if (!canFire()) return
    safeCall(() => activeDriver.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Light))
  },

  medium(): void {
    if (!canFire()) return
    safeCall(() => activeDriver.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium))
  },

  success(): void {
    if (!canFire()) return
    safeCall(() =>
      activeDriver.notificationAsync(ExpoHaptics.NotificationFeedbackType.Success)
    )
  },

  warning(): void {
    if (!canFire()) return
    safeCall(() =>
      activeDriver.notificationAsync(ExpoHaptics.NotificationFeedbackType.Warning)
    )
  },

  error(): void {
    if (!canFire()) return
    safeCall(() =>
      activeDriver.notificationAsync(ExpoHaptics.NotificationFeedbackType.Error)
    )
  },

  triggerAction(action: HapticAction): void {
    switch (action) {
      case 'workStart':
      case 'workPause':
      case 'longPress':
      case 'reorderCard':
        this.light()
        break
      case 'workFinish':
      case 'saveSuccess':
      case 'taskComplete':
        this.success()
        break
      case 'deleteItem':
        this.medium()
        break
      case 'toggleSetting':
      case 'pullToRefresh':
        this.selection()
        break
      case 'error':
        this.error()
        break
    }
  },
}
