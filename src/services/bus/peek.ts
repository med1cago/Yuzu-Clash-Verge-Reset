import { emit, listen } from '@tauri-apps/api/event'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { getCurrentWindow } from '@tauri-apps/api/window'

const label = 'ririko-peek'

export function previewPeek(first = false) {
  return openPeek(first ? 'first' : 'preview')
}

export const holidayPeek = () => openPeek('holiday')

async function openPeek(mode: 'first' | 'preview' | 'holiday') {
  const existing = await WebviewWindow.getByLabel(label)
  if (existing) {
    if (mode === 'holiday') return false
    if (mode === 'first')
      throw new Error('桌面上已经有莉莉子了，等她收起后再试吧。')
    await existing.emitTo(label, 'peek-replay')
    return
  }
  const peek = new WebviewWindow(label, {
    url: mode === 'preview' ? 'peek.html' : 'peek.html?' + mode + '=1',
    title: '莉莉子 · 桌面探头',
    width: 418,
    height: 288,
    visible: false,
    transparent: true,
    decorations: false,
    shadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    focus: false,
    focusable: false,
  })
  await new Promise<void>((resolve, reject) => {
    void peek.once('tauri://created', () => resolve())
    void peek.once('tauri://error', ({ payload }) =>
      reject(new Error(String(payload))),
    )
  })
  return true
}

export const setPeekHit = (hit: boolean) => emit('ririko-peek-hit', hit)
export const revealPeek = () => emit('ririko-peek-ready')
export const reportGuideActive = (active: boolean) =>
  emit('ririko-guide-active', active)
const faultReasons = [
  'core',
  'crash',
  'unclassified',
  'route',
  'slow',
  'delay',
  'requests',
  'dns',
  'certificate',
  'authentication',
  'refused',
  'timeout',
] as const
export type FaultReason = (typeof faultReasons)[number]
const faultKey = 'verge.ririko.fault.invite'
export const faultReason = (value: unknown): FaultReason | undefined =>
  faultReasons.find((reason) => reason === value)
export const onRouteReset = (receive: () => void) =>
  Promise.all(
    ['ririko-selection-change', 'ririko-route-reset'].map((name) =>
      listen(name, receive),
    ),
  ).then((stops) => () => stops.forEach((stop) => stop()))

export const onProfileFailure = (receive: () => void) =>
  listen('ririko-profile-failed', receive)
const preferencesEvent = 'ririko-network-preferences'
export const reportNetworkPreferences = (fault: boolean, recovery: boolean) =>
  emit(preferencesEvent, (fault ? 1 : 0) | (recovery ? 2 : 0))
export const onNetworkPreferences = (update: (mask: number) => void) =>
  listen<number>(preferencesEvent, ({ payload }) => update(payload))
export const dismissFault = () => emit('ririko-fault-dismissed')
export const onFaultAccepted = (receive: (reason: FaultReason) => void) =>
  listen<unknown>('ririko-peek-accepted', ({ payload }) => {
    const reason = faultReason(payload)
    if (reason) receive(reason)
  })
export function takeFault() {
  try {
    const saved = localStorage.getItem(faultKey)
    if (!saved) return
    localStorage.removeItem(faultKey)
    const { time, reason } = JSON.parse(saved)
    if (Date.now() - time >= 0 && Date.now() - time < 60000)
      return faultReason(reason)
  } catch {
    /* The live event still works without storage. */
  }
}
export function acceptPeek(reason: FaultReason | undefined, first: boolean) {
  if (reason) {
    try {
      localStorage.setItem(
        faultKey,
        JSON.stringify({ time: Date.now(), reason }),
      )
    } catch {
      /* Live event only. */
    }
  }
  return emit('ririko-peek-accepted', reason ?? first)
}
export const onPeekReplay = (replay: () => void) =>
  getCurrentWindow().listen('peek-replay', replay)

export const firstInteractive = () => emit('ririko-first-interactive')
export const peekUntilKey = 'verge.ririko.peek.until'
export const firstProgressKey = 'verge.ririko.first.progress'
export const onFirstAccepted = (start: () => void) =>
  listen<boolean>('ririko-peek-accepted', ({ payload }) => {
    if (payload === true) start()
  })

export const onProxyConflict = (receive: () => void) =>
  listen('ririko-proxy-conflict', receive)

const healthAlerts = [
  'limited',
  'takeover',
  'coreFile',
  'settingsFile',
  'yamlUnchecked',
  'profileFile',
] as const
export const onHealthAlert = (
  receive: (id: (typeof healthAlerts)[number], reason?: string) => void,
) =>
  listen<unknown>('ririko-health-alert', ({ payload }) => {
    if (typeof payload !== 'string') return
    const [key, reason] = payload.split(':')
    const id = healthAlerts.find((value) => value === key)
    if (id) receive(id, reason)
  })
