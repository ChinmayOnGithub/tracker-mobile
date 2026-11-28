import { beforeEach, describe, expect, it, mock } from 'bun:test'

const store = new Map<string, string>()

mock.module('expo-secure-store', () => ({
  getItemAsync: async (key: string) => store.get(key) ?? null,
  setItemAsync: async (key: string, val: string) => {
    store.set(key, val)
  },
  deleteItemAsync: async (key: string) => {
    store.delete(key)
  },
}))

const { getSavedAccounts, saveAccount, removeSavedAccount } = await import('@/auth/savedAccounts')

describe('Saved Accounts (Instagram-style quick login)', () => {
  beforeEach(() => {
    store.clear()
  })

  it('returns empty array when no accounts are saved', async () => {
    const accounts = await getSavedAccounts()
    expect(accounts).toEqual([])
  })

  it('saves an account and places most recent first without duplicates', async () => {
    await saveAccount('chinmay@example.com')
    await saveAccount('testuser')
    const updated = await saveAccount('CHINMAY@EXAMPLE.COM')

    expect(updated).toHaveLength(2)
    expect(updated[0].username).toBe('CHINMAY@EXAMPLE.COM')
    expect(updated[1].username).toBe('testuser')
  })

  it('caps saved accounts at 5 most recent', async () => {
    for (let i = 1; i <= 7; i++) {
      await saveAccount(`user${i}`)
    }
    const accounts = await getSavedAccounts()
    expect(accounts).toHaveLength(5)
    expect(accounts[0].username).toBe('user7')
    expect(accounts[4].username).toBe('user3')
  })

  it('removes a saved account by username case-insensitively', async () => {
    await saveAccount('chinmay')
    await saveAccount('other')
    const remaining = await removeSavedAccount('CHINMAY')
    expect(remaining).toHaveLength(1)
    expect(remaining[0].username).toBe('other')
  })
})
