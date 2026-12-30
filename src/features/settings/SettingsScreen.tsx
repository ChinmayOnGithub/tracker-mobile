import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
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
  DYNAMIC_ACCENT_OPTION,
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
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getNotificationPermissionStatus,
  getNotificationPreferences,
  openSystemNotificationSettings,
  requestNotificationPermission,
  saveNotificationPreferences,
  sendTestNotification,
  type NotificationPreferences,
} from '@/services/workNotifications'
import { HapticsService } from '@/shared/interaction/haptics'
import {
  useInteractionSettings,
  type LandingScreenOption,
  type ReduceMotionMode,
  type UndoDurationSeconds,
} from '@/shared/interaction/interactionSettings'

type SubpageKey =
  | 'appearance'
  | 'interaction'
  | 'work'
  | 'calendar'
  | 'notifications'
  | 'sync'
  | 'storage'
  | 'security'
  | null

function useSettingsSync(
  settingsRepo: SettingsRepository,
  onSyncAnimations?: (enabled: boolean) => void
) {
  const [settings, setSettings] = useState<TrackerMobileSettings>(SETTINGS_DEFAULTS)
  const [saveState, setSaveState] = useState<SettingsSaveState>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const onSyncAnimationsRef = useRef(onSyncAnimations)
  useEffect(() => {
    onSyncAnimationsRef.current = onSyncAnimations
  }, [onSyncAnimations])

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
      if (cached?.appearance?.animations) {
        onSyncAnimationsRef.current?.(cached.appearance.animations !== 'off')
      }

      const stale = await settingsRepo.isStale()
      if (!forceNetwork && !stale) return

      try {
        const { settings: remote } = await trackerApi.getSettings()
        await q.reconcileFromServer(remote)
        if (remote?.appearance?.animations) {
          onSyncAnimationsRef.current?.(remote.appearance.animations !== 'off')
        }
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
  const { mode, setMode, accent, setAccent, colors, dynamicColorsAvailable } = useTheme()
  const { settings: interaction, isReduceMotion, animationsEnabled, osReduceMotion, updateInteraction } = useInteractionSettings()
  const animationMode: ReduceMotionMode =
    !animationsEnabled || !interaction.animationsEnabled || interaction.reduceMotion === 'on'
      ? 'off'
      : interaction.reduceMotion === 'off'
        ? 'on'
        : 'system'
  const db = useSQLiteContext()
  const outboxRepo = useMemo(() => new OutboxRepository(db), [db])
  const settingsRepo = useMemo(() => new SettingsRepository(db), [db])

  const { settings, saveState, saveError, retryFailed, refresh, patch } =
    useSettingsSync(settingsRepo, (enabled) => {
      void updateInteraction({ animationsEnabled: enabled })
    })

  const [activeSubpage, setActiveSubpage] = useState<SubpageKey>(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [draining, setDraining] = useState(false)
  const [syncingCalendar, setSyncingCalendar] = useState(false)
  const [leaveModalVisible, setLeaveModalVisible] = useState(false)
  const [resettingOnboarding, setResettingOnboarding] = useState(false)
  const [defaultCalendarView, setDefaultCalendarView] = useState<'month' | 'week' | 'day'>('month')
  const [permissionStatus, setPermissionStatus] = useState<'granted' | 'denied' | 'undetermined'>('undetermined')
  const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES)
  const [notificationTimeDraft, setNotificationTimeDraft] = useState(DEFAULT_NOTIFICATION_PREFERENCES.dailyReminderTime)
  const [longSessionHoursDraft, setLongSessionHoursDraft] = useState(String(DEFAULT_NOTIFICATION_PREFERENCES.longSessionReminderHours))
  const [sendingTestNotification, setSendingTestNotification] = useState(false)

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
      void getNotificationPermissionStatus().then(setPermissionStatus).catch(() => {})
      void SecureStore.getItemAsync('tracker.calendar.defaultView')
        .then((v) => {
          if (v === 'month' || v === 'week' || v === 'day') setDefaultCalendarView(v)
        })
        .catch(() => {})
      void getNotificationPreferences()
        .then((preferences) => {
          setNotificationPreferences(preferences)
          setNotificationTimeDraft(preferences.dailyReminderTime)
          setLongSessionHoursDraft(String(preferences.longSessionReminderHours))
        })
        .catch(() => {})  }, [refreshPendingCount, refreshEntitlements, refresh])
  )

  const updateNotificationPreferences = async (patch: Partial<NotificationPreferences>) => {
    const next = { ...notificationPreferences, ...patch }
    const enablingNotification = Object.entries(patch).some(([key, value]) =>
      ['workStarted', 'workFinished', 'longSessionReminder', 'dailyWorkReminder'].includes(key) && value === true
    )
    if (enablingNotification) {
      const granted = await requestNotificationPermission(next.sound)
      if (!granted) {
        Alert.alert('Notification permission needed', 'Allow notifications for Tracker in Android Settings to receive these alerts.')
      }
    }
    setNotificationPreferences(next)
    try {
      const saved = await saveNotificationPreferences(patch)
      setNotificationPreferences(saved)
    } catch {
      Alert.alert('Notification settings', 'Could not save this preference on the device.')
    }
  }

  const handleTestNotification = async () => {
    setSendingTestNotification(true)
    try {
      const sent = await sendTestNotification()
      Alert.alert(sent ? 'Test notification sent' : 'Notifications are blocked', sent ? 'Check your notification shade.' : 'Allow Tracker notifications in Android Settings, then try again.')
    } finally {
      setSendingTestNotification(false)
    }
  }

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
          icon="zap"
          title="Interaction"
          subtitle={`Haptics ${interaction.hapticFeedback ? 'on' : 'off'} · Animations ${animationMode}`}
          onPress={() => setActiveSubpage('interaction')}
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
        />
        <SettingsRow
          icon="bell"
          title="Notifications"
          subtitle="Choose alerts, reminder time and sound"
          onPress={() => setActiveSubpage('notifications')}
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
        animationType={!animationsEnabled || isReduceMotion ? 'none' : 'fade'}
        onRequestClose={() => setActiveSubpage(null)}
      >
        <View style={[styles.modalOverlay, { backgroundColor: colors.scrim }]}>
          <View style={[styles.modalSheet, { backgroundColor: colors.surfaceContainerLow, borderColor: colors.outlineVariant }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.outlineVariant }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {activeSubpage === 'appearance'
                  ? 'Appearance'
                  : activeSubpage === 'interaction'
                    ? 'Interaction'
                    : activeSubpage === 'work'
                      ? 'Work'
                      : activeSubpage === 'calendar'
                        ? 'Calendar'
                        : activeSubpage === 'notifications'
                          ? 'Notifications'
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
                            { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.outline },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.onSurfaceVariant }]}>
                            {m === 'system' ? 'System' : m === 'dark' ? 'Dark' : 'Light'}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>ACCENT COLOR</Text>
                  {dynamicColorsAvailable ? (
                    <TouchableOpacity
                      onPress={() => setAccent(DYNAMIC_ACCENT_OPTION.key)}
                      accessibilityRole="button"
                      accessibilityLabel={DYNAMIC_ACCENT_OPTION.description}
                      accessibilityState={{ selected: accent === DYNAMIC_ACCENT_OPTION.key }}
                      style={[
                        styles.chip,
                        {
                          marginBottom: spacing.sm,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: spacing.xs,
                          backgroundColor:
                            accent === DYNAMIC_ACCENT_OPTION.key
                              ? colors.primaryContainer
                              : colors.surfaceContainerHigh,
                          borderColor:
                            accent === DYNAMIC_ACCENT_OPTION.key
                              ? colors.primary
                              : colors.outline,
                        },
                      ]}
                    >
                      <TrackerIcon
                        name="palette"
                        size="xs"
                        color={
                          accent === DYNAMIC_ACCENT_OPTION.key
                            ? colors.onPrimaryContainer
                            : colors.onSurfaceVariant
                        }
                      />
                      <Text
                        style={[
                          styles.chipText,
                          {
                            color:
                              accent === DYNAMIC_ACCENT_OPTION.key
                                ? colors.onPrimaryContainer
                                : colors.onSurface,
                          },
                        ]}
                      >
                        {DYNAMIC_ACCENT_OPTION.label} (Material You)
                      </Text>
                    </TouchableOpacity>
                  ) : null}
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
                              isSelected && { borderWidth: 2.5, borderColor: colors.onSurface },
                            ]}
                          >
                            {isSelected ? <TrackerIcon name="check" size="xs" color={colors.onPrimary} /> : null}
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
                            { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.outline },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.onSurfaceVariant }]}>
                            {size.toUpperCase()}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>CLOCK FORMAT</Text>
                  <View style={styles.row}>
                    {(['12h', '24h'] as const).map((format) => {
                      const active = settings.appearance.timeFormat === format
                      return (
                        <TouchableOpacity
                          key={format}
                          onPress={() => void patch({ appearance: { timeFormat: format } })}
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={format === '12h' ? '12-hour clock' : '24-hour clock'}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.white : colors.textMuted }]}>
                            {format === '12h' ? '12-hour (AM/PM)' : '24-hour'}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>
                </>
              ) : null}

              {activeSubpage === 'interaction' ? (
                <>
                  <View style={styles.switchRow}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={[styles.switchLabel, { color: colors.onSurface }]}>Haptic feedback</Text>
                      <Text style={[styles.bodyText, { color: colors.onSurfaceVariant }]}>Feedback for important actions</Text>
                    </View>
                    <Switch
                      value={interaction.hapticFeedback}
                      onValueChange={(next) => {
                        void updateInteraction({ hapticFeedback: next }).then(() => {
                          if (next) HapticsService.triggerAction('toggleSetting')
                        })
                      }}
                      trackColor={{ false: colors.surfaceContainerHigh, true: colors.primary }}
                    />
                  </View>

                  <Text style={[styles.subLabel, { color: colors.onSurfaceVariant }]}>ANIMATIONS</Text>
                  <View style={styles.row}>
                    {(['system', 'on', 'off'] as const).map((choice) => {
                      const active = animationMode === choice
                      return (
                        <TouchableOpacity
                          key={choice}
                          onPress={() => {
                            HapticsService.triggerAction('toggleSetting')
                            if (choice === 'off') {
                              void updateInteraction({ reduceMotion: 'on', animationsEnabled: false })
                              void patch({ appearance: { animations: 'off' } })
                            } else if (choice === 'on') {
                              void updateInteraction({ reduceMotion: 'off', animationsEnabled: true })
                              void patch({ appearance: { animations: 'on' } })
                            } else {
                              void updateInteraction({ reduceMotion: 'system', animationsEnabled: true })
                              void patch({ appearance: { animations: 'on' } })
                            }
                          }}
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.outline },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.onSurfaceVariant }]}>
                            {choice === 'system' ? 'System' : choice === 'on' ? 'On' : 'Off'}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>
                  <Text style={[styles.bodyText, { color: colors.onSurfaceVariant }]}>
                    {animationMode === 'system'
                      ? `System: follows Android device animation setting (currently ${osReduceMotion ? 'off' : 'on'}).`
                      : animationMode === 'on'
                        ? 'On: always plays smooth transitions across tabs, sheets, and controls.'
                        : 'Off: disables all transitions and animations app-wide.'}
                  </Text>

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={[styles.switchLabel, { color: colors.text }]}>Keep screen awake</Text>
                      <Text style={[styles.bodyText, { color: colors.textMuted }]}>While viewing an active timer</Text>
                    </View>
                    <Switch
                      value={interaction.keepScreenAwakeOnTimer}
                      onValueChange={(next) => {
                        HapticsService.triggerAction('toggleSetting')
                        void updateInteraction({ keepScreenAwakeOnTimer: next })
                      }}
                      trackColor={{ false: colors.surfaceRaised, true: colors.primary }}
                    />
                  </View>

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={[styles.switchLabel, { color: colors.text }]}>Confirm before finishing</Text>
                      <Text style={[styles.bodyText, { color: colors.textMuted }]}>Ask before ending a work session</Text>
                    </View>
                    <Switch
                      value={interaction.confirmBeforeFinishWork}
                      onValueChange={(next) => {
                        HapticsService.triggerAction('toggleSetting')
                        void updateInteraction({ confirmBeforeFinishWork: next })
                      }}
                      trackColor={{ false: colors.surfaceRaised, true: colors.primary }}
                    />
                  </View>

                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>UNDO DURATION</Text>
                  <View style={styles.row}>
                    {([3, 5, 8] as UndoDurationSeconds[]).map((sec) => {
                      const active = interaction.undoDurationSeconds === sec
                      return (
                        <TouchableOpacity
                          key={sec}
                          onPress={() => {
                            HapticsService.triggerAction('toggleSetting')
                            void updateInteraction({ undoDurationSeconds: sec })
                          }}
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.white : colors.textMuted }]}>
                            {sec}s
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>DEFAULT LANDING SCREEN</Text>
                  <View style={styles.row}>
                    {(['today', 'calendar', 'work', 'notes'] as LandingScreenOption[]).map((scr) => {
                      const active = interaction.defaultLandingScreen === scr
                      return (
                        <TouchableOpacity
                          key={scr}
                          onPress={() => {
                            HapticsService.triggerAction('toggleSetting')
                            void updateInteraction({ defaultLandingScreen: scr })
                          }}
                          style={[
                            styles.chip,
                            { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.white : colors.textMuted }]}>
                            {scr.charAt(0).toUpperCase() + scr.slice(1)}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={[styles.switchLabel, { color: colors.text }]}>Double-tap active tab</Text>
                      <Text style={[styles.bodyText, { color: colors.textMuted }]}>Scroll the current tab to the top</Text>
                    </View>
                    <Switch
                      value={interaction.doubleTapTabToTop}
                      onValueChange={(next) => {
                        HapticsService.triggerAction('toggleSetting')
                        void updateInteraction({ doubleTapTabToTop: next })
                      }}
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

                  <Button
                    label={syncingCalendar ? 'Syncing Google Calendar...' : 'Sync Google Calendar'}
                    variant="outline"
                    disabled={syncingCalendar}
                    onPress={() => void handleSyncCalendar()}
                  />
                </>
              ) : null}

              {activeSubpage === 'notifications' ? (
                <>
                  <View style={styles.notificationPreferenceRow}>
                    <View style={styles.notificationPreferenceCopy}>
                      <Text style={[styles.switchLabel, { color: colors.text }]}>
                        Android Permission: {permissionStatus === 'granted' ? 'Allowed' : permissionStatus === 'denied' ? 'Blocked' : 'Not requested'}
                      </Text>
                      <Text style={[styles.bodyText, { color: colors.textMuted }]}>
                        {permissionStatus === 'granted'
                          ? 'System notifications are enabled for Tracker.'
                          : 'Enable notifications in Android Settings to receive alerts and timer controls.'}
                      </Text>
                    </View>
                    <Button
                      label="OS Settings"
                      size="sm"
                      variant="outline"
                      onPress={() => void openSystemNotificationSettings()}
                    />
                  </View>
                  <Text style={[styles.bodyText, { color: colors.textMuted }]}>
                    Control each Tracker alert on this device. These preferences are stored locally and do not change your work-session data.
                  </Text>
                  {([
                    ['workStarted', 'Work session started', 'Alert after a live timer starts successfully.'],
                    ['workFinished', 'Work session finished', 'Alert after a work session is saved.'],
                    ['longSessionReminder', 'Long session reminder', 'Remind me if a live session reaches 10 hours.'],
                    ['dailyWorkReminder', 'Daily work review', 'Remind me to review today’s completed hours.'],
                  ] as const).map(([key, title, description]) => (
                    <View key={key} style={styles.notificationPreferenceRow}>
                      <View style={styles.notificationPreferenceCopy}>
                        <Text style={[styles.switchLabel, { color: colors.text }]}>{title}</Text>
                        <Text style={[styles.bodyText, { color: colors.textMuted }]}>{description}</Text>
                      </View>
                      <Switch
                        value={notificationPreferences[key]}
                        onValueChange={(enabled) => void updateNotificationPreferences({ [key]: enabled })}
                        trackColor={{ false: colors.border, true: colors.primary }}
                      />
                    </View>
                  ))}
                  <View style={styles.notificationTimeSection}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>LONG SESSION REMINDER AFTER</Text>
                    <View style={styles.notificationTimeRow}>
                      <TextInput
                        accessibilityLabel="Long session reminder threshold in hours"
                        value={longSessionHoursDraft}
                        onChangeText={setLongSessionHoursDraft}
                        placeholder="10"
                        keyboardType="number-pad"
                        maxLength={2}
                        editable={notificationPreferences.longSessionReminder}
                        placeholderTextColor={colors.textMuted}
                        style={[styles.notificationTimeInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceRaised, opacity: notificationPreferences.longSessionReminder ? 1 : 0.5 }]}
                      />
                      <Text style={[styles.bodyText, { color: colors.textMuted }]}>hours</Text>
                      <Button
                        label="Save"
                        size="sm"
                        variant="outline"
                        disabled={!notificationPreferences.longSessionReminder || !/^([1-9]|1[0-9]|2[0-4])$/.test(longSessionHoursDraft)}
                        onPress={() => void updateNotificationPreferences({ longSessionReminderHours: Number(longSessionHoursDraft) })}
                      />
                    </View>
                    <Text style={[styles.bodyText, { color: colors.textMuted }]}>Choose 1 to 24 hours. Applies when a session starts or resumes.</Text>
                  </View>

                  <View style={styles.notificationTimeSection}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>DAILY REMINDER TIME (24-HOUR)</Text>
                    <View style={styles.notificationTimeRow}>
                      <TextInput
                        accessibilityLabel="Daily reminder time in 24-hour format"
                        value={notificationTimeDraft}
                        onChangeText={setNotificationTimeDraft}
                        placeholder="20:30"
                        keyboardType="numbers-and-punctuation"
                        maxLength={5}
                        editable={notificationPreferences.dailyWorkReminder}
                        placeholderTextColor={colors.textMuted}
                        style={[styles.notificationTimeInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceRaised, opacity: notificationPreferences.dailyWorkReminder ? 1 : 0.5 }]}
                      />
                      <Button
                        label="Save time"
                        size="sm"
                        variant="outline"
                        disabled={!notificationPreferences.dailyWorkReminder || !/^([01]\d|2[0-3]):[0-5]\d$/.test(notificationTimeDraft)}
                        onPress={() => void updateNotificationPreferences({ dailyReminderTime: notificationTimeDraft })}
                      />
                    </View>
                    <Text style={[styles.bodyText, { color: colors.textMuted }]}>Enter any valid time from 00:00 to 23:59. The reminder repeats daily.</Text>
                  </View>
                  <View style={styles.notificationTimeSection}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>NOTIFICATION SOUND</Text>
                    <View style={styles.row}>
                      {(['default', 'silent'] as const).map((sound) => {
                        const selected = notificationPreferences.sound === sound
                        return (
                          <TouchableOpacity
                            key={sound}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() => void updateNotificationPreferences({ sound })}
                            style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.surfaceRaised, borderColor: selected ? colors.primary : colors.border }]}
                          >
                            <Text style={[styles.chipText, { color: selected ? colors.white : colors.textMuted }]}>
                              {sound === 'default' ? 'System default' : 'Silent'}
                            </Text>
                          </TouchableOpacity>
                        )
                      })}
                    </View>
                    <Text style={[styles.bodyText, { color: colors.textMuted }]}>
                      Android uses the selected Tracker notification channel. You can also change its sound in Android notification settings.
                    </Text>
                  </View>
                  <Button
                    label={sendingTestNotification ? 'Sending test...' : 'Send test notification'}
                    variant="outline"
                    disabled={sendingTestNotification}
                    onPress={() => void handleTestNotification()}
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
  notificationPreferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  notificationPreferenceCopy: {
    flex: 1,
    gap: 3,
  },
  notificationTimeSection: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  notificationTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  notificationTimeInput: {
    flex: 1,
    minHeight: layout.minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: typography.md.fontSize,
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
