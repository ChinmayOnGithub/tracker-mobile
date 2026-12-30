import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { AccessibilityInfo } from 'react-native'
import * as SecureStore from 'expo-secure-store'

export type ReduceMotionMode = 'system' | 'on' | 'off'
export type LandingScreenOption = 'today' | 'calendar' | 'work' | 'notes'
export type UndoDurationSeconds = 3 | 5 | 8

export interface InteractionSettings {
  hapticFeedback: boolean
  reduceMotion: ReduceMotionMode
  animationsEnabled: boolean
  keepScreenAwakeOnTimer: boolean
  confirmBeforeFinishWork: boolean
  undoDurationSeconds: UndoDurationSeconds
  defaultLandingScreen: LandingScreenOption
  doubleTapTabToTop: boolean
}

export const DEFAULT_INTERACTION_SETTINGS: InteractionSettings = {
  hapticFeedback: true,
  reduceMotion: 'system',
  animationsEnabled: true,
  keepScreenAwakeOnTimer: false,
  confirmBeforeFinishWork: false,
  undoDurationSeconds: 5,
  defaultLandingScreen: 'today',
  doubleTapTabToTop: true,
}

const STORAGE_KEYS: Record<keyof InteractionSettings, string> = {
  hapticFeedback: 'tracker.interaction.hapticFeedback',
  reduceMotion: 'tracker.interaction.reduceMotion',
  animationsEnabled: 'tracker.interaction.animationsEnabled',
  keepScreenAwakeOnTimer: 'tracker.interaction.keepScreenAwakeOnTimer',
  confirmBeforeFinishWork: 'tracker.interaction.confirmBeforeFinishWork',
  undoDurationSeconds: 'tracker.interaction.undoDurationSeconds',
  defaultLandingScreen: 'tracker.interaction.defaultLandingScreen',
  doubleTapTabToTop: 'tracker.interaction.doubleTapTabToTop',
}

// Synchronous module-level mirror so HapticsService and utilities read the latest
// value without needing React context inside event handlers or animations.
let currentSettings: InteractionSettings = { ...DEFAULT_INTERACTION_SETTINGS }
let systemReduceMotion = false

export function getInteractionSettingsSnapshot(): InteractionSettings {
  return currentSettings
}

export function resolveReduceMotion(
  settings: Pick<InteractionSettings, 'reduceMotion'> = currentSettings,
  osReduceMotion: boolean = systemReduceMotion
): boolean {
  if (settings.reduceMotion === 'on') return true
  if (settings.reduceMotion === 'off') return false
  return osReduceMotion
}

export function setInteractionSettingsSnapshot(
  patch: Partial<InteractionSettings>
): void {
  currentSettings = { ...currentSettings, ...patch }
}

export function parseInteractionSettings(
  stored: Partial<Record<keyof InteractionSettings, string | null>>
): InteractionSettings {
  const undoRaw = Number(stored.undoDurationSeconds)
  const undoDurationSeconds: UndoDurationSeconds =
    undoRaw === 3 || undoRaw === 5 || undoRaw === 8 ? undoRaw : 5

  const landingRaw = stored.defaultLandingScreen
  const defaultLandingScreen: LandingScreenOption =
    landingRaw === 'today' ||
    landingRaw === 'calendar' ||
    landingRaw === 'work' ||
    landingRaw === 'notes'
      ? landingRaw
      : 'today'

  const reduceRaw = stored.reduceMotion
  const reduceMotion: ReduceMotionMode =
    reduceRaw === 'on' || reduceRaw === 'off' || reduceRaw === 'system'
      ? reduceRaw
      : 'system'

  return {
    hapticFeedback:
      stored.hapticFeedback == null
        ? DEFAULT_INTERACTION_SETTINGS.hapticFeedback
        : stored.hapticFeedback === 'true',
    reduceMotion,
    animationsEnabled:
      stored.animationsEnabled == null
        ? DEFAULT_INTERACTION_SETTINGS.animationsEnabled
        : stored.animationsEnabled === 'true',
    keepScreenAwakeOnTimer:
      stored.keepScreenAwakeOnTimer == null
        ? DEFAULT_INTERACTION_SETTINGS.keepScreenAwakeOnTimer
        : stored.keepScreenAwakeOnTimer === 'true',
    confirmBeforeFinishWork:
      stored.confirmBeforeFinishWork == null
        ? DEFAULT_INTERACTION_SETTINGS.confirmBeforeFinishWork
        : stored.confirmBeforeFinishWork === 'true',
    undoDurationSeconds,
    defaultLandingScreen,
    doubleTapTabToTop:
      stored.doubleTapTabToTop == null
        ? DEFAULT_INTERACTION_SETTINGS.doubleTapTabToTop
        : stored.doubleTapTabToTop === 'true',
  }
}

