import { useCallback, useEffect, useState } from 'react'
import { AppState, View } from 'react-native'
import { Tabs, useRouter, useSegments } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import { AnimatedTopDateBar } from '@/components/AnimatedTopDateBar'
import { MoreModulesSheet } from '@/components/MoreModulesSheet'
import { TrackerTabBar } from '@/components/TrackerTabBar'
import { navigateToMoreDestination } from '@/navigation/bottomNavConfig'
import { DateProvider } from '@/context/DateContext'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { useTheme } from '@/theme/ThemeContext'
import { prefetchAppData } from '@/utils/prefetch'
import { WidgetCoordinator } from '@/services/widget/WidgetCoordinator'

export default function TabsLayout() {
  const db = useSQLiteContext()
  const router = useRouter()
  const segments = useSegments()
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const [moreOpen, setMoreOpen] = useState(false)

  useEffect(() => {
    void prefetchAppData(db)
  }, [db])

  useEffect(() => {
    const coordinator = WidgetCoordinator.init(db)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void coordinator.triggerUpdate()
    })
    return () => {
      subscription.remove()
      coordinator.destroy()
    }
  }, [db])

  const lastSegment = segments[segments.length - 1]
  const activeSegment = !lastSegment || lastSegment === '(tabs)' ? 'index' : lastSegment
  const handleMoreNavigate = useCallback(
    (destination: Parameters<typeof navigateToMoreDestination>[1]) => {
      navigateToMoreDestination(router, destination)
    },
    [router]
  )

  const isInstant = !animationsEnabled || isReduceMotion

  return (
    <DateProvider>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <AnimatedTopDateBar />
        <Tabs
          tabBar={(props) => (
            <TrackerTabBar
              {...props}
              moreOpen={moreOpen}
              onOpenMore={() => setMoreOpen(true)}
            />
          )}
          screenOptions={{
            headerShown: false,
            lazy: false,
            // Keep animation !== 'none' so react-native-screens never flips
            // ScreenContainer hasTwoStates dynamically (which causes blank tabs on Android).
            animation: isInstant ? 'fade' : 'shift',
            transitionSpec: isInstant
              ? { animation: 'timing', config: { duration: 0 } }
              : undefined,
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: 'Today',
              tabBarAccessibilityLabel: 'Today tab',
            }}
          />
          <Tabs.Screen
            name="calendar"
            options={{
              title: 'Calendar',
              tabBarAccessibilityLabel: 'Calendar tab',
            }}
          />
          <Tabs.Screen
            name="work"
            options={{
              title: 'Work',
              tabBarAccessibilityLabel: 'Work tracker tab',
            }}
          />
          <Tabs.Screen
            name="search"
            options={{
              title: 'Search',
              tabBarAccessibilityLabel: 'Search tab',
            }}
          />
          <Tabs.Screen
            name="notes"
            options={{
              title: 'Notes',
              tabBarAccessibilityLabel: 'Notes tab',
            }}
          />
          <Tabs.Screen
            name="settings"
            options={{
              title: 'Settings',
              tabBarAccessibilityLabel: 'Settings tab',
            }}
          />
        </Tabs>

        <MoreModulesSheet
          visible={moreOpen}
          activeSegment={activeSegment}
          onClose={() => setMoreOpen(false)}
          onNavigate={handleMoreNavigate}
        />
      </View>
    </DateProvider>
  )
}
