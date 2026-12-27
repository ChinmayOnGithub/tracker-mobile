/**
 * Safe mobile sync boundary.
 *
 * Kept separate from the outbox worker so unit tests and consumers that only
 * need the disabled sync contract do not eagerly load native API modules.
 */
export interface ISyncEngine {
  isConfigured(): boolean
  getSyncState(): Promise<import('./types').SyncState>
  triggerSync(): Promise<void>
}

export class SafeSyncEngine implements ISyncEngine {
  isConfigured(): boolean {
    return false
  }

  async getSyncState(): Promise<import('./types').SyncState> {
    return {
      isSyncing: false,
      lastSyncedAt: null,
      pendingPushCount: 0,
      error: 'Offline engine paused pending server change-stream cursor validation.',
    }
  }

  async triggerSync(): Promise<void> {
    // Intentionally a no-op until the server change-stream contract is safe.
  }
}

export const syncEngine = new SafeSyncEngine()
