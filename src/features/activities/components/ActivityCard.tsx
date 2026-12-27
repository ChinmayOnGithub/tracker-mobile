import { useMemo } from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import type { ActivityTemplate } from '@/api/client'
import { Card } from '@/components/Card'
import { TrackerIcon } from '@/components/TrackerIcon'
import { ActivitySymbolBadge } from './ActivitySymbolBadge'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import { formatMoneyAmount } from '../activity-report'

interface ActivityCardProps {
  template: ActivityTemplate
  onPress: (template: ActivityTemplate) => void
  onOpenMenu: (template: ActivityTemplate) => void
  onLongPress?: (template: ActivityTemplate) => void
  selectionMode?: boolean
  isSelected?: boolean
  onToggleSelect?: (id: string) => void
  lastDaysAgo?: number | null
}

export function ActivityCard({
  template,
  onPress,
  onOpenMenu,
  onLongPress,
  selectionMode = false,
  isSelected = false,
  onToggleSelect,
  lastDaysAgo,
}: ActivityCardProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const isArchived = !template.isActive

  const handleCardPress = () => {
    if (selectionMode && onToggleSelect) {
      onToggleSelect(template.id)
      return
    }
    onPress(template)
  }

  return (
    <Card
      style={[
        styles.card,
        isArchived && styles.cardArchived,
        isSelected && { borderColor: colors.primary, borderWidth: 1.5 },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={handleCardPress}
        onLongPress={() => onLongPress?.(template)}
        style={styles.cardRow}
        accessibilityRole="button"
        accessibilityLabel={`${template.name}, ${template.category}, ${
          isArchived ? 'archived' : 'active'
        }`}
      >
        {selectionMode ? (
          <View
            style={[
              styles.checkbox,
              isSelected && {
                backgroundColor: colors.primary,
                borderColor: colors.primary,
              },
            ]}
          >
            {isSelected ? (
              <TrackerIcon name="check" size="xs" color={colors.white} />
            ) : null}
          </View>
        ) : null}

        <ActivitySymbolBadge
          symbol={template.icon}
          color={template.color}
          size="md"
        />

        <View style={styles.copy}>
          <View style={styles.titleRow}>
            <Text style={styles.name} numberOfLines={1}>
              {template.name}
            </Text>
            {isArchived ? (
              <View style={styles.archivedBadge}>
                <Text style={styles.archivedBadgeText}>ARCHIVED</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.meta} numberOfLines={1}>
            {template.category.toUpperCase()} · {template.recurrenceType.toUpperCase()}
            {typeof template.amount === 'number' && template.amount > 0
              ? ` · ₹${formatMoneyAmount(template.amount)}`
              : ''}
            {typeof lastDaysAgo === 'number'
              ? ` · ${lastDaysAgo === 0 ? 'Logged today' : `Last ${lastDaysAgo}d ago`}`
              : ''}
          </Text>

          {template.notes ? (
            <Text style={styles.notes} numberOfLines={1}>
              {template.notes}
            </Text>
          ) : null}
        </View>

        {!selectionMode ? (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation?.()
              onOpenMenu(template)
            }}
            style={styles.menuBtn}
            accessibilityRole="button"
            accessibilityLabel={`More actions for ${template.name}`}
            hitSlop={8}
          >
            <TrackerIcon name="more-horizontal" size="sm" color={colors.textMuted} />
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>
    </Card>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      padding: spacing.md,
    },
    cardArchived: {
      opacity: 0.78,
    },
    cardRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minTouchTarget,
    },
    checkbox: {
      width: 24,
      height: 24,
      borderRadius: 7,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center',
    },
    copy: {
      flex: 1,
      gap: 3,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    name: {
      flexShrink: 1,
      color: colors.text,
      fontSize: typography.md.fontSize,
      lineHeight: typography.md.lineHeight,
      fontWeight: '700',
    },
    archivedBadge: {
      backgroundColor: `${colors.warning}22`,
      borderRadius: radius.sm,
      paddingHorizontal: 6,
      paddingVertical: 1,
    },
    archivedBadgeText: {
      color: colors.warning,
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 0.4,
    },
    meta: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    notes: {
      color: colors.textSubtle,
      fontSize: typography.xs.fontSize,
    },
    menuBtn: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
    },
  })
}
