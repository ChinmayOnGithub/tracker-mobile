import { describe, expect, it, mock } from 'bun:test'

mock.module('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
  AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
}))

mock.module('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: { create: (s: unknown) => s },
  useColorScheme: () => 'dark',
  NativeModules: { TrackerWidgetModule: null },
}))

// Import after mocks are registered
const { ApiError, TOKEN_KEY, trackerApi } = await import('@/api/client')

describe('API Client', () => {
  it('instantiates ApiError with code, status and details', () => {
    const error = new ApiError('Invalid PIN', 'INVALID_PIN', 400, { attemptsRemaining: 2 })
    expect(error.message).toBe('Invalid PIN')
    expect(error.code).toBe('INVALID_PIN')
    expect(error.status).toBe(400)
    expect(error.details).toEqual({ attemptsRemaining: 2 })
    expect(error.name).toBe('ApiError')
  })

  it('uses the canonical token key for SecureStore', () => {
    expect(TOKEN_KEY).toBe('tracker.session.token')
  })

  it('supports session expiration subscriber registration', () => {
    let fired = false
    const unsubscribe = trackerApi.onSessionExpired(() => {
      fired = true
    })
    expect(typeof unsubscribe).toBe('function')
    unsubscribe()
    expect(fired).toBe(false)
  })

  it('exposes work session CRUD methods including deleteWorkSession', () => {
    expect(typeof trackerApi.getWorkSession).toBe('function')
    expect(typeof trackerApi.startWorkSession).toBe('function')
    expect(typeof trackerApi.pauseWorkSession).toBe('function')
    expect(typeof trackerApi.resumeWorkSession).toBe('function')
    expect(typeof trackerApi.finishWorkSession).toBe('function')
    expect(typeof trackerApi.logManualWorkSession).toBe('function')
    expect(typeof trackerApi.deleteWorkSession).toBe('function')
  })

  it('exposes bin single and batch action methods plus billing endpoint', () => {
    expect(typeof trackerApi.getBinItems).toBe('function')
    expect(typeof trackerApi.restoreBinItem).toBe('function')
    expect(typeof trackerApi.deleteBinItem).toBe('function')
    expect(typeof trackerApi.batchBinAction).toBe('function')
    expect(typeof trackerApi.getBilling).toBe('function')
  })

  it('exposes activity template archive and full activity history report endpoints', () => {
    expect(typeof trackerApi.getTemplates).toBe('function')
    expect(typeof trackerApi.updateTemplate).toBe('function')
    expect(typeof trackerApi.getActivityReportLogs).toBe('function')
  })
})