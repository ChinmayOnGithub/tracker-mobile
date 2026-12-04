import { useEffect } from 'react'
import { AppState, View } from 'react-native'
import { Tabs } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import { AnimatedTopDateBar } from '@/components/AnimatedTopDateBar'
import { TrackerIcon } from '@/components/TrackerIcon'
import { DateProvider } from '@/context/DateContext'
import { colors } from '@/theme/tokens'
import { prefetchAppData } from '@/utils/prefetch'
import { WidgetCoordinator } from '@/services/widget/WidgetCoordinator'

export default function TabsLayout() {
  const db = useSQLiteContext()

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

  return (
    <DateProvider>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <AnimatedTopDateBar />
        <Tabs
          screenOptions={{
            headerShown: false,
            lazy: false,
            animation: 'shift',
            tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 60,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarActiveTintColor: '#ff7557', // Canonical Tracker coral
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Today',
          tabBarAccessibilityLabel: 'Today tab',
          tabBarIcon: ({ color }) => (
            <TrackerIcon name="home" size="sm" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: 'Calendar',
          tabBarAccessibilityLabel: 'Calendar tab',
          tabBarIcon: ({ color }) => (
            <TrackerIcon name="calendar" size="sm" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="activities"
        options={{
          title: 'Activities',
          tabBarAccessibilityLabel: 'Activities tab',
          tabBarIcon: ({ color }) => (
            <TrackerIcon name="activity" size="sm" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="work"
        options={{
          title: 'Work',
          tabBarAccessibilityLabel: 'Work tracker tab',
          tabBarIcon: ({ color }) => (
            <TrackerIcon name="clock" size="sm" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="journal"
        options={{
          title: 'Journal',
          tabBarAccessibilityLabel: 'Journal tab',
          tabBarIcon: ({ color }) => (
            <TrackerIcon name="journal" size="sm" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="notes"
        options={{
          title: 'Notes',
          tabBarAccessibilityLabel: 'Notes tab',
          tabBarIcon: ({ color }) => (
            <TrackerIcon name="notes" size="sm" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Search',
          tabBarAccessibilityLabel: 'Search tab',
          tabBarIcon: ({ color }) => (
            <TrackerIcon name="search" size="sm" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarAccessibilityLabel: 'Settings tab',
          tabBarIcon: ({ color }) => (
            <TrackerIcon name="settings" size="sm" color={color} />
          ),
        }}
      />
        </Tabs>
      </View>
    </DateProvider>
  )
}