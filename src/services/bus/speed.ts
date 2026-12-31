import { listen } from '@tauri-apps/api/event'

import type { SpeedReading } from '@/services/cmds'

export const listenSpeed = (receive: (reading: SpeedReading) => void) =>
  listen<SpeedReading>('speed-sample', ({ payload }) => receive(payload))
