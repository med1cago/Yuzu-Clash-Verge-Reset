import { getBaseConfig, getRules } from 'tauri-plugin-mihomo-api'

import {
  providerNameOf,
  type ProxyNodeView,
  type ProxyViewV1,
} from '@/types/proxy-view'
import { classifyDelay } from '@/utils/delay'
import { isValidUrl } from '@/utils/network'

import { getProfiles, getProxyView } from './cmds'
import delayManager from './delay'
import { selectionRevision } from './selection-revision'

type Sample = number | '超时' | '失败'
type Candidate = { name: string; node: ProxyNodeView }
export interface Comparison {
  group: string
  rows: { name: string; first: Sample; second: Sample }[]
  recommended?: string
  summary: string
}

// Follow the active chain only. Automatic groups and built-ins are not manual alternatives.
function candidates(view: ProxyViewV1, root: string) {
  let group =
    view.global?.name === root
      ? view.global
      : view.groups.find((g) => g.name === root)
  const path: string[] = []
  while (
    group &&
    !group.hidden &&
    group.now &&
    !path.includes(group.name) &&
    path.length < 32
  ) {
    path.push(group.name)
    const selected = group.members.filter((m) => m.name === group?.now)
    if (selected.length !== 1 || group.type.toLowerCase() !== 'selector') return
    const current = selected[0]
    if (current.kind === 'group') {
      group = view.groups.find((g) => g.name === current.name)
      continue
    }
    if (current.kind !== 'node') return
    const counts = new Map<string, number>()
    for (const m of group.members)
      counts.set(m.name, (counts.get(m.name) ?? 0) + 1)
    const options: Candidate[] = []
    for (const m of group.members) {
      if (m.kind !== 'node' || counts.get(m.name) !== 1) continue
      const node = view.records[m.recordId]
      if (
        !node ||
        node.hidden ||
        /^(direct|reject|reject-drop|rejectdrop|pass|compatible|dns)$/i.test(
          node.type,
        )
      )
        continue
      options.push({ name: m.name, node })
    }
    const active = options.find((o) => o.name === current.name)
    if (!active) return
    return { path, group: group.name, active, options }
  }
}

async function selectionRoot() {
  const { mode } = await getBaseConfig()
  if (mode !== 'global' && mode !== 'rule') return { mode }
  const root =
    mode === 'global'
      ? 'GLOBAL'
      : (await getRules()).rules.find((r) => r.type === 'Match')?.proxy
  return { mode, root }
}

// Read local core state only. The rule-mode default is not every application's exit.
export type LineStatus = {
  state: 'loading' | 'empty' | 'direct' | 'unavailable' | 'failed' | 'ready'
  label: string
}
export async function currentLineLabel(): Promise<LineStatus> {
  const profiles = await getProfiles()
  if (!profiles.current)
    return {
      state: 'empty',
      label: '还没选好配置，先去「订阅」导入或选择一份吧。',
    }
  const { mode, root } = await selectionRoot()
  if (mode === 'direct') return { state: 'direct', label: '直连模式' }
  const label = mode === 'rule' ? '默认线路' : '全局线路'
  if (!root)
    return { state: 'unavailable', label: '没有可选线路，请检查代理组。' }
  const current = candidates(await getProxyView(), root)?.active
  if (!current)
    return {
      state: 'unavailable',
      label: '未找到可选节点，请到「代理」检查 ' + root,
    }
  const last = current.node.history.at(-1)
  const age = last ? Date.now() - Date.parse(last.time) : NaN
  let delay = '近期未测速'
  if (last && age >= 0 && age < 600000) {
    const state = classifyDelay(last.delay)
    if (state === 'measured') delay = '上次测速 ' + last.delay + ' ms'
    if (state === 'timeout') delay = '上次测速超时'
  }
  return { state: 'ready', label: label + ' · ' + current.name + '\n' + delay }
}

