import { useCallback, useEffect, useMemo, useState } from 'react'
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
import { useFocusEffect, router } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import {
  trackerApi,
  type ActivityLog,
  type ActivityTemplate,
  type CreateTemplateInput,
  type UpdateTemplateInput,
} from '@/api/client'
import { Button } from '@/components/Button'
import { EmptyState } from '@/components/EmptyState'
import { ErrorView } from '@/components/ErrorView'
import { Input } from '@/components/Input'
import { LoadingState } from '@/components/LoadingState'
import { Screen } from '@/components/Screen'
import { TrackerIcon } from '@/components/TrackerIcon'
import { LogRepository, OutboxRepository, TemplateRepository } from '@/db/repository'
import { withSafeTransaction } from '@/db/transaction'
import { filterPersistentActivities } from '@/domain/activity'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { getModalAnimationType } from '@/shared/interaction/motion'
import { useTheme } from '@/theme/ThemeContext'
import {
  layout,
  normalizeColor,
  radius,
  spacing,
  typography,
  type ThemeColors,
} from '@/theme/tokens'
import { fastCache } from '@/utils/dataCache'
import { todayYmd } from '@/utils/date'
import { appEvents } from '@/utils/events'
import { computeDaysSinceLast } from './activity-report'
import { ActivityCard } from './components/ActivityCard'
import { ActivityCategoryPills } from './components/ActivityCategoryPills'
import {
  ActivityFormModal,
  type ActivityFormData,
  type ActivityStarterPreset,
} from './components/ActivityFormModal'
import {
  ActivityReportModal,
  invalidateActivityReportCache,
} from './components/ActivityReportModal'
import { ActivitySymbolBadge } from './components/ActivitySymbolBadge'

function generateLocalUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

const ACTIVITY_STARTERS: (ActivityStarterPreset & { id: string; description: string })[] = [
  { id: 'water', name: 'Water intake', description: 'Build a hydration habit', category: 'health', icon: 'droplet', color: '#38bdf8' },
  { id: 'fuel', name: 'Fuel refill', description: 'Track fuel expenses', category: 'finance', icon: 'fuel', color: '#f59e0b' },
  { id: 'jogging', name: 'Jogging / Running', description: 'Build a running routine', category: 'fitness', icon: 'activity', color: '#10b981' },
  { id: 'workout', name: 'Workout', description: 'Track exercise sessions', category: 'fitness', icon: 'dumbbell', color: '#8b5cf6' },
  { id: 'reading', name: 'Reading', description: 'Make time for books', category: 'learning', icon: 'book-open', color: '#6366f1' },
  { id: 'sleep', name: 'Sleep', description: 'Track your sleep routine', category: 'health', icon: 'moon', color: '#8b5cf6' },
  { id: 'meditation', name: 'Meditation', description: 'Mindfulness and calm', category: 'health', icon: 'brain', color: '#10b981' },
  { id: 'study', name: 'Study session', description: 'Protect focused learning time', category: 'learning', icon: 'graduation-cap', color: '#f59e0b' },
]

const PRESET_CATEGORIES = ['all', 'work', 'personal', 'fitness', 'health', 'learning', 'finance']
const RECURRENCE_FILTERS = ['all', 'daily', 'weekly', 'monthly', 'yearly', 'custom'] as const
type RecurrenceFilter = (typeof RECURRENCE_FILTERS)[number]

const ALL_TEMPLATES_CACHE_KEY = 'templates:all'

function toRecurrenceInput(
  raw: string
): CreateTemplateInput['recurrenceType'] {
  const allowed: CreateTemplateInput['recurrenceType'][] = [
    'daily',
    'weekly',
    'monthly',
    'yearly',
    'custom',
    'milestone',
    'one_time',
  ]
  const match = allowed.find((item) => item === raw.toLowerCase())
  return match ?? 'daily'
}

