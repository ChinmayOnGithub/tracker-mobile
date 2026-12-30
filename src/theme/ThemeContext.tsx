import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import * as ReactNative from 'react-native'
import { NativeModules, Platform, useColorScheme } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import type { AndroidDynamicColorTokens } from './m3Colors'
import {
  AccentKey,
  ACCENT_OPTIONS,
  createThemeColors,
  darkPalette,
  ThemeColors,
  ThemeMode,
} from './tokens'

const THEME_MODE_KEY = 'tracker.theme.mode'
const ACCENT_KEY = 'tracker.theme.accent'

interface NativeDynamicColorModule {
  getDynamicColors?: (isDark: boolean) => Promise<AndroidDynamicColorTokens | null>
  setWidgetTheme?: (themeJson: string) => Promise<boolean>
}

export interface ThemeContextValue {
  mode: ThemeMode
  resolvedMode: 'dark' | 'light'
  accent: AccentKey
  colors: ThemeColors
  isDark: boolean
  isLoaded: boolean
  dynamicColorsAvailable: boolean
  setMode: (mode: ThemeMode) => void
  setAccent: (accent: AccentKey) => void
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'system',
  resolvedMode: 'dark',
  accent: 'coral',
  colors: darkPalette,
  isDark: true,
  isLoaded: true,
  dynamicColorsAvailable: false,
  setMode: () => {},
  setAccent: () => {},
})

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemColorScheme = useColorScheme?.() ?? 'dark'
  const [mode, setModeState] = useState<ThemeMode>('system')
  const [accent, setAccentState] = useState<AccentKey>('coral')
  const [dynamicTokens, setDynamicTokens] = useState<AndroidDynamicColorTokens | null>(null)
  const [isLoaded, setIsLoaded] = useState(false)

  const resolvedMode: 'dark' | 'light' =
    mode === 'system' ? (systemColorScheme === 'light' ? 'light' : 'dark') : mode

  const dynamicColorsAvailable =
    Platform.OS === 'android' && Number(Platform.Version) >= 31

  useEffect(() => {
    let active = true
    async function loadPreferences() {
      try {
        const [savedMode, savedAccent] = await Promise.all([
          SecureStore.getItemAsync(THEME_MODE_KEY),
          SecureStore.getItemAsync(ACCENT_KEY),
        ])
        if (active && (savedMode === 'dark' || savedMode === 'light' || savedMode === 'system')) {
          setModeState(savedMode)
        }
        if (
          active &&
          savedAccent &&
          (savedAccent === 'dynamic' || ACCENT_OPTIONS.some((opt) => opt.key === savedAccent))
        ) {
          setAccentState(savedAccent as AccentKey)
        }
      } catch {
        // Fallback for non-native or test environments
      } finally {
        if (active) setIsLoaded(true)
      }
    }
    void loadPreferences()
    return () => {
      active = false
    }
  }, [])

  const refreshDynamicTokens = useCallback(
    async (isDarkMode: boolean) => {
      if (Platform.OS !== 'android' || Number(Platform.Version) < 31) {
        setDynamicTokens(null)
        return
      }
      const mod = NativeModules?.TrackerWidgetModule as NativeDynamicColorModule | undefined
      if (!mod?.getDynamicColors) {
        setDynamicTokens(null)
        return
      }
      try {
        const tokens = await mod.getDynamicColors(isDarkMode)
        setDynamicTokens(tokens ?? null)
      } catch {
        setDynamicTokens(null)
      }
    },
    []
  )

  useEffect(() => {
    if (accent !== 'dynamic') return
    let active = true
    const loadDynamic = async () => {
      if (!active) return
      await refreshDynamicTokens(resolvedMode === 'dark')
    }
    void loadDynamic()

    const sub = ReactNative.AppState?.addEventListener?.('change', (nextState) => {
      if (nextState === 'active') {
        void loadDynamic()
      }
    })
    return () => {
      active = false
      sub?.remove?.()
    }
  }, [accent, resolvedMode, refreshDynamicTokens])

  const setMode = useCallback((newMode: ThemeMode) => {
    setModeState(newMode)
    SecureStore.setItemAsync(THEME_MODE_KEY, newMode).catch(() => {})
  }, [])

  const setAccent = useCallback((newAccent: AccentKey) => {
    setAccentState(newAccent)
    SecureStore.setItemAsync(ACCENT_KEY, newAccent).catch(() => {})
  }, [])

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      resolvedMode,
      accent,
      colors: createThemeColors(resolvedMode, accent, dynamicTokens),
      isDark: resolvedMode === 'dark',
      isLoaded,
      dynamicColorsAvailable,
      setMode,
      setAccent,
    }),
    [mode, resolvedMode, accent, dynamicTokens, isLoaded, dynamicColorsAvailable, setMode, setAccent]
  )

  useEffect(() => {
    if (!isLoaded || Platform.OS !== 'android') return
    const mod = NativeModules?.TrackerWidgetModule as NativeDynamicColorModule | undefined
    if (!mod?.setWidgetTheme) return

    const c = value.colors
    const payload = JSON.stringify({
      mode,
      accent,
      isDark: value.isDark,
      background: c.background,
      cardBackground: c.surfaceContainer,
      cardBorder: c.outlineVariant,
      outerBorder: c.outlineVariant,
      refreshBg: c.surfaceContainerHigh,
      trackBg: c.surfaceContainerHigh,
      trackBorder: c.outlineVariant,
      text: c.onSurface,
      textMuted: c.onSurfaceVariant,
      primary: c.primary,
      onPrimary: c.onPrimary,
      secondaryContainer: c.secondaryContainer,
      onSecondaryContainer: c.onSecondaryContainer,
      success: c.success,
      warning: c.warning,
      danger: c.error,
    })
    void mod.setWidgetTheme(payload).catch(() => {})
  }, [isLoaded, mode, accent, value.isDark, value.colors])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext)
}
