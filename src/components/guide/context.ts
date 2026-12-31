import { createContext, use } from 'react'

import type { FaultReason } from '@/services/bus/peek'

import type { Review } from './diagnosis'
import type { FirstSnapshot } from './first-live'

export const GuideContext = createContext({
  line: '',
  invitation: null as FaultReason | null,
  setInvitation: (_value: FaultReason | null) => {},
  faultEnabled: true,
  setFaultEnabled: (_value: boolean) => {},
  recoveryEnabled: false,
  setRecoveryEnabled: (_value: boolean) => {},
  quietUntil: 0,
  setQuietUntil: (_value: number) => {},
  reviewReport: (_review: Review) => {},
  live: {} as FirstSnapshot,
  spaceAdvance: true,
  setSpaceAdvance: (_enabled: boolean) => {},
  replayFirst: () => {},
  resetGuide: () => {},
})

export const useGuide = () => use(GuideContext)
