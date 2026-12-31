import { useCallback, useEffect, useMemo, useState } from 'react'

import { useSystemState } from '@/hooks/use-system-state'
import { useVerge } from '@/hooks/use-verge'
import {
  useAppRefreshers,
  useClashConfigData,
  useProxiesData,
} from '@/providers/app-data-context'
import { firstProgressKey, onFirstAccepted } from '@/services/bus/peek'

import {
  explainSelection,
  hasGlobalLesson,
  liveDialogue,
  provided,
  type FirstSnapshot,
} from './first-live'
import { branch, choices, resumeFirst, type Answers } from './first-path'

function restore() {
  try {
    const saved = resumeFirst(localStorage.getItem(firstProgressKey))
    const script = branch(saved.answers)
    // Reacquire volatile data after restart. Never serialize a proxy list.
    const entry = script.findIndex((step) => step.cue === 'A02')
    if (entry >= 0 && saved.index > entry) saved.index = entry
    return saved
  } catch {
    return resumeFirst(null)
  }
}

export function useFirstStory() {
  const [live, setLive] = useState<FirstSnapshot>({})
  const [initial] = useState(restore)
  const [answers, setAnswers] = useState<Answers>(initial.answers)
  const [index, setIndex] = useState(initial.index)
  const script = useMemo(() => branch(answers), [answers])
  const row = script[index]
  const cue = row?.cue
  const { proxyView, isProxyViewPending } = useProxiesData()
  const { isLoading, isTunModeAvailable } = useSystemState()
  const { verge } = useVerge()
  const { clashConfig } = useClashConfigData()
  const replay = useCallback(() => {
    setLive({})
    setAnswers({})
    setIndex(0)
  }, [])
  useEffect(() => {
    if (OS_PLATFORM !== 'win32') return
    const subscription = onFirstAccepted(replay)
    return () => {
      void subscription.then((off) => off())
    }
  }, [replay])

  const [reading, setReading] = useState(false)
  const [readFailed, setReadFailed] = useState(false)
  const { refreshProxy } = useAppRefreshers()
  const generic =
    cue === 'B01' || cue === 'C06' || cue === 'D01' || cue === 'C05'
  const selection =
    generic && !isProxyViewPending
      ? explainSelection(proxyView, clashConfig?.mode?.toLowerCase())
      : undefined
  const options = reading
    ? ['正在读取…']
    : generic
      ? [
          '重新选择',
          cue === 'B01' && selection
            ? '知道了'
            : selection
              ? '按当前配置讲解'
              : '重新读取',
          '跳过',
        ]
      : choices[cue]
  function choose(i: number) {
    if (reading) return // Prevent a second choice while the refresh is pending.
    setReadFailed(false)
    if (generic) {
      if (i === 0) {
        setAnswers({})
        setIndex(1)
      } else if (i === 2 || (cue === 'B01' && selection)) setIndex(index + 1)
      else if (selection) {
        setAnswers({ source: 1 })
        setIndex(2)
      } else {
        setReading(true)
        let timer = 0
        void Promise.race([
          refreshProxy().then((result) => {
            if (!(result as { data?: unknown })?.data)
              throw new Error('no proxy data')
          }),
          new Promise<never>((_, reject) => {
            timer = window.setTimeout(reject, 8000)
          }),
        ])
          .then(
            () => {
              setAnswers({})
              setIndex(1)
            },
            () => setReadFailed(true),
          )
          .finally(() => {
            window.clearTimeout(timer)
            setReading(false)
          })
      }
      return
    }
    if (!choices[cue]?.[i]) return
    switch (cue) {
      case 'P05':
        setLive({})
        setAnswers({
          source: i,
          match:
            i === 1
              ? undefined
              : isProxyViewPending
                ? 'unknown'
                : i === 0 && !hasGlobalLesson(proxyView)
                  ? 'other'
                  : provided(proxyView, clashConfig?.mode?.toLowerCase()).match,
        })
        break
      case 'S05':
        setAnswers({ ...answers, mode: i })
        break
      default:
        return
    }
    setIndex(index + 1)
  }

  function capture() {
    const mode = clashConfig?.mode?.toLowerCase()
    if (cue === 'A14' && live.view) {
      const group = live.view.groups[0]
      setLive({
        ...live,
        view: { ...live.view, groups: [{ ...group, now: 'Tokyo Lab VLESS' }] },
      })
    }
    if (cue === 'A02') {
      const result =
        answers.source === 0 && !hasGlobalLesson(proxyView)
          ? { match: 'other' as const, view: undefined }
          : provided(proxyView, mode)
      const global = mode === 'global' ? proxyView?.global : undefined
      const choice = global?.now
      const globalChoice =
        choice &&
        global.members.some((m) => m.name === choice) &&
        (['DIRECT', 'REJECT', 'Tokyo Select'].includes(choice) ||
          result.view?.groups[0].members.some((m) => m.name === choice))
          ? choice
          : undefined
      setLive({ view: result.view, globalChoice })
      const updated = {
        ...answers,
        match: result.match,
        globalSelected: globalChoice === 'Tokyo Select',
      }
      setAnswers(updated)
      if (!result.view) {
        setIndex(branch({}).length)
        return false
      }
    }
    return true
  }

  return {
    dialogue: reading
      ? '正在重新读取代理组，请稍等。'
      : readFailed
        ? '这次没读到代理组，可以重试或跳过。'
        : cue === 'B01'
          ? (selection ?? '暂时没读到可用的代理组。可以重新读取，或者先跳过。')
          : row &&
            liveDialogue(
              row.id,
              clashConfig?.mode?.toLowerCase(),
              isLoading ? undefined : isTunModeAvailable,
              verge?.enable_tun_mode ?? undefined,
            ),
    live,
    index,
    setIndex,
    script,
    answers,
    replay,
    choose,
    capture,
    options,
  }
}
