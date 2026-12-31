import { listen } from '@tauri-apps/api/event'

type TraceSample = [
  id: number,
  line: string,
  second: boolean,
  error: string | null,
]

export const listenTrace = (receive: (sample: TraceSample) => void) =>
  listen<TraceSample>('trace-line', ({ payload }) => receive(payload))