async function snapshot() {
  const { mode, root } = await selectionRoot()
  if (!root) return
  const [view, profiles] = await Promise.all([getProxyView(), getProfiles()])
  const selection = candidates(view, root)
  if (!selection || selection.options.length < 2) return
  const { path, group, active, options } = selection
  const key = JSON.stringify([
    profiles.current,
    mode,
    path,
    active.name,
    options.map(({ name, node }) => [
      name,
      node.id,
      node.recordId,
      node.source,
    ]),
  ])
  return { group, active, options, key }
}

async function measure(
  { node }: Candidate,
  url: string,
  timeout: number,
): Promise<Sample> {
  let timer = 0
  try {
    const { delay } = await Promise.race([
      delayManager.unifiedDelayCheck(
        node.source.proxyName,
        url,
        timeout,
        providerNameOf(node),
      ),
      new Promise<{ delay: number }>((resolve) => {
        timer = window.setTimeout(() => resolve({ delay: 0 }), timeout)
      }),
    ])
    const state = classifyDelay(delay, timeout)
    return state === 'measured' ? delay : state === 'timeout' ? '超时' : '失败'
  } catch (error) {
    return /timeout|timed out|deadline exceeded/i.test(String(error))
      ? '超时'
      : '失败'
  } finally {
    window.clearTimeout(timer)
  }
}

export async function compareNodes(
  testUrl: string,
  timeout: number,
  valid: () => boolean,
): Promise<Comparison | string> {
  if (!isValidUrl(testUrl)) return '请先检查设置中的延迟测试地址。'
  const generation = selectionRevision()
  const before = await snapshot()
  if (!before) return '无法确定可手动切换的同组节点，请到代理页检查策略组。'
  const { group, active, options, key } = before
  const now = Date.now()
  const recent = ({ node }: Candidate) => {
    const last = node.history.at(-1)
    return last &&
      Date.parse(last.time) <= now &&
      now - Date.parse(last.time) < 600000 &&
      classifyDelay(last.delay, timeout) === 'measured'
      ? last.delay
      : Infinity
  }
  const nodes = [
    active,
    ...options
      .filter((n) => n !== active)
      .sort((a, b) => recent(a) - recent(b))
      .slice(0, 5),
  ]
  const stale = '配置或线路已变化，本次结果已丢弃。请重新测速。'
  const round = () =>
    Promise.all(nodes.map((node) => measure(node, testUrl, timeout)))
  if (generation !== selectionRevision() || !valid()) return stale
  const first = await round()
  if (generation !== selectionRevision() || !valid()) return stale
  await new Promise((resolve) => window.setTimeout(resolve, 600))
  if (
    generation !== selectionRevision() ||
    !valid() ||
    (await snapshot())?.key !== key ||
    generation !== selectionRevision() ||
    !valid()
  )
    return stale
  const second = await round()
  if (
    generation !== selectionRevision() ||
    !valid() ||
    (await snapshot())?.key !== key ||
    generation !== selectionRevision()
  )
    return stale
  const rows = nodes.map(({ name }, i) => ({
    name,
    first: first[i],
    second: second[i],
  }))
  const result = { group, rows }
  if (typeof first[0] === 'number' || typeof second[0] === 'number') {
    return {
      ...result,
      summary:
        typeof second[0] === 'number'
          ? '当前节点可以连通，建议保留。'
          : '当前节点两次结果不一致，建议稍后复测。',
    }
  }
  const best = rows
    .slice(1)
    .flatMap((r) =>
      typeof r.first === 'number' && typeof r.second === 'number'
        ? [{ name: r.name, worst: Math.max(r.first, r.second) }]
        : [],
    )
    .sort((a, b) => a.worst - b.worst)[0]
  return best
    ? {
        ...result,
        recommended: best.name,
        summary:
          '当前节点两次都未连通。推荐节点两次均成功，较慢的一次为 ' +
          best.worst +
          ' ms。',
      }
    : {
        ...result,
        summary: '本轮没有连续两次成功的备用节点。请先检查本地网络和测速地址。',
      }
}
