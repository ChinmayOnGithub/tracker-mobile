import { useState } from 'react'
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import {
  MOTION_DURATIONS,
  MOTION_EASINGS,
  getEffectiveDuration,
  getEffectivePressScale,
} from '@/shared/interaction/motion'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography } from '@/theme/tokens'

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'ghost' | 'outline'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps {
  label: string
  onPress: () => void
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  labelStyle?: StyleProp<TextStyle>
  accessibilityLabel?: string
  accessibilityHint?: string
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  style,
  labelStyle,
  accessibilityLabel,
  accessibilityHint,
}: ButtonProps) {
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const [scaleAnim] = useState(() => new Animated.Value(1))
  const isDisabled = disabled || loading

  const animatePress = (toValue: number) => {
    Animated.timing(scaleAnim, {
      toValue,
      duration: getEffectiveDuration(MOTION_DURATIONS.fast, isReduceMotion, animationsEnabled),
      easing: MOTION_EASINGS.standard,
      useNativeDriver: true,
    }).start()
  }

  const variantStyle =
    variant === 'secondary'
      ? {
          backgroundColor: colors.secondaryContainer,
          borderColor: colors.outlineVariant,
          borderWidth: 1,
        }
      : variant === 'destructive'
      ? { backgroundColor: colors.error }
      : variant === 'ghost'
      ? { backgroundColor: 'transparent' }
      : variant === 'outline'
      ? { backgroundColor: 'transparent', borderColor: colors.outline, borderWidth: 1 }
      : { backgroundColor: colors.primary }

  const pressedStyle =
    variant === 'secondary'
      ? { backgroundColor: colors.surfaceContainerHighest }
      : variant === 'destructive'
      ? { opacity: 0.85 }
      : variant === 'ghost'
      ? { backgroundColor: colors.primaryContainer }
      : variant === 'outline'
      ? { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.onSurfaceVariant }
      : { backgroundColor: colors.primaryHover }

  const sizeStyle =
    size === 'sm' ? styles.size_sm : size === 'lg' ? styles.size_lg : styles.size_md

  const labelColor =
    variant === 'primary'
      ? colors.onPrimary
      : variant === 'destructive'
      ? colors.onError
      : variant === 'secondary'
      ? colors.onSecondaryContainer
      : variant === 'ghost'
      ? colors.primary
      : colors.onSurface

  const labelSizeStyle =
    size === 'sm'
      ? styles.label_size_sm
      : size === 'lg'
      ? styles.label_size_lg
      : styles.label_size_md

  return (
    <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
      <Pressable
        accessibilityHint={accessibilityHint}
        accessibilityLabel={accessibilityLabel || label}
        accessibilityRole="button"
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        disabled={isDisabled}
        onPress={onPress}
        onPressIn={() => {
          if (!isDisabled) animatePress(getEffectivePressScale(isReduceMotion, animationsEnabled))
        }}
        onPressOut={() => animatePress(1)}
        style={({ pressed }) => [
          styles.base,
          variantStyle,
          sizeStyle,
          pressed && !isDisabled && pressedStyle,
          isDisabled && styles.disabled,
          style,
        ]}
      >
        {loading ? (
          <ActivityIndicator
            color={
              variant === 'ghost'
                ? colors.primary
                : variant === 'secondary'
                  ? colors.onSecondaryContainer
                  : colors.onPrimary
            }
            size="small"
          />
        ) : (
          <Text style={[styles.label, { color: labelColor }, labelSizeStyle, labelStyle]}>
            {label}
          </Text>
        )}
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    minHeight: layout.minTouchTarget,
  },
  size_sm: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    minHeight: 36,
  },
  size_md: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: layout.minTouchTarget,
  },
  size_lg: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 56,
  },
  label: {
    fontWeight: '700',
    textAlign: 'center',
  },
  label_size_sm: {
    fontSize: typography.sm.fontSize,
    lineHeight: typography.sm.lineHeight,
  },
  label_size_md: {
    fontSize: typography.base.fontSize,
    lineHeight: typography.base.lineHeight,
  },
  label_size_lg: {
    fontSize: typography.md.fontSize,
    lineHeight: typography.md.lineHeight,
  },
  disabled: {
    opacity: 0.5,
  },
})