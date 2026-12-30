import { Easing } from 'react-native'

export const MOTION_DURATIONS = {
  fast: 120,
  standard: 200,
  emphasized: 280,
  slow: 350,
  reducedFade: 90,
} as const

export const MOTION_SCALE = {
  pressIn: 0.96,
  pressOut: 1.0,
} as const

export const MOTION_EASINGS = {
  standard: Easing.bezier(0.2, 0.0, 0.0, 1.0),
  decelerate: Easing.bezier(0.0, 0.0, 0.2, 1.0),
  accelerate: Easing.bezier(0.4, 0.0, 1.0, 1.0),
  emphasized: Easing.bezier(0.2, 0.0, 0.0, 1.0),
} as const

export type MotionDurationKey = keyof typeof MOTION_DURATIONS

export function getEffectiveDuration(
  duration: number,
  reduceMotion: boolean,
  animationsEnabled: boolean = true
): number {
  if (!animationsEnabled) return 0
  if (!reduceMotion) return duration
  return Math.min(duration, MOTION_DURATIONS.reducedFade)
}

export function getEffectivePressScale(
  reduceMotion: boolean,
  animationsEnabled: boolean = true
): number {
  return !animationsEnabled || reduceMotion ? MOTION_SCALE.pressOut : MOTION_SCALE.pressIn
}

export function getModalAnimationType(
  reduceMotion: boolean,
  animationsEnabled: boolean = true,
  preferred: 'slide' | 'fade' = 'slide'
): 'slide' | 'fade' | 'none' {
  return !animationsEnabled || reduceMotion ? 'none' : preferred
}
