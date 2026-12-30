import type { PropsWithChildren } from 'react'
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { useTheme } from '@/theme/ThemeContext'
import { md3Elevation, radius, spacing } from '@/theme/tokens'

export type CardVariant = 'outlined' | 'elevated' | 'filled'

export interface CardProps extends PropsWithChildren {
  style?: StyleProp<ViewStyle>
  variant?: CardVariant
  onPress?: () => void
  disabled?: boolean
  accessibilityLabel?: string
  accessibilityHint?: string
}

export function Card({
  children,
  style,
  variant = 'outlined',
  onPress,
  disabled,
  accessibilityLabel,
  accessibilityHint,
}: CardProps) {
  const { colors } = useTheme()

  const variantStyle: ViewStyle =
    variant === 'elevated'
      ? {
          backgroundColor: colors.surfaceContainerLow,
          borderColor: 'transparent',
          borderWidth: 0,
          ...md3Elevation.level1,
          shadowColor: colors.shadow,
        }
      : variant === 'filled'
        ? {
            backgroundColor: colors.surfaceContainerHighest,
            borderColor: 'transparent',
            borderWidth: 0,
          }
        : {
            backgroundColor: colors.surfaceContainer,
            borderColor: colors.outlineVariant,
          }

  if (onPress) {
    return (
      <Pressable
        accessibilityHint={accessibilityHint}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.card,
          variantStyle,
          pressed && { backgroundColor: colors.surfaceContainerHigh },
          styles.interactive,
          disabled && styles.disabled,
          style,
        ]}
      >
        {children}
      </Pressable>
    )
  }

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      style={[styles.card, variantStyle, style]}
    >
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  interactive: {
    minHeight: 48,
  },
  disabled: {
    opacity: 0.5,
  },
})