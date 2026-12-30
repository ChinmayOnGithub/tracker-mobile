import { describe, it, expect, mock } from 'bun:test'
import {
  HIDDEN_TAB_ROUTES,
  MORE_MODULES,
  PRIMARY_TABS,
  TAB_BOTTOM_BREATHING_ROOM,
  TAB_CONTENT_HEIGHT,
  TAB_ICON_SIZE,
  TAB_TOP_PADDING,
  computeTabBarLayout,
  dispatchTabBarPress,
  navigateToMoreDestination,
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

  it('keeps secondary modules outside the primary bar and discoverable in More', () => {
    expect(HIDDEN_TAB_ROUTES.size).toBe(0)

    const implementedIds = MORE_MODULES.filter((m) => m.implemented).map((m) => m.id)
    expect(implementedIds).toContain('activities')
    expect(implementedIds).toContain('journal')
    expect(implementedIds).toContain('vault')
    expect(implementedIds).toContain('bin')
    expect(implementedIds).toContain('billing')
    expect(implementedIds).toContain('weight')

    const comingSoonIds = MORE_MODULES.filter((m) => !m.implemented).map((m) => m.id)
    expect(comingSoonIds).toContain('links')
    expect(comingSoonIds).toContain('leave')
    for (const item of MORE_MODULES) {
      if (item.implemented) {
        expect(item.destination).toBeDefined()
        expect(item.destination?.route).toBeTruthy()
      } else {
        expect(item.destination).toBeUndefined()
      }
    }
  })

  it('routes More stack destinations (including Journal & Activities) via router.push and supports tab destinations', () => {
    const navigate = mock(() => {})
    const push = mock(() => {})
    const routerLike = { navigate, push }

    const activities = MORE_MODULES.find((m) => m.id === 'activities')
    const journal = MORE_MODULES.find((m) => m.id === 'journal')
    const vault = MORE_MODULES.find((m) => m.id === 'vault')
    const bin = MORE_MODULES.find((m) => m.id === 'bin')

    expect(activities?.destination).toEqual({ kind: 'stack', route: '/(app)/activities' })
    expect(journal?.destination).toEqual({ kind: 'stack', route: '/(app)/journal' })
    expect(vault?.destination?.kind).toBe('stack')
    expect(bin?.destination?.kind).toBe('stack')

    navigateToMoreDestination(routerLike, { kind: 'tab', route: '/(app)/(tabs)/calendar' })
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledTimes(0)

    navigateToMoreDestination(routerLike, journal!.destination!)
    navigateToMoreDestination(routerLike, bin!.destination!)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledTimes(2)
  })

  it('dispatches tab presses via Expo Router SDK 58 emitter + navigateToTab without requiring navigation', () => {
    const routes = [
      { key: 'index-key', name: 'index' },
      { key: 'calendar-key', name: 'calendar' },
      { key: 'work-key', name: 'work' },
      { key: 'search-key', name: 'search' },
      { key: 'notes-key', name: 'notes' },
      { key: 'settings-key', name: 'settings' },
    ]
    const emitted: Array<{ type: string; target: string; canPreventDefault: true }> = []
    const navigatedKeys: string[] = []

    const switched = dispatchTabBarPress({
      routes,
      activeRouteName: 'index',
      targetRouteName: 'work',
      emitter: {
        emit: (event) => {
          emitted.push(event)
          return { defaultPrevented: false }
        },
      },
      navigateToTab: (key) => navigatedKeys.push(key),
    })

    expect(switched).toBe(true)
    expect(emitted).toEqual([{ type: 'tabPress', target: 'work-key', canPreventDefault: true }])
    expect(navigatedKeys).toEqual(['work-key'])

    // Re-pressing active tab emits tabPress but does not re-navigate
    const sameTab = dispatchTabBarPress({
      routes,
      activeRouteName: 'work',
      targetRouteName: 'work',
      emitter: {
        emit: () => ({ defaultPrevented: false }),
      },
      navigateToTab: (key) => navigatedKeys.push(key),
    })
    expect(sameTab).toBe(false)
    expect(navigatedKeys).toEqual(['work-key'])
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
