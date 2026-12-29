import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import * as SecureStore from 'expo-secure-store'
import { useSQLiteContext } from 'expo-sqlite'
import { trackerApi } from '@/api/client'
import type { SettingsPatch, TrackerMobileSettings } from '@/api/types'
import { useAuth } from '@/auth/AuthProvider'
import { useEntitlements } from '@/auth/EntitlementProvider'
import { Button } from '@/components/Button'
import { Card } from '@/components/Card'
import { Screen } from '@/components/Screen'
import { TrackerIcon } from '@/components/TrackerIcon'
import { OutboxRepository, SettingsRepository, SETTINGS_DEFAULTS } from '@/db/repository'
import { LeaveModal } from '@/features/leave/LeaveModal'
import { drainOutbox } from '@/sync'
import { useTheme } from '@/theme/ThemeContext'
import {
  ACCENT_OPTIONS,
  ThemeMode,
  layout,
  radius,
  spacing,
  typography,
} from '@/theme/tokens'
import { fastCache } from '@/utils/dataCache'
import { appEvents } from '@/utils/events'
import { SettingsGroup } from './components/SettingsGroup'
import { SettingsRow } from './components/SettingsRow'
import { SettingsSyncQueue, type SettingsSaveState } from './state/SettingsSyncQueue'
import { scheduleDailyWorkReminder } from '@/services/workNotifications'

type SubpageKey =
  | 'appearance'
  | 'work'
  | 'calendar'
  | 'sync'
  | 'storage'
  | 'security'
  | null

function useSettingsSync(settingsRepo: SettingsRepository) {
  const [settings, setSettings] = useState<TrackerMobileSettings>(SETTINGS_DEFAULTS)
  const [saveState, setSaveState] = useState<SettingsSaveState>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)

  const queueRef = useRef<SettingsSyncQueue | null>(null)
  if (queueRef.current == null) {
    queueRef.current = new SettingsSyncQueue(
      SETTINGS_DEFAULTS,
      async (delta) => {
        const { settings: confirmed } = await trackerApi.updateSettings(delta)
        return confirmed
      },
      async (next) => {
        await settingsRepo.writeCache(next)
      }
    )
  }

  useEffect(() => {
    const q = queueRef.current!
    return q.subscribe(() => {
      setSettings(q.getSnapshot())
      setSaveState(q.saveState)
      setSaveError(q.lastError)
    })
  }, [])

  const refresh = useCallback(
    async (forceNetwork = false) => {
      const q = queueRef.current!
      const cached = await settingsRepo.getCached()
      await q.reconcileFromServer(cached)

      const stale = await settingsRepo.isStale()
      if (!forceNetwork && !stale) return

      try {
        const { settings: remote } = await trackerApi.getSettings()
        await q.reconcileFromServer(remote)
      } catch (err) {
        console.warn('[SettingsScreen] getSettings failed, using cache:', err)
      }
    },
    [settingsRepo]
  )

  const patch = useCallback(async (delta: SettingsPatch) => {
    await queueRef.current!.enqueue(delta)
    appEvents.emit('settings:changed')
  }, [])

  const retryFailed = useCallback(async () => {
    await queueRef.current!.retryFailed()
    appEvents.emit('settings:changed')
  }, [])

  return { settings, saveState, saveError, retryFailed, refresh, patch }
}

