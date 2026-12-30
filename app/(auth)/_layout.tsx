import { Stack } from 'expo-router'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'

export default function AuthLayout() {
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: !animationsEnabled || isReduceMotion ? 'none' : 'default',
      }}
    />
  )
}