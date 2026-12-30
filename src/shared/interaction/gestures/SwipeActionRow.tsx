import React, { useMemo, useState } from 'react'
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native'
import { TrackerIcon } from '@/components/TrackerIcon'
import { useTheme } from '@/theme/ThemeContext'
import { radius, spacing, typography } from '@/theme/tokens'
import { HapticsService } from '../haptics'
import { useInteractionSettings } from '../interactionSettings'
import { MOTION_DURATIONS, getEffectiveDuration } from '../motion'

interface SwipeActionRowProps {
  children: React.ReactNode
  onSwipeRight?: () => void
  onSwipeLeft?: () => void
  rightLabel?: string
  leftLabel?: string
  disabled?: boolean
}

const SWIPE_TRIGGER_DISTANCE = 84

/**
 * Directional swipe row with vertical-scroll protection.
 * Only activates horizontal gesture when horizontal movement clearly exceeds vertical movement.
 */
export function SwipeActionRow({
  children,
  onSwipeRight,
  onSwipeLeft,
  rightLabel = 'Complete',
  leftLabel = 'Delete',
  disabled = false,
}: SwipeActionRowProps) {
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const [translateX] = useState(() => new Animated.Value(0))

  const resetPosition = useCallbackSpring(translateX, isReduceMotion, animationsEnabled)

  const panResponder = useMemo(() => {
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) => {
        if (disabled) return false
        const absX = Math.abs(gesture.dx)
        const absY = Math.abs(gesture.dy)
        if (absX < 14 || absX <= absY * 1.6) return false
        if (gesture.dx > 0 && !onSwipeRight) return false
        if (gesture.dx < 0 && !onSwipeLeft) return false
        return true
      },
      onPanResponderMove: (_evt, gesture) => {
        let clamped = gesture.dx
        if (!onSwipeRight && clamped > 0) clamped = 0
        if (!onSwipeLeft && clamped < 0) clamped = 0
        clamped = Math.max(-120, Math.min(120, clamped))
        translateX.setValue(clamped)
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dx >= SWIPE_TRIGGER_DISTANCE && onSwipeRight) {
          HapticsService.selection()
          onSwipeRight()
        } else if (gesture.dx <= -SWIPE_TRIGGER_DISTANCE && onSwipeLeft) {
          HapticsService.selection()
          onSwipeLeft()
        }
        resetPosition()
      },
      onPanResponderTerminate: () => {
        resetPosition()
      },
    })
  }, [disabled, onSwipeLeft, onSwipeRight, resetPosition, translateX])

  const panHandlers = useMemo(() => panResponder.panHandlers, [panResponder])

  return (
    <View style={styles.wrapper}>
      <View style={styles.underlay} pointerEvents="none">
        {onSwipeRight ? (
          <View style={[styles.leftHint, { backgroundColor: `${colors.success}22` }]}>
            <TrackerIcon name="check" size="xs" color={colors.success} />
            <Text style={[styles.hintText, { color: colors.success }]}>{rightLabel}</Text>
          </View>
        ) : <View />}
        {onSwipeLeft ? (
          <View style={[styles.rightHint, { backgroundColor: `${colors.danger}22` }]}>
            <Text style={[styles.hintText, { color: colors.danger }]}>{leftLabel}</Text>
            <TrackerIcon name="trash" size="xs" color={colors.danger} />
          </View>
        ) : <View />}
      </View>

      <Animated.View
        {...panHandlers}
        style={{ transform: [{ translateX }] }}
      >
        {children}
      </Animated.View>
    </View>
  )
}

function useCallbackSpring(
  translateX: Animated.Value,
  reduceMotion: boolean,
  animationsEnabled: boolean
) {
  return () => {
    Animated.timing(translateX, {
      toValue: 0,
      duration: getEffectiveDuration(MOTION_DURATIONS.standard, reduceMotion, animationsEnabled),
      useNativeDriver: true,
    }).start()
  }
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  underlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  leftHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  rightHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  hintText: {
    fontSize: typography.xs.fontSize,
    fontWeight: '700',
  },
})
