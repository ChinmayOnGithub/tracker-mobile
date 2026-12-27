import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import * as SecureStore from 'expo-secure-store'
import { useSQLiteContext } from 'expo-sqlite'
import { ApiError, clearToken, getToken, setToken, trackerApi } from '@/api/client'
import type { MobileUser } from '@/api/types'
import { config } from '@/config'
import { clearUserLocalData } from '@/db'
import { WidgetService } from '@/services/widget/WidgetService'
import { WidgetStorage } from '@/services/widget/WidgetStorage'
import { fastCache } from '@/utils/dataCache'
import type { AuthContextValue } from './types'

const CACHED_USER_KEY = 'tracker_cached_user_v1'

async function getCachedUser(): Promise<MobileUser | null> {
  try {
    const raw = await SecureStore.getItemAsync(CACHED_USER_KEY)
    return raw ? (JSON.parse(raw) as MobileUser) : null
  } catch {
    return null
  }
}

async function setCachedUser(user: MobileUser): Promise<void> {
  try {
    await SecureStore.setItemAsync(CACHED_USER_KEY, JSON.stringify(user), {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    })
  } catch {
    // Ignore cache write failures
  }
}

async function clearCachedUser(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(CACHED_USER_KEY)
  } catch {
    // Ignore cache delete failures
  }
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext()
  const [user, setUser] = useState<MobileUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  useEffect(() => {
    let active = true

    async function restoreSession() {
      let hasCachedUser = false
      try {
        const [token, cachedUser] = await Promise.all([getToken(), getCachedUser()])
        if (!token) {
          await clearCachedUser()
          void WidgetStorage.syncWidgetAuth(config.apiUrl, null)
          if (active) {
            setUser(null)
            setIsLoading(false)
          }
          return
        }

        void WidgetStorage.syncWidgetAuth(config.apiUrl, token)

        if (cachedUser) {
          hasCachedUser = true
          if (active) {
            setUser(cachedUser)
            setIsLoading(false)
          }
        }

        const me = await trackerApi.me()
        await setCachedUser(me)
        if (active) {
          setUser(me)
          setIsLoading(false)
        }
      } catch (err) {
        const isAuthFailure =
          err instanceof ApiError && (err.status === 401 || err.status === 403)
        if (isAuthFailure || !hasCachedUser) {
          await clearToken()
          await clearCachedUser()
          void WidgetStorage.syncWidgetAuth(config.apiUrl, null)
          if (active) {
            setUser(null)
          }
        }
        if (active) {
          setIsLoading(false)
        }
      }
    }

    void restoreSession()

    const unsubscribe = trackerApi.onSessionExpired(() => {
      void clearCachedUser()
      void WidgetStorage.syncWidgetAuth(config.apiUrl, null)
      if (active) {
        setUser(null)
        setError('Your session has expired. Please sign in again.')
      }
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const login = useCallback(async (username: string, secret: string) => {
    setError(null)
    fastCache.clear()
    const result = await trackerApi.login(username.trim(), secret)
    await setToken(result.token)
    await setCachedUser(result.user)
    void WidgetStorage.syncWidgetAuth(config.apiUrl, result.token)
    setUser(result.user)
  }, [])

  const register = useCallback(async (username: string, secret: string) => {
    setError(null)
    fastCache.clear()
    const result = await trackerApi.register(username.trim(), secret)
    await setToken(result.token)
    await setCachedUser(result.user)
    void WidgetStorage.syncWidgetAuth(config.apiUrl, result.token)
    setUser(result.user)
  }, [])

  const handleGoogleSession = useCallback(async (token: string) => {
    setError(null)
    fastCache.clear()
    await setToken(token)
    const me = await trackerApi.me()
    await setCachedUser(me)
    void WidgetStorage.syncWidgetAuth(config.apiUrl, token)
    setUser(me)
  }, [])

  const logout = useCallback(async () => {
    fastCache.clear()
    try {
      await clearUserLocalData(db)
    } catch {
      // Ignore if DB cannot be wiped or not accessible
    }
    await clearToken()
    await clearCachedUser()
    void WidgetStorage.syncWidgetAuth(config.apiUrl, null)
    void WidgetService.clear()
    setUser(null)
    setError(null)
  }, [db])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: user !== null,
      error,
      login,
      register,
      handleGoogleSession,
      logout,
      clearError,
    }),
    [user, isLoading, error, login, register, handleGoogleSession, logout, clearError]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}