import { useEffect, useState } from 'react'
import { Redirect } from 'expo-router'
import { useAuth } from '@/auth/AuthProvider'
import { trackerApi } from '@/api/client'
import { LoadingState } from '@/components/LoadingState'
import { Screen } from '@/components/Screen'
import { useInteractionSettings, type LandingScreenOption } from '@/shared/interaction/interactionSettings'

function resolveLandingHref(option: LandingScreenOption): '/(app)/(tabs)' | '/(app)/(tabs)/calendar' | '/(app)/(tabs)/work' | '/(app)/(tabs)/notes' {
  switch (option) {
    case 'calendar':
      return '/(app)/(tabs)/calendar'
    case 'work':
      return '/(app)/(tabs)/work'
    case 'notes':
      return '/(app)/(tabs)/notes'
    default:
      return '/(app)/(tabs)'
  }
}

export default function IndexRoute() {
  const { isLoading, isAuthenticated } = useAuth()
  const { settings: interaction, isLoaded: interactionLoaded } = useInteractionSettings()
  const [checkingOnboarding, setCheckingOnboarding] = useState(false)
  const [targetRoute, setTargetRoute] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function checkState() {
      if (!isAuthenticated) {
        setTargetRoute('/(auth)/login')
        return
      }

      setCheckingOnboarding(true)
      try {
        const res = await trackerApi.getOnboardingState()
        if (active) {
          if (!res.state || res.state.status !== 'COMPLETED') {
            setTargetRoute('/(app)/onboarding')
          } else {
            setTargetRoute(resolveLandingHref(interaction.defaultLandingScreen))
          }
        }
      } catch {
        if (active) {
          setTargetRoute(resolveLandingHref(interaction.defaultLandingScreen))
        }
      } finally {
        if (active) {
          setCheckingOnboarding(false)
        }
      }
    }

    if (!isLoading && interactionLoaded) {
      void checkState()
    }

    return () => {
      active = false
    }
  }, [interaction.defaultLandingScreen, interactionLoaded, isLoading, isAuthenticated])

  if (isLoading || checkingOnboarding || !targetRoute) {
    return (
      <Screen>
        <LoadingState message="Restoring session..." />
      </Screen>
    )
  }

  return <Redirect href={targetRoute as '/(app)/(tabs)' | '/(auth)/login' | '/(app)/onboarding'} />
}