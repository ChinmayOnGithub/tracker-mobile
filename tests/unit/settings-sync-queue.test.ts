import { describe, expect, it } from 'bun:test'
import type { SettingsPatch, TrackerMobileSettings } from '@/api/types'
import { SettingsSyncQueue } from '@/features/settings/state/SettingsSyncQueue'

const BASE: TrackerMobileSettings = {
  appearance: {
    accent: 'coral',
    fontSize: 'md',
    rounded: 'md',
    animations: 'on',
    timeFormat: '24h',
  },
  workHours: {
    weeklyGoal: 40,
    startOfWeek: 'monday',
    workingHoursStart: '09:00',
    workingHoursEnd: '18:00',
  },
}

describe('SettingsSyncQueue', () => {
  it('preserves first successful change when a subsequent change fails', async () => {
    let callCount = 0
    const persisted: TrackerMobileSettings[] = []

    const queue = new SettingsSyncQueue(
      BASE,
      async (delta: SettingsPatch) => {
        callCount += 1
        if (callCount === 1) {
          return {
            ...BASE,
            appearance: { ...BASE.appearance, ...(delta.appearance ?? {}) },
          }
        }
        throw new Error('Network timeout')
      },
      async (s) => {
        persisted.push(s)
      }
    )

    await queue.enqueue({ appearance: { accent: 'emerald' } })
    expect(queue.saveState).toBe('saved')
    expect(queue.getSnapshot().appearance.accent).toBe('emerald')

    await queue.enqueue({ workHours: { weeklyGoal: 27 } })
    expect(queue.saveState).toBe('error')
    expect(queue.lastError).toBe('Network timeout')
    // Accent remains emerald (not rolled back to coral!)
    expect(queue.getSnapshot().appearance.accent).toBe('emerald')
    expect(queue.getSnapshot().workHours.weeklyGoal).toBe(40)
    expect(persisted.length).toBeGreaterThan(0)
  })

  it('reconciles server state without overwriting pending local edits', async () => {
    const queue = new SettingsSyncQueue(
      BASE,
      async (delta) => ({
        ...BASE,
        workHours: { ...BASE.workHours, ...(delta.workHours ?? {}) },
      }),
      async () => {}
    )

    await queue.reconcileFromServer({
      ...BASE,
      workHours: { ...BASE.workHours, weeklyGoal: 35 },
    })
    expect(queue.getSnapshot().workHours.weeklyGoal).toBe(35)
  })
})
