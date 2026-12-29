import { Animated } from 'react-native'
import {
  MOTION_DURATIONS,
  MOTION_EASINGS,
  getEffectiveDuration,
} from './motion'

export function createFadeTiming(
  value: Animated.Value,
  toValue: number,
  reduceMotion: boolean,
  duration: number = MOTION_DURATIONS.standard
): Animated.CompositeAnimation {
  return Animated.timing(value, {
    toValue,
    duration: getEffectiveDuration(duration, reduceMotion),
    easing: MOTION_EASINGS.standard,
    useNativeDriver: true,
  })
}

export function createSheetTiming(
  value: Animated.Value,
  toValue: number,
  reduceMotion: boolean
): Animated.CompositeAnimation {
  return Animated.timing(value, {
    toValue,
    duration: getEffectiveDuration(MOTION_DURATIONS.emphasized, reduceMotion),
    easing: toValue > 0 ? MOTION_EASINGS.decelerate : MOTION_EASINGS.accelerate,
    useNativeDriver: true,
  })
}

export function createProgressTiming(
  value: Animated.Value,
  toValue: number,
  reduceMotion: boolean,
  duration: number = MOTION_DURATIONS.slow
): Animated.CompositeAnimation {
  return Animated.timing(value, {
    toValue,
    duration: getEffectiveDuration(duration, reduceMotion),
    easing: MOTION_EASINGS.emphasized,
    useNativeDriver: false,
  })
}
