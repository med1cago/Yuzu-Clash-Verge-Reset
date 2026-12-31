import { useLocalStorageState } from 'ahooks'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useSyncExternalStore,
  useState,
  type ReactNode,
} from 'react'
import { useLocation, useNavigate } from 'react-router'

import { firstProgressKey, reportGuideActive } from '@/services/bus/peek'

import { GuideContext } from './context'
import type { Review } from './diagnosis'
import { DialogueControls } from './dialogue-controls'
import { BrandIntro } from './intro/brand-intro'
import { shouldPlayIntro } from './intro/preferences'
import { requestMusic } from './music'
import tutorial from './script.json'
import { useFaultInvitation } from './use-fault-invitation'
import { useFirstStory } from './use-first-story'
import {
  progressKey as tutorialKey,
  type useGuideProgress,
} from './use-guide-progress'
import { useHolidayPeek } from './use-holiday-peek'
import { useLiveFault } from './use-live-fault'
import './guide.scss'
import './first.scss'

let introFinished = false
const preview = import.meta.env.MODE === 'widget'
const WidgetPreview = lazy(() => import('./widget-preview'))

const portraits = import.meta.glob<string>('./portraits/*.png', {
  eager: true,
  import: 'default',
  query: '?url',
})
function dialogOpen() {
  return Boolean(
    document.querySelector(
      '.MuiDialog-root, #initial-loading-overlay:not([data-hidden])',
    ),
  )
}

function observeDialogs(notify: () => void) {
  const observer = new MutationObserver(notify)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-hidden'],
  })
  return () => observer.disconnect()
}

const idle = () => () => {}

function PracticeInput({
  box,
  expected,
  next,
}: {
  box: DOMRect
  expected: string
  next: () => void
}) {
  const [answer, setAnswer] = useState('')
  const [invalid, setInvalid] = useState(false)
  const search = expected === 'live'
  return (
    <form
      className="rg-ring rg-entry"
      style={{
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (answer.trim().toLowerCase() === expected) next()
        else setInvalid(true)
      }}
    >
      <input
        aria-label={search ? '搜索规则' : '下载限额 (MB)'}
        inputMode={search ? 'text' : 'numeric'}
        autoComplete="off"
        placeholder={search ? '输入 live' : '输入 20 (MB)'}
        value={answer}
        aria-invalid={invalid}
        onChange={(e) => {
          setAnswer(e.target.value)
          setInvalid(false)
        }}
      />
      <button type="submit">{search ? '搜索' : '确认'}</button>
      {invalid && <span role="alert">再试一次，请输入 {expected}</span>}
    </form>
  )
}

