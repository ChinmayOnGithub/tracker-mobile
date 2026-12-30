import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { trackerApi, type WorkSession } from '@/api/client'
import { Button } from '@/components/Button'
import { TrackerIcon } from '@/components/TrackerIcon'
import { useInteractionSettings } from '@/shared/interaction/interactionSettings'
import { getModalAnimationType } from '@/shared/interaction/motion'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import { appEvents } from '@/utils/events'
import { invalidateWorkSessionCache } from '@/utils/workSessionCache'

interface WorkSessionEditModalProps {
  visible: boolean
  session: WorkSession | null
  onClose: () => void
  onSaved: () => void
}

function formatLocalHm(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function WorkSessionEditModal({
  visible,
  session,
  onClose,
  onSaved,
}: WorkSessionEditModalProps) {
  const { colors } = useTheme()
  const { isReduceMotion, animationsEnabled } = useInteractionSettings()
  const styles = useMemo(() => createStyles(colors), [colors])

  const [mode, setMode] = useState<'office' | 'wfh'>('office')
  const [inTime, setInTime] = useState('')
  const [outTime, setOutTime] = useState('')
  const [manualHours, setManualHours] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!session || !visible) return
    setMode(session.mode === 'wfh' ? 'wfh' : 'office')
    setInTime(session.inTime || formatLocalHm(session.startedAt))
    setOutTime(session.outTime || formatLocalHm(session.endedAt))
    const secs = session.durationSeconds ?? session.durationMinutes * 60
    setManualHours((secs / 3600).toFixed(2))
    setError(null)
  }, [session, visible])

  if (!session) return null

  const isTimer = session.loggingMode === 'timer'

  const handleSave = async () => {
    setError(null)
    if (isTimer) {
      if (
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(inTime) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(outTime)
      ) {
        setError('Enter both in and out times in HH:mm format')
        return
      }
      if (outTime <= inTime) {
        setError('Out time must be later than in time on the same day')
        return
      }
    } else {
      const hours = Number(manualHours)
      if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
        setError('Enter a valid duration between 0 and 24 hours')
        return
      }
    }

    setSaving(true)
    try {
      if (isTimer) {
        await trackerApi.updateWorkSession(
          session.id,
          { mode, inTime, outTime },
          session.version
        )
      } else {
        const hours = Number(manualHours)
        await trackerApi.updateWorkSession(
          session.id,
          { mode, durationMinutes: Math.round(hours * 60) },
          session.version
        )
      }
      invalidateWorkSessionCache()
      appEvents.emit('work_session:changed')
      appEvents.emit('calendar:changed')
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update work session')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = () => {
    Alert.alert(
      'Delete Work Session',
      `Delete this ${session.mode.toUpperCase()} session on ${session.date}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setSaving(true)
            try {
              await trackerApi.deleteWorkSession(session.id, session.version)
              invalidateWorkSessionCache()
              appEvents.emit('work_session:changed')
              appEvents.emit('calendar:changed')
              onSaved()
              onClose()
            } catch (err) {
              setError(
                err instanceof Error ? err.message : 'Failed to delete session'
              )
            } finally {
              setSaving(false)
            }
          },
        },
      ]
    )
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
            <View>
              <Text style={styles.title}>Edit Work Session</Text>
              <Text style={styles.subtitle}>
                {session.date} · {isTimer ? 'Timer Session' : 'Manual Entry'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close edit session modal"
            >
              <TrackerIcon name="x" size="sm" color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={styles.body}>
            <Text style={styles.label}>Work Mode</Text>
            <View style={styles.modeRow}>
              {(['office', 'wfh'] as const).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setMode(m)}
                  style={[
                    styles.modeBtn,
                    mode === m && {
                      backgroundColor: colors.primary,
                      borderColor: colors.primary,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.modeBtnText,
                      mode === m && { color: colors.white },
                    ]}
                  >
                    {m === 'office' ? 'Office' : 'WFH'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {isTimer ? (
              <View style={styles.timeGrid}>
                <View style={styles.timeCol}>
                  <Text style={styles.label}>In Time (HH:mm)</Text>
                  <TextInput
                    value={inTime}
                    onChangeText={setInTime}
                    placeholder="09:30"
                    placeholderTextColor={colors.textMuted}
                    maxLength={5}
                    style={styles.input}
                  />
                </View>
                <View style={styles.timeCol}>
                  <Text style={styles.label}>Out Time (HH:mm)</Text>
                  <TextInput
                    value={outTime}
                    onChangeText={setOutTime}
                    placeholder="18:00"
                    placeholderTextColor={colors.textMuted}
                    maxLength={5}
                    style={styles.input}
                  />
                </View>
              </View>
            ) : (
              <View>
                <Text style={styles.label}>Duration (Hours, max 24)</Text>
                <TextInput
                  value={manualHours}
                  onChangeText={setManualHours}
                  keyboardType="numeric"
                  placeholder="8.00"
                  placeholderTextColor={colors.textMuted}
                  maxLength={5}
                  style={styles.input}
                />
              </View>
            )}

            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>

          <View style={styles.footer}>
            <Button
              label="Delete"
              variant="destructive"
              size="sm"
              disabled={saving}
              onPress={handleDelete}
            />
            <View style={styles.footerRight}>
              <Button
                label="Cancel"
                variant="outline"
                size="sm"
                disabled={saving}
                onPress={onClose}
              />
              <Button
                label={saving ? 'Saving...' : 'Save'}
                variant="primary"
                size="sm"
                disabled={saving}
                onPress={() => void handleSave()}
              />
            </View>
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
      backgroundColor: colors.surfaceContainerLow,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      borderTopWidth: 1,
      borderColor: colors.outlineVariant,
      padding: spacing.md,
      gap: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingBottom: spacing.sm,
    },
    title: {
      color: colors.text,
      fontSize: typography.lg.fontSize,
      fontWeight: '800',
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      marginTop: 2,
    },
    closeBtn: {
      width: layout.minTouchTarget,
      height: layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {
      gap: spacing.sm,
    },
    label: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
      marginBottom: 4,
    },
    modeRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    modeBtn: {
      flex: 1,
      minHeight: 42,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modeBtnText: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '700',
    },
    timeGrid: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    timeCol: {
      flex: 1,
    },
    input: {
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      color: colors.text,
      fontSize: typography.md.fontSize,
      paddingHorizontal: spacing.sm,
      paddingVertical: 10,
    },
    errorText: {
      color: colors.danger,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: spacing.sm,
    },
    footerRight: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
  })
}
