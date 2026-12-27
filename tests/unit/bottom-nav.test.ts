import { describe, it, expect } from 'bun:test'
import {
  HIDDEN_TAB_ROUTES,
  MORE_MODULES,
  PRIMARY_TABS,
  TAB_BOTTOM_BREATHING_ROOM,
  TAB_CONTENT_HEIGHT,
  TAB_ICON_SIZE,
  TAB_TOP_PADDING,
  computeTabBarLayout,
} from '@/navigation/bottomNavConfig'

describe('Bottom Navigation & More Flyout Configuration', () => {
  it('places the 7 tabs in exact symmetric order with Search centered', () => {
    expect(PRIMARY_TABS.map((t) => t.key)).toEqual([
      'index',
      'calendar',
      'work',
      'search',
      'notes',
      'more',
      'settings',
    ])
    expect(PRIMARY_TABS.map((t) => t.label)).toEqual([
      'Today',
      'Calendar',
      'Work',
      'Search',
      'Notes',
      'More',
      'Settings',
    ])
    expect(PRIMARY_TABS[3].kind).toBe('search')
    expect(PRIMARY_TABS[5].kind).toBe('more')
    expect(TAB_ICON_SIZE).toBeGreaterThanOrEqual(23)
    expect(TAB_ICON_SIZE).toBeLessThanOrEqual(25)
  })

  it('keeps secondary tabs hidden from primary bar and discoverable in More', () => {
    expect(HIDDEN_TAB_ROUTES.has('activities')).toBe(true)
    expect(HIDDEN_TAB_ROUTES.has('journal')).toBe(true)

    const implementedIds = MORE_MODULES.filter((m) => m.implemented).map((m) => m.id)
    expect(implementedIds).toContain('activities')
    expect(implementedIds).toContain('journal')
    expect(implementedIds).toContain('vault')
    expect(implementedIds).toContain('bin')
    expect(implementedIds).toContain('billing')

    const comingSoonIds = MORE_MODULES.filter((m) => !m.implemented).map((m) => m.id)
    expect(comingSoonIds).toContain('links')
    expect(comingSoonIds).toContain('weight')
    expect(comingSoonIds).toContain('leave')
    for (const item of MORE_MODULES) {
      if (item.implemented) {
        expect(item.route).toBeTruthy()
      } else {
        expect(item.route).toBeUndefined()
      }
    }
  })

  it('computes dynamic safe-area bottom padding without double-counting or hardcoding', () => {
    expect(computeTabBarLayout(0)).toEqual({
      height: TAB_CONTENT_HEIGHT,
      paddingTop: TAB_TOP_PADDING,
      paddingBottom: TAB_BOTTOM_BREATHING_ROOM,
    })

    // Gesture navigation (~24dp inset)
    expect(computeTabBarLayout(24)).toEqual({
      height: TAB_CONTENT_HEIGHT + 24,
      paddingTop: TAB_TOP_PADDING,
      paddingBottom: 24 + TAB_BOTTOM_BREATHING_ROOM,
    })

    // 3-button navigation (~48dp inset)
    expect(computeTabBarLayout(48)).toEqual({
      height: TAB_CONTENT_HEIGHT + 48,
      paddingTop: TAB_TOP_PADDING,
      paddingBottom: 48 + TAB_BOTTOM_BREATHING_ROOM,
    })

    // Defensive guard against negative or non-finite values
    expect(computeTabBarLayout(-12)).toEqual({
      height: TAB_CONTENT_HEIGHT,
      paddingTop: TAB_TOP_PADDING,
      paddingBottom: TAB_BOTTOM_BREATHING_ROOM,
    })
  })
})
