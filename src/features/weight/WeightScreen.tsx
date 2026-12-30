import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { trackerApi, type WeightRecord } from '@/api/client'
import { Button } from '@/components/Button'
import { Card } from '@/components/Card'
import { EmptyState } from '@/components/EmptyState'
import { ErrorView } from '@/components/ErrorView'
import { Input } from '@/components/Input'
import { LoadingState } from '@/components/LoadingState'
import { Screen } from '@/components/Screen'
import { TrackerIcon } from '@/components/TrackerIcon'
import { HapticsService } from '@/shared/interaction/haptics'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { getModalAnimationType } from '@/shared/interaction/motion'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import { todayYmd } from '@/utils/date'
import { fastCache } from '@/utils/dataCache'
import { appEvents } from '@/utils/events'

type RangeDays = 7 | 30 | 90

export function WeightScreen() {
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const insets = useSafeAreaInsets()
  const styles = useMemo(() => createStyles(colors), [colors])

  const [days, setDays] = useState<RangeDays>(30)
  const [records, setRecords] = useState<WeightRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [entryDate, setEntryDate] = useState(todayYmd())
  const [weightInput, setWeightInput] = useState('')
  const [notesInput, setNotesInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const cacheKey = `weight_history:${days}`

  const loadWeight = useCallback(
    async (isPull = false) => {
      if (isPull) setRefreshing(true)
      setError(null)

      const cached = fastCache.get<WeightRecord[]>(cacheKey)
      if (cached) {
        setRecords(cached)
        setLoading(false)
      } else if (!isPull) {
        setLoading(true)
      }

      try {
        const res = await trackerApi.getWeightHistory(days)
        const list = res.records ?? []
        setRecords(list)
        fastCache.set(cacheKey, list)
      } catch (err) {
        if (!cached) {
          setError(err instanceof Error ? err.message : 'Unable to load weight entries.')
        }
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [cacheKey, days]
  )

  useFocusEffect(
    useCallback(() => {
      void loadWeight()
    }, [loadWeight])
  )

  useEffect(() => {
    return appEvents.on('weight:changed', () => {
      void loadWeight()
    })
  }, [loadWeight])

  const latest = records.length > 0 ? records[records.length - 1] : null
  const earliest = records.length > 1 ? records[0] : null
  const delta =
    latest && earliest
      ? Number((latest.weight - earliest.weight).toFixed(1))
      : null

  const avgWeight = useMemo(() => {
    if (records.length === 0) return null
    const sum = records.reduce((acc, r) => acc + r.weight, 0)
    return Number((sum / records.length).toFixed(1))
  }, [records])

  const openLogModal = (existing?: WeightRecord) => {
    setFormError(null)
    if (existing) {
      setEntryDate(String(existing.date).slice(0, 10))
      setWeightInput(String(existing.weight))
      setNotesInput(existing.notes ?? '')
    } else {
      setEntryDate(todayYmd())
      setWeightInput(latest ? String(latest.weight) : '70.0')
      setNotesInput('')
    }
    setModalOpen(true)
  }

  const handleStep = (step: number) => {
    const base = parseFloat(weightInput.trim()) || latest?.weight || 70
    const next = Math.max(20, Math.min(500, Number((base + step).toFixed(1))))
    HapticsService.triggerAction('toggleSetting')
    setWeightInput(String(next))
  }

  const handleSave = async () => {
    setFormError(null)
    const val = parseFloat(weightInput.trim())
    if (!Number.isFinite(val) || val < 20 || val > 500) {
      setFormError('Enter a valid weight between 20 and 500 kg.')
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate.trim())) {
      setFormError('Date must be formatted as YYYY-MM-DD.')
      return
    }

    setSaving(true)
    try {
      await trackerApi.logWeight(
        entryDate.trim(),
        val,
        notesInput.trim() || undefined,
        true
      )
      HapticsService.triggerAction('saveSuccess')
      setModalOpen(false)
      fastCache.invalidate('weight_history:')
      appEvents.emit('weight:changed')
      await loadWeight()
    } catch (err) {
      HapticsService.triggerAction('error')
      setFormError(err instanceof Error ? err.message : 'Unable to save weight.')
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = (record: WeightRecord) => {
    Alert.alert(
      'Delete Weight Entry',
      `Move the ${record.weight} kg entry from ${String(record.date).slice(0, 10)} to Recycle Bin?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await trackerApi.deleteWeight(record.id)
              HapticsService.triggerAction('deleteItem')
              fastCache.invalidate('weight_history:')
              appEvents.emit('weight:changed')
              await loadWeight()
            } catch (err) {
              HapticsService.triggerAction('error')
              setError(err instanceof Error ? err.message : 'Unable to delete entry.')
            }
          },
        },
      ]
    )
  }

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => void loadWeight(true)}
    >
      <View style={[styles.topHeader, { paddingTop: Math.max(insets.top, spacing.sm) }]}>
        <Pressable
          accessibilityLabel="Go back"
          accessibilityRole="button"
          onPress={() => router.back()}
          style={styles.backBtn}
        >
          <TrackerIcon name="arrow-left" size="sm" color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Weight Tracker</Text>
          <Text style={styles.subtitle}>Bodyweight logs and trend history</Text>
        </View>
        <Button label="+ Log" size="sm" onPress={() => openLogModal()} />
      </View>

      {error ? <ErrorView message={error} onRetry={() => void loadWeight(true)} /> : null}

      <View style={styles.rangeRow}>
        {([7, 30, 90] as RangeDays[]).map((d) => {
          const active = days === d
          return (
            <Pressable
              key={d}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setDays(d)}
              style={[
                styles.rangeChip,
                active && {
                  backgroundColor: colors.primaryContainer,
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text
                style={[
                  styles.rangeText,
                  { color: active ? colors.onPrimaryContainer : colors.onSurfaceVariant },
                ]}
              >
                {d} Days
              </Text>
            </Pressable>
          )
        })}
      </View>

      <Card style={styles.summaryCard}>
        <View style={styles.statGrid}>
          <View style={styles.statCol}>
            <Text style={styles.statLabel}>CURRENT</Text>
            <Text style={styles.statValue}>
              {latest ? `${latest.weight} kg` : '—'}
            </Text>
          </View>
          <View style={styles.statCol}>
            <Text style={styles.statLabel}>{days}D CHANGE</Text>
            <Text
              style={[
                styles.statValue,
                delta !== null && {
                  color:
                    delta < 0
                      ? colors.emerald
                      : delta > 0
                        ? colors.coral
                        : colors.onSurface,
                },
              ]}
            >
              {delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta} kg`}
            </Text>
          </View>
          <View style={styles.statCol}>
            <Text style={styles.statLabel}>AVERAGE</Text>
            <Text style={styles.statValue}>
              {avgWeight !== null ? `${avgWeight} kg` : '—'}
            </Text>
          </View>
        </View>
      </Card>

      {loading && records.length === 0 ? (
        <LoadingState message="Loading weight logs..." />
      ) : records.length === 0 ? (
        <EmptyState
          title="No weight entries"
          message={`No entries logged in the last ${days} days.`}
          actionLabel="Log Weight"
          onAction={() => openLogModal()}
          icon={<TrackerIcon name="weight" size="lg" color={colors.onSurfaceVariant} />}
        />
      ) : (
        <View style={styles.list}>
          {records
            .slice()
            .reverse()
            .map((rec) => (
              <Card
                key={rec.id}
                onPress={() => openLogModal(rec)}
                style={styles.entryCard}
              >
                <View style={styles.entryMain}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.entryWeight}>{rec.weight} kg</Text>
                    <Text style={styles.entryMeta}>
                      {String(rec.date).slice(0, 10)}
                      {rec.notes ? ` • ${rec.notes}` : ''}
                    </Text>
                  </View>
                  <TouchableOpacity
                    accessibilityLabel={`Delete weight log ${rec.weight} kg`}
                    accessibilityRole="button"
                    onPress={() => confirmDelete(rec)}
                    style={styles.deleteBtn}
                  >
                    <TrackerIcon name="trash" size="xs" color={colors.error} />
                  </TouchableOpacity>
                </View>
              </Card>
            ))}
        </View>
      )}

      <Modal
        visible={modalOpen}
        transparent
        animationType={getModalAnimationType(isReduceMotion, animationsEnabled, 'slide')}
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Log Weight</Text>
              <Pressable
                accessibilityLabel="Close weight modal"
                onPress={() => setModalOpen(false)}
                style={styles.closeBtn}
              >
                <TrackerIcon name="close" size="sm" color={colors.onSurface} />
              </Pressable>
            </View>

            {formError ? <ErrorView message={formError} /> : null}

            <Input
              label="Weight (kg)"
              keyboardType="decimal-pad"
              value={weightInput}
              onChangeText={setWeightInput}
              placeholder="70.0"
            />

            <View style={styles.stepRow}>
              {[-0.5, -0.1, 0.1, 0.5].map((step) => (
                <Pressable
                  key={step}
                  onPress={() => handleStep(step)}
                  style={styles.stepChip}
                >
                  <Text style={styles.stepChipText}>
                    {step > 0 ? `+${step}` : step}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Input
              label="Date (YYYY-MM-DD)"
              value={entryDate}
              onChangeText={setEntryDate}
              placeholder={todayYmd()}
            />

            <Input
              label="Notes (optional)"
              value={notesInput}
              onChangeText={setNotesInput}
              placeholder="Morning weigh-in..."
            />

            <Button
              label={saving ? 'Saving...' : 'Save Weight'}
              loading={saving}
              onPress={() => void handleSave()}
            />
          </View>
        </View>
      </Modal>
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    topHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    backBtn: {
      minWidth: layout.minTouchTarget,
      minHeight: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.full,
      backgroundColor: colors.surfaceContainerHigh,
      borderWidth: 1,
      borderColor: colors.outlineVariant,
    },
    title: {
      fontSize: typography.lg.fontSize,
      fontWeight: '800',
      color: colors.onSurface,
    },
    subtitle: {
      fontSize: typography.xs.fontSize,
      color: colors.onSurfaceVariant,
    },
    rangeRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    rangeChip: {
      flex: 1,
      minHeight: 40,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: colors.outlineVariant,
      backgroundColor: colors.surfaceContainer,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rangeText: {
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    summaryCard: {
      marginBottom: spacing.md,
    },
    statGrid: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    statCol: {
      flex: 1,
      alignItems: 'center',
      gap: 4,
    },
    statLabel: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.6,
      color: colors.onSurfaceVariant,
    },
    statValue: {
      fontSize: typography.md.fontSize,
      fontWeight: '800',
      color: colors.onSurface,
    },
    list: {
      gap: spacing.sm,
      paddingBottom: spacing.xl,
    },
    entryCard: {
      padding: spacing.md,
    },
    entryMain: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    entryWeight: {
      fontSize: typography.base.fontSize,
      fontWeight: '800',
      color: colors.onSurface,
    },
    entryMeta: {
      fontSize: typography.xs.fontSize,
      color: colors.onSurfaceVariant,
    },
    deleteBtn: {
      minWidth: layout.minTouchTarget,
      minHeight: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: colors.scrim,
      justifyContent: 'flex-end',
    },
    modalSheet: {
      backgroundColor: colors.surfaceContainerLow,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      borderTopWidth: 1,
      borderColor: colors.outlineVariant,
      padding: spacing.lg,
      gap: spacing.md,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    modalTitle: {
      fontSize: typography.lg.fontSize,
      fontWeight: '800',
      color: colors.onSurface,
    },
    closeBtn: {
      minWidth: layout.minTouchTarget,
      minHeight: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    stepChip: {
      flex: 1,
      minHeight: 40,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.surfaceContainerHigh,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepChipText: {
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
      color: colors.onSurface,
    },
  })
}
