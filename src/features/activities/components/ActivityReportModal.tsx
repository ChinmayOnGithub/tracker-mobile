import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { useSQLiteContext } from 'expo-sqlite'
import { trackerApi, type ActivityLog, type ActivityTemplate } from '@/api/client'
import { Button } from '@/components/Button'
import { TrackerIcon } from '@/components/TrackerIcon'
import { LogRepository } from '@/db/repository'
import {
  layout,
  normalizeColor,
  radius,
  spacing,
  typography,
  type ThemeColors,
} from '@/theme/tokens'
import { useTheme } from '@/theme/ThemeContext'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { getModalAnimationType } from '@/shared/interaction/motion'
import {
  buildActivityHeatmapGrid,
  buildActivityReportSummary,
  formatMoneyAmount,
  type HeatmapCell,
} from '../activity-report'
import { ActivitySymbolBadge } from './ActivitySymbolBadge'

interface ActivityReportModalProps {
  visible: boolean
  template: ActivityTemplate | null
  onClose: () => void
  onEdit: (template: ActivityTemplate) => void
  onToggleArchive?: (template: ActivityTemplate) => void
}

const REPORT_CACHE_TTL_MS = 2 * 60 * 1000
const reportHistoryCache = new Map<string, { logs: ActivityLog[]; cachedAt: number }>()

/**
 * Clear report cache for a specific activity (called on mutations).
 */
