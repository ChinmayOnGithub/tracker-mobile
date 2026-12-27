import { useMemo } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '@/theme/ThemeContext'
import { spacing, typography, type ThemeColors } from '@/theme/tokens'

export interface LoadingStateProps {
  message?: string
}

export function LoadingState({ message = 'Loading...' }: LoadingStateProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])

  return (
    <View
      accessibilityLabel={message}
      accessibilityRole="progressbar"
      style={styles.container}
    >
      <ActivityIndicator color={colors.primary} size="large" />
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
      gap: spacing.md,
    },
    message: {
      color: colors.textMuted,
      fontSize: typography.sm.fontSize,
      lineHeight: typography.sm.lineHeight,
    },
  })
}
