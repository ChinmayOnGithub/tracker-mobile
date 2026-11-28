import React, { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { addDays, formatDisplayDate, todayYmd } from '@/utils/date'
import { getWeekDates } from '@/domain/work'

export type CalendarViewMode = 'month' | 'week' | 'day'

interface DateContextValue {
  selectedDate: string
  setSelectedDate: React.Dispatch<React.SetStateAction<string>>
  calendarViewMode: CalendarViewMode
  setCalendarViewMode: React.Dispatch<React.SetStateAction<CalendarViewMode>>
  today: string
  goToday: () => void
  stepDate: (direction: -1 | 1, activeTab: string) => void
  getBarLabel: (activeTab: string) => string
}

const DateContext = createContext<DateContextValue | null>(null)

function formatShortMonthDay(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function formatMonthYear(dateStr: string): string {
  const [y, m] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, 1))
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export function DateProvider({ children }: { children: React.ReactNode }) {
  const today = todayYmd()
  const [selectedDate, setSelectedDate] = useState<string>(today)
  const [calendarViewMode, setCalendarViewMode] = useState<CalendarViewMode>('month')

  const goToday = useCallback(() => {
    setSelectedDate(todayYmd())
  }, [])

  const stepDate = useCallback(
    (direction: -1 | 1, activeTab: string) => {
      setSelectedDate((prev) => {
        if (activeTab === 'calendar') {
          if (calendarViewMode === 'month') {
            const [y, m] = prev.split('-').map(Number)
            const dt = new Date(Date.UTC(y, m - 1 + direction, 1))
            const ny = dt.getUTCFullYear()
            const nm = String(dt.getUTCMonth() + 1).padStart(2, '0')
            return `${ny}-${nm}-01`
          }
          if (calendarViewMode === 'week') {
            return addDays(prev, direction * 7)
          }
        }
        return addDays(prev, direction)
      })
    },
    [calendarViewMode]
  )

  const getBarLabel = useCallback(
    (activeTab: string): string => {
      if (activeTab === 'calendar') {
        if (calendarViewMode === 'month') {
          return formatMonthYear(selectedDate)
        }
        if (calendarViewMode === 'week') {
          const week = getWeekDates(selectedDate, 'monday')
          const start = week[0] ? formatShortMonthDay(week[0]) : ''
          const end = week[6] ? formatShortMonthDay(week[6]) : ''
          return start && end ? `${start} – ${end}` : formatDisplayDate(selectedDate)
        }
      }
      return formatDisplayDate(selectedDate)
    },
    [calendarViewMode, selectedDate]
  )

  const value = useMemo(
    () => ({
      selectedDate,
      setSelectedDate,
      calendarViewMode,
      setCalendarViewMode,
      today,
      goToday,
      stepDate,
      getBarLabel,
    }),
    [selectedDate, calendarViewMode, today, goToday, stepDate, getBarLabel]
  )

  return <DateContext.Provider value={value}>{children}</DateContext.Provider>
}

export function useDateContext(): DateContextValue {
  const ctx = useContext(DateContext)
  if (!ctx) {
    throw new Error('useDateContext must be used inside DateProvider')
  }
  return ctx
}
