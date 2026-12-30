import { useEffect, useMemo, useState } from 'react'
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { router } from 'expo-router'
import { trackerApi } from '@/api/client'
import { Button } from '@/components/Button'
import { TrackerIcon } from '@/components/TrackerIcon'
import { HapticsService } from '@/shared/interaction/haptics'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { getModalAnimationType } from '@/shared/interaction/motion'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import { appEvents } from '@/utils/events'
import {
  DEFAULT_TODAY_DASHBOARD_CONFIG,
  TODAY_DASHBOARD_META,
  moveDashboardWidget,
  toggleDashboardWidgetVisibility,
  type TodayDashboardConfig,
  type TodayDashboardItemId,
} from '../todayDashboardConfig'

interface EditTodayDashboardModalProps {
  visible: boolean
  config: TodayDashboardConfig
  onChange: (next: TodayDashboardConfig) => void
  onClose: () => void
}

export function EditTodayDashboardModal({
  visible,
  config,
  onChange,
  onClose,
}: EditTodayDashboardModalProps) {
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const styles = useMemo(() => createStyles(colors), [colors])

  const [expandedId, setExpandedId] = useState<TodayDashboardItemId | null>(null)
  const [weeklyGoal, setWeeklyGoal] = useState(40)
  const [startOfWeek, setStartOfWeek] = useState<'monday' | 'sunday'>('monday')
  const [savingWorkSettings, setSavingWorkSettings] = useState(false)

  useEffect(() => {
    if (!visible) return
    let active = true
    void trackerApi
      .getSettings()
      .then(({ settings }) => {
        if (!active) return
        setWeeklyGoal(settings.workHours.weeklyGoal ?? 40)
        setStartOfWeek(settings.workHours.startOfWeek === 'sunday' ? 'sunday' : 'monday')
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [visible])

  const handleToggleVisible = (id: TodayDashboardItemId) => {
    HapticsService.triggerAction('toggleSetting')
    onChange({
      ...config,
      hidden: toggleDashboardWidgetVisibility(config.hidden, id),
    })
  }

  const handleMove = (id: TodayDashboardItemId, dir: 'up' | 'down') => {
    HapticsService.triggerAction('toggleSetting')
    onChange({
      ...config,
      order: moveDashboardWidget(config.order, id, dir),
    })
  }

  const updateWorkGoal = async (delta: number) => {
    const nextGoal = Math.max(1, Math.min(168, weeklyGoal + delta))
    setWeeklyGoal(nextGoal)
    setSavingWorkSettings(true)
    try {
      await trackerApi.updateSettings({ workHours: { weeklyGoal: nextGoal } })
      HapticsService.triggerAction('saveSuccess')
      appEvents.emit('settings:changed')
      appEvents.emit('work_session:changed')
    } catch {
      HapticsService.triggerAction('error')
    } finally {
      setSavingWorkSettings(false)
    }
  }

  const updateWeekStart = async (nextStart: 'monday' | 'sunday') => {
    setStartOfWeek(nextStart)
    setSavingWorkSettings(true)
    try {
      await trackerApi.updateSettings({ workHours: { startOfWeek: nextStart } })
      HapticsService.triggerAction('saveSuccess')
      appEvents.emit('settings:changed')
      appEvents.emit('work_session:changed')
    } catch {
      HapticsService.triggerAction('error')
    } finally {
      setSavingWorkSettings(false)
    }
  }

  const renderWidgetSettings = (id: TodayDashboardItemId) => {
    switch (id) {
      case 'tasks':
        return (
          <View style={styles.settingsBody}>
            <View style={styles.settingSwitchRow}>
              <Text style={styles.settingLabel}>Show completion progress bar</Text>
              <Switch
                value={config.widgetSettings.tasks.showProgressBar}
                onValueChange={(v) =>
                  onChange({
                    ...config,
                    widgetSettings: {
                      ...config.widgetSettings,
                      tasks: { ...config.widgetSettings.tasks, showProgressBar: v },
                    },
                  })
                }
                trackColor={{ false: colors.surfaceContainerHighest, true: colors.primary }}
              />
            </View>
            <View style={styles.settingSwitchRow}>
              <Text style={styles.settingLabel}>Collapse tasks on open</Text>
              <Switch
                value={config.widgetSettings.tasks.startCollapsed}
                onValueChange={(v) =>
                  onChange({
                    ...config,
                    widgetSettings: {
                      ...config.widgetSettings,
                      tasks: { ...config.widgetSettings.tasks, startCollapsed: v },
                    },
                  })
                }
                trackColor={{ false: colors.surfaceContainerHighest, true: colors.primary }}
              />
            </View>
          </View>
        )
      case 'work-session':
        return (
          <View style={styles.settingsBody}>
            <Text style={styles.settingLabel}>Default timer location</Text>
            <View style={styles.chipRow}>
              {(['office', 'wfh'] as const).map((m) => {
                const active = config.widgetSettings.workSession.defaultMode === m
                return (
                  <TouchableOpacity
                    key={m}
                    onPress={() => {
                      HapticsService.triggerAction('toggleSetting')
                      onChange({
                        ...config,
                        widgetSettings: {
                          ...config.widgetSettings,
                          workSession: { defaultMode: m },
                        },
                      })
                    }}
                    style={[
                      styles.chip,
                      active && { backgroundColor: colors.primary, borderColor: colors.primary },
                    ]}
                  >
                    <Text style={[styles.chipText, active && { color: colors.onPrimary }]}>
                      {m === 'office' ? 'Office' : 'WFH'}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </View>

            <View style={styles.settingSwitchRow}>
              <View>
                <Text style={styles.settingLabel}>Weekly office goal</Text>
                <Text style={styles.settingHint}>
                  {weeklyGoal}h / week {savingWorkSettings ? '(saving...)' : ''}
                </Text>
              </View>
              <View style={styles.stepperRow}>
                <TouchableOpacity
                  onPress={() => void updateWorkGoal(-1)}
                  style={styles.stepBtn}
                  accessibilityLabel="Decrease weekly goal"
                >
                  <Text style={styles.stepBtnText}>−</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void updateWorkGoal(1)}
                  style={styles.stepBtn}
                  accessibilityLabel="Increase weekly goal"
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </TouchableOpacity>
              </View>
            </View>

            <Text style={styles.settingLabel}>Week starts on</Text>
            <View style={styles.chipRow}>
              {(['monday', 'sunday'] as const).map((day) => {
                const active = startOfWeek === day
                return (
                  <TouchableOpacity
                    key={day}
                    onPress={() => void updateWeekStart(day)}
                    style={[
                      styles.chip,
                      active && { backgroundColor: colors.primary, borderColor: colors.primary },
                    ]}
                  >
                    <Text style={[styles.chipText, active && { color: colors.onPrimary }]}>
                      {day === 'monday' ? 'Monday' : 'Sunday'}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </View>
          </View>
        )
      case 'journal':
        return (
          <View style={styles.settingsBody}>
            <View style={styles.settingSwitchRow}>
              <Text style={styles.settingLabel}>Show mood badge</Text>
              <Switch
                value={config.widgetSettings.journal.showMoodBadge}
                onValueChange={(v) =>
                  onChange({
                    ...config,
                    widgetSettings: {
                      ...config.widgetSettings,
                      journal: { ...config.widgetSettings.journal, showMoodBadge: v },
                    },
                  })
                }
                trackColor={{ false: colors.surfaceContainerHighest, true: colors.primary }}
              />
            </View>
            <View style={styles.settingSwitchRow}>
              <Text style={styles.settingLabel}>Show entry preview</Text>
              <Switch
                value={config.widgetSettings.journal.showPreview}
                onValueChange={(v) =>
                  onChange({
                    ...config,
                    widgetSettings: {
                      ...config.widgetSettings,
                      journal: { ...config.widgetSettings.journal, showPreview: v },
                    },
                  })
                }
                trackColor={{ false: colors.surfaceContainerHighest, true: colors.primary }}
              />
            </View>
          </View>
        )
      case 'daily-coding':
        return (
          <View style={styles.settingsBody}>
            <Text style={styles.settingLabel}>Coding platform</Text>
            <View style={styles.chipRow}>
              {(['leetcode', 'gfg'] as const).map((platform) => {
                const active = config.widgetSettings.dailyCoding.platform === platform
                return (
                  <TouchableOpacity
                    key={platform}
                    onPress={() => {
                      HapticsService.triggerAction('toggleSetting')
                      onChange({
                        ...config,
                        widgetSettings: {
                          ...config.widgetSettings,
                          dailyCoding: { platform },
                        },
                      })
                    }}
                    style={[
                      styles.chip,
                      active && { backgroundColor: colors.primary, borderColor: colors.primary },
                    ]}
                  >
                    <Text style={[styles.chipText, active && { color: colors.onPrimary }]}>
                      {platform === 'leetcode' ? 'LeetCode' : 'GeeksforGeeks'}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </View>
          </View>
        )
      case 'weight':
        return (
          <View style={styles.settingsBody}>
            <View style={styles.settingSwitchRow}>
              <Text style={styles.settingLabel}>Show 7-day trend badge</Text>
              <Switch
                value={config.widgetSettings.weight.showTrendBadge}
                onValueChange={(v) =>
                  onChange({
                    ...config,
                    widgetSettings: {
                      ...config.widgetSettings,
                      weight: { ...config.widgetSettings.weight, showTrendBadge: v },
                    },
                  })
                }
                trackColor={{ false: colors.surfaceContainerHighest, true: colors.primary }}
              />
            </View>
            <View style={styles.settingSwitchRow}>
              <Text style={styles.settingLabel}>Auto-expand 7-day history</Text>
              <Switch
                value={config.widgetSettings.weight.defaultHistoryExpanded}
                onValueChange={(v) =>
                  onChange({
                    ...config,
                    widgetSettings: {
                      ...config.widgetSettings,
                      weight: { ...config.widgetSettings.weight, defaultHistoryExpanded: v },
                    },
                  })
                }
                trackColor={{ false: colors.surfaceContainerHighest, true: colors.primary }}
              />
            </View>
            <Button
              label="Open Full Weight Tracker"
              size="sm"
              variant="outline"
              onPress={() => {
                onClose()
                router.push('/(app)/weight')
              }}
            />
          </View>
        )
      case 'leave':
        return (
          <View style={styles.settingsBody}>
            <Text style={styles.settingHint}>
              Leave balances sync automatically from your organization allowances and time-off records.
            </Text>
          </View>
        )
      case 'calendar-events':
        return (
          <View style={styles.settingsBody}>
            <Text style={styles.settingHint}>
              Shows meetings & events for the active date synced from Tracker Calendar & Google Calendar.
            </Text>
            <Button
              label="Open Calendar"
              size="sm"
              variant="outline"
              onPress={() => {
                onClose()
                router.navigate('/(app)/(tabs)/calendar')
              }}
            />
          </View>
        )
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType={getModalAnimationType(isReduceMotion, animationsEnabled, 'slide')}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Customize Today</Text>
              <Text style={styles.subtitle}>
                Reorder widgets, toggle visibility, or configure widget options
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close Today customization"
              accessibilityRole="button"
              onPress={onClose}
              style={styles.closeBtn}
            >
              <TrackerIcon name="close" size="sm" color={colors.onSurface} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.list}>
            {config.order.map((id, idx) => {
              const meta = TODAY_DASHBOARD_META[id]
              const isVisible = !config.hidden.includes(id)
              const isExpanded = expandedId === id
              const isFirst = idx === 0
              const isLast = idx === config.order.length - 1

              return (
                <View key={id} style={styles.widgetCard}>
                  <View style={styles.widgetRow}>
                    <View style={styles.orderControls}>
                      <TouchableOpacity
                        disabled={isFirst}
                        accessibilityLabel={`Move ${meta.title} up`}
                        onPress={() => handleMove(id, 'up')}
                        style={[styles.orderBtn, isFirst && styles.orderBtnDisabled]}
                      >
                        <Text style={styles.orderBtnText}>↑</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={isLast}
                        accessibilityLabel={`Move ${meta.title} down`}
                        onPress={() => handleMove(id, 'down')}
                        style={[styles.orderBtn, isLast && styles.orderBtnDisabled]}
                      >
                        <Text style={styles.orderBtnText}>↓</Text>
                      </TouchableOpacity>
                    </View>

                    <Pressable
                      onPress={() => setExpandedId(isExpanded ? null : id)}
                      style={styles.widgetCopy}
                      accessibilityRole="button"
                      accessibilityLabel={`Configure ${meta.title}`}
                    >
                      <Text style={styles.widgetTitle}>{meta.title}</Text>
                      <Text style={styles.widgetDesc} numberOfLines={1}>
                        {meta.description}
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityLabel={`Settings for ${meta.title}`}
                      onPress={() => setExpandedId(isExpanded ? null : id)}
                      style={styles.settingsToggleBtn}
                    >
                      <TrackerIcon
                        name="settings"
                        size="xs"
                        color={isExpanded ? colors.primary : colors.onSurfaceVariant}
                      />
                    </Pressable>

                    <Switch
                      accessibilityLabel={`Toggle visibility for ${meta.title}`}
                      value={isVisible}
                      onValueChange={() => handleToggleVisible(id)}
                      trackColor={{ false: colors.surfaceContainerHighest, true: colors.primary }}
                    />
                  </View>

                  {isExpanded ? renderWidgetSettings(id) : null}
                </View>
              )
            })}
          </ScrollView>

          <View style={styles.footer}>
            <Button
              label="Reset Default"
              size="sm"
              variant="ghost"
              onPress={() => {
                HapticsService.triggerAction('toggleSetting')
                onChange(DEFAULT_TODAY_DASHBOARD_CONFIG)
              }}
            />
            <Button label="Done" size="sm" onPress={onClose} />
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
      maxHeight: '86%',
      backgroundColor: colors.surfaceContainerLow,
      borderTopLeftRadius: radius.lg + 6,
      borderTopRightRadius: radius.lg + 6,
      borderTopWidth: 1,
      borderColor: colors.outlineVariant,
      paddingBottom: spacing.lg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.outlineVariant,
      gap: spacing.sm,
    },
    title: {
      fontSize: typography.lg.fontSize,
      fontWeight: '800',
      color: colors.onSurface,
    },
    subtitle: {
      fontSize: typography.xs.fontSize,
      color: colors.onSurfaceVariant,
      marginTop: 2,
    },
    closeBtn: {
      minWidth: layout.minTouchTarget,
      minHeight: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    list: {
      padding: spacing.md,
      gap: spacing.sm,
    },
    widgetCard: {
      backgroundColor: colors.surfaceContainer,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outlineVariant,
      overflow: 'hidden',
    },
    widgetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      gap: spacing.xs,
    },
    orderControls: {
      flexDirection: 'row',
      gap: 4,
    },
    orderBtn: {
      width: 30,
      height: 36,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceContainerHigh,
      borderWidth: 1,
      borderColor: colors.outlineVariant,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orderBtnDisabled: {
      opacity: 0.35,
    },
    orderBtnText: {
      color: colors.onSurface,
      fontSize: 13,
      fontWeight: '800',
    },
    widgetCopy: {
      flex: 1,
      paddingHorizontal: 4,
      gap: 2,
    },
    widgetTitle: {
      fontSize: typography.sm.fontSize,
      fontWeight: '700',
      color: colors.onSurface,
    },
    widgetDesc: {
      fontSize: 11,
      color: colors.onSurfaceVariant,
    },
    settingsToggleBtn: {
      minWidth: 36,
      minHeight: 36,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    settingsBody: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.outlineVariant,
      backgroundColor: colors.surfaceContainerHigh,
      gap: spacing.sm,
    },
    settingSwitchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    settingLabel: {
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
      color: colors.onSurface,
    },
    settingHint: {
      fontSize: 11,
      color: colors.onSurfaceVariant,
      marginTop: 2,
    },
    chipRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    chip: {
      flex: 1,
      minHeight: 36,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.surfaceContainer,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
    },
    chipText: {
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
      color: colors.onSurfaceVariant,
    },
    stepperRow: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
    stepBtn: {
      width: 38,
      height: 36,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceContainer,
      borderWidth: 1,
      borderColor: colors.outline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepBtnText: {
      color: colors.onSurface,
      fontSize: 16,
      fontWeight: '800',
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.outlineVariant,
    },
  })
}
