import type { SQLiteDatabase } from 'expo-sqlite'
import type { TrackerMobileSettings } from '@/api/types'

// ---------------------------------------------------------------------------
// Default values used when no cached or server row exists.
// Must stay in sync with SETTINGS_DEFAULTS in the API route.
// ---------------------------------------------------------------------------
export const SETTINGS_DEFAULTS: TrackerMobileSettings = {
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

// How long a cached value is considered fresh (ms) before we re-fetch.
const STALE_THRESHOLD_MS = 5 * 60 * 1000 // 5 minutes

type SettingsRow = {
  module: string
  config_json: string
  synced_at: string
}

export class SettingsRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  // -------------------------------------------------------------------------
  // Read the full settings object from local cache, merging both modules.
  // Returns SETTINGS_DEFAULTS for any module not yet cached.
  // -------------------------------------------------------------------------
  async getCached(): Promise<TrackerMobileSettings> {
    const rows = await this.db.getAllAsync<SettingsRow>(
      'SELECT module, config_json, synced_at FROM user_settings;'
    )

    const rowMap = new Map(rows.map((r) => [r.module, r]))

    const appearanceRow = rowMap.get('APPEARANCE')
    const workHoursRow = rowMap.get('WORK_HOURS')

    let appearance: TrackerMobileSettings['appearance'] = { ...SETTINGS_DEFAULTS.appearance }
    let workHours: TrackerMobileSettings['workHours'] = { ...SETTINGS_DEFAULTS.workHours }

    try {
      if (appearanceRow) {
        const parsed = JSON.parse(appearanceRow.config_json) as Partial<
          TrackerMobileSettings['appearance']
        >
        appearance = { ...appearance, ...parsed }
      }
    } catch {
      // Corrupt cache row — fall back to defaults silently.
    }

    try {
      if (workHoursRow) {
        const parsed = JSON.parse(workHoursRow.config_json) as Partial<
          TrackerMobileSettings['workHours']
        >
        workHours = { ...workHours, ...parsed }
      }
    } catch {
      // Corrupt cache row — fall back to defaults silently.
    }

    return { appearance, workHours }
  }

  // -------------------------------------------------------------------------
  // Write the full settings object into local cache (both modules).
  // -------------------------------------------------------------------------
  async writeCache(settings: TrackerMobileSettings): Promise<void> {
    const now = new Date().toISOString()

    await this.db.runAsync(
      `INSERT OR REPLACE INTO user_settings (module, config_json, synced_at)
       VALUES (?, ?, ?);`,
      ['APPEARANCE', JSON.stringify(settings.appearance), now]
    )

    await this.db.runAsync(
      `INSERT OR REPLACE INTO user_settings (module, config_json, synced_at)
       VALUES (?, ?, ?);`,
      ['WORK_HOURS', JSON.stringify(settings.workHours), now]
    )
  }

  // -------------------------------------------------------------------------
  // Merge a partial patch into the existing cache without a network round-trip.
  // Used for optimistic local updates before the server PATCH resolves.
  // -------------------------------------------------------------------------
  async applyOptimisticPatch(
    patch: Partial<{
      appearance: Partial<TrackerMobileSettings['appearance']>
      workHours: Partial<TrackerMobileSettings['workHours']>
    }>
  ): Promise<void> {
    const current = await this.getCached()
    const merged: TrackerMobileSettings = {
      appearance: { ...current.appearance, ...(patch.appearance ?? {}) },
      workHours: { ...current.workHours, ...(patch.workHours ?? {}) },
    }
    await this.writeCache(merged)
  }

  // -------------------------------------------------------------------------
  // Returns true when the APPEARANCE row is stale (or absent).
  // Use to decide whether to re-fetch from the server.
  // -------------------------------------------------------------------------
  async isStale(): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ synced_at: string }>(
      `SELECT synced_at FROM user_settings WHERE module = 'APPEARANCE' LIMIT 1;`
    )
    if (!row) return true
    const age = Date.now() - new Date(row.synced_at).getTime()
    return age > STALE_THRESHOLD_MS
  }

  // -------------------------------------------------------------------------
  // Wipe all cached settings. Called on logout from clearUserLocalData().
  // -------------------------------------------------------------------------
  async clear(): Promise<void> {
    await this.db.runAsync('DELETE FROM user_settings;')
  }
}
