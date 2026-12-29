import React, { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Wifi, WifiOff } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { config } from '@/config'
import { subscribeNetworkStatus } from '@/api/client'
import { useTheme } from '@/theme/ThemeContext'

type ConnectionStatus = 'online' | 'offline' | 'reconnecting' | 'restored'

const PROBE_INTERVAL_MS = 15_000
const PROBE_TIMEOUT_MS = 6_000
const RESTORED_MESSAGE_MS = 2_500

export function NetworkStatusProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<ConnectionStatus>('online')
  const statusRef = useRef<ConnectionStatus>('online')
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const probeInFlight = useRef(false)
  const lastReachableAt = useRef(0)
  const restoredTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(true)

  const updateStatus = useCallback((next: ConnectionStatus) => {
    statusRef.current = next
    if (next !== 'restored' && restoredTimer.current) {
      clearTimeout(restoredTimer.current)
      restoredTimer.current = null
    }
    if (mounted.current) setStatus(next)
  }, [])

  const markOnline = useCallback(() => {
    lastReachableAt.current = Date.now()
    const wasOffline = statusRef.current === 'offline' || statusRef.current === 'reconnecting'
    if (!wasOffline) return

    updateStatus('restored')
    restoredTimer.current = setTimeout(() => {
      updateStatus('online')
    }, RESTORED_MESSAGE_MS)
  }, [updateStatus])

  const probeConnection = useCallback(async () => {
    if (probeInFlight.current) return
    probeInFlight.current = true
    const probeStartedAt = Date.now()
    if (statusRef.current === 'offline') updateStatus('reconnecting')

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)

    try {
      // Use the same explicit health endpoint as web. A successful HTTP response
      // proves the Tracker API is reachable without depending on root-route behavior.
      await fetch(`${config.apiUrl}/api/sync/health?probe=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
        signal: controller.signal,
      }).then((response) => {
        if (!response.ok) throw new Error(`Health check failed: ${response.status}`)
      })
      markOnline()
    } catch {
      // Do not let a stale probe override a successful API request that finished
      // while this connectivity check was still in flight.
      if (mounted.current && lastReachableAt.current <= probeStartedAt) {
        updateStatus('offline')
      }
    } finally {
      clearTimeout(timeout)
      probeInFlight.current = false
    }
  }, [markOnline, updateStatus])

  useEffect(() => {
    mounted.current = true
    const unsubscribe = subscribeNetworkStatus((online) => {
      if (online) markOnline()
      else updateStatus('offline')
    })

    void probeConnection()
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void probeConnection()
    }, PROBE_INTERVAL_MS)

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void probeConnection()
    })

    return () => {
      mounted.current = false
      unsubscribe()
      clearInterval(interval)
      if (restoredTimer.current) clearTimeout(restoredTimer.current)
      appStateSubscription.remove()
    }
  }, [markOnline, probeConnection, updateStatus])

  const isVisible = status !== 'online'
  const isReconnecting = status === 'reconnecting'
  const isRestored = status === 'restored'

  return (
    <View style={styles.root}>
      {children}
      {isVisible && (
        <View
          pointerEvents="box-none"
          style={[styles.overlay, { top: insets.top + 8 }]}
        >
          <View
            accessibilityLiveRegion="polite"
            style={[
              styles.banner,
              {
                backgroundColor: colors.surfaceContainerHigh,
                borderColor: isRestored ? colors.success : colors.outline,
                shadowColor: colors.shadow,
              },
            ]}
          >
            <View
              style={[
                styles.iconWrap,
                {
                  backgroundColor: isRestored ? colors.successSubtle : colors.warningSubtle,
                },
              ]}
            >
              {isReconnecting ? (
                <ActivityIndicator size="small" color={colors.warning} />
              ) : isRestored ? (
                <Wifi size={19} color={colors.success} />
              ) : (
                <WifiOff size={19} color={colors.warning} />
              )}
            </View>

            <View style={styles.message}>
              <Text style={[styles.title, { color: colors.text }]}>
                {isRestored ? 'Connection restored' : isReconnecting ? 'Reconnecting…' : 'Connection lost'}
              </Text>
              <Text style={[styles.description, { color: colors.textMuted }]}>
                {isRestored
                  ? 'Tracker can reach the server again.'
                  : isReconnecting
                    ? 'Checking your connection.'
                    : "Tracker can't reach its server. Check your internet connection."}
              </Text>
            </View>

            {!isRestored && !isReconnecting && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry connection"
                hitSlop={8}
                onPress={() => void probeConnection()}
                style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}
              >
                <Text style={[styles.retryText, { color: colors.primary }]}>Retry</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 1000,
    elevation: 12,
  },
  banner: {
    minHeight: 68,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: { flex: 1, gap: 2 },
  title: { fontSize: 14, fontWeight: '700' },
  description: { fontSize: 12, lineHeight: 16 },
  retry: {
    minHeight: 40,
    minWidth: 48,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryPressed: { opacity: 0.65 },
  retryText: { fontSize: 13, fontWeight: '700' },
})
