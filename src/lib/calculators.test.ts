import { describe, expect, it } from 'vitest'

import {
  CALCULATORS,
  computeBlast,
  computeBreakEven,
  computeHaulage,
  computePumping,
  computeRecovery,
  computeVentilation,
  defaultValues,
} from './calculators'

const out = (r: ReturnType<typeof computeBlast>, key: string) =>
  r.outputs.find((o) => o.key === key)?.value ?? NaN

describe('engineering calculators', () => {
  it('computes bench blast powder factor from geometry', () => {
    const r = computeBlast({
      d: 102,
      B: 3,
      S: 3.5,
      H: 10,
      J: 1,
      T: 2.5,
      rhoE: 1.15,
      rhoR: 2.7,
    })
    expect(r.ok).toBe(true)
    expect(out(r, 'linearCharge')).toBeCloseTo(9.397, 2)
    expect(out(r, 'chargePerHole')).toBeCloseTo(79.87, 1)
    expect(out(r, 'pfVol')).toBeCloseTo(0.7607, 3)
    expect(r.warnings).toHaveLength(0)
  })

  it('rejects a blast with no charge column', () => {
    const r = computeBlast({
      d: 102,
      B: 3,
      S: 3.5,
      H: 2,
      J: 0,
      T: 3,
      rhoE: 1.15,
      rhoR: 2.7,
    })
    expect(r.ok).toBe(false)
  })

  it('warns on short stemming', () => {
    const r = computeBlast({
      d: 102,
      B: 3,
      S: 3.5,
      H: 10,
      J: 1,
      T: 1,
      rhoE: 1.15,
      rhoR: 2.7,
    })
    expect(r.warnings.some((w) => w.includes('Stemming'))).toBe(true)
  })

  it('applies the two-product recovery formula', () => {
    const r = computeRecovery({ f: 1.8, c: 24.5, t: 0.21, F: 5000 })
    expect(out(r, 'R')).toBeCloseTo(89.1, 1)
    expect(out(r, 'K')).toBeCloseTo(15.277, 2)
  })

  it('rejects grades out of order', () => {
    expect(computeRecovery({ f: 2, c: 1, t: 0.1, F: 100 }).ok).toBe(false)
  })

  it('flags airflow below diesel dilution requirement', () => {
    const r = computeVentilation({ A: 22.5, vel: 0.9, kW: 420, rate: 0.06 })
    expect(out(r, 'Q')).toBeCloseTo(20.25, 2)
    expect(out(r, 'Qd')).toBeCloseTo(25.2, 2)
    expect(r.warnings.length).toBeGreaterThan(0)
  })

  it('computes pumping power', () => {
    const r = computePumping({
      Qh: 180,
      Hs: 320,
      Hf: 28,
      SG: 1.02,
      etaP: 72,
      etaM: 94,
      hours: 20,
    })
    expect(out(r, 'hydraulic')).toBeCloseTo(174.1, 0)
    expect(out(r, 'electrical')).toBeCloseTo(257.3, 0)
  })

  it('computes haul fleet productivity', () => {
    const r = computeHaulage({
      payload: 91,
      cycle: 23.5,
      eff: 50,
      trucks: 8,
      avail: 86,
      util: 82,
      shift: 12,
    })
    expect(out(r, 'tph')).toBeCloseTo(193.6, 0)
    expect(out(r, 'fleetShift')).toBeCloseTo(13107, -1)
  })

  it('computes gold break-even grade', () => {
    const r = computeBreakEven({
      cost: 64.3,
      price: 2400,
      rec: 91.5,
      royalty: 6,
      refining: 6.5,
    })
    expect(out(r, 'grade')).toBeCloseTo(0.9716, 3)
  })

  it('every registered calculator returns a valid result for its defaults', () => {
    for (const def of CALCULATORS) {
      const r = def.compute(defaultValues(def))
      expect(r.ok, def.id).toBe(true)
      expect(
        r.outputs.some((o) => o.primary),
        def.id,
      ).toBe(true)
    }
  })
})
