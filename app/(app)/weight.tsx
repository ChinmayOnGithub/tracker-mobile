import { ErrorBoundary } from '@/components/ErrorBoundary'
import { WeightScreen } from '@/features/weight/WeightScreen'

export default function WeightRoute() {
  return (
    <ErrorBoundary fallbackTitle="Weight Tracker Error">
      <WeightScreen />
    </ErrorBoundary>
  )
}
