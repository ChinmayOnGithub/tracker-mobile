import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useColorScheme } from 'react-native'
import * as SecureStore from 'expo-secure-store'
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

export interface ThemeContextValue {
  mode: ThemeMode
  resolvedMode: 'dark' | 'light'
  accent: AccentKey
  colors: ThemeColors
  isDark: boolean
  isLoaded: boolean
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
  setMode: () => {},
  setAccent: () => {},
})

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemColorScheme = useColorScheme?.() ?? 'dark'
  const [mode, setModeState] = useState<ThemeMode>('system')
  const [accent, setAccentState] = useState<AccentKey>('coral')
  const [isLoaded, setIsLoaded] = useState(false)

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
          ACCENT_OPTIONS.some((opt) => opt.key === savedAccent)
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

  const setMode = useCallback((newMode: ThemeMode) => {
    setModeState(newMode)
    SecureStore.setItemAsync(THEME_MODE_KEY, newMode).catch(() => {})
  }, [])

  const setAccent = useCallback((newAccent: AccentKey) => {
    setAccentState(newAccent)
    SecureStore.setItemAsync(ACCENT_KEY, newAccent).catch(() => {})
  }, [])

  const resolvedMode: 'dark' | 'light' =
    mode === 'system' ? (systemColorScheme === 'light' ? 'light' : 'dark') : mode

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      resolvedMode,
      accent,
      colors: createThemeColors(resolvedMode, accent),
      isDark: resolvedMode === 'dark',
      isLoaded,
      setMode,
      setAccent,
    }),
    [mode, resolvedMode, accent, isLoaded, setMode, setAccent]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext)
}
