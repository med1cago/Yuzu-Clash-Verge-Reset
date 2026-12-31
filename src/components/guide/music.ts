const tracks = import.meta.glob<string>(
  ['./normal-operation*.ogg', './music/*.ogg'],
  {
    eager: true,
    query: '?url',
    import: 'default',
  },
)
export const selectionKey = 'verge.ririko.music.selection'
const library = [
  {
    scene: 'first',
    title: 'Normal Operation',
    file: './normal-operation.ogg',
    from: 12788572,
    to: 61714,
  },
  {
    scene: 'tutorial',
    title: 'Morning Phrase',
    file: './music/morning-phrase.ogg',
    from: 13606286,
    to: 440571,
  },
  {
    scene: 'diagnosis',
    title: 'Slack Dialogue',
    file: './music/slack-dialogue.ogg',
    from: 13115077,
    to: 354462,
  },
  {
    scene: 'recovered',
    title: 'Fine Day',
    file: './music/fine-day.ogg',
    from: 13090909,
    to: 1047273,
  },
  {
    scene: 'peek',
    title: 'Lively Move',
    file: './music/lively-move.ogg',
    from: 11520000,
    to: 768000,
  },
] as const
type Scene = (typeof library)[number]['scene']
export const playlist = library.filter((song) => tracks[song.file])
let current: Song | undefined
export const volumeKey = 'verge.ririko.music.volume'
export const defaultVolume = 20
const handoffKey = 'verge.ririko.music.handoff'
export function rememberPosition() {
  if (audio && !audio.paused) {
    try {
      localStorage.setItem(
        handoffKey,
        JSON.stringify([Date.now(), audio.currentTime, current?.title]),
      )
    } catch {
      /* Continue without a handoff when storage is unavailable. */
    }
  }
}
type Song = (typeof library)[number]
type Owner = 'guide' | 'preview' | 'peek'
const owners = new Map<Owner, { scene: Scene; preferred: Scene }>()

function preferredScene(owner: Owner, scene: Scene): Scene {
  if (scene === 'tutorial' || owner === 'preview') return scene
  if (owner === 'guide') {
    // Keep the peek's track when its conversation moves into the main window.
    try {
      const cursor = localStorage.getItem(handoffKey)
      if (cursor) {
        const [at, , title] = JSON.parse(cursor)
        const previous = playlist.find((t) => t.title === title)
        if (previous && Date.now() - at < 10000) return previous.scene
      }
    } catch {
      /* Ignore stale playback data. */
    }
  }
  const roll = Math.random()
  if (roll < 0.4) return 'first'
  const theme = scene === 'first' ? 'peek' : scene
  if (roll < 0.7) return theme
  const alternatives = (['peek', 'diagnosis', 'recovered'] as const).filter(
    (candidate) => candidate !== theme,
  )
  return alternatives[roll < 0.85 ? 0 : 1] ?? theme
}

function chooseSong(): Song | undefined {
  const request =
    owners.get('guide') ?? owners.get('preview') ?? owners.get('peek')
  if (!request) return
  const fixed = localStorage.getItem(selectionKey)
  const available = playlist
  return (
    available.find((t) => JSON.stringify(t.title) === fixed) ??
    available.find((t) => t.scene === request.preferred) ??
    available.find((t) => t.scene === request.scene) ??
    available[0]
  )
}
let volume = defaultVolume
let session: AbortController | undefined
let audio: HTMLAudioElement | undefined

let ramp: number | undefined
function adjust(player: HTMLAudioElement) {
  window.clearInterval(ramp)
  const from = player.volume
  const target = volume / 100
  let step = 0
  ramp = window.setInterval(() => {
    step++
    if (step >= 12) window.clearInterval(ramp)
    player.volume = step >= 12 ? target : from + ((target - from) * step) / 12
  }, 20)
}
function start() {
  if (!volume || !owners.size) return
  const song = chooseSong()
  if (!song) return stop()
  if (session && current === song) return
  stop()
  current = song
  const track = tracks[song.file]
  const controller = new AbortController()
  session = controller
  const { signal } = controller
  const play = async () => {
    if (signal.aborted) return
    // Packaged WebViews may not serve byte ranges. A local blob keeps the loop seekable.
    let url: string
    try {
      const result = await fetch(track, { signal })
      if (!result.ok) return
      const bytes = await result.arrayBuffer()
      if (signal.aborted) return
      url = URL.createObjectURL(new Blob([bytes], { type: 'audio/ogg' }))
    } catch {
      return
    }
    const player = new Audio(url)
    audio = player
    if (owners.has('guide')) {
      const cursor = localStorage.getItem(handoffKey)
      localStorage.removeItem(handoffKey)
      if (cursor) {
        try {
          const [at, offset, title] = JSON.parse(cursor)
          if (
            title === song.title &&
            Date.now() - at < 10000 &&
            Number.isFinite(offset)
          )
            player.currentTime = offset
        } catch {
          /* Ignore an invalid playback position. */
        }
      }
    }
    player.loop = true
    player.volume = 0
    player.onplaying = () => {
      if (signal.aborted || player.volume > 0) return
      player.onplaying = null
      adjust(player)
    }
    // Sample offsets from the game's 48 kHz loop metadata.
    player.ontimeupdate = () => {
      if (player.currentTime >= song.from / 48000)
        player.currentTime = song.to / 48000
    }
    const resume = () => {
      if (signal.aborted) return
      void player.play().catch((error: DOMException) => {
        if (error.name !== 'NotAllowedError' || signal.aborted) return
        document.addEventListener('pointerdown', resume, { once: true, signal })
        document.addEventListener('keydown', resume, { once: true, signal })
      })
    }
    resume()
    await new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true }),
    )
    if (audio === player) audio = undefined
    const initial = player.volume
    for (let i = 5; i >= 0 && !player.paused; i--) {
      player.volume = (initial * i) / 6
      await new Promise((resolve) => setTimeout(resolve, 35))
    }
    player.pause()
    player.removeAttribute('src')
    player.load()
    URL.revokeObjectURL(url)
  }
  // A peek and the main WebView can briefly coexist during handoff.
  if (navigator.locks)
    void navigator.locks.request(volumeKey, { signal }, play).catch((error) => {
      if (!signal.aborted) console.warn(error)
    })
  else void play()
}

function stop() {
  window.clearInterval(ramp)
  session?.abort()
  session = undefined
}

export function setMusicVolume(value: number) {
  volume = Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : defaultVolume
  if (volume && audio && session && !audio.onplaying) adjust(audio)
  if (!volume) stop()
  else start()
}
function syncVolume() {
  try {
    setMusicVolume(Number(localStorage.getItem(volumeKey) ?? defaultVolume))
  } catch {
    setMusicVolume(0)
  }
}
function storage(event: StorageEvent) {
  if (event.key === volumeKey || event.key === selectionKey) syncVolume()
}

export function requestMusic(owner: Owner, scene: Scene) {
  owners.set(owner, { scene, preferred: preferredScene(owner, scene) })
  window.addEventListener('storage', storage)
  syncVolume()
  return () => {
    owners.delete(owner)
    if (!owners.size) {
      window.removeEventListener('storage', storage)
      stop()
    } else syncVolume()
  }
}
