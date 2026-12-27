import { useEffect, useRef, useState } from 'react'
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import type { Href } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TrackerIcon } from '@/components/TrackerIcon'
import { MORE_MODULES, type MoreModuleItem } from '@/navigation/bottomNavConfig'
import { useTheme } from '@/theme/ThemeContext'
import { radius, spacing, layout, typography } from '@/theme/tokens'

export interface MoreModulesSheetProps {
  visible: boolean
  activeSegment?: string
  onClose: () => void
  onNavigate: (route: Href) => void
}

export function MoreModulesSheet({
  visible,
  activeSegment,
  onClose,
  onNavigate,
}: MoreModulesSheetProps) {
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const [rendered, setRendered] = useState(visible)
  const [comingSoonMessage, setComingSoonMessage] = useState<string | null>(null)
  const [slideAnim] = useState(() => new Animated.Value(visible ? 1 : 0))
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (visible) {
      setRendered(true)
      setComingSoonMessage(null)
      Animated.spring(slideAnim, {
        toValue: 1,
        useNativeDriver: true,
        damping: 22,
        stiffness: 240,
      }).start()
    } else if (rendered) {
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setRendered(false)
          setComingSoonMessage(null)
        }
      })
    }
  }, [visible, rendered, slideAnim])

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    }
  }, [])

  const showNotice = (message: string) => {
    setComingSoonMessage(message)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => {
      setComingSoonMessage(null)
    }, 2600)
  }

  const handlePressModule = (item: MoreModuleItem) => {
    if (item.implemented && item.route) {
      onClose()
      onNavigate(item.route)
      return
    }
    showNotice(`${item.label}: long press to check availability — Coming soon`)
  }

  const handleLongPressModule = (item: MoreModuleItem) => {
    if (!item.implemented) {
      showNotice(`${item.label} — Coming soon to mobile`)
    }
  }

  if (!rendered) return null

  const backdropOpacity = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  })

  const sheetTranslateY = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [340, 0],
  })

  return (
    <Modal
      visible={rendered}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Animated.View
          style={[
            styles.backdrop,
            { opacity: backdropOpacity },
          ]}
        >
          <Pressable
            accessibilityLabel="Close More modules menu"
            accessibilityRole="button"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 12) + spacing.md,
              transform: [{ translateY: sheetTranslateY }],
            },
          ]}
        >
          <View style={styles.handleWrap}>
            <View style={[styles.handle, { backgroundColor: colors.border }]} />
          </View>

          <View style={[styles.headerRow, { borderBottomColor: colors.border }]}>
            <View>
              <Text style={[styles.title, { color: colors.text }]}>More Modules</Text>
              <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                Long press muted modules to view status
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close More menu"
              accessibilityRole="button"
              onPress={onClose}
              style={[
                styles.closeButton,
                { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
              ]}
            >
              <TrackerIcon name="close" size="sm" color={colors.text} />
            </Pressable>
          </View>

          {comingSoonMessage ? (
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.noticeBanner,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.primary,
                },
              ]}
            >
              <TrackerIcon name="clock" size="xs" color={colors.primary} />
              <Text style={[styles.noticeText, { color: colors.text }]}>
                {comingSoonMessage}
              </Text>
            </View>
          ) : null}

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.grid}
          >
            {MORE_MODULES.map((item) => {
              const isActive = item.implemented && item.activeSegment === activeSegment
              const isDisabled = !item.implemented

              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isDisabled, selected: isActive }}
                  accessibilityLabel={
                    isDisabled
                      ? `${item.label}, coming soon, long press for details`
                      : `Open ${item.label}`
                  }
                  onPress={() => handlePressModule(item)}
                  onLongPress={() => handleLongPressModule(item)}
                  delayLongPress={320}
                  style={({ pressed }) => [
                    styles.moduleCard,
                    {
                      backgroundColor: isActive ? colors.primarySubtle : colors.surfaceRaised,
                      borderColor: isActive ? colors.primary : colors.border,
                      opacity: isDisabled ? 0.48 : pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.iconWell,
                      {
                        backgroundColor: isActive
                          ? colors.primary
                          : isDisabled
                            ? colors.surface
                            : colors.primarySubtle,
                      },
                    ]}
                  >
                    <TrackerIcon
                      name={item.icon}
                      size="sm"
                      color={isActive ? colors.white : isDisabled ? colors.textSubtle : colors.primary}
                      disabled={isDisabled}
                    />
                  </View>

                  <View style={styles.moduleCopy}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.moduleLabel,
                        { color: isDisabled ? colors.textMuted : colors.text },
                      ]}
                    >
                      {item.label}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.moduleDesc,
                        { color: colors.textMuted },
                      ]}
                    >
                      {isDisabled ? 'Coming soon' : item.description}
                    </Text>
                  </View>
                </Pressable>
              )
            })}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.52)',
  },
  sheet: {
    borderTopLeftRadius: radius.lg + 8,
    borderTopRightRadius: radius.lg + 8,
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    maxHeight: '72%',
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: radius.full,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: typography.md.fontSize,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: typography.xs.fontSize,
    marginTop: 2,
  },
  closeButton: {
    minWidth: layout.minTouchTarget,
    minHeight: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 3,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  noticeText: {
    flex: 1,
    fontSize: typography.xs.fontSize,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  moduleCard: {
    width: '48%',
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  iconWell: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleCopy: {
    flex: 1,
    gap: 2,
  },
  moduleLabel: {
    fontSize: typography.sm.fontSize,
    fontWeight: '700',
  },
  moduleDesc: {
    fontSize: 10,
    fontWeight: '500',
  },
})
