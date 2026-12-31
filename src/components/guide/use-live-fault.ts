import { useCallback, useEffect, useRef, useState } from 'react'

import { useProfiles } from '@/hooks/use-profiles'
import {
  useClashConfigData,
  useProxiesData,
} from '@/providers/app-data-context'
import {
  onHealthAlert,
  onRouteReset,
  onProfileFailure,
  onProxyConflict,
} from '@/services/bus/peek'
import {
  knownNoticeCode,
  getSnapshotNotices,
  subscribeNotices,
} from '@/services/notice-service'
import {
  getServiceRequest,
  subscribeServiceRequest,
} from '@/services/service-request'

import type { FaultId, FaultIncident } from './widget-preview'

type Notice = ReturnType<typeof getSnapshotNotices>[number]

// Never retain raw messages, paths, URLs or credentials in the widget.
function failureContext(item?: Notice) {
  const params = item?.i18n?.params
  const raw = params?.message ?? params?.error
  if (typeof raw !== 'string') return
  const os = /\bos error (\d{1,6})\b/i.exec(raw)
  if (os) return '系统错误 ' + os[1]
  const line = /\bline (\d{1,7})\b(?:[,:]? (?:at )?column (\d{1,6})\b)?/i.exec(
    raw,
  )
  if (line)
    return '第 ' + line[1] + ' 行' + (line[2] ? '，第 ' + line[2] + ' 列' : '')
}

export function classifyFailure(item: Notice): FaultId | undefined {
  if (item.type !== 'error' || item.code === 'PROFILE_IMPORT_FAILED') return
  const params = item.i18n?.params
  const key = String(params?.prefixKey ?? item.i18n?.key ?? '')
  const code = item.code ?? ''
  const raw = params?.message ?? params?.error
  const detail = typeof raw === 'string' ? raw : ''
  const validation = key.startsWith('shared.feedback.validation.')
  const isCore =
    /^(CORE_|CLASH_|SYSPROXY_|SERVICE_)/.test(code) ||
    /^settings\.(feedback\.(errors|notifications)\.(clash|sysproxy)|modals\.clashPort|sections\.system\.notifications\.tunMode)/.test(
      key,
    )
  const profile =
    key === 'settings.feedback.notifications.updater.withClashProxyFailed' ||
    code.startsWith('PROFILE_') ||
    key.startsWith('profiles.page.feedback.errors.')
  if (!validation && !isCore && !profile) return
  if (
    /(?:context|operation) cancelled|(?:context|operation) canceled/i.test(
      detail,
    )
  )
    return
  if (
    key.endsWith('.fileNotFound') ||
    /no such file or directory|cannot find the file specified|os error 2\b|系统找不到指定的文件/i.test(
      detail,
    )
  )
    return 'missing'
  if (
    /address already in use|eaddrinuse|os error 10048|only one usage of each socket address/i.test(
      detail,
    )
  )
    return 'port'
  if (
    /x509:|certificate verify failed|failed to verify certificate/i.test(detail)
  )
    return 'certificate'
  if (/dns resolve failed|no such host|dns query failed/i.test(detail))
    return 'dns'
  if (
    isCore &&
    /proxy authentication required|proxy authentication failed/i.test(detail)
  )
    return 'authentication'
  if (/connection refused/i.test(detail)) return 'refused'
  if (
    isCore &&
    (/wintun|create tun|start tun|tun device|tun adapter/i.test(detail) ||
      key.includes('.tunMode.'))
  )
    return 'tun'
  if (
    /yaml:|yaml parse|yaml syntax/i.test(detail) ||
    (validation && !/processTerminated|readError/.test(key))
  )
    return 'config'
  if (
    code.startsWith('SERVICE_') ||
    key.includes('.clashService.') ||
    key.endsWith('.serviceCoreStopped')
  )
    return 'service'
  if (
    key === 'settings.feedback.notifications.updater.withClashProxyFailed' ||
    code === 'PROFILE_UPDATE_FAILED' ||
    (key.endsWith('.updateFailed') && profile)
  )
    return 'update'
  return 'unclassified'
}

