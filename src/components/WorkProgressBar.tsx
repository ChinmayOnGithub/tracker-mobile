import { useMemo } from 'react'
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { computeWorkProgressSegments } from '@/features/work/workSummary'
import { useTheme } from '@/theme/ThemeContext'
import type { ThemeColors } from '@/theme/tokens'

export { computeWorkProgressSegments }

export interface WorkProgressBarProps {
  completedOfficeHours: number
  currentOfficeHours?: number
  weeklyGoal: number
  hasAnomalies?: boolean
  showLegend?: boolean
  height?: number
  style?: StyleProp<ViewStyle>
}

export function WorkProgressBar({
  completedOfficeHours,
  currentOfficeHours = 0,
  weeklyGoal,
  hasAnomalies = false,
  showLegend = false,
  height = 14,
  style,
}: WorkProgressBarProps) {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors, height), [colors, height])

  const { completedPercent, currentPercent } = computeWorkProgressSegments(
    completedOfficeHours,
    currentOfficeHours,
    weeklyGoal
  )

  const fillColor = hasAnomalies ? colors.warning : colors.success

  return (
    <View style={[styles.root, style]}>
      <View style={styles.track}>
        <View
          style={[
            styles.completedFill,
            {
              width: `${completedPercent}%`,
              backgroundColor: fillColor,
            },
          ]}
        >
          {Array.from({ length: 48 }, (_, index) => (
            <View
              key={`done-${index}`}
              style={[styles.stripe, { left: index * 14 }]}
            />
          ))}
        </View>

        {currentPercent > 0 ? (
          <View
            style={[
              styles.currentFill,
              {
                left: `${completedPercent}%`,
                width: `${currentPercent}%`,
                backgroundColor: colors.primary,
              },
            ]}
          >
            {Array.from({ length: 32 }, (_, index) => (
              <View
                key={`cur-${index}`}
                style={[styles.stripe, { left: index * 14 }]}
              />
            ))}
          </View>
        ) : null}
      </View>

      {showLegend ? (
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: fillColor }]} />
            <Text style={styles.legendText}>Completed</Text>
          </View>
          {currentOfficeHours > 0 ? (
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.primary }]} />
              <Text style={styles.legendText}>Ongoing session</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

function createStyles(colors: ThemeColors, height: number) {
  const pillRadius = Math.max(4, Math.round(height / 2))
  return StyleSheet.create({
    root: {
      width: '100%',
      gap: 5,
    },
    track: {
      width: '100%',
      height,
      borderRadius: pillRadius,
      backgroundColor: colors.surfaceContainerHigh,
      borderWidth: 1,
      borderColor: colors.outlineVariant,
      overflow: 'hidden',
      position: 'relative',
    },
    completedFill: {
      height: '100%',
      borderRadius: pillRadius,
      overflow: 'hidden',
    },
    currentFill: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      borderRadius: pillRadius,
      overflow: 'hidden',
    },
    stripe: {
      position: 'absolute',
      top: -10,
      width: 6,
      height: height + 20,
      backgroundColor: 'rgba(255,255,255,0.24)',
      transform: [{ rotate: '35deg' }],
    },
    legendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 12,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    legendDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    legendText: {
      fontSize: 10,
      fontWeight: '600',
      color: colors.onSurfaceVariant,
    },
  })
}
