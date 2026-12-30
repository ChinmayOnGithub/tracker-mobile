import {
  buildMaterial3Roles,
  type AndroidDynamicColorTokens,
  type Material3ColorRoles,
} from './m3Colors'

export type ThemeMode = 'system' | 'dark' | 'light'
export type AccentKey =
  | 'coral'
  | 'indigo'
  | 'emerald'
  | 'sky'
  | 'purple'
  | 'amber'
  | 'rose'
  | 'dynamic'

export interface AccentOption {
  key: Exclude<AccentKey, 'dynamic'>
  label: string
  color: string
  subtle: string
  hover: string
}

export const DYNAMIC_ACCENT_OPTION = {
  key: 'dynamic' as const,
  label: 'Wallpaper',
  description: 'Android Material You dynamic colors',
} as const

export const ACCENT_OPTIONS: readonly AccentOption[] = [
  {
    key: 'coral',
    label: 'Tracker Coral',
    color: '#ff7557',
    subtle: 'rgba(255, 117, 87, 0.15)',
    hover: '#f9a68e',
  },
  {
    key: 'indigo',
    label: 'Indigo',
    color: '#6366f1',
    subtle: 'rgba(99, 102, 241, 0.15)',
    hover: '#4f46e5',
  },
  {
    key: 'emerald',
    label: 'Emerald',
    color: '#10b981',
    subtle: 'rgba(16, 185, 129, 0.15)',
    hover: '#059669',
  },
  {
    key: 'sky',
    label: 'Sky Blue',
    color: '#38bdf8',
    subtle: 'rgba(56, 189, 248, 0.15)',
    hover: '#0284c7',
  },
  {
    key: 'purple',
    label: 'Purple',
    color: '#8b5cf6',
    subtle: 'rgba(139, 92, 246, 0.15)',
    hover: '#7c3aed',
  },
  {
    key: 'amber',
    label: 'Amber',
    color: '#f59e0b',
    subtle: 'rgba(245, 158, 11, 0.15)',
    hover: '#d97706',
  },
  {
    key: 'rose',
    label: 'Rose',
    color: '#ec4899',
    subtle: 'rgba(236, 72, 153, 0.15)',
    hover: '#db2777',
  },
] as const

const darkBasePalette = {
  background: '#090b0e',
  surface: '#14171d',
  surfaceRaised: '#1a1f27',
  border: '#272d37',
  borderMuted: '#1b2027',
  text: '#f8fafc',
  textMuted: '#94a3b8',
  textSubtle: '#8b9bb0',
  white: '#ffffff',

  // Canonical Tracker Brand
  coral: '#ff7557',
  coralSubtle: 'rgba(255, 117, 87, 0.15)',
  coralHover: '#f9a68e',

  // Core Accents
  primary: '#6366f1',
  primaryHover: '#4f46e5',
  primarySubtle: 'rgba(99, 102, 241, 0.15)',
  indigo: '#6366f1',
  indigoSubtle: 'rgba(99, 102, 241, 0.15)',
  success: '#22c55e',
  successSubtle: 'rgba(34, 197, 94, 0.15)',
  warning: '#f59e0b',
  warningSubtle: 'rgba(245, 158, 11, 0.15)',
  danger: '#ef4444',
  dangerSubtle: 'rgba(239, 68, 68, 0.15)',

  // Preset Palette for Habits & Badges
  emerald: '#10b981',
  emeraldSubtle: 'rgba(16, 185, 129, 0.15)',
  sky: '#38bdf8',
  skySubtle: 'rgba(56, 189, 248, 0.15)',
  purple: '#8b5cf6',
  purpleSubtle: 'rgba(139, 92, 246, 0.15)',
  amber: '#f59e0b',
  amberSubtle: 'rgba(245, 158, 11, 0.15)',
  rose: '#ec4899',
  roseSubtle: 'rgba(236, 72, 153, 0.15)',
}

export const darkPalette = {
  ...darkBasePalette,
  ...buildMaterial3Roles(darkBasePalette.primary, true, darkBasePalette),
  primary: darkBasePalette.primary,
}

const lightBasePalette = {
  background: '#f8fafc',
  surface: '#ffffff',
  surfaceRaised: '#f1f5f9',
  border: '#e2e8f0',
  borderMuted: '#cbd5e1',
  text: '#0f172a',
  textMuted: '#475569',
  textSubtle: '#526075',
  white: '#ffffff',

  // Canonical Tracker Brand
  coral: '#ff7557',
  coralSubtle: 'rgba(255, 117, 87, 0.15)',
  coralHover: '#e05335',

  // Core Accents
  primary: '#6366f1',
  primaryHover: '#4f46e5',
  primarySubtle: 'rgba(99, 102, 241, 0.15)',
  indigo: '#6366f1',
  indigoSubtle: 'rgba(99, 102, 241, 0.15)',
  success: '#16a34a',
  successSubtle: 'rgba(22, 163, 74, 0.15)',
  warning: '#d97706',
  warningSubtle: 'rgba(217, 119, 6, 0.15)',
  danger: '#dc2626',
  dangerSubtle: 'rgba(220, 38, 38, 0.15)',

  // Preset Palette for Habits & Badges
  emerald: '#059669',
  emeraldSubtle: 'rgba(5, 150, 105, 0.15)',
  sky: '#0284c7',
  skySubtle: 'rgba(2, 132, 199, 0.15)',
  purple: '#7c3aed',
  purpleSubtle: 'rgba(124, 58, 237, 0.15)',
  amber: '#d97706',
  amberSubtle: 'rgba(217, 119, 6, 0.15)',
  rose: '#db2777',
  roseSubtle: 'rgba(219, 39, 119, 0.15)',
}

