import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { ComponentProps } from 'react'
import type { Tabs } from 'expo-router'
import { TrackerIcon } from '@/components/TrackerIcon'
import {
  HIDDEN_TAB_ROUTES,
  PRIMARY_TABS,
  TAB_ICON_SIZE,
  computeTabBarLayout,
  dispatchTabBarPress,
} from '@/navigation/bottomNavConfig'
import { HapticsService } from '@/shared/interaction/haptics'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { useTheme } from '@/theme/ThemeContext'
import { layout } from '@/theme/tokens'
import { appEvents } from '@/utils/events'

type ExpoBottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0]

export interface TrackerTabBarProps extends ExpoBottomTabBarProps {
  moreOpen: boolean
  onOpenMore: () => void
}

export function TrackerTabBar({
  state,
  emitter,
  navigateToTab,
  insets: navInsets,
  moreOpen,
  onOpenMore,
}: TrackerTabBarProps) {
  const safeInsets = useSafeAreaInsets()
  const { colors } = useTheme()
  const { settings } = useInteractionSettings()

  // React Navigation passes `insets` alongside SafeAreaProvider; take max so
  // bottom system gesture/button navigation inset is never double-added or missed.
  const bottomInset = Math.max(safeInsets.bottom, navInsets?.bottom ?? 0)
  const metrics = computeTabBarLayout(bottomInset)

  const activeRoute = state.routes[state.index]
  const activeRouteName = activeRoute?.name ?? 'index'
  const isMoreHighlighted = moreOpen || HIDDEN_TAB_ROUTES.has(activeRouteName)

  const handleRoutePress = (routeName: string) => {
    if (activeRouteName === routeName && settings.doubleTapTabToTop) {
      HapticsService.selection()
      appEvents.emit('tab:scrollToTop', routeName)
    }
    dispatchTabBarPress({
      routes: state.routes,
      activeRouteName,
      targetRouteName: routeName,
      emitter,
      navigateToTab,
    })
  }

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.container,
        {
          height: metrics.height,
          paddingTop: metrics.paddingTop,
          paddingBottom: metrics.paddingBottom,
          paddingLeft: Math.max(safeInsets.left, 4),
          paddingRight: Math.max(safeInsets.right, 4),
          backgroundColor: colors.surfaceContainerLow,
          borderTopColor: colors.outlineVariant,
        },
      ]}
    >
      {PRIMARY_TABS.map((tab) => {
        if (tab.kind === 'search') {
          const isSearchActive = activeRouteName === 'search'
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSearchActive }}
              accessibilityLabel="Search tab"
              onPress={() => handleRoutePress('search')}
              style={({ pressed }) => [
                styles.tabSlot,
                styles.searchSlot,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.searchOrb,
                  {
                    backgroundColor: colors.primary,
                    borderColor: colors.surfaceContainerLow,
                    shadowColor: colors.primary,
                  },
                ]}
              >
                {/* Specular highlight matching Web's raised shiny center Search orb */}
                <View style={styles.searchSheen} pointerEvents="none" />
                <View
                  style={[
                    styles.searchInnerRim,
                    { borderColor: isSearchActive ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.32)' },
                  ]}
                  pointerEvents="none"
                />
                <TrackerIcon name="search" size={TAB_ICON_SIZE - 1} color={colors.onPrimary} strokeWidth={2.3} />
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
                maxFontSizeMultiplier={1.3}
                style={[
                  styles.label,
                  styles.searchLabel,
                  { color: isSearchActive ? colors.primary : colors.onSurfaceVariant },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          )
        }

        const isFocused =
          tab.kind === 'more' ? isMoreHighlighted : activeRouteName === tab.key
        const tintColor = isFocused ? colors.onSecondaryContainer : colors.onSurfaceVariant
        const labelColor = isFocused ? colors.onSurface : colors.onSurfaceVariant

        return (
          <Pressable
            key={tab.key}
            accessibilityRole={tab.kind === 'more' ? 'button' : 'tab'}
            accessibilityState={{ selected: isFocused }}
            accessibilityLabel={tab.kind === 'more' ? 'More modules' : `${tab.label} tab`}
            onPress={() => {
              if (tab.kind === 'more') {
                onOpenMore()
              } else {
                handleRoutePress(tab.key)
              }
            }}
            style={({ pressed }) => [styles.tabSlot, pressed && styles.pressed]}
          >
            <View
              style={[
                styles.iconIndicator,
                isFocused && { backgroundColor: colors.secondaryContainer },
              ]}
            >
              <TrackerIcon name={tab.icon} size={TAB_ICON_SIZE} color={tintColor} />
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              maxFontSizeMultiplier={1.3}
              style={[styles.label, { color: labelColor }]}
            >
              {tab.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'visible',
  },
  tabSlot: {
    flex: 1,
    minHeight: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  iconIndicator: {
    minWidth: 44,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchSlot: {
    overflow: 'visible',
    justifyContent: 'flex-end',
  },
  searchOrb: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginTop: -20,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 10,
  },
  searchSheen: {
    position: 'absolute',
    top: 2,
    left: 6,
    right: 6,
    height: 17,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  searchInnerRim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 21,
    borderWidth: 1,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  searchLabel: {
    marginTop: 1,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
})
