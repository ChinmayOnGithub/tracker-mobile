import { useCallback, useMemo, useRef, useState } from 'react'
import {
  Alert,
  ScrollView,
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
import { drainOutbox } from '@/sync'
import { useTheme } from '@/theme/ThemeContext'
import {
  ACCENT_OPTIONS,
  ThemeMode,
  radius,
  spacing,
  typography,
} from '@/theme/tokens'
import { LeaveModal } from '@/features/leave/LeaveModal'
import { fastCache } from '@/utils/dataCache'
import { appEvents } from '@/utils/events'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function useSettingsSync(settingsRepo: SettingsRepository) {
  const [settings, setSettings] = useState<TrackerMobileSettings>(SETTINGS_DEFAULTS)
  const [syncing, setSyncing] = useState(false)
  // Track in-flight patch to prevent stale server response from overwriting
  // an optimistic update that was written after the request was sent.
  const patchSeqRef = useRef(0)

  const refresh = useCallback(
    async (forceNetwork = false) => {
      // Always render from cache first (instant paint).
      const cached = await settingsRepo.getCached()
      setSettings(cached)

      const stale = await settingsRepo.isStale()
      if (!forceNetwork && !stale) return

      setSyncing(true)
      try {
        const { settings: remote } = await trackerApi.getSettings()
        await settingsRepo.writeCache(remote)
        setSettings(remote)
      } catch (err) {
        // Network unavailable – cached values remain in use, that's fine.
        console.warn('[SettingsScreen] getSettings failed, using cache:', err)
      } finally {
        setSyncing(false)
      }
    },
    [settingsRepo]
  )

  /** Optimistically update local state + cache then sync to server. */
  const patch = useCallback(
    async (delta: SettingsPatch) => {
      const seq = ++patchSeqRef.current

      // 1. Optimistic local update
      await settingsRepo.applyOptimisticPatch(delta)
      const updated = await settingsRepo.getCached()
      setSettings(updated)
      appEvents.emit('settings:changed')

      // 2. Network sync (fire-and-forget; we reconcile from server response)
      try {
        const { settings: confirmed } = await trackerApi.updateSettings(delta)
        // Only write if this is still the latest patch (not superseded by another call)
        if (seq === patchSeqRef.current) {
          await settingsRepo.writeCache(confirmed)
          setSettings(confirmed)
        }
      } catch (err) {
        console.warn('[SettingsScreen] updateSettings failed, local optimistic retained:', err)
      }
    },
    [settingsRepo]
  )

  return { settings, syncing, refresh, patch }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function SettingsScreen() {
  const { user, logout } = useAuth()
  const { isPro, refreshEntitlements } = useEntitlements()
  const { mode, setMode, accent, setAccent, colors } = useTheme()
  const db = useSQLiteContext()
  const outboxRepo = useMemo(() => new OutboxRepository(db), [db])
  const settingsRepo = useMemo(() => new SettingsRepository(db), [db])

  const { settings, syncing, refresh, patch } = useSettingsSync(settingsRepo)

  const [pendingCount, setPendingCount] = useState<number>(0)
  const [draining, setDraining] = useState<boolean>(false)
  const [syncingCalendar, setSyncingCalendar] = useState<boolean>(false)
  const [leaveModalVisible, setLeaveModalVisible] = useState<boolean>(false)
  const [resettingOnboarding, setResettingOnboarding] = useState<boolean>(false)
  const [defaultCalendarView, setDefaultCalendarView] = useState<'month' | 'week' | 'day'>('month')
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(true)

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
      // Load settings from cache immediately, then re-fetch if stale.
      void refresh()
    }, [refreshPendingCount, refreshEntitlements, refresh])
  )

  const handleDrainOutbox = async () => {
    setDraining(true)
    try {
      const result = await drainOutbox(db)
      await refreshPendingCount()
      Alert.alert(
        'Outbox Sync Completed',
        `Processed ${result.processed} mutations with ${result.errors} errors.`
      )
    } catch (err) {
      Alert.alert('Outbox Sync Failed', err instanceof Error ? err.message : 'Unknown error')
    } finally {
      setDraining(false)
    }
  }

  const handleSyncCalendar = async () => {
    setSyncingCalendar(true)
    try {
      await trackerApi.syncCalendar()
      Alert.alert('Calendar Synced', 'Google Calendar 2-way sync successfully updated.')
    } catch (err) {
      Alert.alert(
        'Calendar Sync Failed',
        err instanceof Error ? err.message : 'Unable to sync calendar'
      )
    } finally {
      setSyncingCalendar(false)
    }
  }

  const handleResetOnboarding = () => {
    Alert.alert(
      'Reset Onboarding',
      'Reset onboarding state to NOT_STARTED for testing? You will be navigated to the onboarding wizard.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            setResettingOnboarding(true)
            try {
              await trackerApi.resetOnboarding()
              await db.execAsync('DELETE FROM onboarding_state;')
              fastCache.clear()
              router.replace('/(app)/onboarding')
            } catch (err) {
              Alert.alert(
                'Reset Failed',
                err instanceof Error ? err.message : 'Failed to reset onboarding'
              )
            } finally {
              setResettingOnboarding(false)
            }
          },
        },
      ]
    )
  }

  const handleSignOut = () => {
    Alert.alert(
      'Sign out',
      'Are you sure you want to sign out? Your session token will be removed from this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: () => {
            void logout().then(() => {
              router.replace('/(auth)/login')
            })
          },
        },
      ]
    )
  }

  // Appearance change handlers -------------------------------------------------

  const handleThemeMode = (m: ThemeMode) => {
    setMode(m)
    // accent lives in SecureStore (ThemeContext), not server settings.
    // theme mode is device-local; no server sync needed.
  }

  const handleAccent = (key: string) => {
    setAccent(key as Parameters<typeof setAccent>[0])
    // Sync the accent choice to the server so it persists across devices.
    void patch({ appearance: { accent: key } })
  }

  const handleAnimationsToggle = (value: boolean) => {
    void patch({ appearance: { animations: value ? 'on' : 'off' } })
  }

  const handleFontSize = (size: 'sm' | 'md' | 'lg') => {
    void patch({ appearance: { fontSize: size } })
  }

  // Work hours handlers --------------------------------------------------------

  const handleWeeklyGoalChange = (delta: number) => {
    const current = settings.workHours.weeklyGoal
    const next = Math.min(168, Math.max(1, current + delta))
    void patch({ workHours: { weeklyGoal: next } })
  }

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Settings & More</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          Account, theme, work hours, offline queue, and Google Calendar.
        </Text>
      </View>

      {/* Appearance & Themes Card */}
      <Card style={styles.card}>
        <View style={styles.iconHeadingWrap}>
          <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}22` }]}>
            <TrackerIcon name="sparkles" size="sm" color={colors.primary} />
          </View>
          <View style={styles.copyWrap}>
            <Text style={[styles.cardHeading, { color: colors.text }]}>Appearance & Theme</Text>
            <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
              Customize mode (Dark, Light, System) and accent colors.
            </Text>
          </View>
        </View>

        {/* Theme Mode */}
        <Text style={[styles.subLabel, { color: colors.textMuted }]}>THEME MODE</Text>
        <View style={styles.row}>
          {(['system', 'dark', 'light'] as ThemeMode[]).map((m) => {
            const active = mode === m
            return (
              <TouchableOpacity
                key={m}
                onPress={() => handleThemeMode(m)}
                style={[
                  styles.chip,
                  { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                  active && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Theme mode ${m}`}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: colors.textMuted },
                    active && { color: colors.white, fontWeight: '700' },
                  ]}
                >
                  {m === 'system' ? 'System' : m === 'dark' ? 'Dark' : 'Light'}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>

        {/* Accent Color */}
        <Text style={[styles.subLabel, { color: colors.textMuted }]}>ACCENT COLOR</Text>
        <View style={styles.accentGrid}>
          {ACCENT_OPTIONS.map((opt) => {
            const isSelected = accent === opt.key
            return (
              <TouchableOpacity
                key={opt.key}
                onPress={() => handleAccent(opt.key)}
                style={[
                  styles.accentSwatch,
                  { backgroundColor: opt.color },
                  isSelected && [styles.accentSwatchActive, { borderColor: colors.text }],
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Select accent ${opt.label}`}
              >
                {isSelected ? <TrackerIcon name="check" size="xs" color={colors.white} /> : null}
              </TouchableOpacity>
            )
          })}
        </View>

        {/* Font Size */}
        <Text style={[styles.subLabel, { color: colors.textMuted }]}>FONT SIZE</Text>
        <View style={styles.row}>
          {(['sm', 'md', 'lg'] as const).map((size) => {
            const active = settings.appearance.fontSize === size
            return (
              <TouchableOpacity
                key={size}
                onPress={() => handleFontSize(size)}
                style={[
                  styles.chip,
                  { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
                  active && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Font size ${size}`}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: colors.textMuted },
                    active && { color: colors.white, fontWeight: '700' },
                  ]}
                >
                  {size === 'sm' ? 'Small' : size === 'md' ? 'Medium' : 'Large'}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>

        {/* Clock Format */}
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
                <Text
                  style={[
                    styles.chipText,
                    { color: colors.textMuted },
                    active && { color: colors.white, fontWeight: '700' },
                  ]}
                >
                  {format === '12h' ? '12-hour (AM/PM)' : '24-hour'}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>

        {/* Animations */}
        <View style={styles.rowBetween}>
          <View style={styles.copyWrap}>
            <Text style={[styles.cardHeading, { color: colors.text }]}>Animations</Text>
            <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
              Enable or disable UI motion effects.
            </Text>
          </View>
          <Switch
            value={settings.appearance.animations === 'on'}
            onValueChange={handleAnimationsToggle}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.white}
            accessibilityLabel="Toggle animations"
          />
        </View>
      </Card>

      {/* Work Hours Card */}
      <Card style={styles.card}>
        <View style={styles.iconHeadingWrap}>
          <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}22` }]}>
            <TrackerIcon name="clock" size="sm" color={colors.primary} />
          </View>
          <View style={styles.copyWrap}>
            <Text style={[styles.cardHeading, { color: colors.text }]}>Work Hours</Text>
            <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
              Configure your weekly goal and work schedule.
              {syncing ? ' Syncing…' : ''}
            </Text>
          </View>
        </View>

        {/* Weekly Goal */}
        <Text style={[styles.subLabel, { color: colors.textMuted }]}>WEEKLY GOAL (HOURS)</Text>
        <View style={styles.rowBetween}>
          <TouchableOpacity
            onPress={() => handleWeeklyGoalChange(-1)}
            style={[styles.stepper, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}
            accessibilityLabel="Decrease weekly goal"
          >
            <Text style={[styles.stepperText, { color: colors.text }]}>−</Text>
          </TouchableOpacity>
          <Text style={[styles.goalValue, { color: colors.text }]}>
            {settings.workHours.weeklyGoal}h
          </Text>
          <TouchableOpacity
            onPress={() => handleWeeklyGoalChange(+1)}
            style={[styles.stepper, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}
            accessibilityLabel="Increase weekly goal"
          >
            <Text style={[styles.stepperText, { color: colors.text }]}>+</Text>
          </TouchableOpacity>
        </View>

        {/* Start of Week */}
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
                accessibilityRole="button"
                accessibilityLabel={`Start week on ${day}`}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: colors.textMuted },
                    active && { color: colors.white, fontWeight: '700' },
                  ]}
                >
                  {day.charAt(0).toUpperCase() + day.slice(1)}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>
      </Card>

      {/* Subscription Card */}
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => router.push('/(app)/billing')}
        accessibilityRole="button"
        accessibilityLabel="Open Subscription and Billing"
      >
        <Card style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={styles.iconHeadingWrap}>
              <View
                style={[
                  styles.iconWrap,
                  { backgroundColor: isPro ? colors.warningSubtle : colors.primarySubtle },
                ]}
              >
                <TrackerIcon
                  name={isPro ? 'crown' : 'shield'}
                  size="sm"
                  color={isPro ? colors.warning : colors.primary}
                />
              </View>
              <View style={styles.copyWrap}>
                <View style={styles.planHeaderRow}>
                  <Text style={[styles.cardHeading, { color: colors.text }]}>Subscription</Text>
                  <View
                    style={[
                      styles.planBadge,
                      { backgroundColor: isPro ? colors.warningSubtle : colors.surfaceRaised },
                    ]}
                  >
                    <Text
                      style={[
                        styles.planBadgeText,
                        { color: isPro ? colors.warning : colors.textMuted },
                      ]}
                    >
                      {isPro ? 'PRO ⚡' : 'FREE'}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
                  {isPro
                    ? 'Active plan, capabilities & recent payments — tap to view.'
                    : 'Essential tracking active — tap to view plans & payments.'}
                </Text>
              </View>
            </View>
            <TrackerIcon name="chevron-right" size="sm" color={colors.textSubtle} />
          </View>
        </Card>
      </TouchableOpacity>

      {/* Offline Outbox Card */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.iconHeadingWrap}>
            <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}22` }]}>
              <TrackerIcon name="upload" size="sm" color={colors.primary} />
            </View>
            <View style={styles.copyWrap}>
              <Text style={[styles.cardHeading, { color: colors.text }]}>Offline Outbox Queue</Text>
              <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
                {pendingCount === 0
                  ? 'All changes uploaded to server.'
                  : `${pendingCount} pending mutation${pendingCount === 1 ? '' : 's'} waiting to sync.`}
              </Text>
            </View>
          </View>
          <Button
            label={draining ? 'Syncing...' : 'Sync Now'}
            size="sm"
            onPress={handleDrainOutbox}
            disabled={draining || pendingCount === 0}
            accessibilityLabel="Sync Outbox"
          />
        </View>
      </Card>

      {/* Google Calendar Card */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.iconHeadingWrap}>
            <View style={[styles.iconWrap, { backgroundColor: `${colors.sky}22` }]}>
              <TrackerIcon name="calendar" size="sm" color={colors.sky} />
            </View>
            <View style={styles.copyWrap}>
              <Text style={[styles.cardHeading, { color: colors.text }]}>Google Calendar Sync</Text>
              <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
                Bi-directional sync between Tracker tasks and your Google account.
              </Text>
            </View>
          </View>
          <Button
            label={syncingCalendar ? 'Syncing...' : 'Sync'}
            variant="outline"
            size="sm"
            onPress={handleSyncCalendar}
            disabled={syncingCalendar}
            accessibilityLabel="Sync Google Calendar"
          />
        </View>
      </Card>

      {/* Calendar & Notifications Card */}
      <Card style={styles.card}>
        <View style={styles.iconHeadingWrap}>
          <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}22` }]}>
            <TrackerIcon name="calendar" size="sm" color={colors.primary} />
          </View>
          <View style={styles.copyWrap}>
            <Text style={[styles.cardHeading, { color: colors.text }]}>Calendar & Notifications</Text>
            <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
              Default calendar view and deadline reminder preferences.
            </Text>
          </View>
        </View>

        <Text style={[styles.subLabel, { color: colors.textMuted }]}>DEFAULT CALENDAR VIEW</Text>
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
                accessibilityRole="button"
                accessibilityLabel={`Default calendar view ${view}`}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: colors.textMuted },
                    active && { color: colors.white, fontWeight: '700' },
                  ]}
                >
                  {view.charAt(0).toUpperCase() + view.slice(1)}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <View style={[styles.rowBetween, { marginTop: spacing.xs }]}>
          <View style={styles.copyWrap}>
            <Text style={[styles.label, { color: colors.text }]}>Reminders & Alerts</Text>
            <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
              Notify on upcoming deadlines and work sessions
            </Text>
          </View>
          <Switch
            value={notificationsEnabled}
            onValueChange={(next) => {
              setNotificationsEnabled(next)
              void SecureStore.setItemAsync('tracker.notifications.enabled', String(next))
            }}
            trackColor={{ false: colors.surfaceRaised, true: colors.primary }}
          />
        </View>
      </Card>

      {/* Time Off Card */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.iconHeadingWrap}>
            <View style={[styles.iconWrap, { backgroundColor: colors.warningSubtle }]}>
              <TrackerIcon name="calendar" size="sm" color={colors.warning} />
            </View>
            <View style={styles.copyWrap}>
              <Text style={[styles.cardHeading, { color: colors.text }]}>Time Off & Leave</Text>
              <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
                View entitlements, remaining balances, and submit leave requests.
              </Text>
            </View>
          </View>
          <Button
            label="Manage"
            variant="outline"
            size="sm"
            onPress={() => setLeaveModalVisible(true)}
            accessibilityLabel="Manage Time Off and Leave"
          />
        </View>
      </Card>

      {/* Bin Card */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.iconHeadingWrap}>
            <View style={[styles.iconWrap, { backgroundColor: colors.coralSubtle }]}>
              <TrackerIcon name="trash" size="sm" color={colors.coral} />
            </View>
            <View style={styles.copyWrap}>
              <Text style={[styles.cardHeading, { color: colors.text }]}>Bin / Recovery</Text>
              <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
                Recover soft-deleted journals, habits, notes, vault files, and weight records.
              </Text>
            </View>
          </View>
          <Button
            label="Open"
            variant="outline"
            size="sm"
            onPress={() => router.push('/(app)/bin')}
            accessibilityLabel="Open Bin"
          />
        </View>
      </Card>

      {/* Account Card */}
      <Card style={styles.card}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Account</Text>
        <View style={styles.infoRow}>
          <Text style={[styles.label, { color: colors.textMuted }]}>Username</Text>
          <Text style={[styles.value, { color: colors.text }]}>{user?.username ?? '—'}</Text>
        </View>
        {user?.email ? (
          <View style={styles.infoRow}>
            <Text style={[styles.label, { color: colors.textMuted }]}>Email</Text>
            <Text style={[styles.value, { color: colors.text }]}>{user.email}</Text>
          </View>
        ) : null}
        <View style={styles.infoRow}>
          <Text style={[styles.label, { color: colors.textMuted }]}>Account Role</Text>
          <Text style={[styles.value, { color: colors.text }]}>
            {user?.isOwner ? 'Owner / Admin' : 'Member'}
          </Text>
        </View>
      </Card>

      {/* Developer & Testing Card */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.iconHeadingWrap}>
            <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}22` }]}>
              <TrackerIcon name="wrench" size="sm" color={colors.primary} />
            </View>
            <View style={styles.copyWrap}>
              <Text style={[styles.cardHeading, { color: colors.text }]}>Developer & Testing</Text>
              <Text style={[styles.cardSubtext, { color: colors.textMuted }]}>
                Reset onboarding state to test first-day setup flow.
              </Text>
            </View>
          </View>
          <Button
            label={resettingOnboarding ? 'Resetting...' : 'Reset'}
            variant="outline"
            size="sm"
            onPress={handleResetOnboarding}
            disabled={resettingOnboarding}
            accessibilityLabel="Reset Onboarding for Testing"
          />
        </View>
      </Card>

      {/* Offline Architecture Info */}
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Offline & Local Storage</Text>
          <Button
            label="Clear Cache"
            variant="outline"
            size="sm"
            onPress={() => {
              fastCache.clear()
              void refresh(true)
              Alert.alert('Cache Cleared', 'In-memory cache cleared and synced with server.')
            }}
            accessibilityLabel="Clear local in-memory cache"
          />
        </View>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          The mobile client caches activities, calendar events, work sessions, journal entries,
          notes, and settings locally in SQLite for rapid offline viewing. Auth tokens and theme
          preferences are secured inside Android Keystore / iOS Keychain via Expo SecureStore.
        </Text>
      </Card>

      <Button
        label="Sign out"
        onPress={handleSignOut}
        size="lg"
        style={styles.signOutButton}
        variant="destructive"
        accessibilityLabel="Sign out of Tracker"
      />

      <LeaveModal visible={leaveModalVisible} onClose={() => setLeaveModalVisible(false)} />
    </Screen>
  )
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  header: { gap: spacing.xs },
  title: {
    fontSize: typography.hero.fontSize,
    lineHeight: typography.hero.lineHeight,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: typography.sm.fontSize,
    lineHeight: typography.sm.lineHeight,
  },
  card: { gap: spacing.sm, padding: spacing.md },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  row: { flexDirection: 'row', gap: spacing.sm },
  iconHeadingWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyWrap: { flex: 1, gap: 2 },
  planHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  planBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  planBadgeText: { fontSize: 10, fontWeight: '800' },
  cardHeading: {
    fontSize: typography.md.fontSize,
    fontWeight: '700',
  },
  cardSubtext: { fontSize: typography.xs.fontSize },
  subLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: spacing.xs,
  },
  chip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontSize: typography.xs.fontSize, fontWeight: '600' },
  accentGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: 4,
  },
  accentSwatch: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentSwatchActive: { borderWidth: 3 },
  stepper: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: { fontSize: 22, fontWeight: '700', lineHeight: 26 },
  goalValue: {
    fontSize: typography.xl?.fontSize ?? 20,
    fontWeight: '800',
    textAlign: 'center',
    flex: 1,
  },
  sectionTitle: {
    fontSize: typography.sm.fontSize,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: { fontSize: typography.sm.fontSize },
  value: { fontSize: typography.sm.fontSize, fontWeight: '600' },
  body: {
    fontSize: typography.sm.fontSize,
    lineHeight: typography.sm.lineHeight,
  },
  signOutButton: { marginTop: spacing.sm, marginBottom: spacing.xl },
})
