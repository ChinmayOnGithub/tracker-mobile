import { describe, expect, it } from 'bun:test'
import {
  colors,
  createThemeColors,
  darkPalette,
  layout,
  lightPalette,
  normalizeColor,
  radius,
  spacing,
  typography,
} from '@/theme/tokens'

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const srgb = channel / 255
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

describe('Design Tokens', () => {
  it('defines valid hex/rgba values for core semantic palette', () => {
    expect(colors.background).toMatch(/^#[0-9a-f]{6}$/i)
    expect(colors.surface).toMatch(/^#[0-9a-f]{6}$/i)
    expect(colors.primary).toMatch(/^#[0-9a-f]{6}$/i)
    expect(colors.coral).toMatch(/^#[0-9a-f]{6}$/i)
    expect(colors.danger).toMatch(/^#[0-9a-f]{6}$/i)
    expect(colors.success).toMatch(/^#[0-9a-f]{6}$/i)
    expect(colors.coral).toBe('#ff7557')
  })

  it('provides a controlled paletteColors array with brand tokens', () => {
    expect(colors.coral).toBe('#ff7557')
    expect(colors.emerald).toBe('#10b981')
    expect(colors.sky).toBe('#38bdf8')
    expect(colors.purple).toBe('#8b5cf6')
  })

  it('guarantees touch target compliance of at least 48px', () => {
    expect(layout.minTouchTarget).toBeGreaterThanOrEqual(48)
  })

  it('defines strictly increasing spacing scale', () => {
    expect(spacing.xs).toBeLessThan(spacing.sm)
    expect(spacing.sm).toBeLessThan(spacing.md)
    expect(spacing.md).toBeLessThan(spacing.lg)
    expect(spacing.lg).toBeLessThan(spacing.xl)
    expect(spacing.xl).toBeLessThan(spacing.xxl)
  })

  it('defines consistent radius and typography scales', () => {
    expect(radius.sm).toBeLessThan(radius.md)
    expect(radius.md).toBeLessThan(radius.lg)
    expect(typography.xs.fontSize).toBeLessThan(typography.sm.fontSize)
    expect(typography.sm.fontSize).toBeLessThan(typography.base.fontSize)
  })

  it('normalizes named colors and web zinc to valid hex codes', () => {
    expect(normalizeColor('zinc')).toBe('#94a3b8')
    expect(normalizeColor('gray')).toBe('#94a3b8')
    expect(normalizeColor('slate')).toBe('#94a3b8')
    expect(normalizeColor('blue')).toBe('#38bdf8')
    expect(normalizeColor('emerald')).toBe('#10b981')
    expect(normalizeColor('#ff00aa')).toBe('#ff00aa')
    expect(normalizeColor(null)).toBe(colors.coral)
    expect(normalizeColor(undefined)).toBe(colors.coral)
  })

  it('meets WCAG AA (>= 4.5:1) contrast for text, textMuted, and textSubtle on dark and light surfaces', () => {
    for (const palette of [darkPalette, lightPalette]) {
      for (const surface of [palette.background, palette.surface, palette.surfaceRaised]) {
        expect(contrastRatio(palette.text, surface)).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(palette.textMuted, surface)).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(palette.textSubtle, surface)).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('resolves distinct palettes for light and dark theme modes', () => {
    const light = createThemeColors('light', 'coral')
    const dark = createThemeColors('dark', 'emerald')

    expect(light.background).toBe(lightPalette.background)
    expect(light.text).toBe(lightPalette.text)
    expect(dark.background).toBe(darkPalette.background)
    expect(dark.text).toBe(darkPalette.text)
    expect(light.background).not.toBe(dark.background)
    expect(light.surface).not.toBe(dark.surface)
    expect(light.primary).not.toBe(dark.primary)
  })
})