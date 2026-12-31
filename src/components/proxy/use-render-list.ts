import { useMemo, useRef } from 'react'

import { useGuide } from '@/components/guide/context'
import { useAppRefreshers, useProxiesData } from '@/providers/app-data-context'
import {
  resolveMember,
  type ProxyGroupView,
  type ProxyViewV1,
  type ResolvedProxyMember,
} from '@/types/proxy-view'

import {
  DEFAULT_STATE,
  useHeadStateNew,
  type HeadState,
} from './use-head-state'
import { useWindowWidth } from './use-window-width'

export interface ResolvedMemberOccurrence {
  memberIndex: number
  member: ResolvedProxyMember
}

type ProxyGroup = ProxyGroupView

export interface IRenderItem {
  type: 0 | 2 | 3 | 4
  key: string
  group: ProxyGroup
  member?: ResolvedMemberOccurrence
  memberCol?: ResolvedMemberOccurrence[]
  col?: number
  headState?: HeadState
  icon?: string
  testUrl?: string
}

/**
 * Whether the list about to be drawn contains anything a user would call content.
 *
 * A group header alone counts only when the group is visible; every other row is content by
 * definition, including the members of a group that is hidden but expanded.
 */
export const hasRenderableItems = (
  renderList: readonly IRenderItem[],
): boolean => renderList.some((item) => item.type !== 0 || !item.group.hidden)

type GroupCache = {
  now: string | undefined
  members: ProxyGroupView['members']
  headState: HeadState
  col: number
  items: IRenderItem[]
}

const resolveOccurrences = (view: ProxyViewV1, group: ProxyGroupView) =>
  group.members.map((member, memberIndex) => ({
    memberIndex,
    member: resolveMember(view, member),
  }))

const memberKey = (
  group: ProxyGroupView,
  occurrence: ResolvedMemberOccurrence,
) => {
  const { memberIndex, member } = occurrence
  const identity =
    member.kind === 'node' ? member.node.recordId : member.ref.name
  return `${group.name}:${memberIndex}:${identity}`
}

const calculateColumns = (width: number): number => {
  if (width > 1920) return 5
  if (width > 1450) return 4
  if (width > 1024) return 3
  if (width >= 600) return 2
  return 1
}

const groupOccurrences = <T>(list: T[], size: number): T[][] =>
  list.reduce<T[][]>((acc, item) => {
    const lastGroup = acc[acc.length - 1]
    if (!lastGroup || lastGroup.length >= size) acc.push([item])
    else lastGroup.push(item)
    return acc
  }, [])

const SMALL_GROUP_LIMIT = 5
const expandedDefaults = { ...DEFAULT_STATE, open: true }

export const useRenderList = (mode: string) => {
  const { proxyView: normal } = useProxiesData()
  const { line, live } = useGuide()
  const guided = line.startsWith('first.')
  const guideHead = guided
    ? line === 'first.A03'
      ? DEFAULT_STATE
      : expandedDefaults
    : null
  const proxyView = guided ? live.view : normal
  const { refreshProxy } = useAppRefreshers()
  const { width } = useWindowWidth()
  const [headStates, setHeadState] = useHeadStateNew(guided)
  const col = calculateColumns(width)

  const renderGroups = useMemo(() => {
    if (!proxyView) return []
    if (mode === 'rule') return proxyView.groups
    const global = proxyView.global ? [proxyView.global] : []
    return mode === 'global' ? [...global, ...proxyView.groups] : global
  }, [mode, proxyView])

  const groupCacheRef = useRef<Map<string, GroupCache>>(new Map())
  const prevListRef = useRef<IRenderItem[]>([])

  const renderList = useMemo<IRenderItem[]>(() => {
    if (!proxyView) return []

    const useRule = mode === 'rule' || mode === 'global'
    const cache = groupCacheRef.current

    const retList = renderGroups.flatMap((group) => {
      const small =
        group.members.length > 0 && group.members.length <= SMALL_GROUP_LIMIT
      const headState =
        guideHead ||
        headStates[group.name] ||
        (small ? expandedDefaults : DEFAULT_STATE)
      const columns = small || guideHead ? 1 : col
      const cached = cache.get(group.name)
      if (
        cached &&
        cached.now === group.now &&
        cached.members === group.members &&
        cached.headState === headState &&
        cached.col === columns
      ) {
        return cached.items
      }

      const ret: IRenderItem[] = [
        {
          type: 0,
          key: group.name,
          group,
          headState,
          icon: group.icon!,
          testUrl: group.testUrl!,
        },
      ]

      if (headState.open || !useRule) {
        const occurrences = resolveOccurrences(proxyView, group)
        if (occurrences.length === 0) {
          ret.push({ type: 3, key: `empty-${group.name}`, group, headState })
        } else if (columns > 1) {
          ret.push(
            ...groupOccurrences(occurrences, columns).map((memberCol) => ({
              type: 4 as const,
              key: `col:${memberKey(group, memberCol[0])}`,
              group,
              headState,
              col: columns,
              memberCol,
            })),
          )
        } else {
          ret.push(
            ...occurrences.map((member) => ({
              type: 2 as const,
              key: memberKey(group, member),
              group,
              member,
              headState,
            })),
          )
        }
      }

      cache.set(group.name, {
        now: group.now!,
        members: group.members,
        headState,
        col: columns,
        items: ret,
      })
      return ret
    })

    const filtered = !useRule
      ? retList.slice(1)
      : retList.filter((item) => !item.group.hidden)
    if (
      prevListRef.current.length === filtered.length &&
      filtered.every((item, index) => item === prevListRef.current[index])
    ) {
      return prevListRef.current
    }
    prevListRef.current = filtered
    return filtered
  }, [col, headStates, mode, proxyView, renderGroups, guideHead])

  return {
    renderList,
    onProxies: refreshProxy,
    onHeadState: setHeadState,
    currentColumns: col,
  }
}
