import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { TrackerIcon, type TrackerIconName } from '@/components/TrackerIcon'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography } from '@/theme/tokens'

interface SettingsRowProps {
  icon: TrackerIconName
  iconColor?: string
  title: string
  subtitle?: string
  badge?: string
  onPress: () => void
  showDivider?: boolean
}

export function SettingsRow({
  icon,
  iconColor,
  title,
  subtitle,
  badge,
  onPress,
  showDivider = true,
}: SettingsRowProps) {
  const { colors } = useTheme()
  const tint = iconColor ?? colors.primary

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={[
        styles.row,
        showDivider && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.outlineVariant,
        },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: `${tint}1E` }]}>
        <TrackerIcon name={icon} size="sm" color={tint} />
      </View>
      <View style={styles.copy}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.onSurface }]} numberOfLines={1}>
            {title}
          </Text>
          {badge ? (
            <View style={[styles.badge, { backgroundColor: colors.warningSubtle }]}>
              <Text style={[styles.badgeText, { color: colors.warning }]}>{badge}</Text>
            </View>
          ) : null}
        </View>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: colors.onSurfaceVariant }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <TrackerIcon name="chevron-right" size="sm" color={colors.onSurfaceVariant} />
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: typography.md.fontSize,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: typography.xs.fontSize,
  },
  badge: {
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
})
