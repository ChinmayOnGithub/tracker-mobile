import { useEffect, useMemo, useState } from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSegments } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TrackerIcon } from '@/components/TrackerIcon'
import { useDateContext } from '@/context/DateContext'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { MOTION_DURATIONS, getEffectiveDuration } from '@/shared/interaction/motion'
import { useTheme } from '@/theme/ThemeContext'
import { radius, spacing, typography } from '@/theme/tokens'

const DATE_AWARE_TABS = new Set(['index', 'calendar', 'journal'])
const BAR_CONTENT_HEIGHT = 52

export function AnimatedTopDateBar() {
  const segments = useSegments()
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const { selectedDate, today, goToday, stepDate, getBarLabel } = useDateContext()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()

  // Resolve current tab name from expo-router segments: e.g. ['(app)', '(tabs)', 'calendar']
  const lastSegment = segments[segments.length - 1]
  const activeTab = !lastSegment || lastSegment === '(tabs)' ? 'index' : lastSegment
  const isVisible = DATE_AWARE_TABS.has(activeTab)

  const [animValue] = useState(() => new Animated.Value(isVisible ? 1 : 0))

  useEffect(() => {
    Animated.timing(animValue, {
      toValue: isVisible ? 1 : 0,
      duration: getEffectiveDuration(MOTION_DURATIONS.emphasized, isReduceMotion, animationsEnabled),
      useNativeDriver: false,
    }).start()
  }, [isReduceMotion, animationsEnabled, isVisible, animValue])

  const totalHeight = insets.top + BAR_CONTENT_HEIGHT

  const animatedContainerStyle = useMemo(
    () => ({
      height: animValue.interpolate({
        inputRange: [0, 1],
        outputRange: [0, totalHeight],
      }),
      opacity: animValue.interpolate({
        inputRange: [0, 0.4, 1],
        outputRange: [0, 0, 1],
      }),
      transform: [
        {
          translateY:
            !animationsEnabled || isReduceMotion
              ? 0
              : animValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-BAR_CONTENT_HEIGHT, 0],
                }),
        },
      ],
    }),
    [animValue, totalHeight, animationsEnabled, isReduceMotion]
  )

  const label = getBarLabel(activeTab)
  const isToday = selectedDate === today

  return (
    <Animated.View
      pointerEvents={isVisible ? 'auto' : 'none'}
      style={[
        styles.wrapper,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
          borderBottomWidth: isVisible ? 1 : 0,
        },
        animatedContainerStyle,
      ]}
    >
      <View style={[styles.innerBar, { paddingTop: insets.top }]}>
        <Pressable
          accessibilityLabel="Previous date"
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => stepDate(-1, activeTab)}
          style={styles.navBtn}
        >
          <TrackerIcon name="chevron-left" size="sm" color={colors.textMuted} />
        </Pressable>

        <View style={styles.centerGroup}>
          <Text style={[styles.dateText, { color: colors.text }]} numberOfLines={1}>
            {label}
          </Text>
          {!isToday && (
            <Pressable
              accessibilityLabel="Jump to today"
              accessibilityRole="button"
              hitSlop={8}
              onPress={goToday}
              style={[styles.todayPill, { backgroundColor: colors.primarySubtle }]}
            >
              <Text style={[styles.todayPillText, { color: colors.primary }]}>Today</Text>
            </Pressable>
          )}
        </View>

        <Pressable
          accessibilityLabel="Next date"
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => stepDate(1, activeTab)}
          style={styles.navBtn}
        >
          <TrackerIcon name="chevron-right" size="sm" color={colors.textMuted} />
        </Pressable>
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wrapper: {
    overflow: 'hidden',
    zIndex: 20,
  },
  innerBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  navBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + 2,
  },
  dateText: {
    fontSize: typography.base.fontSize,
    fontWeight: '700',
  },
  todayPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  todayPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
})
