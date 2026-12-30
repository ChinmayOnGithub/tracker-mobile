import { Animated } from 'react-native'
import { getInteractionSettingsSnapshot } from './interactionSettings'
import {
  MOTION_DURATIONS,
  MOTION_EASINGS,
  getEffectiveDuration,
} from './motion'

export function createFadeTiming(
  value: Animated.Value,
  toValue: number,
  reduceMotion: boolean,
  duration: number = MOTION_DURATIONS.standard,
  animationsEnabled: boolean = getInteractionSettingsSnapshot().animationsEnabled
): Animated.CompositeAnimation {
  return Animated.timing(value, {
    toValue,
    duration: getEffectiveDuration(duration, reduceMotion, animationsEnabled),
    easing: MOTION_EASINGS.standard,
    useNativeDriver: true,
  })
}

export function createSheetTiming(
  value: Animated.Value,
  toValue: number,
  reduceMotion: boolean,
  animationsEnabled: boolean = getInteractionSettingsSnapshot().animationsEnabled
): Animated.CompositeAnimation {
  return Animated.timing(value, {
    toValue,
    duration: getEffectiveDuration(MOTION_DURATIONS.emphasized, reduceMotion, animationsEnabled),
    easing: toValue > 0 ? MOTION_EASINGS.decelerate : MOTION_EASINGS.accelerate,
    useNativeDriver: true,
  })
}

export function createProgressTiming(
  value: Animated.Value,
  toValue: number,
  reduceMotion: boolean,
  duration: number = MOTION_DURATIONS.slow,
  animationsEnabled: boolean = getInteractionSettingsSnapshot().animationsEnabled
): Animated.CompositeAnimation {
  return Animated.timing(value, {
    toValue,
    duration: getEffectiveDuration(duration, reduceMotion, animationsEnabled),
    easing: MOTION_EASINGS.emphasized,
    useNativeDriver: false,
  })
}
