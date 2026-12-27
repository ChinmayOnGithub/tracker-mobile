import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { HeatmapCell } from '@/features/activities/activity-report'
import { useTheme } from '@/theme/ThemeContext'
import { radius, spacing, typography, type ThemeColors } from '@/theme/tokens'

interface ContributionHeatmapProps {
  title: string
  columns: HeatmapCell[][]
  accentColor?: string
  formatCellText?: (cell: HeatmapCell) => string
}

function getHeatmapCellColor(
  accentHex: string,
  intensity: 0 | 1 | 2 | 3 | 4,
  colors: ThemeColors,
  isDark: boolean
): string {
  switch (intensity) {
    case 4:
      return accentHex
    case 3:
      return `${accentHex}BF`
    case 2:
      return `${accentHex}7A`
    case 1:
      return `${accentHex}3D`
    default:
      return isDark ? colors.surfaceRaised : colors.border
  }
}

export function ContributionHeatmap({
  title,
  columns,
  accentColor,
  formatCellText,
}: ContributionHeatmapProps) {
  const { colors, isDark } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const accentHex = accentColor ?? colors.primary
  const [selectedCell, setSelectedCell] = useState<HeatmapCell | null>(null)

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <View style={styles.legendRow}>
          <Text style={styles.legendLabel}>Less</Text>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <View
              key={lvl}
              style={[
                styles.legendDot,
                {
                  backgroundColor: getHeatmapCellColor(accentHex, lvl, colors, isDark),
                },
              ]}
            />
          ))}
          <Text style={styles.legendLabel}>More</Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.dayAxisCol}>
          <Text style={styles.dayAxisText}>M</Text>
          <Text style={styles.dayAxisText} />
          <Text style={styles.dayAxisText}>W</Text>
          <Text style={styles.dayAxisText} />
          <Text style={styles.dayAxisText}>F</Text>
          <Text style={styles.dayAxisText} />
          <Text style={styles.dayAxisText}>S</Text>
        </View>
        <View style={styles.grid}>
          {columns.map((col, colIdx) => (
            <View key={colIdx} style={styles.col}>
              {col.map((cell, rowIdx) => {
                if (!cell.date) {
                  return <View key={`${colIdx}-${rowIdx}`} style={styles.cellEmpty} />
                }
                const isPicked = selectedCell?.date === cell.date
                return (
                  <Pressable
                    key={cell.date}
                    onPress={() => setSelectedCell(cell)}
                    style={[
                      styles.cell,
                      {
                        backgroundColor: getHeatmapCellColor(
                          accentHex,
                          cell.intensity,
                          colors,
                          isDark
                        ),
                      },
                      isPicked && { borderColor: colors.text, borderWidth: 1.5 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`${cell.date}: ${cell.value}`}
                  />
                )
              })}
            </View>
          ))}
        </View>
      </ScrollView>

      <Text style={styles.hint}>
        {selectedCell && selectedCell.date
          ? formatCellText
            ? formatCellText(selectedCell)
            : `${selectedCell.date}: ${selectedCell.value.toFixed(2)}h (${selectedCell.count} ${
                selectedCell.count === 1 ? 'session' : 'sessions'
              })`
          : 'Tap any square to inspect a day.'}
      </Text>
    </View>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      gap: spacing.sm,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    title: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '800',
    },
    legendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    legendLabel: {
      color: colors.textSubtle,
      fontSize: 10,
      fontWeight: '600',
    },
    legendDot: {
      width: 10,
      height: 10,
      borderRadius: 2,
    },
    scrollContent: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      paddingVertical: 4,
    },
    dayAxisCol: {
      gap: 3,
      paddingRight: 2,
    },
    dayAxisText: {
      height: 12,
      lineHeight: 12,
      fontSize: 9,
      color: colors.textSubtle,
      fontWeight: '700',
    },
    grid: {
      flexDirection: 'row',
      gap: 3,
    },
    col: {
      gap: 3,
    },
    cell: {
      width: 12,
      height: 12,
      borderRadius: 2.5,
    },
    cellEmpty: {
      width: 12,
      height: 12,
    },
    hint: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
    },
  })
}
