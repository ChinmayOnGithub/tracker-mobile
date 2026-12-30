import { useEffect, useState } from 'react'
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { MOTION_DURATIONS, getEffectiveDuration } from '@/shared/interaction/motion'
import { useTheme } from '@/theme/ThemeContext'
import { radius } from '@/theme/tokens'

export interface ProgressBarProps {
  /** Progress value between 0 and 1 (values outside 0..1 are clamped). */
  progress: number
  height?: number
  color?: string
  trackColor?: string
  style?: StyleProp<ViewStyle>
}

export function ProgressBar({
  progress,
  height = 8,
  color,
  trackColor,
  style,
}: ProgressBarProps) {
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0))
  const [anim] = useState(() => new Animated.Value(clamped))

  useEffect(() => {
    Animated.timing(anim, {
      toValue: clamped,
      duration: getEffectiveDuration(MOTION_DURATIONS.standard, isReduceMotion, animationsEnabled),
      useNativeDriver: false,
    }).start()
  }, [anim, clamped, isReduceMotion, animationsEnabled])

  const widthInterpolate = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  })

  return (
    <View
      style={[
        styles.track,
        {
          height,
          borderRadius: radius.full,
          backgroundColor: trackColor ?? colors.surfaceRaised,
        },
        style,
      ]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
    >
      <Animated.View
        style={[
          styles.fill,
          {
            width: widthInterpolate,
            borderRadius: radius.full,
            backgroundColor: color ?? (clamped >= 1 ? colors.success : colors.primary),
          },
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
})