function getDateDaysAgoKey(daysAgo: number): string {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function ActivitiesScreen() {
  const db = useSQLiteContext()
  const [templates, setTemplates] = useState<ActivityTemplate[]>([])
  const [lastDaysMap, setLastDaysMap] = useState<Record<string, number>>({})
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [selectedRecurrence, setSelectedRecurrence] = useState<RecurrenceFilter>('all')
  const [viewArchived, setViewArchived] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Modals & action menu state
  const { colors: themeColors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const styles = useMemo(() => createStyles(themeColors), [themeColors])
  const [modalVisible, setModalVisible] = useState(false)
  const [starterPickerVisible, setStarterPickerVisible] = useState(false)
  const [starterData, setStarterData] = useState<ActivityStarterPreset | null>(null)
  const [editingTemplate, setEditingTemplate] = useState<ActivityTemplate | null>(null)
  const [reportTemplate, setReportTemplate] = useState<ActivityTemplate | null>(null)
  const [menuTemplate, setMenuTemplate] = useState<ActivityTemplate | null>(null)
  const [saving, setSaving] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  const templateRepo = useMemo(() => new TemplateRepository(db), [db])
  const logRepo = useMemo(() => new LogRepository(db), [db])
  const outboxRepo = useMemo(() => new OutboxRepository(db), [db])

  const syncCaches = useCallback((allList: ActivityTemplate[]) => {
    fastCache.set(ALL_TEMPLATES_CACHE_KEY, allList)
    fastCache.set(
      'templates',
      allList.filter((t) => t.isActive)
    )
  }, [])

  const loadLocalLastDays = useCallback(async () => {
    try {
      const todayKey = todayYmd()
      const startKey = getDateDaysAgoKey(365)
      const recentLogs = await logRepo.getByDateRange(startKey, todayKey)
      const grouped = new Map<string, ActivityLog[]>()
      for (const log of recentLogs) {
        const list = grouped.get(log.activityId) ?? []
        list.push(log)
        grouped.set(log.activityId, list)
      }
      const nextMap: Record<string, number> = {}
      for (const [activityId, logs] of grouped.entries()) {
        const days = computeDaysSinceLast(logs, todayKey)
        if (days !== null) {
          nextMap[activityId] = days
        }
      }
      setLastDaysMap(nextMap)
    } catch {
      // Non-critical metadata; ignore cleanly
    }
  }, [logRepo])

  const load = useCallback(
    async (isPull = false) => {
      if (isPull) setRefreshing(true)
      setError(null)

      // Step 1: Memory cache (instant render)
      const memoryTemplates = fastCache.get<ActivityTemplate[]>(ALL_TEMPLATES_CACHE_KEY)
      if (memoryTemplates && memoryTemplates.length > 0) {
        setTemplates(memoryTemplates)
        setLoading(false)
      }

      // Step 2: Instant local SQLite read (both active and archived)
      try {
        const cached = await templateRepo.getAllTemplates()
        if (cached.length > 0) {
          setTemplates(cached)
          syncCaches(cached)
          setLoading(false)
        }
      } catch {
        // Fall through to server fetch
      }

      void loadLocalLastDays()

      // Step 3: Skip network if fresh and not pull-to-refresh
      if (!isPull && fastCache.isFresh(ALL_TEMPLATES_CACHE_KEY)) {
        setLoading(false)
        setRefreshing(false)
        return
      }

      // Step 4: Reconcile all templates (active + archived) from server
      try {
        const result = await trackerApi.getTemplates({ activeOnly: false })
        await templateRepo.upsertFromServer(result.templates)
        const fresh = await templateRepo.getAllTemplates()
        setTemplates(fresh)
        syncCaches(fresh)
      } catch (err) {
        if (templates.length === 0 && (!memoryTemplates || memoryTemplates.length === 0)) {
          setError(err instanceof Error ? err.message : 'Unable to load activities.')
        }
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [loadLocalLastDays, syncCaches, templateRepo, templates.length]
  )

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load])
  )

  useEffect(() => {
    return appEvents.on('activities:changed', () => {
      void load(true)
    })
  }, [load])

  const handleSaveActivity = async (data: ActivityFormData) => {
    setSaving(true)
    setModalError(null)

    try {
      if (data.id) {
        const updateInput: UpdateTemplateInput = {
          name: data.name,
          category: data.category,
          recurrenceType: data.recurrenceType,
          color: data.color,
          priority: data.priority,
          icon: data.icon,
          notes: data.notes,
          amount: data.amount ?? null,
        }
        const res = await trackerApi.updateTemplate(data.id, updateInput)
        await templateRepo.upsertFromServer([res.template])
        setTemplates((prev) => {
          const next = prev.map((t) => (t.id === data.id ? res.template : t))
          syncCaches(next)
          return next
        })
        invalidateActivityReportCache(data.id)
      } else {
        const createInput: CreateTemplateInput = {
          name: data.name,
          category: data.category,
          recurrenceType: data.recurrenceType,
          color: normalizeColor(data.color, themeColors.coral),
          icon: data.icon || 'activity',
          priority: data.priority,
          notes: data.notes,
          amount: data.amount ?? null,
        }
        const res = await trackerApi.createTemplate(createInput)
        await templateRepo.upsertFromServer([res.template])
        setTemplates((prev) => {
          const next = [...prev, res.template].sort((a, b) =>
            a.name.localeCompare(b.name)
          )
          syncCaches(next)
          return next
        })
      }
      appEvents.emit('activities:changed')
      appEvents.emit('tasks:changed')
      setModalVisible(false)
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Failed to save activity.'
      )
    } finally {
      setSaving(false)
    }
  }

  const performArchiveToggle = async (target: ActivityTemplate) => {
    const nextIsActive = !target.isActive
    try {
      const res = await trackerApi.updateTemplate(target.id, {
        isActive: nextIsActive,
      })
      if (res.template.isActive !== nextIsActive) {
        Alert.alert(
          'Backend Update Required',
          'The server ignored the archive status update. Deploy the latest backend update so archiving persists on your account.'
        )
        return
      }
      await templateRepo.upsertFromServer([res.template])
      setTemplates((prev) => {
        const next = prev.map((t) => (t.id === target.id ? res.template : t))
        syncCaches(next)
        return next
      })
      invalidateActivityReportCache(target.id)
      appEvents.emit('activities:changed')
      appEvents.emit('tasks:changed')
    } catch (err) {
      Alert.alert(
        'Error',
        err instanceof Error ? err.message : 'Failed to update archive status.'
      )
    }
  }

  const handleDuplicate = async (source: ActivityTemplate) => {
    try {
      const res = await trackerApi.createTemplate({
        name: `${source.name} (Copy)`,
        category: source.category,
        type: source.type || 'CUSTOM',
        icon: source.icon || 'activity',
        color: normalizeColor(source.color, themeColors.coral),
        recurrenceType: toRecurrenceInput(source.recurrenceType),
        notes: source.notes ?? null,
        amount: source.amount ?? null,
        scheduledTime: source.scheduledTime ?? null,
        estimatedDuration: source.estimatedDuration ?? undefined,
      })
      await templateRepo.upsertFromServer([res.template])
      setTemplates((prev) => {
        const next = [...prev, res.template].sort((a, b) =>
          a.name.localeCompare(b.name)
        )
        syncCaches(next)
        return next
      })
      appEvents.emit('activities:changed')
      appEvents.emit('tasks:changed')
    } catch (err) {
      Alert.alert(
        'Duplicate Failed',
        err instanceof Error ? err.message : 'Unable to duplicate activity.'
      )
    }
  }

  const deleteSingleTemplate = async (id: string) => {
    const mutationId = generateLocalUuid()
    const outboxId = generateLocalUuid()
    await withSafeTransaction(db, async () => {
      await templateRepo.markDeleted(id)
      await outboxRepo.enqueue(
        outboxId,
        mutationId,
        'activity_template',
        id,
        'delete_template',
        { id }
      )
    })
    setTemplates((prev) => {
      const next = prev.filter((t) => t.id !== id)
      syncCaches(next)
      return next
    })
    invalidateActivityReportCache(id)
    appEvents.emit('activities:changed')
    appEvents.emit('tasks:changed')

    try {
      await trackerApi.deleteTemplate(id)
      await outboxRepo.markDone(outboxId)
    } catch {
      await outboxRepo.markFailed(outboxId, 'Network delete failed')
    }
  }

  const handleDelete = (id: string, name: string) => {
    Alert.alert(
      'Delete Activity',
      `Are you sure you want to delete "${name}"? It will be moved to Bin.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteSingleTemplate(id)
            } catch (err) {
              Alert.alert(
                'Error',
                err instanceof Error ? err.message : 'Failed to delete activity.'
              )
            }
          },
        },
      ]
    )
  }

  const persistentActivities = useMemo(
    () => filterPersistentActivities(templates),
    [templates]
  )

  const activeCount = useMemo(
    () => persistentActivities.filter((t) => t.isActive).length,
    [persistentActivities]
  )
  const archivedCount = useMemo(
    () => persistentActivities.filter((t) => !t.isActive).length,
    [persistentActivities]
  )

  const query = search.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      persistentActivities.filter((t) => {
        if (viewArchived ? t.isActive : !t.isActive) return false
        const matchesQuery =
          !query ||
          t.name.toLowerCase().includes(query) ||
          t.category.toLowerCase().includes(query) ||
          (t.notes ? t.notes.toLowerCase().includes(query) : false)
        const matchesCategory =
          selectedCategory === 'all' ||
          t.category.toLowerCase() === selectedCategory.toLowerCase()
        const matchesRecurrence =
          selectedRecurrence === 'all' ||
          t.recurrenceType.toLowerCase() === selectedRecurrence.toLowerCase()
        return matchesQuery && matchesCategory && matchesRecurrence
      }),
    [
      persistentActivities,
      query,
      selectedCategory,
      selectedRecurrence,
      viewArchived,
    ]
  )

  const toggleSelectId = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false)
    setSelectedIds(new Set())
  }, [])

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((item) => selectedIds.has(item.id))

  const handleSelectAllToggle = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set())
      return
    }
    setSelectedIds(new Set(filtered.map((item) => item.id)))
  }

  const handleBulkArchiveRestore = async () => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return
    const nextIsActive = viewArchived
    setBulkBusy(true)
    let ignoredCount = 0
    const updated: ActivityTemplate[] = []
    try {
      for (const id of ids) {
        const res = await trackerApi.updateTemplate(id, {
          isActive: nextIsActive,
        })
        if (res.template.isActive !== nextIsActive) {
          ignoredCount += 1
        } else {
          updated.push(res.template)
        }
      }
      if (updated.length > 0) {
        await templateRepo.upsertFromServer(updated)
        const updatedMap = new Map(updated.map((t) => [t.id, t]))
        setTemplates((prev) => {
          const next = prev.map((t) => updatedMap.get(t.id) ?? t)
          syncCaches(next)
          return next
        })
        appEvents.emit('activities:changed')
        appEvents.emit('tasks:changed')
      }
      if (ignoredCount > 0) {
        Alert.alert(
          'Backend Update Required',
          'The server did not persist archive status for the selected items. Deploy the latest backend update first.'
        )
      }
      exitSelectionMode()
    } catch (err) {
      Alert.alert(
        'Batch Update Failed',
        err instanceof Error ? err.message : 'Unable to update selected activities.'
      )
    } finally {
      setBulkBusy(false)
    }
  }

  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return
    Alert.alert(
      'Delete Selected Activities',
      `Move ${ids.length} selected ${ids.length === 1 ? 'activity' : 'activities'} to Recycle Bin?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBulkBusy(true)
            try {
              for (const id of ids) {
                await deleteSingleTemplate(id)
              }
              exitSelectionMode()
            } catch (err) {
              Alert.alert(
                'Batch Delete Failed',
                err instanceof Error ? err.message : 'Unable to delete selected activities.'
              )
            } finally {
              setBulkBusy(false)
            }
          },
        },
      ]
    )
  }

  if (loading && !refreshing) {
    return (
      <Screen>
        <LoadingState message="Loading activities..." />
      </Screen>
    )
  }

  const bulkFooter =
    selectionMode && selectedIds.size > 0 ? (
      <View style={styles.bulkFooter}>
        <Text style={styles.bulkCountText}>
          {selectedIds.size} selected
        </Text>
        <View style={styles.bulkActionRow}>
          <Button
            label={
              bulkBusy
                ? 'Working...'
                : viewArchived
                  ? 'Restore'
                  : 'Archive'
            }
            size="sm"
            variant="secondary"
            disabled={bulkBusy}
            onPress={() => void handleBulkArchiveRestore()}
            style={styles.bulkBtn}
          />
          <Button
            label="Delete"
            size="sm"
            variant="destructive"
            disabled={bulkBusy}
            onPress={handleBulkDelete}
            style={styles.bulkBtn}
          />
        </View>
      </View>
    ) : undefined

  return (
    <Screen
      onRefresh={() => void load(true)}
      refreshing={refreshing}
      footer={bulkFooter}
    >
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          onPress={() => router.back()}
          style={styles.backBtn}
        >
          <TrackerIcon name="chevron-left" size="sm" color={themeColors.textMuted} />
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <View style={styles.headerRow}>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.title}>Activities</Text>
            <Text style={styles.subtitle}>
              Tap an activity for heatmaps & history, or use ⋯ for actions.
            </Text>
          </View>
          <Button
            label="+ New"
            size="sm"
            onPress={() => {
              setEditingTemplate(null)
              setStarterData(null)
              setModalError(null)
              setStarterPickerVisible(true)
            }}
            accessibilityLabel="Create new activity"
          />
        </View>
      </View>

      {/* Active vs Archived Switcher + Select Mode Toggle */}
      <View style={styles.toolbarRow}>
        <View style={styles.modeSwitcher}>
          <Pressable
            onPress={() => {
              setViewArchived(false)
              exitSelectionMode()
            }}
            style={[styles.modeTab, !viewArchived && styles.modeTabActive]}
            accessibilityRole="button"
            accessibilityLabel={`View active activities (${activeCount})`}
          >
            <Text
              style={[
                styles.modeTabText,
                !viewArchived && styles.modeTabTextActive,
              ]}
            >
              Active ({activeCount})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setViewArchived(true)
              exitSelectionMode()
            }}
            style={[styles.modeTab, viewArchived && styles.modeTabActive]}
            accessibilityRole="button"
            accessibilityLabel={`View archived activities (${archivedCount})`}
          >
            <Text
              style={[
                styles.modeTabText,
                viewArchived && styles.modeTabTextActive,
              ]}
            >
              Archived ({archivedCount})
            </Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => {
            if (selectionMode) exitSelectionMode()
            else setSelectionMode(true)
          }}
          style={[
            styles.selectToggleBtn,
            selectionMode && { borderColor: themeColors.primary },
          ]}
          accessibilityRole="button"
          accessibilityLabel={selectionMode ? 'Done selecting' : 'Select multiple activities'}
        >
          <Text
            style={[
              styles.selectToggleText,
              selectionMode && { color: themeColors.primary },
            ]}
          >
            {selectionMode ? 'Done' : 'Select'}
          </Text>
        </Pressable>
      </View>

      {/* Select All Strip */}
      {selectionMode && filtered.length > 0 ? (
        <View style={styles.selectionStrip}>
          <Pressable
            onPress={handleSelectAllToggle}
            style={styles.selectAllBtn}
            accessibilityRole="button"
          >
            <TrackerIcon
              name={allVisibleSelected ? 'check' : 'task'}
              size="xs"
              color={themeColors.primary}
            />
            <Text style={styles.selectAllText}>
              {allVisibleSelected
                ? `Deselect All (${filtered.length})`
                : `Select All (${filtered.length})`}
            </Text>
          </Pressable>
          <Text style={styles.selectionHint}>
            Tap cards to pick
          </Text>
        </View>
      ) : null}

      {/* Category Pills */}
      <ActivityCategoryPills
        categories={PRESET_CATEGORIES}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
      />

      {/* Recurrence Filter Pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.recurrenceRow}
      >
        {RECURRENCE_FILTERS.map((rec) => {
          const active = selectedRecurrence === rec
          return (
            <Pressable
              key={rec}
              onPress={() => setSelectedRecurrence(rec)}
              style={[
                styles.recurrencePill,
                active && styles.recurrencePillActive,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Filter by ${rec} recurrence`}
            >
              <Text
                style={[
                  styles.recurrencePillText,
                  active && styles.recurrencePillTextActive,
                ]}
              >
                {rec === 'all' ? 'All Frequencies' : rec.charAt(0).toUpperCase() + rec.slice(1)}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>

      {/* Search Input */}
      <Input
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        onChangeText={setSearch}
        placeholder="Search by name, category, or notes..."
        value={search}
      />

      {error ? <ErrorView message={error} onRetry={() => void load(true)} /> : null}

      {/* Activity List */}
      {filtered.length === 0 ? (
        <EmptyState
          title={viewArchived ? 'No archived activities' : 'No activities found'}
          message={
            query || selectedCategory !== 'all' || selectedRecurrence !== 'all'
              ? 'Try adjusting your search, category, or frequency filters.'
              : viewArchived
                ? 'Archived activities you pause or retire will appear here.'
                : 'Add your first recurring habit or daily routine.'
          }
        />
      ) : (
        <View style={styles.list}>
          {filtered.map((item) => (
            <ActivityCard
              key={item.id}
              template={item}
              selectionMode={selectionMode}
              isSelected={selectedIds.has(item.id)}
              onToggleSelect={toggleSelectId}
              lastDaysAgo={lastDaysMap[item.id] ?? null}
              onPress={(t) => setReportTemplate(t)}
              onLongPress={(t) => {
                setSelectionMode(true)
                toggleSelectId(t.id)
              }}
              onOpenMenu={(t) => setMenuTemplate(t)}
            />
          ))}
        </View>
      )}

      {/* Three-dot Action Menu Bottom Sheet */}
      <Modal
        visible={!!menuTemplate}
        transparent
        animationType={getModalAnimationType(isReduceMotion, animationsEnabled, 'fade')}
        onRequestClose={() => setMenuTemplate(null)}
      >
        <Pressable
          style={styles.menuOverlay}
          onPress={() => setMenuTemplate(null)}
        >
          <Pressable
            style={styles.menuSheet}
            onPress={(e) => e.stopPropagation?.()}
          >
            {menuTemplate ? (
              <>
                <View style={styles.menuHeader}>
                  <ActivitySymbolBadge
                    symbol={menuTemplate.icon}
                    color={menuTemplate.color}
                    size="md"
                  />
                  <View style={styles.menuHeaderCopy}>
                    <Text style={styles.menuTitle} numberOfLines={1}>
                      {menuTemplate.name}
                    </Text>
                    <Text style={styles.menuSubtitle}>
                      {menuTemplate.category.toUpperCase()} · {menuTemplate.recurrenceType.toUpperCase()}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setMenuTemplate(null)}
                    style={styles.menuCloseBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Close actions menu"
                  >
                    <TrackerIcon name="x" size="sm" color={themeColors.textMuted} />
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.menuActionRow}
                  onPress={() => {
                    const target = menuTemplate
                    setMenuTemplate(null)
                    setReportTemplate(target)
                  }}
                  accessibilityRole="button"
                >
                  <TrackerIcon name="activity" size="sm" color={themeColors.primary} />
                  <Text style={styles.menuActionText}>View Report & Heatmap</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.menuActionRow}
                  onPress={() => {
                    const target = menuTemplate
                    setMenuTemplate(null)
                    setEditingTemplate(target)
                    setStarterData(null)
                    setModalError(null)
                    setModalVisible(true)
                  }}
                  accessibilityRole="button"
                >
                  <TrackerIcon name="edit" size="sm" color={themeColors.text} />
                  <Text style={styles.menuActionText}>Edit Activity</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.menuActionRow}
                  onPress={() => {
                    const target = menuTemplate
                    setMenuTemplate(null)
                    void handleDuplicate(target)
                  }}
                  accessibilityRole="button"
                >
                  <TrackerIcon name="plus" size="sm" color={themeColors.text} />
                  <Text style={styles.menuActionText}>Duplicate Activity</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.menuActionRow}
                  onPress={() => {
                    const target = menuTemplate
                    setMenuTemplate(null)
                    void performArchiveToggle(target)
                  }}
                  accessibilityRole="button"
                >
                  <TrackerIcon
                    name={menuTemplate.isActive ? 'folder' : 'restore'}
                    size="sm"
                    color={themeColors.warning}
                  />
                  <Text style={styles.menuActionText}>
                    {menuTemplate.isActive ? 'Archive Activity' : 'Restore Activity'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.menuActionRow, styles.menuActionRowDanger]}
                  onPress={() => {
                    const target = menuTemplate
                    setMenuTemplate(null)
                    handleDelete(target.id, target.name)
                  }}
                  accessibilityRole="button"
                >
                  <TrackerIcon name="trash" size="sm" color={themeColors.danger} />
                  <Text style={[styles.menuActionText, { color: themeColors.danger }]}>
                    Delete to Bin
                  </Text>
                </TouchableOpacity>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Activity Report, Heatmap & History Modal */}
      <ActivityReportModal
        visible={!!reportTemplate}
        template={reportTemplate}
        onClose={() => setReportTemplate(null)}
        onEdit={(t) => {
          setEditingTemplate(t)
          setStarterData(null)
          setModalError(null)
          setModalVisible(true)
        }}
        onToggleArchive={(t) => void performArchiveToggle(t)}
      />

      {/* Starter gallery */}
      <Modal
        visible={starterPickerVisible}
        transparent
        animationType={getModalAnimationType(isReduceMotion, animationsEnabled, 'slide')}
        onRequestClose={() => setStarterPickerVisible(false)}
      >
        <View style={[styles.starterOverlay, { backgroundColor: themeColors.scrim }]}>
          <View style={[styles.starterPanel, { backgroundColor: themeColors.surfaceContainerLow }]}>
            <View style={styles.starterHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.starterTitle, { color: themeColors.text }]}>
                  Create an activity
                </Text>
                <Text style={[styles.starterSubtitle, { color: themeColors.textMuted }]}>
                  Choose a starter and customize it, or start from scratch.
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close activity starters"
                onPress={() => setStarterPickerVisible(false)}
                style={styles.starterClose}
              >
                <Text style={{ color: themeColors.text, fontSize: 22 }}>×</Text>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.starterGrid}>
              {ACTIVITY_STARTERS.map((starter) => (
                <Pressable
                  key={starter.id}
                  accessibilityRole="button"
                  onPress={() => {
                    setStarterData(starter)
                    setEditingTemplate(null)
                    setModalError(null)
                    setStarterPickerVisible(false)
                    setModalVisible(true)
                  }}
                  style={({ pressed }) => [
                    styles.starterCard,
                    {
                      borderColor: themeColors.border,
                      backgroundColor: pressed
                        ? themeColors.surfaceRaised
                        : themeColors.surface,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.starterIcon,
                      { backgroundColor: starter.color + '20' },
                    ]}
                  >
                    <TrackerIcon name={starter.icon} size="sm" color={starter.color} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.starterName, { color: themeColors.text }]}>
                      {starter.name}
                    </Text>
                    <Text
                      style={[
                        styles.starterDescription,
                        { color: themeColors.textMuted },
                      ]}
                    >
                      {starter.description}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
            <Button
              label="Start from scratch"
              variant="secondary"
              onPress={() => {
                setStarterData(null)
                setEditingTemplate(null)
                setModalError(null)
                setStarterPickerVisible(false)
                setModalVisible(true)
              }}
            />
          </View>
        </View>
      </Modal>

      {/* Modal for Create / Edit Activity */}
      <ActivityFormModal
        error={modalError}
        initialData={editingTemplate}
        starterData={starterData}
        onClose={() => {
          setEditingTemplate(null)
          setModalVisible(false)
        }}
        onSubmit={handleSaveActivity}
        saving={saving}
        visible={modalVisible}
      />
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    starterOverlay: { flex: 1, justifyContent: 'flex-end' },
    starterPanel: {
      maxHeight: '88%',
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      padding: spacing.md,
      gap: spacing.md,
    },
    starterHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    starterTitle: {
      fontSize: typography.lg.fontSize,
      lineHeight: typography.lg.lineHeight,
      fontWeight: '800',
    },
    starterSubtitle: {
      fontSize: typography.sm.fontSize,
      lineHeight: typography.sm.lineHeight,
      marginTop: 3,
    },
    starterClose: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    starterGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      paddingBottom: spacing.sm,
    },
    starterCard: {
      width: '48%',
      minHeight: 108,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.sm,
      gap: spacing.sm,
    },
    starterIcon: {
      width: 36,
      height: 36,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    starterName: { fontSize: typography.sm.fontSize, fontWeight: '700' },
    starterDescription: {
      fontSize: typography.xs.fontSize,
      lineHeight: typography.xs.lineHeight,
    },
    header: {
      gap: spacing.xs,
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: spacing.xs,
      minHeight: layout.minTouchTarget,
      paddingRight: spacing.sm,
    },
    backText: {
      color: colors.textMuted,
      fontSize: typography.sm.fontSize,
      fontWeight: '600',
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    headerTitleWrap: {
      flex: 1,
    },
    title: {
      color: colors.text,
      fontSize: typography.xl.fontSize,
      lineHeight: typography.xl.lineHeight,
      fontWeight: '800',
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: typography.sm.fontSize,
      lineHeight: typography.sm.lineHeight,
    },
    toolbarRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    modeSwitcher: {
      flex: 1,
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: 3,
      gap: 4,
    },
    modeTab: {
      flex: 1,
      minHeight: 40,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
    },
    modeTabActive: {
      backgroundColor: colors.primary,
    },
    modeTabText: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    modeTabTextActive: {
      color: colors.white,
    },
    selectToggleBtn: {
      minHeight: layout.minTouchTarget,
      paddingHorizontal: spacing.md,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    selectToggleText: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    selectionStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    selectAllBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: 36,
      paddingHorizontal: 6,
    },
    selectAllText: {
      color: colors.primary,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    selectionHint: {
      color: colors.textSubtle,
      fontSize: typography.xs.fontSize,
    },
    recurrenceRow: {
      flexDirection: 'row',
      gap: spacing.xs,
      paddingVertical: 2,
    },
    recurrencePill: {
      minHeight: 34,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.full,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    recurrencePillActive: {
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.primary,
    },
    recurrencePillText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    recurrencePillTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    list: {
      gap: spacing.sm,
      paddingBottom: spacing.xl,
    },
    bulkFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      gap: spacing.sm,
    },
    bulkCountText: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '700',
    },
    bulkActionRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    bulkBtn: {
      minWidth: 92,
    },
    menuOverlay: {
      flex: 1,
      backgroundColor: colors.scrim,
      justifyContent: 'flex-end',
    },
    menuSheet: {
      backgroundColor: colors.surfaceContainerLow,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      borderTopWidth: 1,
      borderColor: colors.outlineVariant,
      padding: spacing.md,
      paddingBottom: spacing.xl,
      gap: 4,
    },
    menuHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingBottom: spacing.sm,
      marginBottom: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    menuHeaderCopy: {
      flex: 1,
      gap: 2,
    },
    menuTitle: {
      color: colors.text,
      fontSize: typography.md.fontSize,
      fontWeight: '800',
    },
    menuSubtitle: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    menuCloseBtn: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    menuActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: layout.minTouchTarget,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
    },
    menuActionRowDanger: {
      marginTop: 4,
    },
    menuActionText: {
      color: colors.text,
      fontSize: typography.md.fontSize,
      fontWeight: '600',
    },
  })
}
