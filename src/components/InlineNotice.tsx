import { useMemo } from 'react'
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { Button } from './Button'
import { TrackerIcon, type TrackerIconName } from './TrackerIcon'
import { useTheme } from '@/theme/ThemeContext'
import { radius, spacing, typography, type ThemeColors } from '@/theme/tokens'

export type InlineNoticeTone = 'info' | 'warning' | 'danger' | 'success'

export interface InlineNoticeProps {
  tone?: InlineNoticeTone
  title: string
  message?: string
  actionLabel?: string
  onAction?: () => void
  style?: StyleProp<ViewStyle>
}

export function InlineNotice({
  tone = 'warning',
  title,
  message,
  actionLabel,
  onAction,
  style,
}: InlineNoticeProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])

  const palette = useMemo((): {
    bg: string
    border: string
    accent: string
    icon: TrackerIconName
  } => {
    switch (tone) {
      case 'danger':
        return {
          bg: colors.dangerSubtle,
          border: colors.danger,
          accent: colors.danger,
          icon: 'alert-triangle',
        }
      case 'success':
        return {
          bg: colors.successSubtle,
          border: colors.success,
          accent: colors.success,
          icon: 'check',
        }
      case 'info':
        return {
          bg: colors.skySubtle,
          border: colors.sky,
          accent: colors.sky,
          icon: 'clock',
        }
      default:
        return {
          bg: colors.warningSubtle,
          border: colors.warning,
          accent: colors.warning,
          icon: 'alert-triangle',
        }
    }
  }, [tone, colors])

  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : 'text'}
      style={[
        styles.container,
        { backgroundColor: palette.bg, borderColor: palette.border },
        style,
      ]}
    >
      <View style={styles.row}>
        <TrackerIcon name={palette.icon} size="xs" color={palette.accent} />
        <View style={styles.copy}>
          <Text style={[styles.title, { color: palette.accent }]}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
        </View>
        {actionLabel && onAction ? (
          <Button
            label={actionLabel}
            onPress={onAction}
            size="sm"
            variant="outline"
          />
        ) : null}
      </View>
    </View>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.sm + 2,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    copy: {
      flex: 1,
      gap: 2,
    },
    title: {
      fontSize: typography.xs.fontSize,
      lineHeight: typography.xs.lineHeight,
      fontWeight: '800',
    },
    message: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      lineHeight: typography.xs.lineHeight,
      fontWeight: '500',
    },
  })
}
