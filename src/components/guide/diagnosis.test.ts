import { describe, expect, it } from 'vitest'

import type { NetworkDiagnosis } from '@/services/bindings'

import { explain, needsHelp, suggestions } from './diagnosis'

const ok: NetworkDiagnosis = {
  route: true,
  dns: true,
  proxy: 'ours',
  tun: false,
  port: 7897,
  remote: 'verified',
}

describe('diagnosis review', () => {
  it('does not interrupt for successful, direct or unattributed requests', () => {
    for (const remote of ['verified', 'direct', 'unknown'])
      for (const proxy of ['ours', 'other', 'pac', 'off', 'unknown'])
        for (const tun of [true, false, null]) {
          const r = { ...ok, remote, tun, proxy }
          expect(needsHelp(r)).toBe(false)
          expect(explain(r).some((step) => step.target === 'report.line')).toBe(
            true,
          )
        }
  })
  it('prioritizes prerequisites and never blames an untested node', () => {
    for (const port of [0, null]) {
      const r = { ...ok, port, remote: 'skipped' }
      expect(explain(r)[0].target).toBe('report.core')
      expect(explain({ ...r, route: false, dns: false })[0].target).toBe(
        'report.route',
      )
      expect(suggestions(r)).toEqual(['retry'])
    }
    expect(explain({ ...ok, dns: false })[0].target).toBe('report.dns')
    expect(needsHelp(null)).toBe(true)
    expect(explain(null)[0].target).toBe('report.interrupted')
  })
  it('uses real highlights, keeps report values out of the script and ships all portraits', () => {
    const portraits = import.meta.glob('./portraits/*.png')
    for (const remote of [
      'timeout',
      'unexpected',
      'failed',
      'direct',
      'unknown',
      'verified',
      'skipped',
      'private.invalid',
    ]) {
      const r = { ...ok, remote }
      const script = explain(r)
      expect(script.at(-1)?.action).toBeTruthy()
      expect(JSON.stringify(script)).not.toContain('private.invalid')
      for (const s of script)
        expect(portraits['./portraits/' + s.portrait + '.png']).toBeDefined()
      if (['timeout', 'unexpected', 'failed'].includes(remote)) {
        expect(needsHelp(r)).toBe(true)
        expect(script[0].action).toBeTruthy()
        expect(script[0].target).toBe('report.line')
      }
      expect(suggestions(r).includes('trace')).toBe(
        ['timeout', 'failed'].includes(remote),
      )
    }
  })
})
