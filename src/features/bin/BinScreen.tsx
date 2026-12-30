import { useCallback, useMemo, useState } from 'react'
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { trackerApi, type BinEntityType, type BinItem } from '@/api/client'
import { Button } from '@/components/Button'
import { Card } from '@/components/Card'
import { EmptyState } from '@/components/EmptyState'
import { ErrorView } from '@/components/ErrorView'
import { LoadingState } from '@/components/LoadingState'
import { Screen } from '@/components/Screen'
import { TrackerIcon, type TrackerIconName } from '@/components/TrackerIcon'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { getModalAnimationType } from '@/shared/interaction/motion'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import { appEvents } from '@/utils/events'

const FILTER_TYPES = ['all', 'journal', 'note', 'activity_template', 'weight', 'leave', 'vault'] as const

function getEntityIcon(type: BinItem['entityType']): TrackerIconName {
  switch (type) {
    case 'journal':
      return 'journal'
    case 'note':
      return 'notes'
    case 'activity_template':
      return 'activity'
    case 'weight':
      return 'weight'
    case 'leave':
      return 'calendar'
    case 'vault':
      return 'vault'
    default:
      return 'trash'
  }
}

function getEntityColor(type: BinItem['entityType'], colors: ThemeColors): string {
  switch (type) {
    case 'journal':
      return colors.coral
    case 'note':
      return colors.sky
    case 'activity_template':
      return colors.emerald
    case 'weight':
      return colors.purple
    case 'leave':
      return colors.warning
    case 'vault':
      return colors.indigo
    default:
      return colors.textMuted
  }
}

function emitRestoredEvents(entityTypes: Iterable<BinEntityType>) {
  const seen = new Set(entityTypes)
  if (seen.has('note')) appEvents.emit('notes:changed')
  if (seen.has('journal')) appEvents.emit('journal:changed')
  if (seen.has('activity_template')) {
    appEvents.emit('activities:changed')
    appEvents.emit('tasks:changed')
  }
  if (seen.has('weight')) appEvents.emit('weight:changed')
  if (seen.has('leave')) {
    appEvents.emit('leave:changed')
    appEvents.emit('calendar:changed')
  }
  if (seen.has('vault')) appEvents.emit('vault:changed')
}

