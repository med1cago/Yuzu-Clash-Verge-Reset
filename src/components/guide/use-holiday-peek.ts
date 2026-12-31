import { useEffect } from 'react'

import { holidayPeek } from '@/services/bus/peek'

import { holidayGreeting, holidayPeekKey } from './greetings'

export function useHolidayPeek(enabled: boolean) {
  useEffect(() => {
    if (!enabled || OS_PLATFORM !== 'win32' || '__demo' in window) return
    let timer = 0
    let disposed = false
    async function check() {
      if (disposed) return
      const now = new Date()
      const today = holidayGreeting(now)
      const nextDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        5,
      )
      let delay = nextDay.getTime() - now.getTime()
      try {
        if (today && localStorage.getItem(holidayPeekKey) !== today.day) {
          // Give the first connection and network alerts priority. The peek
          // itself records the day only once its bubble has appeared.
          delay = 60000
          await holidayPeek()
        }
      } catch {
        // A concurrent invitation may have claimed the shared window.
      }
      if (!disposed) timer = window.setTimeout(check, delay)
    }
    timer = window.setTimeout(check, 12000)
    return () => {
      disposed = true
      window.clearTimeout(timer)
    }
  }, [enabled])
}
