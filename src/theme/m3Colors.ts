export interface Material3ColorRoles {
  primary: string
  onPrimary: string
  primaryContainer: string
  onPrimaryContainer: string
  secondary: string
  onSecondary: string
  secondaryContainer: string
  onSecondaryContainer: string
  tertiary: string
  onTertiary: string
  tertiaryContainer: string
  onTertiaryContainer: string
  surfaceContainerLowest: string
  surfaceContainerLow: string
  surfaceContainer: string
  surfaceContainerHigh: string
  surfaceContainerHighest: string
  surfaceDim: string
  surfaceBright: string
  surfaceVariant: string
  onSurface: string
  onSurfaceVariant: string
  inverseSurface: string
  inverseOnSurface: string
  inversePrimary: string
  outline: string
  outlineVariant: string
  error: string
  onError: string
  errorContainer: string
  onErrorContainer: string
  scrim: string
  shadow: string
}

export interface AndroidDynamicColorTokens {
  primary?: string
  onPrimary?: string
  primaryContainer?: string
  onPrimaryContainer?: string
  secondary?: string
  onSecondary?: string
  secondaryContainer?: string
  onSecondaryContainer?: string
  tertiary?: string
  onTertiary?: string
  tertiaryContainer?: string
  onTertiaryContainer?: string
  background?: string
  surface?: string
  surfaceDim?: string
  surfaceBright?: string
  surfaceContainerLowest?: string
  surfaceContainerLow?: string
  surfaceContainer?: string
  surfaceContainerHigh?: string
  surfaceContainerHighest?: string
  surfaceVariant?: string
  onSurface?: string
  onSurfaceVariant?: string
  inverseSurface?: string
  inverseOnSurface?: string
  inversePrimary?: string
  outline?: string
  outlineVariant?: string
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val))
}

export function normalizeHex6(input: string | null | undefined, fallback: string = '#ff7557'): string {
  if (!input) return fallback
  const trimmed = input.trim()
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const r = trimmed[1]
    const g = trimmed[2]
    const b = trimmed[3]
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return fallback
}

export function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHex6(hex)
  return [
    parseInt(normalized.slice(1, 3), 16),
    parseInt(normalized.slice(3, 5), 16),
    parseInt(normalized.slice(5, 7), 16),
  ]
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const w = clamp(weightB, 0, 1)
  const [r1, g1, b1] = hexToRgb(hexA)
  const [r2, g2, b2] = hexToRgb(hexB)
  return rgbToHex(r1 + (r2 - r1) * w, g1 + (g2 - g1) * w, b1 + (b2 - b1) * w)
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

export function ensureReadableForeground(
  preferredHex: string | undefined,
  surfaceHex: string,
  darkInk: string,
  lightInk: string,
  minContrast: number = 4.5
): string {
  if (preferredHex && /^#[0-9a-f]{6}$/i.test(preferredHex)) {
    if (contrastRatio(preferredHex, surfaceHex) >= minContrast) {
      return preferredHex.toLowerCase()
    }
  }
  const darkRatio = contrastRatio(darkInk, surfaceHex)
  const lightRatio = contrastRatio(lightInk, surfaceHex)
  return darkRatio >= lightRatio ? darkInk : lightInk
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h * 60, s, l]
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360
  const sat = clamp(s, 0, 1)
  const lit = clamp(l, 0, 1)
  const c = (1 - Math.abs(2 * lit - 1)) * sat
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = lit - c / 2
  let rn = 0
  let gn = 0
  let bn = 0
  if (hue < 60) [rn, gn, bn] = [c, x, 0]
  else if (hue < 120) [rn, gn, bn] = [x, c, 0]
  else if (hue < 180) [rn, gn, bn] = [0, c, x]
  else if (hue < 240) [rn, gn, bn] = [0, x, c]
  else if (hue < 300) [rn, gn, bn] = [x, 0, c]
  else [rn, gn, bn] = [c, 0, x]
  return rgbToHex((rn + m) * 255, (gn + m) * 255, (bn + m) * 255)
}

export function deriveAnalogousHue(seedHex: string, hueShiftDeg: number, isDark: boolean): string {
  const [r, g, b] = hexToRgb(seedHex)
  const [h, s] = rgbToHsl(r, g, b)
  const clampedSat = clamp(Math.max(s, 0.32) * 0.72, 0.24, 0.68)
  return hslToHex(h + hueShiftDeg, clampedSat, isDark ? 0.68 : 0.42)
}

