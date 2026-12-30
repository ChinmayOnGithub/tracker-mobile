import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TrackerIcon } from '@/components/TrackerIcon'
import {
  MORE_MODULES,
  type MoreDestination,
  type MoreModuleItem,
} from '@/navigation/bottomNavConfig'
import { createSheetTiming } from '@/shared/interaction/animationPresets'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography, type ThemeColors } from '@/theme/tokens'

export interface MoreModulesSheetProps {
  visible: boolean
  activeSegment?: string
  onClose: () => void
  onNavigate: (destination: MoreDestination) => void
}

export function MoreModulesSheet({
  visible,
  activeSegment,
  onClose,
  onNavigate,
}: MoreModulesSheetProps) {
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const styles = useMemo(() => createStyles(colors), [colors])
  const [rendered, setRendered] = useState(visible)
  const [comingSoonMessage, setComingSoonMessage] = useState<string | null>(null)
  const [slideAnim] = useState(() => new Animated.Value(visible ? 1 : 0))
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingDestinationRef = useRef<MoreDestination | null>(null)
  const onNavigateRef = useRef(onNavigate)
  useEffect(() => {
    onNavigateRef.current = onNavigate
  }, [onNavigate])

  useEffect(() => {
    if (visible) {
      pendingDestinationRef.current = null
      setRendered(true)
      setComingSoonMessage(null)
      createSheetTiming(slideAnim, 1, isReduceMotion, animationsEnabled).start()
    } else if (rendered) {
      createSheetTiming(slideAnim, 0, isReduceMotion, animationsEnabled).start(({ finished }) => {
        if (finished) {
          setRendered(false)
          setComingSoonMessage(null)
          const pending = pendingDestinationRef.current
          pendingDestinationRef.current = null
          if (pending) {
            onNavigateRef.current(pending)
          }
        }
      })
    }
  }, [visible, rendered, slideAnim, isReduceMotion, animationsEnabled])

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
    if (item.implemented && item.destination) {
      // Ignore duplicate taps while already closing toward a destination.
      if (pendingDestinationRef.current) return
      pendingDestinationRef.current = item.destination
      onClose()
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

  const sheetTranslateY =
    !animationsEnabled || isReduceMotion
      ? 0
      : slideAnim.interpolate({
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
        <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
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
              backgroundColor: colors.surfaceContainerLow,
              borderTopColor: colors.outlineVariant,
              paddingBottom: Math.max(insets.bottom, 12) + spacing.md,
              transform: [{ translateY: sheetTranslateY }],
            },
          ]}
        >
          <View style={styles.handleWrap}>
            <View style={[styles.handle, { backgroundColor: colors.outlineVariant }]} />
          </View>

          <View style={[styles.headerRow, { borderBottomColor: colors.outlineVariant }]}>
            <View>
              <Text style={styles.title}>More Modules</Text>
              <Text style={styles.subtitle}>
                Long press muted modules to view status
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close More menu"
              accessibilityRole="button"
              onPress={onClose}
              style={styles.closeButton}
            >
              <TrackerIcon name="close" size="sm" color={colors.text} />
            </Pressable>
          </View>

          {comingSoonMessage ? (
            <View accessibilityLiveRegion="polite" style={styles.noticeBanner}>
              <TrackerIcon name="clock" size="xs" color={colors.primary} />
              <Text style={styles.noticeText}>{comingSoonMessage}</Text>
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
                      backgroundColor: isActive
                        ? colors.primaryContainer
                        : isDisabled
                          ? colors.surfaceContainerLowest
                          : colors.surfaceContainerHigh,
                      borderColor: isActive
                        ? colors.primary
                        : isDisabled
                          ? colors.outlineVariant
                          : colors.outline,
                      opacity: pressed && !isDisabled ? 0.85 : 1,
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
                            ? colors.surfaceContainer
                            : colors.primaryContainer,
                      },
                    ]}
                  >
                    <TrackerIcon
                      name={item.icon}
                      size="sm"
                      color={
                        isActive
                          ? colors.onPrimary
                          : isDisabled
                            ? colors.onSurfaceVariant
                            : colors.onPrimaryContainer
                      }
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
                        { color: isDisabled ? colors.textSubtle : colors.textMuted },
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

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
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
      backgroundColor: colors.scrim,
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
      color: colors.text,
      fontSize: typography.md.fontSize,
      fontWeight: '800',
    },
    subtitle: {
      color: colors.textMuted,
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
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.border,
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
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.primary,
    },
    noticeText: {
      flex: 1,
      color: colors.text,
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
}