export const lightPalette = {
  ...lightBasePalette,
  ...buildMaterial3Roles(lightBasePalette.primary, false, lightBasePalette),
  primary: lightBasePalette.primary,
}

export type ThemeColors = typeof darkBasePalette & Material3ColorRoles

export function createThemeColors(
  mode: 'dark' | 'light',
  accentKey: AccentKey = 'coral',
  dynamicTokens?: AndroidDynamicColorTokens | null
): ThemeColors {
  const isDark = mode !== 'light'
  const base = isDark ? darkBasePalette : lightBasePalette

  if (accentKey === 'dynamic' && dynamicTokens?.primary) {
    const m3 = buildMaterial3Roles(dynamicTokens.primary, isDark, base, dynamicTokens)
    return {
      ...base,
      ...m3,
      background: dynamicTokens.background ?? base.background,
      surface: dynamicTokens.surface ?? base.surface,
      surfaceRaised: m3.surfaceContainerHigh,
      border: m3.outline,
      borderMuted: m3.outlineVariant,
      text: m3.onSurface,
      textMuted: m3.onSurfaceVariant,
      primary: m3.primary,
      primaryHover: m3.primary,
      primarySubtle: m3.primaryContainer,
    }
  }

  const resolvedAccent = accentKey === 'dynamic' ? 'coral' : accentKey
  const accent = ACCENT_OPTIONS.find((a) => a.key === resolvedAccent) || ACCENT_OPTIONS[0]
  const m3 = buildMaterial3Roles(accent.color, isDark, base)

  return {
    ...base,
    ...m3,
    primary: accent.color,
    primaryHover: accent.hover,
    primarySubtle: accent.subtle,
  }
}

/**
 * @deprecated Do not import static `colors` in UI components or screens (fixed to darkPalette).
 * Use `const { colors } = useTheme()` instead.
 */
export const colors = darkPalette

export const paletteColors = [
  darkPalette.coral,
  darkPalette.emerald,
  darkPalette.primary,
  darkPalette.purple,
  darkPalette.warning,
  darkPalette.sky,
  darkPalette.rose,
] as const

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  full: 9999,
} as const

export interface Md3ShapeTokens {
  roundness: number
  cornerNone: number
  cornerExtraSmall: number
  cornerSmall: number
  cornerMedium: number
  cornerLarge: number
  cornerExtraLarge: number
  cornerFull: number
}

const BASE_MD3_SHAPE = {
  cornerNone: 0,
  cornerExtraSmall: 4,
  cornerSmall: 8,
  cornerMedium: 12,
  cornerLarge: 16,
  cornerExtraLarge: 28,
  cornerFull: 999,
} as const

export function applyRoundness(roundness: number = 1): Md3ShapeTokens {
  return {
    roundness,
    cornerNone: BASE_MD3_SHAPE.cornerNone,
    cornerExtraSmall: Math.round(BASE_MD3_SHAPE.cornerExtraSmall * roundness),
    cornerSmall: Math.round(BASE_MD3_SHAPE.cornerSmall * roundness),
    cornerMedium: Math.round(BASE_MD3_SHAPE.cornerMedium * roundness),
    cornerLarge: Math.round(BASE_MD3_SHAPE.cornerLarge * roundness),
    cornerExtraLarge: Math.round(BASE_MD3_SHAPE.cornerExtraLarge * roundness),
    cornerFull: BASE_MD3_SHAPE.cornerFull,
  }
}

export const md3Shape = applyRoundness(1)

export const md3StateLayer = {
  pressedOpacity: 0.1,
  focusedOpacity: 0.1,
  hoveredOpacity: 0.08,
  draggedOpacity: 0.16,
  disabledOpacity: 0.38,
  disabledContainerOpacity: 0.12,
} as const

export const md3Elevation = {
  level0: {
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  level1: {
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 1,
  },
  level2: {
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  level3: {
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
  },
} as const

export const typography = {
  xs: { fontSize: 12, lineHeight: 16 },
  sm: { fontSize: 14, lineHeight: 20 },
  base: { fontSize: 16, lineHeight: 24 },
  md: { fontSize: 18, lineHeight: 26 },
  lg: { fontSize: 20, lineHeight: 28 },
  xl: { fontSize: 24, lineHeight: 32 },
  hero: { fontSize: 32, lineHeight: 38 },
} as const

export const layout = {
  minTouchTarget: 48,
} as const

/**
 * Normalizes named web colors (e.g. 'zinc', 'blue', 'emerald') or raw hex values
 * to a concrete, valid #rrggbb hex string supported by React Native and Android RenderNode/Skia.
 */
export function normalizeColor(color?: string | null, fallback: string = darkPalette.coral): string {
  if (!color) return fallback
  const c = color.trim().toLowerCase()
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)) return color
  if (c.startsWith('rgb') || c.startsWith('hsl') || c === 'transparent') return color

  switch (c) {
    case 'zinc':
    case 'gray':
    case 'grey':
    case 'slate':
    case 'neutral':
    case 'stone':
      return '#94a3b8'
    case 'red':
      return '#ef4444'
    case 'orange':
    case 'coral':
      return '#ff7557'
    case 'amber':
    case 'yellow':
      return '#f59e0b'
    case 'green':
    case 'emerald':
      return '#10b981'
    case 'blue':
    case 'sky':
      return '#38bdf8'
    case 'indigo':
      return '#6366f1'
    case 'purple':
    case 'violet':
      return '#8b5cf6'
    case 'pink':
    case 'rose':
      return '#ec4899'
    case 'white':
      return '#ffffff'
    case 'black':
      return '#000000'
    default:
      return fallback
  }
}