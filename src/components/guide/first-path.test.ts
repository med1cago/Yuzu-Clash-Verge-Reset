import { describe, expect, it } from 'vitest'

import { branch, choices, resumeFirst } from './first-path'
import book from './first.json'

describe('first connection story', () => {
  it('only teaches matched configurations when requested or detected', () => {
    expect(branch({}).at(-1)?.cue).toBe('P05')
    expect(choices.P05).toHaveLength(3)
    for (const source of [0, 1, 2]) {
      for (const match of ['unknown', 'other', 'match', 'tcpOnly'] as const) {
        const steps = branch({ source, match, mode: 1 })
        const teach = source !== 1 && (match === 'match' || match === 'tcpOnly')
        expect(steps.at(-1)?.cue).toBe(teach ? 'S13' : 'K01')
        expect(steps.some((s) => s.cue === 'A03')).toBe(teach)
        expect(steps.some((s) => s.cue === 'A16')).toBe(
          teach && match === 'tcpOnly',
        )
        if (!teach) {
          expect(steps.slice(2)).toHaveLength(2)
          expect(
            steps
              .slice(2)
              .every((s) => !s.action && !s.target && s.route === '/'),
          ).toBe(true)
        }
      }
    }
  })
  it('can finish or resume the cameo without unlocking the full lesson', () => {
    const saved = resumeFirst(
      JSON.stringify({ id: 'first.K01', answers: { source: 1 } }),
    )
    expect(branch(saved.answers)[saved.index].cue).toBe('K01')
    expect(resumeFirst('complete').index).toBe(-1)
    expect(resumeFirst('first.open').index).toBe(0)
    expect(
      resumeFirst(JSON.stringify({ id: 'first.B04', answers: { source: 1 } }))
        .index,
    ).toBe(0)
    expect(branch({ source: 2, match: 'match' }).at(-1)?.cue).toBe('S05')
  })
  it('keeps the provided lesson and requires the simulated line selection', () => {
    const steps = branch({ source: 0, match: 'tcpOnly', mode: 1 })
    expect(steps.find((s) => s.cue === 'A14')).toMatchObject({
      target: 'first.vless',
      action: expect.any(String),
    })
    expect(steps.find((s) => s.cue === 'A15')?.text).toContain('真实线路没变')
  })
  it('ships a portrait for every cue', () => {
    const files = import.meta.glob('./portraits/*.png')
    for (const row of Object.values(book))
      expect(files['./portraits/' + row.portrait + '.png']).toBeDefined()
  })
})