export function BinScreen() {
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const insets = useSafeAreaInsets()
  const styles = useMemo(() => createStyles(colors), [colors])
  const [items, setItems] = useState<BinItem[]>([])
  const [filter, setFilter] = useState<(typeof FILTER_TYPES)[number]>('all')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [batchBusy, setBatchBusy] = useState<'restore' | 'delete' | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [actionItem, setActionItem] = useState<BinItem | null>(null)

  const loadBin = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true)
    else setLoading(true)
    setError(null)

    try {
      const res = await trackerApi.getBinItems()
      setItems(res.items)
      const validIds = new Set(res.items.map((item) => item.id))
      setSelectedIds((prev) => {
        const next = new Set<string>()
        for (const id of prev) {
          if (validIds.has(id)) next.add(id)
        }
        return next
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Bin.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      void loadBin()
    }, [loadBin])
  )

  const filtered = useMemo(
    () =>
      items.filter((item) => {
        if (filter === 'all') return true
        return item.entityType === filter
      }),
    [items, filter]
  )

  const selectedVisibleItems = useMemo(
    () => filtered.filter((item) => selectedIds.has(item.id)),
    [filtered, selectedIds]
  )
  const allVisibleSelected =
    filtered.length > 0 && selectedVisibleItems.length === filtered.length

  const toggleItemSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleToggleSelectAll = () => {
    if (filtered.length === 0) return
    if (allVisibleSelected) {
      setSelectedIds(new Set())
      setSelectionMode(false)
    } else {
      setSelectionMode(true)
      setSelectedIds(new Set(filtered.map((item) => item.id)))
    }
  }

  const exitSelectionMode = () => {
    setSelectionMode(false)
    setSelectedIds(new Set())
  }

  const handleRestoreOne = async (item: BinItem) => {
    setActionItem(null)
    setBusyId(item.id)
    try {
      await trackerApi.restoreBinItem(item.entityType, item.id)
      setItems((prev) => prev.filter((i) => i.id !== item.id))
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(item.id)
        return next
      })
      emitRestoredEvents([item.entityType])
      Alert.alert('Restored', `"${item.title}" has been restored.`)
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to restore item.')
    } finally {
      setBusyId(null)
    }
  }

  const performPermanentDeleteOne = async (item: BinItem) => {
    setBusyId(item.id)
    try {
      await trackerApi.deleteBinItem(item.entityType, item.id)
      setItems((prev) => prev.filter((i) => i.id !== item.id))
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(item.id)
        return next
      })
    } catch (err) {
      Alert.alert('Delete Failed', err instanceof Error ? err.message : 'Failed to permanently delete item.')
    } finally {
      setBusyId(null)
    }
  }

  const confirmDeleteOne = (item: BinItem) => {
    setActionItem(null)
    Alert.alert(
      'Delete Permanently',
      `Remove "${item.title}" from Recycle Bin? You won't be able to restore it again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Forever',
          style: 'destructive',
          onPress: () => void performPermanentDeleteOne(item),
        },
      ]
    )
  }

  const executeBatch = async (action: 'restore' | 'delete', targets: BinItem[]) => {
    if (targets.length === 0) return
    setBatchBusy(action)
    const payload = targets.map((t) => ({ entityType: t.entityType, id: t.id }))

    try {
      try {
        await trackerApi.batchBinAction(action, payload)
      } catch (err) {
        if (action === 'restore') {
          await Promise.all(targets.map((t) => trackerApi.restoreBinItem(t.entityType, t.id)))
        } else {
          throw err
        }
      }

      const removedSet = new Set(targets.map((t) => t.id))
      setItems((prev) => prev.filter((item) => !removedSet.has(item.id)))
      exitSelectionMode()

      if (action === 'restore') {
        emitRestoredEvents(targets.map((t) => t.entityType))
        Alert.alert(
          'Restored',
          `${targets.length} item${targets.length === 1 ? '' : 's'} restored.`
        )
      } else {
        Alert.alert(
          'Deleted Permanently',
          `${targets.length} item${targets.length === 1 ? '' : 's'} permanently removed from Recycle Bin.`
        )
      }
    } catch (err) {
      Alert.alert(
        action === 'restore' ? 'Restore Failed' : 'Delete Failed',
        err instanceof Error ? err.message : 'Unable to complete batch action.'
      )
    } finally {
      setBatchBusy(null)
    }
  }

  const handleBatchRestore = () => {
    const targets = selectedVisibleItems
    if (targets.length === 0) return
    void executeBatch('restore', targets)
  }

  const handleBatchDelete = () => {
    const targets = selectedVisibleItems
    if (targets.length === 0) return
    Alert.alert(
      allVisibleSelected && targets.length > 1 ? 'Delete All Selected' : 'Delete Permanently',
      `Permanently remove ${targets.length} item${targets.length === 1 ? '' : 's'} from Recycle Bin? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: `Delete (${targets.length})`,
          style: 'destructive',
          onPress: () => void executeBatch('delete', targets),
        },
      ]
    )
  }

  const renderBackRow = () => (
    <View style={styles.topNavRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        hitSlop={8}
        onPress={() => router.back()}
        style={styles.backBtn}
      >
        <TrackerIcon name="chevron-left" size="sm" color={colors.textMuted} />
        <Text style={styles.backText}>Back</Text>
      </Pressable>

      {filtered.length > 0 ? (
        <View style={styles.topNavActions}>
          <TouchableOpacity
            onPress={handleToggleSelectAll}
            style={[
              styles.toolPill,
              allVisibleSelected && styles.toolPillActive,
            ]}
            accessibilityRole="button"
            accessibilityLabel={allVisibleSelected ? 'Deselect all items' : 'Select all items'}
          >
            <Text
              style={[
                styles.toolPillText,
                allVisibleSelected && styles.toolPillTextActive,
              ]}
            >
              {allVisibleSelected ? 'Deselect All' : 'Select All'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              if (selectionMode || selectedIds.size > 0) {
                exitSelectionMode()
              } else {
                setSelectionMode(true)
              }
            }}
            style={[
              styles.toolPill,
              (selectionMode || selectedIds.size > 0) && styles.toolPillSecondaryActive,
            ]}
            accessibilityRole="button"
            accessibilityLabel={selectionMode || selectedIds.size > 0 ? 'Done selecting' : 'Select items'}
          >
            <Text style={styles.toolPillText}>
              {selectionMode || selectedIds.size > 0 ? 'Done' : 'Select'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  )

  if (loading && !refreshing) {
    return (
      <Screen>
        {renderBackRow()}
        <LoadingState message="Loading Bin items..." />
      </Screen>
    )
  }

  const showCheckboxes = selectionMode || selectedIds.size > 0
  const selectedCount = selectedVisibleItems.length

  const batchFooter =
    selectedCount > 0 ? (
      <View
        style={[
          styles.batchFooter,
          { paddingBottom: Math.max(insets.bottom, spacing.sm) },
        ]}
      >
        <Text style={styles.batchCountText}>
          {selectedCount} of {filtered.length} selected
        </Text>
        <View style={styles.batchButtonRow}>
          <Button
            label={
              batchBusy === 'restore'
                ? 'Restoring...'
                : allVisibleSelected && selectedCount > 1
                  ? `Restore All (${selectedCount})`
                  : `Restore (${selectedCount})`
            }
            variant="primary"
            size="sm"
            onPress={handleBatchRestore}
            disabled={batchBusy !== null}
            style={styles.batchBtn}
            accessibilityLabel="Restore selected items"
          />
          <Button
            label={
              batchBusy === 'delete'
                ? 'Deleting...'
                : allVisibleSelected && selectedCount > 1
                  ? `Delete All (${selectedCount})`
                  : `Delete (${selectedCount})`
            }
            variant="destructive"
            size="sm"
            onPress={handleBatchDelete}
            disabled={batchBusy !== null}
            style={styles.batchBtn}
            accessibilityLabel="Permanently delete selected items"
          />
        </View>
      </View>
    ) : undefined

  return (
    <Screen
      onRefresh={() => void loadBin(true)}
      refreshing={refreshing}
      footer={batchFooter}
    >
      {renderBackRow()}

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Recycle Bin</Text>
        <Text style={styles.subtitle}>
          Restore deleted records or permanently clear items from your bin.
        </Text>
      </View>

      {/* Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterScroll}
      >
        {FILTER_TYPES.map((t) => {
          const isSelected = filter === t
          const label =
            t === 'all'
              ? 'All'
              : t === 'activity_template'
              ? 'Activities'
              : t === 'note'
              ? 'Notes'
              : t === 'journal'
              ? 'Journal'
              : t === 'weight'
              ? 'Weight'
              : t === 'leave'
              ? 'Time Off'
              : 'Vault'

          return (
            <TouchableOpacity
              key={t}
              onPress={() => setFilter(t)}
              style={[styles.filterChip, isSelected && styles.filterChipActive]}
              accessibilityRole="button"
              accessibilityLabel={`Filter by ${label}`}
            >
              <Text
                style={[
                  styles.filterChipText,
                  isSelected && styles.filterChipTextActive,
                ]}
              >
                {label}
              </Text>
            </TouchableOpacity>
          )
        })}
      </ScrollView>

      {error ? (
        <ErrorView message={error} onRetry={() => void loadBin()} />
      ) : null}

      {/* Deleted Items List */}
      {filtered.length === 0 ? (
        <EmptyState
          message="No soft-deleted records in the bin."
          title="Bin is empty"
        />
      ) : (
        <View style={styles.list}>
          {filtered.map((item) => {
            const iconName = getEntityIcon(item.entityType)
            const iconColor = getEntityColor(item.entityType, colors)
            const isBusy = busyId === item.id || batchBusy !== null
            const isChecked = selectedIds.has(item.id)

            return (
              <TouchableOpacity
                key={item.id}
                activeOpacity={0.82}
                disabled={isBusy}
                onPress={() => {
                  if (showCheckboxes) {
                    toggleItemSelection(item.id)
                  } else {
                    setActionItem(item)
                  }
                }}
                onLongPress={() => {
                  setSelectionMode(true)
                  setSelectedIds((prev) => new Set(prev).add(item.id))
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  showCheckboxes
                    ? `${isChecked ? 'Deselect' : 'Select'} ${item.title}`
                    : `Options for ${item.title}`
                }
              >
                <Card
                  style={[
                    styles.card,
                    isChecked && styles.cardSelected,
                  ]}
                >
                  <View style={styles.cardRow}>
                    {showCheckboxes ? (
                      <View
                        style={[
                          styles.checkbox,
                          isChecked && styles.checkboxChecked,
                        ]}
                      >
                        {isChecked ? (
                          <TrackerIcon name="check" size="xs" color={colors.white} />
                        ) : null}
                      </View>
                    ) : null}

                    <View
                      style={[
                        styles.iconCircle,
                        { backgroundColor: `${iconColor}22` },
                      ]}
                    >
                      <TrackerIcon name={iconName} size="xs" color={iconColor} />
                    </View>

                    <View style={styles.copyWrap}>
                      <Text style={styles.itemTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      {item.preview ? (
                        <Text style={styles.itemPreview} numberOfLines={1}>
                          {item.preview}
                        </Text>
                      ) : null}
                      <Text style={styles.dateText}>
                        Deleted {new Date(item.deletedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </Text>
                    </View>

                    {!showCheckboxes ? (
                      <TouchableOpacity
                        onPress={() => setActionItem(item)}
                        disabled={isBusy}
                        hitSlop={6}
                        style={styles.overflowBtn}
                        accessibilityRole="button"
                        accessibilityLabel={`More actions for ${item.title}`}
                      >
                        <TrackerIcon
                          name="more-horizontal"
                          size="sm"
                          color={colors.textMuted}
                        />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </Card>
              </TouchableOpacity>
            )
          })}
        </View>
      )}

      {/* Per-Item Three-Dot Action Sheet */}
      <Modal
        visible={actionItem !== null}
        transparent
        animationType={getModalAnimationType(isReduceMotion, animationsEnabled, 'fade')}
        onRequestClose={() => setActionItem(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActionItem(null)}
            accessibilityLabel="Close item actions"
          />
          {actionItem ? (
            <View
              style={[
                styles.sheet,
                { paddingBottom: Math.max(insets.bottom, spacing.md) },
              ]}
            >
              <View style={styles.sheetHeader}>
                <View style={styles.copyWrap}>
                  <Text style={styles.sheetTitle} numberOfLines={1}>
                    {actionItem.title}
                  </Text>
                  <Text style={styles.sheetSubtitle}>
                    Deleted{' '}
                    {new Date(actionItem.deletedAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </Text>
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Restore ${actionItem.title}`}
                onPress={() => void handleRestoreOne(actionItem)}
                style={({ pressed }) => [
                  styles.sheetAction,
                  pressed && styles.sheetActionPressed,
                ]}
              >
                <View style={[styles.sheetIconWrap, { backgroundColor: colors.emeraldSubtle }]}>
                  <TrackerIcon name="restore" size="sm" color={colors.emerald} />
                </View>
                <View style={styles.copyWrap}>
                  <Text style={styles.sheetActionTitle}>Restore Item</Text>
                  <Text style={styles.sheetActionDesc}>
                    Move back to its original module immediately.
                  </Text>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Permanently delete ${actionItem.title}`}
                onPress={() => confirmDeleteOne(actionItem)}
                style={({ pressed }) => [
                  styles.sheetAction,
                  pressed && styles.sheetActionPressed,
                ]}
              >
                <View style={[styles.sheetIconWrap, { backgroundColor: colors.dangerSubtle }]}>
                  <TrackerIcon name="trash" size="sm" color={colors.danger} />
                </View>
                <View style={styles.copyWrap}>
                  <Text style={[styles.sheetActionTitle, { color: colors.danger }]}>
                    Delete Permanently
                  </Text>
                  <Text style={styles.sheetActionDesc}>
                    Remove permanently from Recycle Bin. Cannot be undone.
                  </Text>
                </View>
              </Pressable>

              <Button
                label="Cancel"
                variant="outline"
                onPress={() => setActionItem(null)}
              />
            </View>
          ) : null}
        </View>
      </Modal>
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    topNavRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: layout.minTouchTarget,
      paddingRight: spacing.sm,
    },
    backText: {
      color: colors.textMuted,
      fontSize: typography.sm.fontSize,
      fontWeight: '600',
    },
    topNavActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    toolPill: {
      minHeight: 38,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    toolPillActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    toolPillSecondaryActive: {
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.primary,
    },
    toolPillText: {
      color: colors.text,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    toolPillTextActive: {
      color: colors.white,
    },
    header: {
      gap: spacing.xs,
    },
    title: {
      color: colors.text,
      fontSize: typography.hero.fontSize,
      lineHeight: typography.hero.lineHeight,
      fontWeight: '800',
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: typography.sm.fontSize,
      lineHeight: typography.sm.lineHeight,
    },
    filterScroll: {
      gap: spacing.xs,
      paddingVertical: 2,
    },
    filterChip: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radius.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    filterChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    filterChipText: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
    },
    filterChipTextActive: {
      color: colors.white,
    },
    list: {
      gap: spacing.sm,
    },
    card: {
      padding: spacing.md,
    },
    cardSelected: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySubtle,
    },
    cardRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: colors.borderMuted,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
    },
    checkboxChecked: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    iconCircle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    copyWrap: {
      flex: 1,
      gap: 2,
    },
    itemTitle: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '700',
    },
    itemPreview: {
      color: colors.textMuted,
      fontSize: 11,
    },
    dateText: {
      color: colors.textSubtle,
      fontSize: 10,
    },
    overflowBtn: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.full,
    },
    batchFooter: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      gap: spacing.sm,
    },
    batchCountText: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    batchButtonRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    batchBtn: {
      flex: 1,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: colors.scrim,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.surfaceContainerLow,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderTopWidth: 1,
      borderColor: colors.outlineVariant,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      gap: spacing.sm,
    },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingBottom: spacing.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    sheetTitle: {
      color: colors.text,
      fontSize: typography.md.fontSize,
      fontWeight: '800',
    },
    sheetSubtitle: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
    },
    sheetAction: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minTouchTarget,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceRaised,
    },
    sheetActionPressed: {
      opacity: 0.8,
    },
    sheetIconWrap: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sheetActionTitle: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '700',
    },
    sheetActionDesc: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      lineHeight: typography.xs.lineHeight,
    },
  })
}