export function GuideLayout({
  children,
  index: tutorialIndex,
  setIndex: setTutorialIndex,
}: { children: ReactNode } & Pick<
  ReturnType<typeof useGuideProgress>,
  'index' | 'setIndex'
>) {
  const story = useFirstStory()
  const first = story.index >= 0
  const [review, setReview] = useState<Review | null>(null)
  const [reviewIndex, setReviewIndex] = useState(0)
  const [reviewRead, setReviewRead] = useState<string[]>([])
  const reviewing = review !== null && !first && tutorialIndex < 0
  const reviewReport = useCallback((value: Review) => {
    setReviewIndex(0)
    setReviewRead([])
    setReview(value)
  }, [])
  const index = reviewing ? reviewIndex : first ? story.index : tutorialIndex
  const setIndex = reviewing
    ? setReviewIndex
    : first
      ? story.setIndex
      : setTutorialIndex
  const script = reviewing ? review.steps : first ? story.script : tutorial
  const progressKey = first ? firstProgressKey : tutorialKey
  const replayFirst = story.replay
  const { answers, capture, live } = story
  const options = reviewing
    ? reviewIndex === review.steps.length - 1
      ? review.actions.map((a) => a.label)
      : undefined
    : story.options
  function choose(i: number) {
    if (!reviewing) {
      story.choose(i)
      return
    }
    setReview(null)
    review.actions[i]?.run?.()
  }
  const [spaceAdvance, setSpaceAdvance] = useLocalStorageState<boolean>(
    'verge.ririko.guide.spaceAdvance',
    { defaultValue: true },
  )
  const [tutorialRead, setTutorialRead] = useLocalStorageState<string[]>(
    'verge.ririko.guide.read',
    {
      defaultValue: () => {
        try {
          if (localStorage.getItem(tutorialKey) === 'complete')
            return tutorial.map((row) => row.id)
        } catch {
          return []
        }
        return []
      },
    },
  )
  const [firstRead, setFirstRead] = useLocalStorageState<string[]>(
    'verge.ririko.first.read',
    { defaultValue: [] },
  )
  const [readIds, setReadIds] = reviewing
    ? ([reviewRead, setReviewRead] as const)
    : first
      ? ([firstRead, setFirstRead] as const)
      : ([tutorialRead, setTutorialRead] as const)
  const location = useLocation()
  const navigate = useNavigate()
  const originRef = useRef(location)
  const firstOriginRef = useRef(location)
  useLayoutEffect(() => {
    if (!first) firstOriginRef.current = location
  }, [location, first])
  const line = script[index]
  const [intro, setIntro] = useState(
    () => preview && !introFinished && shouldPlayIntro(),
  )
  const finishIntro = useCallback(() => {
    introFinished = true
    setIntro(false)
  }, [])
  const active = Boolean(line)
  useEffect(() => {
    if (!active || intro) return
    let release: (() => void) | undefined
    function visibility() {
      if (document.hidden) {
        release?.()
        release = undefined
      } else
        release ??= requestMusic(
          'guide',
          reviewing ? 'diagnosis' : first ? 'first' : 'tutorial',
        )
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      release?.()
    }
  }, [active, reviewing, first, intro])
  const {
    invitation,
    setInvitation,
    faultEnabled,
    setFaultEnabled,
    recoveryEnabled,
    setRecoveryEnabled,
    quietUntil,
    setQuietUntil,
  } = useFaultInvitation(active)
  const last = index === script.length - 1 && !line?.action
  const { incident, dismiss, setReading } = useLiveFault(
    faultEnabled && !quietUntil && !(preview && '__demo' in window),
  )
  const presenting = intro || active || Boolean(incident)
  useEffect(() => {
    if (OS_PLATFORM === 'win32') void reportGuideActive(presenting)
  }, [presenting])
  const ready = line?.route === location.pathname
  const [measurement, setMeasurement] = useState<{
    id: string
    rect: DOMRect
  } | null>(null)
  const paused = useSyncExternalStore(
    line || preview || incident ? observeDialogs : idle,
    dialogOpen,
  )
  useHolidayPeek(preview && !presenting && !paused && !invitation)
  const box =
    ready && !paused && measurement?.id === line?.id ? measurement?.rect : null
  const [missingId, setMissingId] = useState('')
  const missing = missingId === line?.id
  const surfaceRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!line || reviewing) return
    try {
      localStorage.setItem(
        progressKey,
        first ? JSON.stringify({ id: line.id, answers }) : line.id,
      )
    } catch {
      /* Session-only progress. */
    }
  }, [line, progressKey, first, answers, reviewing])

  // A report belongs to the current settings visit. Never navigate back to a stale report.
  if (review && (!reviewing || !ready)) setReview(null)
  useEffect(() => {
    if (!reviewing && line && !ready && !paused)
      void navigate(line.route, { replace: true })
  }, [line, ready, paused, navigate, reviewing])

  useLayoutEffect(() => {
    if (!line?.target || !ready || paused) return
    const union = ['first.nodes', 'first.hy2', 'first.tcp'].includes(
      line.target,
    )
    const selector = union
      ? '[data-lesson~="' + line.target.slice(6) + '"]'
      : '[data-guide="' + line.target + '"]'
    const container = surfaceRef.current
    if (!container) return
    const sizes = new ResizeObserver(measure)
    const changes = new MutationObserver(measure)
    let previous: HTMLElement | null = null
    function measure() {
      const el = surfaceRef.current?.querySelector<HTMLElement>(
        line.target === 'profiles.cards'
          ? selector + ' [aria-selected]'
          : selector,
      )
      if (el !== previous) {
        if (previous) sizes.unobserve(previous)
        if (el) sizes.observe(el)
      }
      if (el && el !== previous)
        el.scrollIntoView({
          block:
            line.target?.startsWith('home.') ||
            line.target?.startsWith('report.') ||
            line.target?.startsWith('diagnostic.')
              ? 'center'
              : 'nearest',
          inline: 'nearest',
        })
      previous = el ?? null
      const rect = el?.getBoundingClientRect()
      if (rect && union) {
        const rows = container?.querySelectorAll(selector)
        const end = rows?.[rows.length - 1]?.getBoundingClientRect()
        if (end) rect.height = Math.max(rect.height, end.bottom - rect.top)
      }
      const visible =
        rect &&
        rect.width &&
        rect.height &&
        rect.bottom > 0 &&
        rect.top < innerHeight
      setMeasurement((old) =>
        !visible
          ? null
          : old?.id === line.id &&
              old.rect.x === rect.x &&
              old.rect.y === rect.y &&
              old.rect.width === rect.width &&
              old.rect.height === rect.height
            ? old
            : { id: line.id, rect },
      )
    }
    sizes.observe(container)
    changes.observe(container, { childList: true, subtree: true })
    container.addEventListener('scroll', measure, true)
    container.addEventListener('transitionend', measure)
    window.addEventListener('resize', measure)
    const initial = setTimeout(measure, 0)
    const timeout = setTimeout(() => setMissingId(line.id), 1800)
    return () => {
      sizes.disconnect()
      changes.disconnect()
      container.removeEventListener('scroll', measure, true)
      container.removeEventListener('transitionend', measure)
      window.removeEventListener('resize', measure)
      clearTimeout(initial)
      clearTimeout(timeout)
    }
  }, [line, ready, paused])

  const next = useCallback(() => {
    if (!ready || paused || !line) return
    if (options) return
    if (first && !capture()) return
    if (!readIds.includes(line.id)) setReadIds([...readIds, line.id])
    if (!last) {
      setIndex(index + 1)
      return
    }
    try {
      localStorage.setItem(progressKey, 'complete')
    } catch {
      /* Session-only progress. */
    }
    setIndex(-1)
    const { pathname, search, hash, state } = first
      ? firstOriginRef.current
      : originRef.current
    void navigate({ pathname, search, hash }, { replace: true, state })
  }, [
    ready,
    paused,
    line,
    last,
    index,
    navigate,
    setIndex,
    readIds,
    setReadIds,
    first,
    progressKey,
    capture,
    options,
  ])

  useEffect(() => {
    if (!line || paused || !ready || !spaceAdvance) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.code !== 'Space' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest('input, textarea, select, .rg-entry'))
      )
        return
      // Suppress scrolling and native button activation, including on key repeat.
      event.preventDefault()
      if (!event.repeat && !last && !line.action) next()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [line, paused, ready, spaceAdvance, last, next])

  const resetGuide = useCallback(() => {
    originRef.current = location
    setIndex(0)
  }, [location, setIndex])
  const value = useMemo(
    () => ({
      live,
      invitation,
      setInvitation,
      faultEnabled,
      setFaultEnabled,
      recoveryEnabled,
      setRecoveryEnabled,
      quietUntil,
      setQuietUntil,
      reviewReport,
      replayFirst,
      line: line?.id ?? '',
      resetGuide,
      spaceAdvance,
      setSpaceAdvance,
    }),
    [
      line,
      live,
      invitation,
      setInvitation,
      faultEnabled,
      setFaultEnabled,
      recoveryEnabled,
      setRecoveryEnabled,
      quietUntil,
      setQuietUntil,
      reviewReport,
      replayFirst,
      resetGuide,
      spaceAdvance,
      setSpaceAdvance,
    ],
  )
  const waiting = Boolean(line?.action)
  const expected =
    line?.id === 'connections.search'
      ? 'live'
      : line?.id === 'speed.budget'
        ? '20'
        : null
  const dialogue =
    story.dialogue ??
    (line?.id === 'intro.lemon' && !spaceAdvance
      ? '是片柠檬哦。平时点哪儿都能接着听。要是我请你动手，就照着提示来。'
      : line?.text)
  const moveUp =
    box &&
    box.bottom >
      window.innerHeight - Math.max(170, window.innerHeight * 0.31) &&
    box.top > window.innerHeight * 0.45
  return (
    <GuideContext value={value}>
      {intro && <BrandIntro finish={finishIntro} />}
      <div
        className="layout-content"
        ref={surfaceRef}
        inert={intro || Boolean(line)}
        style={first && !ready ? { visibility: 'hidden' } : undefined}
      >
        {children}
      </div>
      {!intro && (preview || incident) && !line && !paused && (
        <Suspense fallback={null}>
          <WidgetPreview
            key={incident?.kind ?? 'preview'}
            incident={incident ?? undefined}
            dismiss={incident ? dismiss : undefined}
            onReading={incident ? setReading : undefined}
          />
        </Suspense>
      )}
      {!intro && line && !paused && (
        <div
          className="ririko"
          data-step={line.id}
          role="region"
          aria-label={
            reviewing
              ? '莉莉子诊断讲解'
              : first
                ? '莉莉子首次连接'
                : '莉莉子使用向导'
          }
        >
          {ready && !waiting && !last && (
            <button
              type="button"
              className="rg-advance"
              tabIndex={-1}
              aria-hidden="true"
              onClick={next}
            />
          )}
          {box && expected && (
            <PracticeInput
              key={line.id}
              box={box}
              expected={expected}
              next={next}
            />
          )}
          {box && !expected && (
            <button
              type="button"
              className="rg-ring"
              disabled={!waiting}
              aria-label={line.action ?? '讲解区域'}
              style={{
                left: box.left,
                top: box.top,
                width: box.width,
                height: box.height,
              }}
              onClick={next}
            >
              {waiting && (
                <svg viewBox="0 0 40 40" aria-hidden="true">
                  <path
                    d="M4 3 32 20 20 22 16 34Z"
                    stroke="#fff"
                    fill="#3276eb"
                    strokeLinejoin="round"
                    strokeWidth="3"
                  />
                </svg>
              )}
            </button>
          )}
          {!box && <div className="rg-shade" />}
          {options && ready && (
            <div
              className="rg-choices"
              role="group"
              aria-label="选择回答"
              key={line.id}
            >
              {options.map((option, i) => (
                <button key={option} type="button" onClick={() => choose(i)}>
                  {option}
                </button>
              ))}
            </div>
          )}
          {first && waiting && !options && ready && !box && missing && (
            <div className="rg-choices">
              <button type="button" onClick={replayFirst}>
                重新核对配置
              </button>
            </div>
          )}
          <div className={'rg-strip' + (moveUp ? ' rg-top' : '')}>
            <img
              alt=""
              src={portraits['./portraits/' + line.portrait + '.png']}
            />
            <button
              type="button"
              className="rg-dialog"
              disabled={waiting || !ready || last}
              onClick={next}
            >
              <span>【莉莉子】</span>
              <span key={line.id} aria-live="polite">
                「{dialogue?.replaceAll('「', '『').replaceAll('」', '』')}」
              </span>
            </button>
            <button
              type="button"
              className="rg-lemon"
              aria-label={last ? '完成' : '继续'}
              disabled={waiting || !ready}
              onClick={next}
            >
              {last ? '完成' : null}
            </button>
            <DialogueControls
              script={script}
              index={index}
              setIndex={setIndex}
              ready={ready}
              readIds={readIds}
            />
            {reviewing && waiting && !options && ready && !box && missing && (
              <button
                type="button"
                className="rg-fallback"
                onClick={() => setReview(null)}
              >
                返回诊断报告
              </button>
            )}
            {!first && !reviewing && waiting && ready && !box && missing && (
              <span role="status" className="rg-fallback">
                暂时找不到操作位置，请试试放大窗口或返回上句。
              </span>
            )}
          </div>
        </div>
      )}
    </GuideContext>
  )
}
