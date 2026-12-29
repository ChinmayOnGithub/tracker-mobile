import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '@/theme/ThemeContext'
import { radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import { Button } from './Button'

export interface ErrorViewProps {
  message: string
  title?: string
  onRetry?: () => void
}

export function ErrorView({
  message,
  title = 'Something went wrong',
  onRetry,
}: ErrorViewProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])

  return (
    <View accessibilityRole="alert" style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      {onRetry ? (
        <Button
          label="Retry"
          onPress={onRetry}
          size="sm"
          style={styles.button}
          variant="secondary"
        />
      ) : null}
    </View>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.errorContainer,
      borderColor: colors.error,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.md,
      gap: spacing.xs,
    },
    title: {
      color: colors.onErrorContainer,
      fontSize: typography.sm.fontSize,
      lineHeight: typography.sm.lineHeight,
      fontWeight: '700',
    },
    message: {
      color: colors.onErrorContainer,
      fontSize: typography.xs.fontSize,
      lineHeight: typography.xs.lineHeight,
    },
    button: {
      marginTop: spacing.xs,
      alignSelf: 'flex-start',
    },
  })
}