export interface InteractionContextValue {
  settings: InteractionSettings
  isReduceMotion: boolean
  animationsEnabled: boolean
  osReduceMotion: boolean
  isLoaded: boolean
  updateInteraction: (patch: Partial<InteractionSettings>) => Promise<void>
}

const InteractionContext = createContext<InteractionContextValue>({
  settings: DEFAULT_INTERACTION_SETTINGS,
  isReduceMotion: false,
  animationsEnabled: true,
  osReduceMotion: false,
  isLoaded: false,
  updateInteraction: async () => {},
})

export function InteractionProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<InteractionSettings>(
    DEFAULT_INTERACTION_SETTINGS
  )
  const [osReduceMotion, setOsReduceMotion] = useState(false)
  const [isLoaded, setIsLoaded] = useState(false)
  const writeSeqRef = useRef(0)

  useEffect(() => {
    let active = true

    async function hydrate() {
      try {
        const entries = await Promise.all(
          (Object.keys(STORAGE_KEYS) as (keyof InteractionSettings)[]).map(
            async (key) => [key, await SecureStore.getItemAsync(STORAGE_KEYS[key])] as const
          )
        )
        const stored = Object.fromEntries(entries) as Partial<
          Record<keyof InteractionSettings, string | null>
        >
        const parsed = parseInteractionSettings(stored)
        if (active && writeSeqRef.current === 0) {
          currentSettings = parsed
          setSettings(parsed)
        }
      } catch {
        // Non-native fallback keeps defaults safely
      } finally {
        if (active) setIsLoaded(true)
      }
    }

    void hydrate()

    if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
      void AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (active) {
            systemReduceMotion = Boolean(enabled)
            setOsReduceMotion(Boolean(enabled))
          }
        })
        .catch(() => {})
    }

    const sub =
      typeof AccessibilityInfo?.addEventListener === 'function'
        ? AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
            systemReduceMotion = Boolean(enabled)
            setOsReduceMotion(Boolean(enabled))
          })
        : null

    return () => {
      active = false
      sub?.remove?.()
    }
  }, [])

  const updateInteraction = useCallback(
    async (patch: Partial<InteractionSettings>) => {
      writeSeqRef.current += 1
      const next = { ...currentSettings, ...patch }
      currentSettings = next
      setSettings(next)

      await Promise.all(
        (Object.keys(patch) as (keyof InteractionSettings)[]).map((key) =>
          SecureStore.setItemAsync(STORAGE_KEYS[key], String(next[key])).catch(() => {})
        )
      )
    },
    []
  )

  const isReduceMotion =
    !settings.animationsEnabled || resolveReduceMotion(settings, osReduceMotion)

  const value = useMemo<InteractionContextValue>(
    () => ({
      settings,
      isReduceMotion,
      animationsEnabled: settings.animationsEnabled,
      osReduceMotion,
      isLoaded,
      updateInteraction,
    }),
    [settings, isReduceMotion, osReduceMotion, isLoaded, updateInteraction]
  )

  return React.createElement(InteractionContext.Provider, { value }, children)
}

export function useInteractionSettings(): InteractionContextValue {
  return useContext(InteractionContext)
}