export function buildMaterial3Roles(
  seedHex: string,
  isDark: boolean,
  baseSurfaces: {
    background: string
    surface: string
    surfaceRaised: string
    border: string
    borderMuted: string
    text: string
    textMuted: string
    danger: string
  },
  dynamic?: AndroidDynamicColorTokens | null
): Material3ColorRoles {
  const safeSeed = normalizeHex6(dynamic?.primary, normalizeHex6(seedHex))

  const surfaceContainerLowest =
    dynamic?.surfaceContainerLowest ?? (isDark ? '#06080a' : '#ffffff')
  const surfaceContainerLow =
    dynamic?.surfaceContainerLow ?? (isDark ? '#0d1015' : '#f4f7fb')
  const surfaceContainer =
    dynamic?.surfaceContainer ??
    dynamic?.surface ??
    baseSurfaces.surface
  const surfaceContainerHigh =
    dynamic?.surfaceContainerHigh ?? baseSurfaces.surfaceRaised
  const surfaceContainerHighest =
    dynamic?.surfaceContainerHighest ??
    (isDark ? mixHex(baseSurfaces.surfaceRaised, '#ffffff', 0.06) : mixHex(baseSurfaces.surfaceRaised, '#0f172a', 0.06))
  const surfaceDim =
    dynamic?.surfaceDim ?? (isDark ? surfaceContainerLowest : mixHex(surfaceContainer, '#0f172a', 0.05))
  const surfaceBright =
    dynamic?.surfaceBright ?? (isDark ? surfaceContainerHighest : surfaceContainerLowest)
  const surfaceVariant =
    dynamic?.surfaceVariant ?? (isDark ? '#272d37' : '#e2e8f0')

  const onSurface = ensureReadableForeground(
    dynamic?.onSurface ?? baseSurfaces.text,
    surfaceContainer,
    '#0f172a',
    '#f8fafc'
  )
  const onSurfaceVariant = ensureReadableForeground(
    dynamic?.onSurfaceVariant ?? baseSurfaces.textMuted,
    surfaceContainer,
    '#475569',
    '#9ca3af'
  )

  const primary = dynamic?.primary
    ? ensureReadableForeground(
        safeSeed,
        surfaceContainer,
        '#111827',
        '#ffffff',
        3.0
      )
    : safeSeed
  const onPrimary = ensureReadableForeground(
    dynamic?.onPrimary,
    primary,
    '#000000',
    '#ffffff'
  )

  const primaryContainer =
    dynamic?.primaryContainer ??
    (isDark ? mixHex(surfaceContainer, primary, 0.24) : mixHex('#ffffff', primary, 0.16))
  const onPrimaryContainer = ensureReadableForeground(
    dynamic?.onPrimaryContainer,
    primaryContainer,
    '#0f172a',
    '#f8fafc'
  )

  const inverseSurface =
    dynamic?.inverseSurface ?? (isDark ? '#f1f5f9' : '#1e242d')
  const inverseOnSurface = ensureReadableForeground(
    dynamic?.inverseOnSurface,
    inverseSurface,
    '#0f172a',
    '#f8fafc'
  )
  const inversePrimary =
    dynamic?.inversePrimary ??
    (isDark ? mixHex(primary, '#000000', 0.28) : mixHex(primary, '#ffffff', 0.35))

  const secondary =
    dynamic?.secondary ?? deriveAnalogousHue(primary, 36, isDark)
  const onSecondary = ensureReadableForeground(
    dynamic?.onSecondary,
    secondary,
    '#000000',
    '#ffffff'
  )
  const secondaryContainer =
    dynamic?.secondaryContainer ??
    (isDark ? mixHex(surfaceContainer, secondary, 0.22) : mixHex('#ffffff', secondary, 0.16))
  const onSecondaryContainer = ensureReadableForeground(
    dynamic?.onSecondaryContainer,
    secondaryContainer,
    '#0f172a',
    '#f8fafc'
  )

  const tertiary =
    dynamic?.tertiary ?? deriveAnalogousHue(primary, -42, isDark)
  const onTertiary = ensureReadableForeground(
    dynamic?.onTertiary,
    tertiary,
    '#000000',
    '#ffffff'
  )
  const tertiaryContainer =
    dynamic?.tertiaryContainer ??
    (isDark ? mixHex(surfaceContainer, tertiary, 0.2) : mixHex('#ffffff', tertiary, 0.16))
  const onTertiaryContainer = ensureReadableForeground(
    dynamic?.onTertiaryContainer,
    tertiaryContainer,
    '#0f172a',
    '#f8fafc'
  )

  const error = baseSurfaces.danger
  const onError = ensureReadableForeground(undefined, error, '#000000', '#ffffff')
  const errorContainer = isDark
    ? mixHex(surfaceContainer, error, 0.22)
    : mixHex('#ffffff', error, 0.14)
  const onErrorContainer = ensureReadableForeground(
    undefined,
    errorContainer,
    '#7f1d1d',
    '#fecaca'
  )

  return {
    primary,
    onPrimary,
    primaryContainer,
    onPrimaryContainer,
    secondary,
    onSecondary,
    secondaryContainer,
    onSecondaryContainer,
    tertiary,
    onTertiary,
    tertiaryContainer,
    onTertiaryContainer,
    surfaceContainerLowest,
    surfaceContainerLow,
    surfaceContainer,
    surfaceContainerHigh,
    surfaceContainerHighest,
    surfaceDim,
    surfaceBright,
    surfaceVariant,
    onSurface,
    onSurfaceVariant,
    inverseSurface,
    inverseOnSurface,
    inversePrimary,
    outline: dynamic?.outline ?? baseSurfaces.border,
    outlineVariant: dynamic?.outlineVariant ?? baseSurfaces.borderMuted,
    error,
    onError,
    errorContainer,
    onErrorContainer,
    scrim: isDark ? 'rgba(0, 0, 0, 0.68)' : 'rgba(15, 23, 42, 0.48)',
    shadow: '#000000',
  }
}
