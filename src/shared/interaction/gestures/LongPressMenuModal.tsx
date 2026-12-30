import { useEffect } from 'react'
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { TrackerIcon, type TrackerIconName } from '@/components/TrackerIcon'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography } from '@/theme/tokens'
import { useInteractionSettings } from '../interactionSettings'
import { getModalAnimationType } from '../motion'
import { HapticsService } from '../haptics'

export interface LongPressMenuItem {
  key: string
  label: string
  icon: TrackerIconName
  destructive?: boolean
  onPress: () => void
}

interface LongPressMenuModalProps {
  visible: boolean
  title: string
  subtitle?: string
  items: LongPressMenuItem[]
  onClose: () => void
}

export function LongPressMenuModal({
  visible,
  title,
  subtitle,
  items,
  onClose,
}: LongPressMenuModalProps) {
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()

  useEffect(() => {
    if (visible) {
      HapticsService.triggerAction('longPress')
    }
  }, [visible])

  return (
    <Modal
      visible={visible}
      transparent
      animationType={getModalAnimationType(isReduceMotion, animationsEnabled, 'fade')}
      onRequestClose={onClose}
    >
      <Pressable style={[styles.overlay, { backgroundColor: colors.scrim }]} onPress={onClose}>
        <Pressable
          style={[
            styles.sheet,
            { backgroundColor: colors.surfaceContainerLow, borderColor: colors.outlineVariant },
          ]}
          onPress={(e) => e.stopPropagation?.()}
        >
          <View style={[styles.header, { borderBottomColor: colors.outlineVariant }]}>
            <Text style={[styles.title, { color: colors.onSurface }]} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={[styles.subtitle, { color: colors.onSurfaceVariant }]} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>

          {items.map((item) => {
            const color = item.destructive ? colors.danger : colors.text
            return (
              <TouchableOpacity
                key={item.key}
                onPress={() => {
                  onClose()
                  item.onPress()
                }}
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel={item.label}
              >
                <TrackerIcon
                  name={item.icon}
                  size="sm"
                  color={item.destructive ? colors.error : colors.onSurfaceVariant}
                />
                <Text style={[styles.rowLabel, { color }]}>{item.label}</Text>
              </TouchableOpacity>
            )
          })}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: 1,
    padding: spacing.md,
    paddingBottom: spacing.xl,
    gap: 4,
  },
  header: {
    paddingBottom: spacing.sm,
    marginBottom: spacing.xs,
    borderBottomWidth: 1,
    gap: 2,
  },
  title: {
    fontSize: typography.md.fontSize,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: typography.xs.fontSize,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: layout.minTouchTarget,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  rowLabel: {
    fontSize: typography.md.fontSize,
    fontWeight: '600',
  },
})
