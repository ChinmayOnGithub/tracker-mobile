import { useState } from 'react'
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography } from '@/theme/tokens'

export interface InputProps extends TextInputProps {
  label?: string
  error?: string | null
  helperText?: string
  containerStyle?: StyleProp<ViewStyle>
  inputStyle?: StyleProp<TextStyle>
  rightAccessory?: React.ReactNode
}

export function Input({
  label,
  error,
  helperText,
  containerStyle,
  inputStyle,
  secureTextEntry,
  rightAccessory,
  onFocus,
  onBlur,
  ...rest
}: InputProps) {
  const { colors } = useTheme()
  const [focused, setFocused] = useState(false)

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <Text style={[styles.label, { color: colors.onSurface }]}>{label}</Text> : null}
      <View
        style={[
          styles.inputRow,
          {
            backgroundColor: colors.surfaceContainerHigh,
            borderColor: error ? colors.error : focused ? colors.primary : colors.outline,
          },
        ]}
      >
        <TextInput
          accessibilityLabel={label ?? rest.placeholder}
          onBlur={(e) => {
            setFocused(false)
            onBlur?.(e)
          }}
          onFocus={(e) => {
            setFocused(true)
            onFocus?.(e)
          }}
          placeholderTextColor={colors.onSurfaceVariant}
          secureTextEntry={secureTextEntry}
          style={[styles.input, { color: colors.onSurface }, inputStyle]}
          {...rest}
        />
        {rightAccessory ? (
          <View style={styles.accessory}>{rightAccessory}</View>
        ) : null}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={[styles.errorText, { color: colors.error }]}>
          {error}
        </Text>
      ) : helperText ? (
        <Text style={[styles.helperText, { color: colors.onSurfaceVariant }]}>{helperText}</Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  label: {
    fontSize: typography.sm.fontSize,
    lineHeight: typography.sm.lineHeight,
    fontWeight: '600',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.md,
    minHeight: layout.minTouchTarget,
  },
  input: {
    flex: 1,
    fontSize: typography.base.fontSize,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  accessory: {
    paddingRight: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorText: {
    fontSize: typography.xs.fontSize,
    lineHeight: typography.xs.lineHeight,
    fontWeight: '500',
  },
  helperText: {
    fontSize: typography.xs.fontSize,
    lineHeight: typography.xs.lineHeight,
  },
})
