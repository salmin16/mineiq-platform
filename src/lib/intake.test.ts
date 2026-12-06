import { describe, expect, it } from 'vitest'

import { analyseQuery } from './intake'

describe('intake analysis', () => {
  it('routes a blasting question to drill & blast and flags it safety-critical', () => {
    const r = analyseQuery(
      'What powder factor should I use for 102 mm holes with ANFO?',
    )
    expect(r.primary?.specialist.id).toBe('drill-blast')
    expect(r.safetyCritical).toBe(true)
    expect(r.quantities.map((q) => q.raw)).toContain('102 mm')
  })

  it('detects the project jurisdiction from the question, not the user location', () => {
    const r = analyseQuery(
      'What licence is needed to process gold tailings in Ghana?',
    )
    expect(r.kind).toBe('regulatory')
    expect(r.jurisdiction).toBe('Ghana')
    expect(r.commodity).toBe('gold')
    expect(r.missing.some((m) => m.startsWith('Project country'))).toBe(false)
  })

  it('asks for jurisdiction when a regulatory question names none', () => {
    const r = analyseQuery(
      'Which permit do I need for a discharge of mine water?',
    )
    expect(r.jurisdiction).toBeNull()
    expect(r.missing[0]).toMatch(/jurisdiction/)
  })

  it('treats a performance drop as an EDSE problem and lists intake needs', () => {
    const r = analyseQuery(
      'LHD availability dropped from 87% to 75% and downtime is rising',
    )
    expect(r.kind).toBe('problem')
    expect(r.edse).toBe(true)
    expect(r.primary?.specialist.id).toBe('maintenance')
    expect(r.missing.length).toBeGreaterThan(2)
  })

  it('routes an equipment availability drop to maintenance, with underground as a second discipline', () => {
    const r = analyseQuery(
      'Our LHD availability dropped from 87% to 75% over two weeks',
    )
    expect(r.primary?.specialist.id).toBe('maintenance')
    expect(r.matches.map((m) => m.specialist.id)).toContain('underground')
  })

  it('honours a manually selected specialist', () => {
    const r = analyseQuery('How should I plan this?', 'ventilation')
    expect(r.primary?.specialist.id).toBe('ventilation')
  })

  it('does not match keywords inside other words', () => {
    const r = analyseQuery('The fantastic team') // contains "fan" inside "fantastic"
    expect(
      r.matches.find((m) => m.specialist.id === 'ventilation'),
    ).toBeUndefined()
  })
})
