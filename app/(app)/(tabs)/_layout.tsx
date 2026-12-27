import { useEffect, useState } from 'react'
import { AppState, View } from 'react-native'
import { Tabs, useRouter, useSegments } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import { AnimatedTopDateBar } from '@/components/AnimatedTopDateBar'
import { MoreModulesSheet } from '@/components/MoreModulesSheet'
import { TrackerTabBar } from '@/components/TrackerTabBar'
import { DateProvider } from '@/context/DateContext'
import { useTheme } from '@/theme/ThemeContext'
import { prefetchAppData } from '@/utils/prefetch'
import { WidgetCoordinator } from '@/services/widget/WidgetCoordinator'

export default function TabsLayout() {
  const db = useSQLiteContext()
  const router = useRouter()
  const segments = useSegments()
  const { colors } = useTheme()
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

  return (
    <DateProvider>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <AnimatedTopDateBar />
        <Tabs
          tabBar={(props) => (
            <TrackerTabBar
              {...props}
              navigation={(props as typeof props & { navigation: import('@/components/TrackerTabBar').TrackerTabBarProps['navigation'] }).navigation}
              moreOpen={moreOpen}
              onOpenMore={() => setMoreOpen(true)}
            />
          )}
          screenOptions={{
            headerShown: false,
            lazy: false,
            animation: 'shift',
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
          <Tabs.Screen
            name="activities"
            options={{
              title: 'Activities',
              href: null,
            }}
          />
          <Tabs.Screen
            name="journal"
            options={{
              title: 'Journal',
              href: null,
            }}
          />
        </Tabs>

        <MoreModulesSheet
          visible={moreOpen}
          activeSegment={activeSegment}
          onClose={() => setMoreOpen(false)}
          onNavigate={(route) => router.push(route)}
        />
      </View>
    </DateProvider>
  )
}
