import { expect, it } from 'vitest'

import type { ProxyViewV1 } from '@/types/proxy-view'

import { explainSelection, hasGlobalLesson, provided } from './first-live'
import { nodes } from './first-path'

function fixture(custom = false): ProxyViewV1 {
  const flags = {
    udp: true,
    xudp: false,
    tfo: false,
    mptcp: false,
    smux: false,
    history: [],
  }
  const records: ProxyViewV1['records'] = {}
  const members = nodes.map(([label, type], i) => {
    const name = custom ? 'private-node-' + i : label
    const recordId = 'private-record-' + i
    records[recordId] = {
      ...flags,
      type,
      name,
      recordId,
      source: {
        kind: 'provider',
        providerName: 'private-source',
        proxyName: name,
      },
    }
    return { kind: 'node' as const, recordId, name }
  })
  return {
    schemaVersion: 1,
    orderSource: 'runtime',
    providerState: 'ready',
    providers: [],
    standalone: [],
    global: null,
    direct: null,
    records,
    groups: [
      {
        ...flags,
        name: custom ? 'private-group' : 'Tokyo Select',
        now: members[0].name,
        type: 'Selector',
        members,
        icon: 'private-icon',
        testUrl: 'private-url',
      },
    ],
  }
}

it.each(['URLTest', 'Fallback', 'LoadBalance', 'Relay'])(
  'skips manual guidance for %s',
  (type) => {
    const view = fixture()
    view.groups[0].type = type
    expect(provided(view).match).toBe('other')
    expect(provided(view).view).toBeUndefined()
  },
)

it('requires visible matching protocols in a mode that exposes the group', () => {
  const view = fixture()
  expect(provided(view).view?.groups[0].members).toHaveLength(4)
  expect(provided(view, 'direct').view).toBeUndefined()
  view.records['private-record-1'].hidden = true
  expect(provided(view).view).toBeUndefined()
  view.records['private-record-1'].hidden = false
  view.records['private-record-1'].type = 'Vless'
  expect(provided(view).view).toBeUndefined()
})
it('verifies GLOBAL membership and follows the selected nested path', () => {
  const view = fixture()
  const group = view.groups[0]
  expect(hasGlobalLesson(view)).toBe(false)
  for (const name of ['DIRECT', 'REJECT'])
    view.records[name] = {
      ...view.records['private-record-0'],
      recordId: name,
      name,
      type: name,
    }
  view.global = {
    ...group,
    name: 'GLOBAL',
    now: group.name,
    members: [
      ...group.members,
      { kind: 'group', name: group.name },
      { kind: 'node', recordId: 'DIRECT', name: 'DIRECT' },
      { kind: 'node', recordId: 'REJECT', name: 'REJECT' },
    ],
  }
  expect(hasGlobalLesson(view)).toBe(true)
  expect(explainSelection(view, 'global')).toContain(
    'GLOBAL → Tokyo Select → Tokyo Lab HY2',
  )
  const original = group.now
  group.now = 'missing'
  expect(hasGlobalLesson(view)).toBe(false)
  group.now = original
  const member = view.global.members[5]
  view.global.members[5] = {
    kind: 'unresolved',
    name: 'DIRECT',
    reason: 'missing',
  }
  expect(hasGlobalLesson(view)).toBe(false)
  view.global.members[5] = member
  view.global.members.reverse()
  expect(hasGlobalLesson(view)).toBe(true)
  view.global.members.pop()
  expect(hasGlobalLesson(view)).toBe(false)
  expect(explainSelection(undefined)).toBeUndefined()
})

it('omits provider data and rejects unrelated groups', () => {
  expect(provided(fixture(true)).view).toBeUndefined()
  expect(JSON.stringify(provided(fixture()).view)).not.toContain('private-')
})

it('skips broken visible groups and hidden nodes', () => {
  const view = fixture()
  const group = view.groups[0]
  view.groups.unshift({ ...group, name: 'broken', now: 'missing' })
  expect(explainSelection(view, 'rule')).toContain('Tokyo Select')
  view.groups.shift()
  view.records['private-record-0'].hidden = true
  expect(explainSelection(view, 'rule')).toBeUndefined()
})
