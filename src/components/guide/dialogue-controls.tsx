import {
  useEffect,
  useEffectEvent,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'

type Direction = -1 | 1
interface Props {
  script: { id: string; action: string | null }[]
  index: number
  setIndex: Dispatch<SetStateAction<number>>
  ready: boolean
  readIds: string[]
}

const controls = [
  { label: '快退', direction: -1, fast: true },
  { label: '上句', direction: -1, fast: false },
  { label: '下句', direction: 1, fast: false },
  { label: '快进', direction: 1, fast: true },
] as const

export function DialogueControls({
  script,
  index,
  setIndex,
  ready,
  readIds,
}: Props) {
  const [held, setHeld] = useState<Direction | null>(null)
  const waiting = !!script[index].action
  const last = index === script.length - 1
  const forward = !last && !waiting && readIds.includes(script[index + 1].id)
  const canMove = (direction: Direction) =>
    direction === 1 ? forward : index > 0
  const move = (direction: Direction) => {
    if (!ready || !canMove(direction)) return
    setIndex(index + direction)
  }
  const stop = () => setHeld(null)
  const tick = useEffectEvent((direction: Direction) => {
    if (!canMove(direction)) stop()
    else move(direction)
  })
  useEffect(() => {
    if (!held) return
    const timer = window.setInterval(() => tick(held), 200)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [held])

  return (
    <div className="rg-tools" role="group" aria-label="对白控制">
      <span>
        {index + 1} /{' '}
        {script.at(-1)?.id.startsWith('first.') && script.at(-1)?.action
          ? '…'
          : script.length}
      </span>
      {controls.map(({ label, direction, fast }) => {
        const available = canMove(direction)
        const title =
          !available && direction === 1
            ? label + (waiting ? ' · 请先完成当前操作' : ' · 仅限已读对白')
            : fast
              ? '长按' + label + ' · 每秒 5 句'
              : label
        return (
          <button
            key={label}
            type="button"
            aria-label={label}
            title={title}
            disabled={!available}
            data-direction={direction}
            data-holding={fast && held === direction}
            onPointerDown={(event) => {
              if (!fast || !event.isPrimary || event.button !== 0 || !ready)
                return
              event.currentTarget.setPointerCapture(event.pointerId)
              setHeld(direction)
              move(direction)
            }}
            onLostPointerCapture={stop}
            onPointerUp={stop}
            onPointerCancel={stop}
            onClick={(event) => {
              if (!fast || event.detail === 0) move(direction)
            }}
          >
            <svg viewBox="0 0 32 32" aria-hidden="true">
              {fast ? (
                <>
                  <path d="M3 4l12 12L3 28" />
                  <path d="M17 4l12 12-12 12" />
                </>
              ) : (
                <path d="M10 4l12 12-12 12" />
              )}
            </svg>
          </button>
        )
      })}
    </div>
  )
}