export function invalidateActivityReportCache(activityId?: string): void {
  if (!activityId) {
    reportHistoryCache.clear()
    return
  }
  reportHistoryCache.delete(activityId)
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

export function ActivityReportModal({
  visible,
  template,
  onClose,
  onEdit,
  onToggleArchive,
}: ActivityReportModalProps) {
  const db = useSQLiteContext()
  const { colors, isDark } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const styles = useMemo(() => createStyles(colors), [colors])

  const logRepo = useMemo(() => new LogRepository(db), [db])
  const currentYear = new Date().getFullYear()

  const [logs, setLogs] = useState<ActivityLog[]>([])
  const [loading, setLoading] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'monthly' | 'yearly'>('monthly')
  const [selectedYear, setSelectedYear] = useState<number>(currentYear)
  const [selectedCell, setSelectedCell] = useState<HeatmapCell | null>(null)
  const [selectedBarKey, setSelectedBarKey] = useState<string | null>(null)

  const loadHistory = useCallback(
    async (activityId: string, forceRefresh = false) => {
      setSyncError(null)
      const cachedMem = reportHistoryCache.get(activityId)
      if (cachedMem) {
        setLogs(cachedMem.logs)
      }

      // Instant local SQLite read first
      try {
        const localLogs = await logRepo.getByActivityId(activityId)
        if (localLogs.length > 0 && (!cachedMem || cachedMem.logs.length === 0)) {
          setLogs(localLogs)
        }
      } catch {
        // Ignore local read failures cleanly and continue with network
      }

      const memFresh =
        !forceRefresh &&
        cachedMem !== undefined &&
        Date.now() - cachedMem.cachedAt < REPORT_CACHE_TTL_MS
      if (memFresh) {
        setLoading(false)
        return
      }

      setLoading(!cachedMem)
      try {
        const res = await trackerApi.getActivityReportLogs(activityId)
        const serverLogs = res.logs || []
        reportHistoryCache.set(activityId, {
          logs: serverLogs,
          cachedAt: Date.now(),
        })
        setLogs(serverLogs)
        if (serverLogs.length > 0) {
          void logRepo.upsertFromServer(serverLogs).catch(() => {})
        }
      } catch (err) {
        setSyncError(
          err instanceof Error
            ? err.message
            : 'Offline — showing locally cached history.'
        )
      } finally {
        setLoading(false)
      }
    },
    [logRepo]
  )

  useEffect(() => {
    if (!visible || !template) return
    setViewMode('monthly')
    setSelectedYear(new Date().getFullYear())
    setSelectedCell(null)
    setSelectedBarKey(null)
    void loadHistory(template.id)
  }, [loadHistory, template, visible])

  const accentHex = useMemo(
    () => normalizeColor(template?.color, colors.primary),
    [colors.primary, template?.color]
  )

  const summary = useMemo(() => {
    if (!template) return null
    return buildActivityReportSummary(template, logs, selectedYear)
  }, [logs, selectedYear, template])

  const heatmapColumns = useMemo(() => {
    if (!summary) return []
    return buildActivityHeatmapGrid(logs, selectedYear, summary.isMoney)
  }, [logs, selectedYear, summary])

  if (!template || !summary) {
    return null
  }

  const activeSeries =
    viewMode === 'monthly' ? summary.monthlyData : summary.yearlyData
  const maxSeriesVal = Math.max(...activeSeries.map((pt) => pt.value), 1)
  const metricPrefix = summary.isMoney ? '₹' : ''
  const selectedBarPoint = selectedBarKey
    ? activeSeries.find((pt) => pt.key === selectedBarKey) ?? null
    : null

  return (
    <Modal
      visible={visible}
      transparent
      animationType={getModalAnimationType(isReduceMotion, animationsEnabled, 'slide')}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerIdentity}>
              <ActivitySymbolBadge
                symbol={template.icon}
                color={accentHex}
                size="lg"
              />
              <View style={styles.headerCopy}>
                <Text style={styles.title} numberOfLines={2}>
                  {template.name}
                </Text>
                <View style={styles.badgeRow}>
                  <View style={styles.metaPill}>
                    <Text style={styles.metaPillText}>
                      {template.category.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.metaPill}>
                    <Text style={styles.metaPillText}>
                      {template.recurrenceType.toUpperCase()}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor: template.isActive
                          ? `${colors.success}22`
                          : `${colors.warning}22`,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        {
                          color: template.isActive
                            ? colors.success
                            : colors.warning,
                        },
                      ]}
                    >
                      {template.isActive ? 'ACTIVE' : 'ARCHIVED'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close activity report"
            >
              <TrackerIcon name="x" size="sm" color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Activity Info Strip */}
            {(template.notes ||
              template.scheduledTime ||
              (typeof template.amount === 'number' && template.amount > 0)) ? (
              <View style={styles.infoBox}>
                {template.notes ? (
                  <Text style={styles.infoNotes}>{template.notes}</Text>
                ) : null}
                <View style={styles.infoMetaRow}>
                  {typeof template.amount === 'number' && template.amount > 0 ? (
                    <Text style={styles.infoMetaText}>
                      Default Target: ₹{formatMoneyAmount(template.amount)}
                    </Text>
                  ) : null}
                  {template.scheduledTime ? (
                    <Text style={styles.infoMetaText}>
                      Scheduled: {template.scheduledTime}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* Sync indicator / error notice */}
            <View style={styles.syncRow}>
              <Text style={styles.syncText}>
                {loading
                  ? 'Syncing complete history...'
                  : `${summary.totalEntriesAllTime} total saved ${
                      summary.totalEntriesAllTime === 1 ? 'entry' : 'entries'
                    } loaded`}
              </Text>
              <TouchableOpacity
                onPress={() => void loadHistory(template.id, true)}
                style={styles.syncBtn}
                accessibilityRole="button"
                accessibilityLabel="Refresh activity history"
              >
                {loading ? (
                  <ActivityIndicator size="small" color={accentHex} />
                ) : (
                  <>
                    <TrackerIcon name="refresh" size="xs" color={accentHex} />
                    <Text style={[styles.syncBtnText, { color: accentHex }]}>
                      Refresh
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
            {syncError ? (
              <View style={styles.warningBanner}>
                <Text style={styles.warningText}>{syncError}</Text>
              </View>
            ) : null}

            {/* View Switcher & Year Stepper */}
            <View style={styles.controlsRow}>
              <View style={styles.segmented}>
                <Pressable
                  onPress={() => {
                    setViewMode('monthly')
                    setSelectedBarKey(null)
                  }}
                  style={[
                    styles.segmentBtn,
                    viewMode === 'monthly' && { backgroundColor: accentHex },
                  ]}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.segmentText,
                      viewMode === 'monthly' && styles.segmentTextActive,
                    ]}
                  >
                    Monthly
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setViewMode('yearly')
                    setSelectedBarKey(null)
                  }}
                  style={[
                    styles.segmentBtn,
                    viewMode === 'yearly' && { backgroundColor: accentHex },
                  ]}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.segmentText,
                      viewMode === 'yearly' && styles.segmentTextActive,
                    ]}
                  >
                    Yearly
                  </Text>
                </Pressable>
              </View>

              <View style={styles.yearStepper}>
                <TouchableOpacity
                  onPress={() => {
                    setSelectedYear((y) => y - 1)
                    setSelectedCell(null)
                    setSelectedBarKey(null)
                  }}
                  style={styles.yearBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Previous year"
                >
                  <TrackerIcon name="chevron-left" size="xs" color={colors.text} />
                </TouchableOpacity>
                <Text style={styles.yearLabel}>{selectedYear}</Text>
                <TouchableOpacity
                  onPress={() => {
                    setSelectedYear((y) => y + 1)
                    setSelectedCell(null)
                    setSelectedBarKey(null)
                  }}
                  style={styles.yearBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Next year"
                >
                  <TrackerIcon name="chevron-right" size="xs" color={colors.text} />
                </TouchableOpacity>
              </View>
            </View>

            {/* 4 KPI Cards */}
            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>
                  {summary.isMoney ? `Spend (${selectedYear})` : `Entries (${selectedYear})`}
                </Text>
                <Text style={styles.kpiValue}>
                  {metricPrefix}
                  {formatMoneyAmount(summary.yearTotal)}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Active Days</Text>
                <Text style={styles.kpiValue}>{summary.activeDays}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Avg / Month</Text>
                <Text style={styles.kpiValue}>
                  {metricPrefix}
                  {formatMoneyAmount(summary.avgPerMonth)}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>
                  {selectedYear === currentYear ? 'This Month' : 'Peak Month'}
                </Text>
                <Text style={styles.kpiValue}>
                  {metricPrefix}
                  {formatMoneyAmount(summary.currentMonthTotal)}
                </Text>
              </View>
            </View>

            {/* Breakdown Chart */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>
                  {viewMode === 'monthly'
                    ? `${selectedYear} Monthly Breakdown`
                    : 'Year-over-Year Comparison'}
                </Text>
                {selectedBarPoint ? (
                  <Text style={[styles.detailPill, { color: accentHex }]}>
                    {selectedBarPoint.label}: {metricPrefix}
                    {formatMoneyAmount(selectedBarPoint.value)} ({selectedBarPoint.count})
                  </Text>
                ) : null}
              </View>
              <View style={styles.chartArea}>
                {activeSeries.map((pt) => {
                  const pct =
                    pt.value > 0
                      ? Math.max(8, Math.round((pt.value / maxSeriesVal) * 100))
                      : 0
                  const isSelected = selectedBarKey === pt.key
                  return (
                    <Pressable
                      key={pt.key}
                      onPress={() =>
                        setSelectedBarKey((prev) => (prev === pt.key ? null : pt.key))
                      }
                      style={styles.barColumn}
                      accessibilityRole="button"
                      accessibilityLabel={`${pt.label}: ${metricPrefix}${formatMoneyAmount(pt.value)}`}
                    >
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: `${pct}%`,
                              backgroundColor:
                                pt.value > 0
                                  ? accentHex
                                  : isDark
                                    ? colors.surfaceRaised
                                    : colors.border,
                              opacity:
                                selectedBarKey && !isSelected
                                  ? 0.45
                                  : pt.value > 0
                                    ? 1
                                    : 0.35,
                            },
                          ]}
                        />
                      </View>
                      <Text
                        style={[
                          styles.barLabel,
                          isSelected && { color: accentHex, fontWeight: '800' },
                        ]}
                        numberOfLines={1}
                      >
                        {pt.label}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>

            {/* Activity Heatmap */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>{selectedYear} Heatmap</Text>
                <View style={styles.legendRow}>
                  <Text style={styles.legendLabel}>Less</Text>
                  {([0, 1, 2, 3, 4] as const).map((lvl) => (
                    <View
                      key={lvl}
                      style={[
                        styles.legendDot,
                        {
                          backgroundColor: getHeatmapCellColor(
                            accentHex,
                            lvl,
                            colors,
                            isDark
                          ),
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
                contentContainerStyle={styles.heatmapScrollContent}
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
                <View style={styles.heatmapGrid}>
                  {heatmapColumns.map((col, colIdx) => (
                    <View key={colIdx} style={styles.heatmapCol}>
                      {col.map((cell, rowIdx) => {
                        if (!cell.date) {
                          return (
                            <View
                              key={`${colIdx}-${rowIdx}`}
                              style={styles.heatmapCellEmpty}
                            />
                          )
                        }
                        const isPicked = selectedCell?.date === cell.date
                        return (
                          <Pressable
                            key={cell.date}
                            onPress={() => setSelectedCell(cell)}
                            style={[
                              styles.heatmapCell,
                              {
                                backgroundColor: getHeatmapCellColor(
                                  accentHex,
                                  cell.intensity,
                                  colors,
                                  isDark
                                ),
                              },
                              isPicked && {
                                borderColor: colors.text,
                                borderWidth: 1.5,
                              },
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel={`${cell.date}: ${cell.count} entries`}
                          />
                        )
                      })}
                    </View>
                  ))}
                </View>
              </ScrollView>

              <Text style={styles.heatmapHint}>
                {selectedCell && selectedCell.date
                  ? `${selectedCell.date}: ${selectedCell.count} ${
                      selectedCell.count === 1 ? 'entry' : 'entries'
                    }${
                      summary.isMoney && selectedCell.value > 0
                        ? ` · ₹${formatMoneyAmount(selectedCell.value)}`
                        : ''
                    }`
                  : 'Tap any square to inspect a day.'}
              </Text>
            </View>

            {/* Saved Entry History */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>
                Saved History ({summary.history.length})
              </Text>
              {summary.history.length === 0 ? (
                <Text style={styles.emptyHistory}>
                  No completed entries logged yet for this activity.
                </Text>
              ) : (
                <View style={styles.historyList}>
                  {summary.history.slice(0, 60).map((item) => (
                    <View key={item.id} style={styles.historyRow}>
                      <View style={styles.historyLeft}>
                        <Text style={styles.historyDate}>{item.date}</Text>
                        {item.note ? (
                          <Text style={styles.historyNote} numberOfLines={2}>
                            {item.note}
                          </Text>
                        ) : null}
                      </View>
                      <View style={styles.historyRight}>
                        {summary.isMoney && item.value > 0 ? (
                          <Text style={[styles.historyAmount, { color: accentHex }]}>
                            ₹{formatMoneyAmount(item.value)}
                          </Text>
                        ) : null}
                        <View style={styles.historyStatusBadge}>
                          <Text style={styles.historyStatusText}>
                            {item.status.toUpperCase()}
                          </Text>
                        </View>
                      </View>
                    </View>
                  ))}
                  {summary.history.length > 60 ? (
                    <Text style={styles.moreHistoryNote}>
                      Showing latest 60 of {summary.history.length} saved entries.
                    </Text>
                  ) : null}
                </View>
              )}
            </View>
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.footer}>
            <Button
              label="Close"
              variant="secondary"
              onPress={onClose}
              style={styles.footerBtn}
            />
            {onToggleArchive ? (
              <Button
                label={template.isActive ? 'Archive' : 'Restore'}
                variant="secondary"
                onPress={() => {
                  onToggleArchive(template)
                  onClose()
                }}
                style={styles.footerBtn}
              />
            ) : null}
            <Button
              label="Edit"
              onPress={() => {
                onClose()
                onEdit(template)
              }}
              style={styles.footerBtn}
            />
          </View>
        </View>
      </View>
    </Modal>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: colors.scrim,
      justifyContent: 'flex-end',
    },
    sheet: {
      height: '92%',
      backgroundColor: colors.surfaceContainerLow,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      overflow: 'hidden',
      borderTopWidth: 1,
      borderColor: colors.outlineVariant,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: spacing.sm,
    },
    headerIdentity: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    headerCopy: {
      flex: 1,
      gap: 4,
    },
    title: {
      color: colors.text,
      fontSize: typography.lg.fontSize,
      lineHeight: typography.lg.lineHeight,
      fontWeight: '800',
    },
    badgeRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    metaPill: {
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    metaPillText: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '700',
    },
    statusPill: {
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    statusPillText: {
      fontSize: 10,
      fontWeight: '800',
    },
    closeBtn: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      padding: spacing.md,
      gap: spacing.md,
      paddingBottom: spacing.xl,
    },
    infoBox: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.sm,
      gap: 4,
    },
    infoNotes: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      lineHeight: typography.sm.lineHeight,
    },
    infoMetaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.md,
    },
    infoMetaText: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
    },
    syncRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 2,
    },
    syncText: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
    },
    syncBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 36,
      paddingHorizontal: 8,
    },
    syncBtnText: {
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    warningBanner: {
      backgroundColor: `${colors.warning}1A`,
      borderColor: `${colors.warning}55`,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.sm,
    },
    warningText: {
      color: colors.warning,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
    },
    controlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    segmented: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: 3,
      gap: 4,
    },
    segmentBtn: {
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      borderRadius: radius.sm,
    },
    segmentText: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    segmentTextActive: {
      color: colors.white,
    },
    yearStepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      paddingHorizontal: 4,
    },
    yearBtn: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
    },
    yearLabel: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '800',
      paddingHorizontal: 6,
    },
    kpiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    kpiCard: {
      width: '48.5%',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.sm,
      gap: 4,
    },
    kpiLabel: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    kpiValue: {
      color: colors.text,
      fontSize: typography.lg.fontSize,
      fontWeight: '800',
    },
    sectionCard: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    sectionTitle: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '800',
    },
    detailPill: {
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    chartArea: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      height: 132,
      gap: 4,
      paddingTop: spacing.xs,
    },
    barColumn: {
      flex: 1,
      alignItems: 'center',
      height: '100%',
      justifyContent: 'flex-end',
      gap: 4,
    },
    barTrack: {
      flex: 1,
      width: '78%',
      justifyContent: 'flex-end',
      borderRadius: 4,
      overflow: 'hidden',
    },
    barFill: {
      width: '100%',
      borderRadius: 4,
    },
    barLabel: {
      color: colors.textMuted,
      fontSize: 9,
      fontWeight: '600',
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
    heatmapScrollContent: {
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
    heatmapGrid: {
      flexDirection: 'row',
      gap: 3,
    },
    heatmapCol: {
      gap: 3,
    },
    heatmapCell: {
      width: 12,
      height: 12,
      borderRadius: 2.5,
    },
    heatmapCellEmpty: {
      width: 12,
      height: 12,
    },
    heatmapHint: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
    },
    emptyHistory: {
      color: colors.textMuted,
      fontSize: typography.sm.fontSize,
      paddingVertical: spacing.xs,
    },
    historyList: {
      gap: spacing.xs,
    },
    historyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: spacing.sm,
    },
    historyLeft: {
      flex: 1,
      gap: 2,
    },
    historyDate: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '700',
    },
    historyNote: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
    },
    historyRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    historyAmount: {
      fontSize: typography.sm.fontSize,
      fontWeight: '800',
    },
    historyStatusBadge: {
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.sm,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    historyStatusText: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '700',
    },
    moreHistoryNote: {
      color: colors.textSubtle,
      fontSize: typography.xs.fontSize,
      paddingTop: spacing.xs,
    },
    footer: {
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.md,
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    footerBtn: {
      flex: 1,
    },
  })
}
