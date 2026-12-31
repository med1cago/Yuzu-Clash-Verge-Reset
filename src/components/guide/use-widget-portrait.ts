import { useLocalStorageState } from 'ahooks'

export type WidgetPortrait = 'phone' | 'head'

export function useWidgetPortrait() {
  const [saved, select] = useLocalStorageState<WidgetPortrait>(
    'verge.ririko.widget.portrait',
    { defaultValue: 'phone', listenStorageChange: true },
  )
  return [saved === 'head' ? 'head' : 'phone', select] as const
}

export const widgetSizes = [
  { label: '小', pixels: 82 },
  { label: '中', pixels: 108 },
  { label: '大', pixels: 138 },
] as const

export function useWidgetSize() {
  const [saved, select] = useLocalStorageState<number>(
    'verge.ririko.widget.size',
    { defaultValue: widgetSizes[1].pixels, listenStorageChange: true },
  )
  const size =
    widgetSizes.find((item) => item.pixels === saved) ?? widgetSizes[1]
  return [size.pixels, select] as const
}
