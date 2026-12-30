import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography } from '@/theme/tokens'
import { createSheetTiming } from '../animationPresets'
import { HapticsService } from '../haptics'
import { useInteractionSettings } from '../interactionSettings'

export interface SnackbarOptions {
  message: string
  /** Undo callback. Never pass an undo handler for irreversible permanent deletions. */
  onUndo?: () => Promise<void> | void
  undoLabel?: string
  durationMs?: number
}

interface ActiveSnackbar extends SnackbarOptions {
  id: number
}

interface SnackbarContextValue {
  showSnackbar: (options: SnackbarOptions) => void
  dismissSnackbar: () => void
}

const SnackbarContext = createContext<SnackbarContextValue>({
  showSnackbar: () => {},
  dismissSnackbar: () => {},
})

export function SnackbarProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme()
  const { settings, isReduceMotion, animationsEnabled } = useInteractionSettings()
  const insets = useSafeAreaInsets()

  const [current, setCurrent] = useState<ActiveSnackbar | null>(null)
  const [undoing, setUndoing] = useState(false)
  const seqRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [animValue] = useState(() => new Animated.Value(0))

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const dismissSnackbar = useCallback(() => {
    clearTimer()
    createSheetTiming(animValue, 0, isReduceMotion, animationsEnabled).start(({ finished }) => {
      if (finished) {
        setCurrent(null)
        setUndoing(false)
      }
    })
  }, [animValue, clearTimer, isReduceMotion, animationsEnabled])

  const showSnackbar = useCallback(
    (options: SnackbarOptions) => {
      clearTimer()
      const id = ++seqRef.current
      const durationMs =
        options.durationMs ?? settings.undoDurationSeconds * 1000
      setUndoing(false)
      setCurrent({ ...options, id })
      animValue.setValue(0)
      createSheetTiming(animValue, 1, isReduceMotion, animationsEnabled).start()

      timerRef.current = setTimeout(() => {
        if (seqRef.current === id) {
          dismissSnackbar()
        }
      }, durationMs)
    },
    [
      animValue,
      clearTimer,
      dismissSnackbar,
      isReduceMotion,
      animationsEnabled,
      settings.undoDurationSeconds,
    ]
  )

  useEffect(() => clearTimer, [clearTimer])

  const handleUndo = async () => {
    if (!current?.onUndo || undoing) return
    clearTimer()
    setUndoing(true)
    try {
      await current.onUndo()
      HapticsService.triggerAction('saveSuccess')
      dismissSnackbar()
    } catch {
      HapticsService.triggerAction('error')
      setUndoing(false)
      dismissSnackbar()
    }
  }

  const value = useMemo(
    () => ({ showSnackbar, dismissSnackbar }),
    [showSnackbar, dismissSnackbar]
  )

  return (
    <SnackbarContext.Provider value={value}>
      {children}
      {current ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.wrapper,
            {
              bottom: Math.max(insets.bottom, 12) + 74,
              opacity: animValue,
              transform: [
                {
                  translateY: animValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: [!animationsEnabled || isReduceMotion ? 0 : 18, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View
            style={[
              styles.bar,
              {
                backgroundColor: colors.surfaceContainerHigh,
                borderColor: colors.outlineVariant,
              },
            ]}
          >
            <Text style={[styles.message, { color: colors.onSurface }]} numberOfLines={2}>
              {current.message}
            </Text>
            {current.onUndo ? (
              <Pressable
                onPress={() => void handleUndo()}
                disabled={undoing}
                style={styles.undoBtn}
                accessibilityRole="button"
                accessibilityLabel={current.undoLabel || 'Undo action'}
              >
                <Text style={[styles.undoText, { color: colors.primary }]}>
                  {undoing ? '...' : current.undoLabel || 'UNDO'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      ) : null}
    </SnackbarContext.Provider>
  )
}

export function useSnackbar(): SnackbarContextValue {
  return useContext(SnackbarContext)
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    zIndex: 100,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: layout.minTouchTarget,
    gap: spacing.sm,
  },
  message: {
    flex: 1,
    fontSize: typography.sm.fontSize,
    fontWeight: '600',
  },
  undoBtn: {
    minHeight: layout.minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  undoText: {
    fontSize: typography.sm.fontSize,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
})
