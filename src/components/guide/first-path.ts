import type { ProxyViewV1 } from '@/types/proxy-view'

import book from './first.json'

type Cue = keyof typeof book
type Detection = 'unknown' | 'other' | 'match' | 'tcpOnly'
export type Answers = {
  source?: number
  match?: Detection
  mode?: number
  globalSelected?: boolean
}

export const nodes = [
  ['Tokyo Lab HY2 BBR', 'hysteria2', 'bbr'],
  ['Tokyo Lab HY2 Brutal', 'hysteria2', 'brutal'],
  ['Tokyo Lab VLESS', 'vless', 'vless'],
  ['Tokyo Lab Trojan', 'trojan', 'trojan'],
] as const

export function detect(view: ProxyViewV1 | null | undefined): Detection {
  if (!view) return 'unknown'
  const group = view.groups.find((g) => g.name === 'Tokyo Select' && !g.hidden)
  if (!group) return 'other'
  const records = nodes.map(([name, type]) => {
    const ref = group.members.find((m) => m.kind === 'node' && m.name === name)
    const node = ref?.kind === 'node' ? view.records?.[ref.recordId] : undefined
    return node?.type.toLowerCase() === type ? node : undefined
  })
  if (!records.every(Boolean)) return 'other'
  return records[2]?.udp === false &&
    records[3]?.udp === false &&
    records[0]?.udp &&
    records[1]?.udp
    ? 'tcpOnly'
    : 'match'
}

export const choices: Partial<Record<Cue, string[]>> = {
  P05: ['用的是你们提供的配置', '我用自己的配置', '呃……我也不知道'],
  S05: ['试试全局', '先看看它有没有进 Verge'],
}
const actions: Partial<Record<Cue, [string, string]>> = {
  A02: ['nav:/proxies', '点击「代理」'],
  G01: ['first.globalGroup', '展开「GLOBAL」'],
  G09: ['first.globalTokyo', '选择「Tokyo Select」'],
  A14: ['first.vless', '练习选择「Tokyo Lab VLESS」'],
  A03: ['first.group', '展开「Tokyo Select」'],
  S09: ['nav:/', '点击「首页」'],
}
const targets: Partial<Record<Cue, string>> = {
  G02: 'first.globalDirect',
  G03: 'first.globalReject',
  G04: 'first.globalVless',
  G05: 'first.globalTrojan',
  G06: 'first.globalBrutal',
  G07: 'first.globalBbr',
  G08: 'first.globalTokyo',
  G10: 'first.globalTokyo',
  A04: 'first.nodes',
  A05: 'first.nodes',
  A06: 'first.nodes',
  A07: 'first.hy2',
  A08: 'first.bbr',
  A09: 'first.bbr',
  A10: 'first.bbr',
  A11: 'first.brutal',
  A12: 'first.brutal',
  A13: 'first.hy2',
  A15: 'first.vless',
  A16: 'first.tcp',
  S01: 'proxies.mode',
  S02: 'proxies.rule',
  S03: 'proxies.direct',
  S04: 'proxies.global',
  S10: 'home.tun',
  S11: 'home.tun',
}

// Build only the chosen path, stopping at each unanswered question.
function path(a: Answers): Cue[] {
  const ids: Cue[] = ['P04', 'P05']
  if (a.source === undefined) return ids
  if (a.source !== 0 && a.source !== 2) return [...ids, 'B01', 'K01']
  const special = a.match === 'match' || a.match === 'tcpOnly'
  if (!special)
    return [
      ...ids,
      a.match === 'unknown' ? 'C06' : a.source === 0 ? 'D01' : 'C05',
      'K01',
    ]
  if (a.source === 0) ids.push('A01')
  else ids.push('C01', 'C02', 'C03', 'C04')
  ids.push('A02')
  if (a.source === 0) {
    ids.push('G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07', 'G08')
    if (!a.globalSelected) ids.push('G09')
    ids.push('G10')
  }
  ids.push(
    'A03',
    'A04',
    'A05',
    'A06',
    'A07',
    'A08',
    'A09',
    'A10',
    'A11',
    'A12',
    'A13',
    'A14',
    'A15',
  )
  if (a.match === 'tcpOnly') ids.push('A16')
  ids.push('A17')
  ids.push('S01', 'S02', 'S03', 'S04', 'S05')
  if (a.mode === undefined) return ids
  ids.push(
    a.mode === 1 ? 'S07' : 'S06',
    'S08',
    'S09',
    'S10',
    'S11',
    'S12',
    'S13',
  )
  return ids
}

export function branch(a: Answers) {
  let route = '/'
  return path(a).map((cue) => {
    if (cue === 'G01' || cue === 'A03') route = '/proxies'
    if (cue === 'S10') route = '/'
    const step = actions[cue]
    return {
      ...book[cue],
      ...(cue === 'A02' && a.source === 0
        ? {
            text: '点一下左边的「代理」。我带你看看全局模式下，七个选项到底该选哪个。咱们只练习，不会切换你的模式。',
          }
        : {}),
      ...(cue === 'G10' && a.globalSelected
        ? {
            text: '咦，你已经选好啦！看，GLOBAL 的勾就在「Tokyo Select」上，不用再点。以后换线路，去下面那组里选就行。',
          }
        : {}),
      id: 'first.' + cue,
      cue,
      route,
      target: step?.[0] ?? targets[cue] ?? null,
      action: step?.[1] ?? (choices[cue] ? '请选择' : null),
    }
  })
}

export function resumeFirst(saved: string | null) {
  const start = {
    answers: {} as Answers,
    index: saved && saved !== 'complete' ? 0 : -1,
  }
  if (!saved?.startsWith('{')) return start
  try {
    const { answers, id } = JSON.parse(saved)
    const index = branch(answers).findIndex((row) => row.id === id)
    if (index >= 0) return { answers: answers as Answers, index }
  } catch {
    /* Reopen the question if the saved branch is obsolete. */
  }
  return start
}
