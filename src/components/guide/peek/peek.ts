import {
  currentMonitor,
  cursorPosition,
  getCurrentWindow,
  monitorFromPoint,
  PhysicalPosition,
} from '@tauri-apps/api/window'

import {
  acceptPeek,
  firstInteractive,
  peekUntilKey,
  dismissFault,
  onNetworkPreferences,
  onRouteReset,
  faultReason,
  firstProgressKey,
  onPeekReplay,
  revealPeek,
  setPeekHit,
} from '@/services/bus/peek'

import { nodes } from '../first-path'
import book from '../first.json'
import { holidayGreeting, holidayPeekKey } from '../greetings'
import {
  rememberPosition,
  requestMusic,
  volumeKey,
  defaultVolume,
} from '../music'
import worried from '../portraits/A_2958.png'
import neutral from '../portraits/B_2790.png'
import smile from '../portraits/B_2791.png'
import laugh from '../portraits/B_2792.png'
import blink from '../portraits/B_2798.png'
import wink from '../portraits/B_2804.png'
import greeting from '../portraits/B_2819.png'
import settingsClick from './settings-click.ogg?url'
import './peek.scss'

const recovered = '__RIRIKO_RECOVERED__' in window
const fault = faultReason(
  '__RIRIKO_FAULT__' in window ? window.__RIRIKO_FAULT__ : null,
)
const offer =
  '__RIRIKO_RECOMMEND__' in window ? window.__RIRIKO_RECOMMEND__ : null
const side =
  Array.isArray(offer) &&
  Number.isInteger(offer[0]) &&
  nodes[offer[0]] &&
  Number.isInteger(offer[1]) &&
  offer[1] > 0 &&
  offer[1] <= 2000
    ? { name: nodes[offer[0]][0], delay: offer[1] }
    : null
let expiry = 0
const first =
  '__RIRIKO_FIRST_CONNECTION__' in window ||
  new URLSearchParams(location.search).get('first') === '1'
const holidayMode = new URLSearchParams(location.search).get('holiday') === '1'
const holiday = holidayMode ? holidayGreeting() : undefined
const win = getCurrentWindow()
const girl = document.querySelector<HTMLButtonElement>('#girl')!
const face = girl.querySelector('img')!
const bubble = document.querySelector<HTMLButtonElement>('#bubble')!
const mask = document.createElement('canvas')
const ctx = mask.getContext('2d', { willReadFrequently: true })!
let releaseMusic: (() => void) | undefined
let ready = false
let closing = false
let stale = false
let hovering = false
let expression = neutral
let timers: number[] = []
let poll = 0
let sceneVersion = 0

function show(src: string) {
  expression = src
  face.src = !side && !recovered && hovering && ready && !closing ? laugh : src
}
function later(ms: number, action: () => void) {
  timers.push(window.setTimeout(action, ms))
}
function clearScene() {
  sceneVersion++
  window.clearTimeout(expiry)
  timers.forEach(window.clearTimeout)
  timers = []
  window.clearInterval(poll)
}
async function finish(accepted: boolean, muted = false) {
  if (closing) return
  closing = true
  void setPeekHit(false).catch(() => {})
  if (accepted) rememberPosition()
  releaseMusic?.()
  clearScene()
  if (accepted && first) {
    try {
      localStorage.setItem(firstProgressKey, 'first.open')
    } catch {
      /* Live event still works. */
    }
    await acceptPeek(undefined, true).catch(() => {})
  }
  if (accepted) {
    show(wink)
    bubble.textContent =
      fault === 'slow'
        ? '去代理页看看吧！\n点选节点才会切换。'
        : fault
          ? '正在打开网络诊断。'
          : '啊哈哈，抓到我啦！\n回 Verge 看看吧～'
    await new Promise((resolve) => setTimeout(resolve, 1250))
    document.body.className = 'leave'
    await new Promise((resolve) => setTimeout(resolve, 550))
  }
  try {
    if ((fault || side) && fault !== 'slow' && !accepted && !muted)
      await dismissFault()
    if (accepted && !first && !stale) await acceptPeek(fault, false)
  } finally {
    await win.destroy()
  }
}

function inside(el: HTMLElement, x: number, y: number) {
  const rect = el.getBoundingClientRect()
  return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom
}

