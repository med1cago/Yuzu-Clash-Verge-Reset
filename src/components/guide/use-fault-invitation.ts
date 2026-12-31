import { useLocalStorageState } from 'ahooks'
import { useEffect, useEffectEvent, useState } from 'react'
import { useNavigate } from 'react-router'

import {
  onFaultAccepted,
  onRouteReset,
  reportNetworkPreferences,
  takeFault,
  type FaultReason,
} from '@/services/bus/peek'

export function useFaultInvitation(active: boolean) {
  const navigate = useNavigate()
  const [faultEnabled, setFaultEnabled] = useLocalStorageState<boolean>(
    'verge.ririko.fault.enabled',
    { defaultValue: true },
  )
  const [recoveryEnabled, setRecoveryEnabled] = useLocalStorageState<boolean>(
    'verge.ririko.recovery.enabled',
    { defaultValue: false },
  )
  const [quietUntil, setQuietUntil] = useLocalStorageState<number>(
    'verge.ririko.network.quietUntil',
    { defaultValue: 0 },
  )
  useEffect(() => {
    if (!quietUntil) return
    const timer = window.setTimeout(
      () => setQuietUntil(0),
      Math.max(0, quietUntil - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [quietUntil, setQuietUntil])
  const [invitation, setInvitation] = useState<FaultReason | null>(null)
  const receive = useEffectEvent((reason?: FaultReason) => {
    const pending = takeFault() ?? reason
    if (!pending || active || quietUntil || !faultEnabled) return
    if (pending === 'slow') {
      void navigate('/proxies')
      return
    }
    setInvitation(pending)
    void navigate('/settings')
  })
  useEffect(() => {
    if (OS_PLATFORM !== 'win32') return
    void reportNetworkPreferences(
      !quietUntil && faultEnabled,
      !quietUntil && recoveryEnabled,
    )
  }, [faultEnabled, recoveryEnabled, quietUntil])
  useEffect(() => {
    if (OS_PLATFORM !== 'win32') return
    let mounted = true
    const reset = onRouteReset(() => {
      if (mounted) {
        takeFault()
        setInvitation(null)
      }
    })
    const sub = onFaultAccepted((reason) => {
      if (mounted) receive(reason)
    })
    void sub.then(() => {
      if (mounted) receive()
    })
    return () => {
      mounted = false
      void reset.then((off) => off())
      void sub.then((off) => off())
    }
  }, [])
  return {
    invitation,
    setInvitation,
    faultEnabled,
    setFaultEnabled,
    recoveryEnabled,
    setRecoveryEnabled,
    quietUntil,
    setQuietUntil,
  }
}
