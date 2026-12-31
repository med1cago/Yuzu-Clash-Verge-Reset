import { useLocalStorageState } from 'ahooks'
import { useEffect, useRef } from 'react'

import { defaultVolume, volumeKey } from './music'

const clips = Object.values(
  import.meta.glob<string>('./squeeze/*.mp3', {
    eager: true,
    query: '?url',
    import: 'default',
  }),
)
const buffers = new Map<string, AudioBuffer>()
const pending = new Map<string, Promise<void>>()

function warm(context: AudioContext, url: string) {
  if (buffers.has(url)) return
  let task = pending.get(url)
  if (!task) {
    task = fetch(url)
      .then((response) => response.arrayBuffer())
      .then((bytes) => context.decodeAudioData(bytes))
      .then((buffer) => {
        buffers.set(url, buffer)
      })
      .catch(() => {
        /* A missing clip must not block the gesture. */
      })
      .finally(() => pending.delete(url))
    pending.set(url, task)
  }
  return task
}

function createPlayer() {
  const context = new AudioContext({ latencyHint: 'interactive' })
  let gain: GainNode | undefined
  let current: AudioBufferSourceNode | undefined
  let previous: string | undefined
  let ticket = 0
  for (const url of clips) void warm(context, url)

  function stop() {
    ticket++
    if (current && gain) {
      const end = context.currentTime + 0.018
      gain.gain.setValueAtTime(gain.gain.value, context.currentTime)
      gain.gain.linearRampToValueAtTime(0, end)
      current.stop(end)
    }
    current = undefined
  }

  return {
    close() {
      stop()
      window.setTimeout(() => void context.close().catch(() => {}), 25)
    },
    play(volume: number) {
      stop()
      const id = ticket
      const pool =
        clips.length > 1 ? clips.filter((url) => url !== previous) : clips
      const url = pool[Math.floor(Math.random() * pool.length)]
      previous = url
      if (context.state === 'suspended') void context.resume().catch(() => {})
      const start = () => {
        const buffer = buffers.get(url)
        if (!buffer || id !== ticket) return
        gain = context.createGain()
        gain.connect(context.destination)
        gain.gain.value = volume / 100
        current = context.createBufferSource()
        current.buffer = buffer
        current.connect(gain)
        current.start()
      }
      const loading = warm(context, url)
      if (loading) void loading.then(start)
      else start()
    },
  }
}

export function useSqueezeSound() {
  const [volume] = useLocalStorageState<number>(volumeKey, {
    defaultValue: defaultVolume,
    listenStorageChange: true,
  })
  const playerRef = useRef<ReturnType<typeof createPlayer> | null>(null)
  const enabled =
    clips.length > 0 &&
    typeof volume === 'number' &&
    volume > 0 &&
    volume <= 100
  useEffect(() => {
    if (!enabled) return
    return () => {
      playerRef.current?.close()
      playerRef.current = null
    }
  }, [enabled])

  function prepare() {
    if (!enabled || !window.AudioContext) return
    try {
      playerRef.current ??= createPlayer()
      return playerRef.current
    } catch {
      return
    }
  }
  return {
    prepare,
    play: () => {
      if (enabled) prepare()?.play(volume)
    },
  }
}