// A transparent WebView still intercepts desktop clicks. Poll while it ignores input.
function track(origin: PhysicalPosition) {
  const version = sceneVersion
  let ignored = true
  let pending = false
  poll = window.setInterval(async () => {
    if (pending || closing) return
    pending = true
    try {
      const pos = await cursorPosition()
      if (version !== sceneVersion) return
      const x = (pos.x - origin.x) / devicePixelRatio
      const y = (pos.y - origin.y) / devicePixelRatio
      const rect = girl.getBoundingClientRect()
      const hit =
        (ready && inside(bubble, x, y)) ||
        (inside(girl, x, y) &&
          ctx.getImageData(
            Math.floor(x - rect.left),
            Math.floor(y - rect.top),
            1,
            1,
          ).data[3] > 16)
      if (hit === ignored) {
        await setPeekHit(hit)
        if (version !== sceneVersion) return
        ignored = !hit
        hovering = hit
        show(expression)
      }
    } finally {
      pending = false
    }
  }, 45)
}

async function play() {
  if (closing) return
  clearScene()
  ready = hovering = false
  document.body.className = ''
  bubble.removeAttribute('title')
  show(recovered || holiday ? greeting : neutral)
  bubble.textContent = side
    ? '这个节点没连上'
    : recovered
      ? '啊，通了通了！'
      : fault
        ? '咦？刚才好像有点不对劲……'
        : first
          ? book.P01.text
          : '喂喂～\n看到我了吗？'
  if (holiday) bubble.textContent = holiday.text
  const mouse = await cursorPosition()
  const screen =
    (await monitorFromPoint(mouse.x, mouse.y)) ?? (await currentMonitor())
  if (!screen) throw new Error('找不到显示器')
  const { position, size } = screen.workArea
  const origin = new PhysicalPosition(
    position.x + size.width - Math.round(418 * screen.scaleFactor),
    position.y +
      Math.round((size.height - 288 * screen.scaleFactor) / (side ? 2 : 1)),
  )
  await setPeekHit(false)
  await win.setPosition(origin)
  if (first) {
    const pulse = () => {
      try {
        localStorage.setItem(peekUntilKey, String(Date.now() + 2500))
      } catch {
        /* Storage unavailable */
      }
    }
    pulse()
    const heartbeat = window.setInterval(pulse, 1000)
    window.addEventListener(
      'pagehide',
      () => {
        window.clearInterval(heartbeat)
        localStorage.removeItem(peekUntilKey)
      },
      { once: true },
    )
  }
  await revealPeek()
  document.body.className = 'enter'
  if (closing) return
  track(origin)
  if (holiday) {
    later(1900, () => show(blink))
    later(2030, () => show(smile))
    later(2740, () => {
      ready = true
      localStorage.setItem(holidayPeekKey, holiday.day)
    })
    later(6100, () => show(wink))
    later(7740, retreat)
    return
  }
  if (side) {
    later(880, () => {
      ready = true
      show(worried)
      bubble.textContent =
        '这个节点没连上\n试试 ' +
        side.name +
        '\n两次都没超过 ' +
        side.delay +
        ' ms'
      scheduleExit(15000)
      void notifyOnce().catch(() => {})
    })
    return
  }
  if (recovered || fault === 'timeout' || fault === 'slow') {
    later(2740, () => void notifyOnce().catch(() => {}))
  } else {
    releaseMusic ??= requestMusic(
      'peek',
      fault ? 'diagnosis' : first ? 'first' : 'peek',
    )
  }
  if (recovered) {
    ready = true
    later(1950, () => show(blink))
    later(2080, () => show(smile))
    later(3200, () => {
      show(wink)
      bubble.textContent = '刚才那条线路，\n又能连上啦。'
    })
    later(6500, () => {
      show(laugh)
      bubble.textContent = '啊哈哈，你忙吧！\n我先溜啦～'
    })
    later(9500, retreat)
    return
  }
  later(1900, () => show(blink))
  later(2030, () => show(smile))
  later(first ? 3050 : 2740, () => {
    ready = true
    if (first) void firstInteractive().catch(() => {})
    show(fault ? worried : first ? neutral : greeting)
    if (fault)
      bubble.textContent = {
        slow: '这几次探测延迟都挺高的，\n要不要换个节点？',
        unclassified: '咦，怎么连不上？\n点我一起查查吧',
        crash: '哎呀，内核停了\n点我一起查查吧',
        route: '没找到 IPv4 路由\n点我一起查查吧',
        dns: 'DNS 没查到地址\n点我一起查查吧',
        certificate: '证书验证没通过\n点我一起查查吧',
        authentication: '认证又没通过\n点我一起查查吧',
        refused: '连接又被拒绝了\n点我一起查查吧',
        timeout: '等到超时了……\n点我一起查查吧',
        core: '内核没回应呢\n点我一起查查吧',
        delay: '连续几次没测通\n点我一起查查吧',
        requests: '好几处都连不上\n点我一起查查吧',
      }[fault]
  })
  later(4800, () => {
    if (fault) return
    if (first) bubble.textContent = book.P02.text
    show(greeting)
  })
  later(7900, () => {
    if (fault) return
    if (first) bubble.textContent = book.P03.text
    show(smile)
  })
  later(10400, () => {
    if (!first && !fault) bubble.textContent = '这里这里！\n点我一下试试？'
  })
  for (const t of [6600, 11800, 16600]) {
    later(t, () => show(blink))
    later(t + 130, () => show(fault ? worried : smile))
  }
  later(first ? 35000 : 20000, retreat)
}

