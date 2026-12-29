import { useEffect, useState } from 'react'
import { Animated, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { useTheme } from '@/theme/ThemeContext'
import { radius, spacing } from '@/theme/tokens'

export interface SkeletonBoxProps {
  width?: DimensionValue
  height?: number
  borderRadius?: number
  style?: StyleProp<ViewStyle>
}

export function SkeletonBox({
  width = '100%',
  height = 16,
  borderRadius = radius.sm,
  style,
}: SkeletonBoxProps) {
  const { colors } = useTheme()
  const { isReduceMotion } = useInteractionSettings()
  const [pulse] = useState(() => new Animated.Value(0.55))

  useEffect(() => {
    if (isReduceMotion) {
      pulse.setValue(0.6)
      return
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.9,
          duration: 650,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 650,
          useNativeDriver: true,
        }),
      ])
    )
    loop.start()
    return () => loop.stop()
  }, [isReduceMotion, pulse])

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: colors.surfaceRaised,
          opacity: pulse,
        },
        style,
      ]}
    />
  )
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  const { colors } = useTheme()
  return (
    <View style={styles.list}>
      {Array.from({ length: rows }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SkeletonBox width="58%" height={16} />
          <SkeletonBox width="85%" height={12} />
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  list: {
    gap: spacing.sm,
  },
  card: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.xs,
  },
})
