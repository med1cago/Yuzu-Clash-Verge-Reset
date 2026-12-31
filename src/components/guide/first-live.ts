import type {
  ProxyViewV1,
  ProxyGroupView,
  ProxyNodeView,
} from '@/types/proxy-view'

import { detect, nodes } from './first-path'

export interface FirstSnapshot {
  view?: ProxyViewV1
  globalChoice?: string
}
const capabilities = ({
  udp,
  xudp,
  tfo,
  mptcp,
  smux,
}: ProxyNodeView | ProxyGroupView) => ({ udp, xudp, tfo, mptcp, smux })
// Project only the fields needed by Verge's list. No provider, URL, icon or original identifier crosses this boundary.
function project(view: ProxyViewV1, group: ProxyGroupView) {
  const records: ProxyViewV1['records'] = {}
  const members: ProxyGroupView['members'] = []
  let now: string | null = null
  for (const [name] of nodes) {
    const ref = group.members.find((m) => m.name === name && m.kind === 'node')
    if (ref?.kind !== 'node') return
    const node = view.records[ref.recordId]
    if (!node || node.hidden || node.name !== name) continue
    const recordId = 'guide-' + members.length
    if (group.now === ref.name) now = name
    members.push({ kind: 'node', name, recordId })
    records[recordId] = {
      ...capabilities(node),
      name,
      recordId,
      type: node.type,
      history: node.history
        .slice(-1)
        .map(({ delay, time }) => ({ delay, time })),
      source: { kind: 'core', proxyName: name },
    }
  }
  if (
    members.length !== nodes.length ||
    !now ||
    group.members.length !== nodes.length
  )
    return
  const masked: ProxyGroupView = {
    ...capabilities(group),
    type: /^(?:Selector|URLTest|Fallback|LoadBalance|Relay)$/i.test(group.type)
      ? group.type
      : 'Group',
    now,
    members,
    history: [],
    name: 'Tokyo Select',
  }
  return {
    schemaVersion: view.schemaVersion,
    orderSource: view.orderSource,
    providerState: view.providerState,
    groups: [masked],
    global: null,
    records,
    direct: null,
    providers: [],
    standalone: [],
  } satisfies ProxyViewV1
}

export function hasGlobalLesson(view?: ProxyViewV1) {
  const group = view?.global
  const expected = [
    'DIRECT',
    'REJECT',
    'Tokyo Select',
    ...nodes.map(([name]) => name),
  ]
  return Boolean(
    group &&
      group.name === 'GLOBAL' &&
      !group.hidden &&
      group.type.toLowerCase() === 'selector' &&
      group.members.length === expected.length &&
      group.now &&
      expected.includes(group.now) &&
      expected.every((name) =>
        group.members.some(
          (m) =>
            m.name === name &&
            (name === 'Tokyo Select'
              ? m.kind === 'group'
              : m.kind === 'node' &&
                view?.records[m.recordId]?.name === name &&
                !view.records[m.recordId].hidden &&
                view.records[m.recordId].type.toLowerCase() ===
                  (nodes.find(([n]) => n === name)?.[1] ?? name.toLowerCase())),
        ),
      ) &&
      view?.groups.some(
        (g) =>
          g.name === 'Tokyo Select' &&
          !g.hidden &&
          g.type.toLowerCase() === 'selector' &&
          !!project(view, g) &&
          detect(view) !== 'other',
      ),
  )
}

export function explainSelection(view?: ProxyViewV1, mode?: string) {
  if (mode === 'direct')
    return '现在是直连模式。想选线路，可以去「代理」看看规则或全局模式。'
  if (!view) return
  const groups = mode === 'global' ? [view.global] : view.groups
  for (const group of groups) {
    if (!group || group.hidden) continue
    const description = describeGroup(view, group)
    if (description) return description
  }
}
function describeGroup(view: ProxyViewV1, root: ProxyGroupView) {
  let group: ProxyGroupView | undefined = root
  const path: string[] = []
  const seen = new Set<string>()
  const short = (s: string) => s.replace(/\S*[:/?@=]\S*/g, '…').slice(0, 16)
  while (group?.now && !seen.has(group.name)) {
    seen.add(group.name)
    path.push(short(group.name))
    const selected: string = group.now
    const member = group.members.find((m) => m.name === selected)
    if (!member || member.kind === 'unresolved') return
    if (member.kind === 'node') {
      const node = view.records[member.recordId]
      if (!node || node.hidden || node.name !== selected) return
      const last = node.history.at(-1)
      const delay =
        last && last.delay > 0 && last.delay < 65535
          ? '上次测速 ' + last.delay + ' ms'
          : '暂无有效测速'
      return (
        '在「代理」里看这组：' +
        path.join(' → ') +
        ' → ' +
        short(selected) +
        '。' +
        delay +
        '。手选组里点另一行就能换线。'
      )
    }
    group = view.groups.find((g) => g.name === selected && !g.hidden)
  }
}

export function provided(view: ProxyViewV1 | null | undefined, mode?: string) {
  const match = mode === 'direct' ? 'other' : detect(view)
  if (!view || match === 'other' || match === 'unknown') return { match }
  const group = view.groups.find((g) => !g.hidden && g.name === 'Tokyo Select')
  const masked =
    group?.type.toLowerCase() === 'selector' ? project(view, group) : undefined
  return { match: masked ? match : ('other' as const), view: masked }
}

export function liveDialogue(
  id: string,
  mode?: string,
  tunAvailable?: boolean,
  tunEnabled?: boolean,
) {
  switch (id) {
    case 'first.S01': {
      const label = { rule: '规则', global: '全局', direct: '直连' }[mode ?? '']
      if (label)
        return (
          '看上面这一排，现在用的是「' + label + '」。咱们只看，不用切换哦。'
        )
      break
    }
    case 'first.S10':
      if (tunAvailable === false)
        return '这里是「虚拟网卡模式」，也叫 TUN。现在还不能直接用，先看看旁边的服务提示，不用动开关。'
      if (tunEnabled)
        return '你这里已经开着虚拟网卡模式了，也就是 TUN。它能接住一些不理会系统代理的应用流量。'
  }
}
