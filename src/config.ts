const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim()

// Tests may use a local mock server. Every real app build must provide an
// explicit API URL so a release APK can never silently target localhost.
const apiUrl =
  configuredApiUrl ||
  (process.env.NODE_ENV === 'test' ? 'http://localhost:3000' : '')

if (!apiUrl) {
  throw new Error(
    'EXPO_PUBLIC_API_URL must be set when building Tracker. Production builds must point to the deployed Tracker server.'
  )
}

export const config = { apiUrl: apiUrl.replace(/\/$/, '') } as const
