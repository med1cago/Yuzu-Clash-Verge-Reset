import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

import { defaultVolume, volumeKey } from '../music'

import atlas from './atlas.png'
import brand from './rir_yuzu.ogg?url'
import timeline from './timeline.json'

// The supplied motion uses a centered 1920-wide stage and a 60 Hz timeline.
export function BrandIntro({ finish }: { finish: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) {
      finish()
      return
    }
    const image = new Image()
    const voice = new Audio(brand)
    let stopped = false
    let frame = 0
    let start: number | undefined
    let spoken = false
    const close = () => {
      if (stopped) return
      stopped = true
      voice.pause()
      finish()
    }
    function skip(e: KeyboardEvent) {
      e.preventDefault()
      e.stopImmediatePropagation()
      close()
    }
    const render = (now: number) => {
      if (stopped) return
      start ??= now
      const elapsed = now - start
      const row = timeline.frames[Math.floor((elapsed * 60) / 1000)]
      if (!row) {
        close()
        return
      }
      if (!spoken && elapsed >= 1000) {
        spoken = true
        if (voice.volume > 0) void voice.play().catch(() => {})
      }
      ctx.clearRect(0, 0, 1920, 1088)
      for (const [id, x, y, alpha, angle, ox, oy] of row) {
        const [, sy, w, h, cx, cy] = timeline.sprites[id]
        ctx.save()
        ctx.translate(960 + x, 544 + y)
        ctx.rotate((angle * Math.PI) / 180)
        ctx.globalAlpha = alpha
        ctx.drawImage(image, 0, sy, w, h, ox - cx, oy - cy, w, h)
        ctx.restore()
      }
      frame = requestAnimationFrame(render)
    }
    try {
      voice.volume = Math.min(
        1,
        Math.max(
          0,
          Number(localStorage.getItem(volumeKey) ?? defaultVolume) / 100,
        ),
      )
    } catch {
      voice.volume = 0
    }
    window.addEventListener('keydown', skip, true)
    const guard = window.setTimeout(close, 6000)
    image.src = atlas
    void image.decode().then(() => {
      if (!stopped) frame = requestAnimationFrame(render)
    }, close)
    return () => {
      stopped = true
      voice.pause()
      cancelAnimationFrame(frame)
      window.clearTimeout(guard)
      window.removeEventListener('keydown', skip, true)
    }
  }, [finish])
  return createPortal(
    <div
      role="presentation"
      onPointerDown={finish}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483647,
        background: 'white',
        overflow: 'hidden',
      }}
    >
      <canvas
        ref={canvas}
        width={1920}
        height={1088}
        aria-label="开场动画，按任意键跳过"
        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
      />
    </div>,
    document.body,
  )
}