const cooldown = 30 * 60 * 1000
export function useLiveFault(enabled: boolean) {
  const [pending, setPending] = useState<FaultIncident[]>([])
  const dismiss = useCallback(() => setPending((items) => items.slice(1)), [])
  const lastRef = useRef(new Map<FaultId, number>())
  const seenRef = useRef(-1)
  const report = useCallback(
    (kind: FaultId, item?: Notice, context?: string) => {
      const now = Date.now()
      const previous = lastRef.current.get(kind)
      if (
        previous !== undefined &&
        now >= previous &&
        now - previous < cooldown
      )
        return
      lastRef.current.set(kind, now)
      const entry = {
        kind,
        at: now,
        code: knownNoticeCode(item?.code),
        context: context ?? failureContext(item),
      }
      setPending((items) =>
        items.some((i) => i.kind === kind) ? items : [...items, entry],
      )
    },
    [],
  )
  const clear = useCallback((kind: FaultId) => {
    lastRef.current.delete(kind)
    setPending((items) =>
      items.some((i) => i.kind === kind)
        ? items.filter((i) => i.kind !== kind)
        : items,
    )
  }, [])
  const { current, error, isLoading } = useProfiles()
  const { proxyView, isProxyViewPending, isProxyViewError } = useProxiesData()
  const { clashConfig, isClashConfigPending } = useClashConfigData()
  const expires = (!error && !isLoading && current?.extra?.expire) || 0
  const empty =
    !isProxyViewError &&
    !isProxyViewPending &&
    proxyView?.groups.some((g) => !g.hidden && g.members?.length === 0)
  const zero = !isClashConfigPending && clashConfig?.mixedPort === 0

  useEffect(() => {
    if (!enabled) return
    let alive = true
    function read() {
      for (const item of getSnapshotNotices()) {
        if (item.id <= seenRef.current) continue
        seenRef.current = item.id
        const kind = classifyFailure(item)
        if (kind) report(kind, item)
      }
    }
    const stop = subscribeNotices(read)
    read()
    function service() {
      const reason = getServiceRequest()?.reason
      if (
        reason === 'serviceLocationRefused' ||
        reason === 'serviceNotAutoStarted'
      )
        report('service')
      if (reason === 'tunNeedsService') report('tun')
    }
    const stopService = subscribeServiceRequest(service)
    service()
    const reset = onRouteReset(() => {
      if (alive) {
        clear('limited')
        clear('timeout')
      }
    })
    const health = onHealthAlert((id, reason) => {
      if (!alive || (id === 'limited' && !navigator.onLine)) return
      if (reason === 'ok') return clear(id)
      const context = {
        missing: '文件缺失，请从备份恢复。',
        permission: '拒绝访问，请检查读取权限。',
        format: '文件内容异常，请检查格式或恢复备份。',
        read: '读取失败，请检查磁盘与文件权限。',
        link: '链接无法安全解析，请检查目标。',
      }[reason ?? '']
      report(id, undefined, context)
    })
    const conflict = onProxyConflict(() => {
      if (alive) report('conflict')
    })
    const sub = onProfileFailure(() => {
      if (alive) report('update')
    })
    let timer = 0
    function offline() {
      clear('limited')
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (!navigator.onLine) report('offline')
      }, 10000)
    }
    function online() {
      window.clearTimeout(timer)
      clear('offline')
    }
    if (!navigator.onLine) offline()
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      alive = false
      stop()
      stopService()
      void reset.then((off) => off())
      void health.then((off) => off())
      void conflict.then((off) => off())
      void sub.then((off) => off())
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
      window.clearTimeout(timer)
      setPending([])
    }
  }, [enabled, report, clear])

  useEffect(() => {
    if (!enabled) return
    const check = () => {
      if (expires > 0 && expires * 1000 <= Date.now()) report('expired')
      else clear('expired')
      if (empty) report('empty')
      else clear('empty')
      if (zero) report('zero')
      else clear('zero')
    }
    const initial = window.setTimeout(check, 10000)
    // Re-arm for long subscriptions without overflowing browser timers.
    let timer = 0
    function arm() {
      const wait = expires * 1000 - Date.now()
      if (wait > 0)
        timer = window.setTimeout(
          () => {
            if (expires * 1000 > Date.now()) arm()
            else report('expired')
          },
          Math.min(wait, 2147483647),
        )
    }
    if (expires * 1000 - Date.now() > 10000) arm()
    return () => {
      window.clearTimeout(initial)
      window.clearTimeout(timer)
    }
  }, [enabled, expires, zero, empty, report, clear])

  const [reading, setReading] = useState(false)
  const incident = enabled ? pending[0] : undefined
  useEffect(() => {
    if (!incident || reading) return
    const timer = window.setTimeout(dismiss, 60000)
    return () => window.clearTimeout(timer)
  }, [incident, dismiss, reading])
  return { incident, dismiss, setReading }
}
