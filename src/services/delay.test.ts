import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('tauri-plugin-mihomo-api', () => ({
  delayProxyByName: vi.fn(async () => ({ delay: 120 })),
  healthcheckNodeInProvider: vi.fn(async () => ({ delay: 120 })),
}))

import type { ResolvedProxyMember } from '@/types/proxy-view'

import delayManager from './delay'
import { invalidateSelection } from './selection-revision'

const node = (name: string) =>
  ({
    kind: 'node',
    ref: { kind: 'node', name, recordId: `r:${name}` },
    node: {
      recordId: `r:${name}`,
      name,
      history: [],
      source: { kind: 'core', proxyName: name },
    },
  }) as unknown as ResolvedProxyMember

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

let settles = 0
let unsubscribe: () => void

beforeEach(() => {
  settles = 0
  unsubscribe = delayManager.addGroupListener('g', () => {
    settles += 1
  })
})

afterEach(() => unsubscribe())

test('late measurement cannot overwrite a new selection', async () => {
  const old = delayManager.checkDelay(node('A') as never, 'G', 5000)
  invalidateSelection()
  delayManager.setDelay('A', 'G', 9)
  expect((await old).delay).toBe(9)
  expect(delayManager.getDelay('A', 'G')).toBe(9)
})
test('invalidated measurement exits testing without publishing latency', async () => {
  const old = delayManager.checkDelay(node('B') as never, 'G', 5000)
  invalidateSelection()
  expect((await old).delay).toBe(-1)
})

describe('group delay completion', () => {
  test('notifies only listeners for the completed group', async () => {
    let other = 0
    const stop = delayManager.addGroupListener('other', () => {
      other += 1
    })

    await delayManager.checkDelay(node('a') as never, 'g', 5000)
    await flush()

    expect(settles).toBe(1)
    expect(other).toBe(0)
    stop()
  })
})
