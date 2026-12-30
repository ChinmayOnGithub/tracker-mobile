import { Redirect, Stack } from 'expo-router'
import { useAuth } from '@/auth/AuthProvider'
import { LoadingState } from '@/components/LoadingState'
import { Screen } from '@/components/Screen'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'

export default function AppLayout() {
  const { isLoading, isAuthenticated } = useAuth()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()

  if (isLoading) {
    return (
      <Screen>
        <LoadingState message="Loading..." />
      </Screen>
    )
  }

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/login" />
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: !animationsEnabled || isReduceMotion ? 'none' : 'default',
      }}
    />
  )
}