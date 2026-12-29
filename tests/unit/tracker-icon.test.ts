import { describe, expect, it, mock } from 'bun:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { TrackerIconName } from '@/components/TrackerIcon'
import { darkPalette, lightPalette } from '@/theme/tokens'

let mockedScheme: 'dark' | 'light' = 'dark'

mock.module('react-native', () => ({
  Platform: { OS: 'android' },
  StyleSheet: { create: (s: unknown) => s },
  useColorScheme: () => mockedScheme,
  NativeModules: { TrackerWidgetModule: null },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}))

mock.module('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
  AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
}))

mock.module('react-native-svg', () => {
  function MockSvg({ testID: _t, ...props }: Record<string, unknown>) {
    return React.createElement('svg', props)
  }
  function makeChild(tag: string) {
    function MockSvgChild({ testID: _t, ...props }: Record<string, unknown>) {
      return React.createElement(tag, props)
    }
    return MockSvgChild
  }
  return {
    default: MockSvg,
    Svg: MockSvg,
    Path: makeChild('path'),
    Circle: makeChild('circle'),
    Rect: makeChild('rect'),
    Line: makeChild('line'),
    Polyline: makeChild('polyline'),
    Polygon: makeChild('polygon'),
  }
})

const { ThemeProvider } = await import('@/theme/ThemeContext')
const { TrackerIcon } = await import('@/components/TrackerIcon')

function renderIcon(props: React.ComponentProps<typeof TrackerIcon>): string {
  return renderToStaticMarkup(
    React.createElement(ThemeProvider, null, React.createElement(TrackerIcon, props))
  )
}

describe('TrackerIcon Semantic Registry', () => {
  const semanticNames: TrackerIconName[] = [
    'home',
    'calendar',
    'activity',
    'work',
    'briefcase',
    'weight',
    'journal',
    'book-open',
    'notes',
    'sticky-note',
    'link',
    'vault',
    'trash',
    'delete',
    'settings',
    'search',
    'plus',
    'edit',
    'restore',
    'check',
    'x',
    'close',
    'chevron-left',
    'chevron-right',
    'more-horizontal',
    'filter',
    'sort',
    'upload',
    'download',
    'lock',
    'unlock',
    'eye',
    'eye-off',
    'clock',
    'sparkles',
    'refresh',
    'user',
    'logout',
    'flame',
    'target',
    'zap',
    'heart',
    'coffee',
    'code',
    'dumbbell',
    'moon',
    'sun',
    'trophy',
    'crown',
  ]

  it('maps every semantic icon name without returning empty or throwing', () => {
    mockedScheme = 'dark'
    for (const name of semanticNames) {
      const markup = renderIcon({ name })
      expect(markup).toContain('<svg')
      expect(markup).toContain(`stroke="${darkPalette.text}"`)
    }
  })

  it('adapts default stroke color dynamically between light and dark themes', () => {
    mockedScheme = 'light'
    const lightMarkup = renderIcon({ name: 'calendar' })
    expect(lightMarkup).toContain(`stroke="${lightPalette.text}"`)

    mockedScheme = 'dark'
    const darkMarkup = renderIcon({ name: 'calendar' })
    expect(darkMarkup).toContain(`stroke="${darkPalette.text}"`)
  })

  it('resolves semantic size presets and custom numeric sizes', () => {
    const iconSm = renderIcon({ name: 'calendar', size: 'sm' })
    const iconLg = renderIcon({ name: 'calendar', size: 'lg' })
    const iconCustom = renderIcon({ name: 'calendar', size: 40 })

    expect(iconSm).toContain('width="18" height="18"')
    expect(iconLg).toContain('width="26" height="26"')
    expect(iconCustom).toContain('width="40" height="40"')
  })

  it('renders web canonical icon names accurately', () => {
    const webIcons = ['Activity', 'Apple', 'Bell', 'Briefcase', 'CheckSquare', 'DollarSign', 'Dumbbell', 'JapaMala', 'Sparkles']
    for (const name of webIcons) {
      const markup = renderIcon({ name })
      expect(markup).toContain('<svg')
    }
  })

  it('safely falls back to generic Activity icon for unknown names without crashing', () => {
    const markup = renderIcon({ name: 'CompletelyUnknownNonExistentIcon' })
    expect(markup).toContain('lucide-activity')
  })

  it('applies disabled color from active theme when disabled prop is true', () => {
    mockedScheme = 'light'
    const active = renderIcon({ name: 'trash', color: '#ff7557' })
    const disabled = renderIcon({ name: 'trash', color: '#ff7557', disabled: true })

    expect(active).toContain('stroke="#ff7557"')
    expect(disabled).toContain(`stroke="${lightPalette.textSubtle}"`)
    expect(disabled).not.toContain('stroke="#ff7557"')
  })
})