function scheduleExit(ms: number) {
  window.clearTimeout(expiry)
  expiry = window.setTimeout(() => {
    if (hovering) {
      scheduleExit(5000)
      return
    }
    retreat()
  }, ms)
}
async function notifyOnce() {
  const level = Number(localStorage.getItem(volumeKey) ?? defaultVolume)
  if (!Number.isFinite(level) || level <= 0) return
  const version = sceneVersion
  const audio = new AudioContext()
  try {
    await audio.resume()
    const response = await fetch(settingsClick)
    if (!response.ok) return
    const buffer = await audio.decodeAudioData(await response.arrayBuffer())
    if (closing || stale || version !== sceneVersion) return
    const source = audio.createBufferSource()
    source.buffer = buffer
    const volume = audio.createGain()
    volume.gain.value = Math.min(1, level / 100)
    source.connect(volume).connect(audio.destination)
    await new Promise<void>((resolve) => {
      source.onended = () => resolve()
      source.start()
    })
  } finally {
    await audio.close()
  }
}

function retreat() {
  if (closing || document.body.classList.contains('leave')) return
  ready = hovering = false
  clearScene()
  void setPeekHit(false).catch(() => {})
  releaseMusic?.()
  releaseMusic = undefined
  document.body.className = 'leave'
  later(550, () => void finish(false))
}

async function start() {
  if (holidayMode) {
    if (!holiday || localStorage.getItem(holidayPeekKey) === holiday.day)
      return finish(false)
    document.documentElement.classList.add('holiday')
    girl.setAttribute('aria-label', '收起节日祝福')
    bubble.removeAttribute('aria-label')
    bubble.setAttribute('aria-live', 'polite')
  }
  await Promise.all(
    [neutral, smile, laugh, blink, wink, greeting, worried].map((src) => {
      const image = new Image()
      image.src = src
      return image.decode()
    }),
  )
  face.src = neutral
  await face.decode()
  mask.width = mask.height = girl.offsetWidth
  if (side) {
    document.documentElement.classList.add('side')
    bubble.removeAttribute('aria-label')
    bubble.setAttribute('aria-live', 'polite')
    girl.setAttribute('aria-label', '关闭节点推荐')
    ctx.translate(mask.width / 2, mask.height / 2)
    ctx.rotate((-56 * Math.PI) / 180)
    ctx.translate(-mask.width / 2, -mask.height / 2)
  }
  ctx.translate(mask.width, 0)
  ctx.scale(-1, 1)
  ctx.drawImage(face, 0, 0, mask.width, mask.height)
  document.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    void finish(false)
  })
  document.addEventListener('click', () => {
    if (!ready || closing) return
    if (holiday) retreat()
    else void finish(!side && !recovered)
  })
  if (side || fault || recovered)
    await onRouteReset(() => {
      stale = true
      void finish(false, true)
    })
  if (side || fault || recovered)
    await onNetworkPreferences((mask) => {
      if (!(mask & (recovered ? 2 : 1))) void finish(false, true)
    })
  if (!holiday) await onPeekReplay(() => void play().catch(() => finish(false)))
  await play()
}
void start().catch(() => finish(false))
