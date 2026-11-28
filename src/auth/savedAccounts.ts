import * as SecureStore from 'expo-secure-store'

export const SAVED_ACCOUNTS_KEY = 'tracker.saved.accounts'

export interface SavedAccount {
  username: string
  lastUsedAt: string
}

export async function getSavedAccounts(): Promise<SavedAccount[]> {
  try {
    const raw = await SecureStore.getItemAsync(SAVED_ACCOUNTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is SavedAccount =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.username === 'string' &&
        item.username.trim().length > 0
    )
  } catch {
    return []
  }
}

export async function saveAccount(username: string): Promise<SavedAccount[]> {
  const clean = username.trim()
  if (!clean) return getSavedAccounts()

  const existing = await getSavedAccounts()
  const filtered = existing.filter((a) => a.username.toLowerCase() !== clean.toLowerCase())
  const updated: SavedAccount[] = [
    { username: clean, lastUsedAt: new Date().toISOString() },
    ...filtered,
  ].slice(0, 5) // Keep up to 5 recent accounts

  try {
    await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, JSON.stringify(updated))
  } catch {
    // Non-fatal if SecureStore unavailable
  }
  return updated
}

export async function removeSavedAccount(username: string): Promise<SavedAccount[]> {
  const existing = await getSavedAccounts()
  const updated = existing.filter((a) => a.username.toLowerCase() !== username.toLowerCase())
  try {
    await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, JSON.stringify(updated))
  } catch {
    // Non-fatal
  }
  return updated
}
