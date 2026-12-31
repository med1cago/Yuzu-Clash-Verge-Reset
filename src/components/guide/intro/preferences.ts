import { useLocalStorageState } from 'ahooks'

const countKey = 'verge.ririko.intro.taps'
// Only a choice made after the unlock can override the tap threshold.
const enabledKey = 'verge.ririko.intro.after100'
export const requiredTaps = 100

export function useIntroProgress() {
  const [count, setCount] = useLocalStorageState<number>(countKey, {
    defaultValue: 0,
    listenStorageChange: true,
  })
  return [
    count ?? 0,
    () => {
      if ((count ?? 0) < requiredTaps)
        setCount((old) => Math.min(requiredTaps, (old ?? 0) + 1))
    },
  ] as const
}

export function useIntroEnabled() {
  return useLocalStorageState<boolean>(enabledKey, { defaultValue: false })
}

export function shouldPlayIntro() {
  try {
    return (
      Number(localStorage.getItem(countKey)) < requiredTaps ||
      localStorage.getItem(enabledKey) === 'true'
    )
  } catch {
    return true
  }
}