export function SettingsScreen() {
  const { user, logout } = useAuth()
  const { isPro, refreshEntitlements } = useEntitlements()
  const { mode, setMode, accent, setAccent, colors } = useTheme()
  const db = useSQLiteContext()
  const outboxRepo = useMemo(() => new OutboxRepository(db), [db])
  const settingsRepo = useMemo(() => new SettingsRepository(db), [db])

  const { settings, saveState, saveError, retryFailed, refresh, patch } =
    useSettingsSync(settingsRepo)

  const [activeSubpage, setActiveSubpage] = useState<SubpageKey>(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [draining, setDraining] = useState(false)
  const [syncingCalendar, setSyncingCalendar] = useState(false)
  const [leaveModalVisible, setLeaveModalVisible] = useState(false)
  const [resettingOnboarding, setResettingOnboarding] = useState(false)
  const [defaultCalendarView, setDefaultCalendarView] = useState<'month' | 'week' | 'day'>('month')
  const [dailyWorkReminder, setDailyWorkReminder] = useState(false)
  const [dailyReminderTime, setDailyReminderTime] = useState('20:30')

  const refreshPendingCount = useCallback(async () => {
    try {
      const count = await outboxRepo.getPendingCount()
      setPendingCount(count)
    } catch {
      setPendingCount(0)
    }
  }, [outboxRepo])

  useFocusEffect(
    useCallback(() => {
      void refreshPendingCount()
      void refreshEntitlements()
      void refresh()
      void SecureStore.getItemAsync('tracker.calendar.defaultView')
        .then((v) => {
          if (v === 'month' || v === 'week' || v === 'day') setDefaultCalendarView(v)
        })
        .catch(() => {})
      void SecureStore.getItemAsync('tracker.notifications.dailyWorkReminder')
        .then((v) => setDailyWorkReminder(v === 'true'))
        .catch(() => {})
      void SecureStore.getItemAsync('tracker.notifications.dailyReminderTime')
        .then((v) => { if (v && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)) setDailyReminderTime(v) })
        .catch(() => {})
    }, [refreshPendingCount, refreshEntitlements, refresh])
  )

  const handleDrainOutbox = async () => {
    setDraining(true)
    try {
      await drainOutbox(db)
      await refreshPendingCount()
    } catch {
      Alert.alert('Sync Failed', 'Could not upload pending changes. Check your connection.')
    } finally {
      setDraining(false)
    }
  }

  const handleSyncCalendar = async () => {
    setSyncingCalendar(true)
    try {
      await trackerApi.syncCalendar()
      appEvents.emit('calendar:changed')
      Alert.alert('Calendar Synced', 'Google Calendar events updated.')
    } catch (err) {
      Alert.alert('Calendar Sync', err instanceof Error ? err.message : 'Unable to sync Google Calendar.')
    } finally {
      setSyncingCalendar(false)
    }
  }

  const handleExportBackup = async () => {
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        user: {
          id: user?.id ?? null,
          username: user?.username ?? null,
          email: user?.email ?? null,
        },
        settings,
        preferences: {
          themeMode: mode,
          accent,
          defaultCalendarView,
        },
      }
      await Share.share({
        title: 'Tracker Settings Backup',
        message: JSON.stringify(payload, null, 2),
      })
    } catch (err) {
      Alert.alert('Export Failed', err instanceof Error ? err.message : 'Unable to export backup.')
    }
  }

  const handleSignOut = () => {
    Alert.alert('Sign out', 'Sign out of Tracker on this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          try {
            await logout()
          } catch (err) {
            Alert.alert(
              'Sign out failed',
              err instanceof Error ? err.message : 'Unable to sign out.'
            )
          }
        },
      },
    ])
  }

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Settings</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          Account and app preferences
        </Text>
        {saveState === 'saving' ? (
          <Text style={[styles.saveBadge, { color: colors.primary }]}>Saving...</Text>
        ) : saveState === 'saved' ? (
          <Text style={[styles.saveBadge, { color: colors.success }]}>Saved</Text>
        ) : saveState === 'error' ? (
          <TouchableOpacity onPress={() => void retryFailed()} accessibilityRole="button">
            <Text style={[styles.saveBadge, { color: colors.danger }]}>
              {saveError || "Couldn't save"} · Tap to retry
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Profile Summary (No redundant Pro badge) */}
      <Card style={styles.profileCard}>
        <View style={styles.profileRow}>
          <View
            style={[
              styles.avatarCircle,
              { backgroundColor: `${colors.primary}22`, borderColor: colors.primary },
            ]}
          >
            <Text style={[styles.avatarText, { color: colors.primary }]}>
              {(user?.username || 'U').slice(0, 2).toUpperCase()}
            </Text>
          </View>
          <View style={styles.profileCopy}>
            <Text style={[styles.profileName, { color: colors.text }]}>
              {user?.username ?? 'Tracker User'}
            </Text>
            <Text style={[styles.profileEmail, { color: colors.textMuted }]}>
              {user?.email || (user?.isOwner ? 'Owner' : 'Member')}
            </Text>
          </View>
        </View>
      </Card>

      <SettingsGroup title="Preferences">
        <SettingsRow
          icon="sparkles"
          title="Appearance"
          subtitle={`${mode.toUpperCase()} · ${accent} · ${settings.appearance.fontSize.toUpperCase()}`}
          onPress={() => setActiveSubpage('appearance')}
        />
        <SettingsRow
          icon="clock"
          title="Work"
          subtitle={`${settings.workHours.weeklyGoal}h/week · Starts ${settings.workHours.startOfWeek}`}
          onPress={() => setActiveSubpage('work')}
        />
        <SettingsRow
          icon="calendar"
          title="Calendar"
          subtitle={`${defaultCalendarView.toUpperCase()} view · Google Calendar`}
          onPress={() => setActiveSubpage('calendar')}
          showDivider={false}
        />
      </SettingsGroup>

      <SettingsGroup title="Account & Services">
        <SettingsRow
          icon={isPro ? 'crown' : 'shield'}
          iconColor={isPro ? colors.warning : colors.primary}
          title="Billing"
          subtitle={isPro ? 'Active plan & payment history' : 'View plans & payment history'}
          badge={isPro ? 'PRO' : 'FREE'}
          onPress={() => router.push('/(app)/billing')}
        />
        <SettingsRow
          icon="calendar"
          iconColor={colors.warning}
          title="Leave"
          subtitle="Balances and time-off requests"
          onPress={() => setLeaveModalVisible(true)}
          showDivider={false}
        />
      </SettingsGroup>

      <SettingsGroup title="Data">
        <SettingsRow
          icon="upload"
          title="Sync"
          subtitle={
            pendingCount === 0
              ? 'No pending uploads'
              : `${pendingCount} pending change${pendingCount === 1 ? '' : 's'}`
          }
          onPress={() => setActiveSubpage('sync')}
        />
        <SettingsRow
          icon="download"
          title="Backup"
          subtitle="Export JSON backup & temporary cache"
          onPress={() => setActiveSubpage('storage')}
        />
        <SettingsRow
          icon="shield"
          title="Security"
          subtitle="Device Keystore encryption active"
          onPress={() => setActiveSubpage('security')}
        />
        <SettingsRow
          icon="trash"
          iconColor={colors.coral}
          title="Recently Deleted"
          subtitle="Restore or permanently delete items"
          onPress={() => router.push('/(app)/bin')}
          showDivider={false}
        />
      </SettingsGroup>

      <Button
        label="Sign out"
        onPress={handleSignOut}
        size="lg"
        variant="destructive"
        accessibilityLabel="Sign out of Tracker"
      />

      <LeaveModal visible={leaveModalVisible} onClose={() => setLeaveModalVisible(false)} />

      {/* Focused Subpage Modal */}
      <Modal
        visible={activeSubpage !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveSubpage(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {activeSubpage === 'appearance'
                  ? 'Appearance'
                  : activeSubpage === 'work'
                    ? 'Work'
                    : activeSubpage === 'calendar'
                      ? 'Calendar'
                      : activeSubpage === 'sync'
                        ? 'Sync'
                        : activeSubpage === 'storage'
                          ? 'Backup'
                          : 'Security'}
              </Text>
              <TouchableOpacity
                onPress={() => setActiveSubpage(null)}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel="Close settings subpage"
              >
                <TrackerIcon name="x" size="sm" color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalBody}>
              {activeSubpage === 'appearance' ? (
                <>
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>THEME MODE</Text>
                  <View style={styles.row}>
                    {(['system', 'dark', 'light'] as ThemeMode[]).map((m) => {
                      const active = mode === m
                      return (
                        <TouchableOpacity
                          key={m}
                          onPress={() => setMode(m)}
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.white : colors.textMuted }]}>
                            {m === 'system' ? 'System' : m === 'dark' ? 'Dark' : 'Light'}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>ACCENT COLOR</Text>
                  <View style={styles.accentGrid}>
                    {ACCENT_OPTIONS.map((opt) => {
                      const isSelected = accent === opt.key
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          onPress={() => {
                            setAccent(opt.key)
                            void patch({ appearance: { accent: opt.key } })
                          }}
                          style={styles.accentTouch}
                          accessibilityRole="button"
                          accessibilityLabel={`Accent ${opt.label}`}
                        >
                          <View
                            style={[
                              styles.accentDot,
                              { backgroundColor: opt.color },
                              isSelected && { borderWidth: 2.5, borderColor: colors.text },
                            ]}
                          >
                            {isSelected ? <TrackerIcon name="check" size="xs" color={colors.white} /> : null}
                          </View>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>FONT SIZE</Text>
                  <View style={styles.row}>
                    {(['sm', 'md', 'lg'] as const).map((size) => {
                      const active = settings.appearance.fontSize === size
                      return (
                        <TouchableOpacity
                          key={size}
                          onPress={() => void patch({ appearance: { fontSize: size } })}
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.white : colors.textMuted }]}>
                            {size.toUpperCase()}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <View style={styles.switchRow}>
                    <Text style={[styles.switchLabel, { color: colors.text }]}>Animations</Text>
                    <Switch
                      value={settings.appearance.animations === 'on'}
                      onValueChange={(v) =>
                        void patch({ appearance: { animations: v ? 'on' : 'off' } })
                      }
                      trackColor={{ false: colors.surfaceRaised, true: colors.primary }}
                    />
                  </View>
                </>
              ) : null}

              {activeSubpage === 'work' ? (
                <>
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>WEEKLY GOAL (HOURS)</Text>
                  <View style={styles.row}>
                    <Button
                      label="- 1h"
                      variant="outline"
                      size="sm"
                      onPress={() =>
                        void patch({
                          workHours: { weeklyGoal: Math.max(0, settings.workHours.weeklyGoal - 1) },
                        })
                      }
                    />
                    <Text style={[styles.goalValue, { color: colors.text }]}>
                      {settings.workHours.weeklyGoal}h
                    </Text>
                    <Button
                      label="+ 1h"
                      variant="outline"
                      size="sm"
                      onPress={() =>
                        void patch({
                          workHours: { weeklyGoal: Math.min(168, settings.workHours.weeklyGoal + 1) },
                        })
                      }
                    />
                  </View>

                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>WORKING HOURS</Text>
                  <View style={styles.row}>
                    {(['09:00–18:00', '10:00–19:00', '08:00–17:00'] as const).map((preset) => {
                      const [start, end] = preset.split('–')
                      const active =
                        settings.workHours.workingHoursStart === start &&
                        settings.workHours.workingHoursEnd === end
                      return (
                        <TouchableOpacity
                          key={preset}
                          onPress={() =>
                            void patch({
                              workHours: { workingHoursStart: start, workingHoursEnd: end },
                            })
                          }
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.white : colors.textMuted }]}>
                            {preset}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>START OF WEEK</Text>
                  <View style={styles.row}>
                    {(['monday', 'sunday'] as const).map((day) => {
                      const active = settings.workHours.startOfWeek === day
                      return (
                        <TouchableOpacity
                          key={day}
                          onPress={() => void patch({ workHours: { startOfWeek: day } })}
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.white : colors.textMuted }]}>
                            {day.charAt(0).toUpperCase() + day.slice(1)}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>
                </>
              ) : null}

              {activeSubpage === 'calendar' ? (
                <>
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>DEFAULT VIEW</Text>
                  <View style={styles.row}>
                    {(['month', 'week', 'day'] as const).map((view) => {
                      const active = defaultCalendarView === view
                      return (
                        <TouchableOpacity
                          key={view}
                          onPress={() => {
                            setDefaultCalendarView(view)
                            void SecureStore.setItemAsync('tracker.calendar.defaultView', view)
                          }}
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.white : colors.textMuted }]}>
                            {view.charAt(0).toUpperCase() + view.slice(1)}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.switchLabel, { color: colors.text }]}>Daily work reminder</Text>
                      <Text style={[styles.bodyText, { color: colors.textMuted }]}>
                        Remind me to review today&apos;s completed hours.
                      </Text>
                    </View>
                    <Switch
                      value={dailyWorkReminder}
                      onValueChange={(enabled) => {
                        setDailyWorkReminder(enabled)
                        void SecureStore.setItemAsync('tracker.notifications.dailyWorkReminder', String(enabled))
                        void scheduleDailyWorkReminder(enabled, dailyReminderTime)
                      }}
                      trackColor={{ false: colors.border, true: colors.primary }}
                    />
                  </View>
                  <View style={styles.row}>
                    {(['19:30', '20:30', '21:30'] as const).map((time) => {
                      const selected = dailyReminderTime === time
                      return (
                        <TouchableOpacity
                          key={time}
                          disabled={!dailyWorkReminder}
                          onPress={() => {
                            setDailyReminderTime(time)
                            void SecureStore.setItemAsync('tracker.notifications.dailyReminderTime', time)
                            void scheduleDailyWorkReminder(true, time)
                          }}
                          style={[styles.chip, { backgroundColor: colors.surfaceRaised, borderColor: colors.border, opacity: dailyWorkReminder ? 1 : 0.45 }, selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                        >
                          <Text style={[styles.chipText, { color: selected ? colors.white : colors.textMuted }]}>{time}</Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <Button
                    label={syncingCalendar ? 'Syncing Google Calendar...' : 'Sync Google Calendar'}
                    variant="outline"
                    disabled={syncingCalendar}
                    onPress={() => void handleSyncCalendar()}
                  />
                </>
              ) : null}

              {activeSubpage === 'sync' ? (
                <>
                  <Text style={[styles.bodyText, { color: colors.textMuted }]}>
                    {pendingCount === 0
                      ? 'No pending uploads remain in the offline queue.'
                      : `${pendingCount} pending mutation(s) waiting to sync.`}
                  </Text>
                  <Button
                    label={draining ? 'Syncing...' : 'Sync Pending Changes'}
                    disabled={draining || pendingCount === 0}
                    onPress={() => void handleDrainOutbox()}
                  />
                </>
              ) : null}

              {activeSubpage === 'storage' ? (
                <>
                  <Button
                    label="Export Settings Backup (JSON)"
                    onPress={() => void handleExportBackup()}
                  />
                  <Button
                    label="Clear Temporary In-Memory Cache"
                    variant="outline"
                    onPress={() => {
                      fastCache.clear()
                      void refresh(true)
                      Alert.alert('Cache Cleared', 'Temporary in-memory cache cleared and settings refreshed.')
                    }}
                  />
                </>
              ) : null}

              {activeSubpage === 'security' ? (
                <Text style={[styles.bodyText, { color: colors.textMuted }]}>
                  Auth tokens and local session credentials are encrypted in Device Keystore via Expo
                  SecureStore.
                </Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: { gap: 4 },
  title: {
    fontSize: typography.xl.fontSize,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: typography.sm.fontSize,
  },
  saveBadge: {
    fontSize: typography.xs.fontSize,
    fontWeight: '700',
    marginTop: 2,
  },
  profileCard: {
    padding: spacing.md,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: typography.md.fontSize,
    fontWeight: '800',
  },
  profileCopy: {
    flex: 1,
    gap: 2,
  },
  profileName: {
    fontSize: typography.md.fontSize,
    fontWeight: '700',
  },
  profileEmail: {
    fontSize: typography.xs.fontSize,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '85%',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: 1,
    paddingBottom: spacing.xl,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: typography.lg.fontSize,
    fontWeight: '800',
  },
  closeBtn: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: spacing.md,
    gap: spacing.md,
  },
  subLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  chip: {
    flex: 1,
    minHeight: layout.minTouchTarget,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  chipText: {
    fontSize: typography.sm.fontSize,
    fontWeight: '600',
  },
  accentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  accentTouch: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: layout.minTouchTarget,
  },
  switchLabel: {
    fontSize: typography.md.fontSize,
    fontWeight: '600',
  },
  goalValue: {
    fontSize: typography.lg.fontSize,
    fontWeight: '800',
    minWidth: 48,
    textAlign: 'center',
  },
  bodyText: {
    fontSize: typography.sm.fontSize,
    lineHeight: typography.sm.lineHeight,
  },
})
