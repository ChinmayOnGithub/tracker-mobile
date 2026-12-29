import { useEffect, useRef, type ComponentRef, type PropsWithChildren, type ReactNode } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { SafeAreaView, type Edge } from 'react-native-safe-area-context'
import { HapticsService } from '@/shared/interaction/haptics'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { useTheme } from '@/theme/ThemeContext'
import { appEvents } from '@/utils/events'
import { spacing } from '@/theme/tokens'

export interface ScreenProps extends PropsWithChildren {
  scrollable?: boolean
  refreshing?: boolean
  onRefresh?: () => void
  scrollToTopRoute?: string
  edges?: Edge[]
  style?: StyleProp<ViewStyle>
  contentContainerStyle?: StyleProp<ViewStyle>
  header?: ReactNode
  footer?: ReactNode
}

export function Screen({
  children,
  scrollable = true,
  refreshing = false,
  onRefresh,
  scrollToTopRoute,
  edges = ['top', 'left', 'right'],
  style,
  contentContainerStyle,
  header,
  footer,
}: ScreenProps) {
  const { colors } = useTheme()
  const { isReduceMotion } = useInteractionSettings()
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null)

  useEffect(() => {
    if (!scrollable || !scrollToTopRoute) return
    return appEvents.on('tab:scrollToTop', (routeName) => {
      if (routeName === scrollToTopRoute) {
        scrollRef.current?.scrollTo({ y: 0, animated: !isReduceMotion })
      }
    })
  }, [isReduceMotion, scrollToTopRoute, scrollable])

  const handleRefresh = onRefresh
    ? () => {
        HapticsService.triggerAction('pullToRefresh')
        onRefresh()
      }
    : undefined

  const content = scrollable ? (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={[styles.content, contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        handleRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.content, contentContainerStyle]}>{children}</View>
  )

  return (
    <SafeAreaView edges={edges} style={[styles.safe, { backgroundColor: colors.background }, style]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboard}
      >
        {header}
        {content}
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  keyboard: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    padding: spacing.md,
    paddingBottom: spacing.xl + 16,
    gap: spacing.md,
  },
})