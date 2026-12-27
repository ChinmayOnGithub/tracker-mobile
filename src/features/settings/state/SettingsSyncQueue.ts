import type { SettingsPatch, TrackerMobileSettings } from '@/api/types'

export type SettingsSaveState = 'idle' | 'saving' | 'saved' | 'error'

function mergeSettings(
  base: TrackerMobileSettings,
  delta: SettingsPatch
): TrackerMobileSettings {
  return {
    appearance: {
      ...base.appearance,
      ...(delta.appearance ?? {}),
    },
    workHours: {
      ...base.workHours,
      ...(delta.workHours ?? {}),
    },
  }
}

function mergePatches(a: SettingsPatch | null, b: SettingsPatch): SettingsPatch {
  if (!a) return b
  return {
    ...(a.appearance || b.appearance
      ? { appearance: { ...(a.appearance ?? {}), ...(b.appearance ?? {}) } }
      : {}),
    ...(a.workHours || b.workHours
      ? { workHours: { ...(a.workHours ?? {}), ...(b.workHours ?? {}) } }
      : {}),
  }
}

/**
 * Serialized settings mutation queue.
 * - Merges rapid pending patches into one in-flight queue.
 * - Never lets a stale GET overwrite pending or newer confirmed values.
 * - Only rolls back the failed pending patch against the latest confirmed snapshot.
 */
export class SettingsSyncQueue {
  private confirmed: TrackerMobileSettings
  private pendingPatch: SettingsPatch | null = null
  private inFlight = false
  private listeners = new Set<() => void>()
  public saveState: SettingsSaveState = 'idle'
  public lastError: string | null = null
  private failedPatch: SettingsPatch | null = null

  constructor(
    initial: TrackerMobileSettings,
    private readonly sendPatch: (delta: SettingsPatch) => Promise<TrackerMobileSettings>,
    private readonly persistCache: (settings: TrackerMobileSettings) => Promise<void>
  ) {
    this.confirmed = initial
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    for (const listener of this.listeners) {
      listener()
    }
  }

  getSnapshot(): TrackerMobileSettings {
    return this.pendingPatch
      ? mergeSettings(this.confirmed, this.pendingPatch)
      : this.confirmed
  }

  async reconcileFromServer(remote: TrackerMobileSettings): Promise<void> {
    this.confirmed = remote
    await this.persistCache(this.getSnapshot())
    this.notify()
  }

  async enqueue(delta: SettingsPatch): Promise<void> {
    this.pendingPatch = mergePatches(this.pendingPatch, delta)
    this.failedPatch = null
    this.lastError = null
    this.saveState = 'saving'
    await this.persistCache(this.getSnapshot())
    this.notify()

    if (!this.inFlight) {
      await this.drain()
    }
  }

  async retryFailed(): Promise<void> {
    if (!this.failedPatch) return
    const patch = this.failedPatch
    this.failedPatch = null
    await this.enqueue(patch)
  }

  private async drain(): Promise<void> {
    this.inFlight = true
    try {
      while (this.pendingPatch) {
        const currentBatch = this.pendingPatch
        this.pendingPatch = null
        try {
          const nextConfirmed = await this.sendPatch(currentBatch)
          this.confirmed = nextConfirmed
          await this.persistCache(this.getSnapshot())
          if (!this.pendingPatch) {
            this.saveState = 'saved'
            this.lastError = null
          }
        } catch (err) {
          this.failedPatch = currentBatch
          this.saveState = 'error'
          this.lastError =
            err instanceof Error ? err.message : 'Unable to save settings.'
          await this.persistCache(this.getSnapshot())
          break
        } finally {
          this.notify()
        }
      }
    } finally {
      this.inFlight = false
    }
  }
}
