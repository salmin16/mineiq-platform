import { describe, expect, it } from 'vitest'

import { SAMPLE_DATASET_CSV } from '@/fixtures'

import {
  deriveFindings,
  parseCsv,
  profileTable,
  toCsv,
  toNumber,
} from './dataset'

describe('dataset analysis', () => {
  it('parses quoted fields, escaped quotes and semicolons', () => {
    const t = parseCsv('a;b\n"x;1";"say ""hi"""\n')
    expect(t.headers).toEqual(['a', 'b'])
    expect(t.rows[0]).toEqual(['x;1', 'say "hi"'])
  })

  it('parses numbers with thousands separators and percent signs', () => {
    expect(toNumber('2,860')).toBe(2860)
    expect(toNumber('91.5%')).toBe(91.5)
    expect(toNumber('n/a')).toBeNull()
  })

  it('profiles the sample production log', () => {
    const table = parseCsv(SAMPLE_DATASET_CSV)
    expect(table.rows).toHaveLength(30)
    const profiles = profileTable(table)
    expect(profiles[0].type).toBe('date')
    const tonnes = profiles.find((p) => p.name === 'shift_tonnes_hoisted')!
    expect(tonnes.type).toBe('numeric')
    expect(tonnes.stats!.outliers.some((o) => o.value === 1240)).toBe(true)
    const grade = profiles.find((p) => p.name === 'head_grade_gpt')!
    expect(grade.missing).toBe(1)
    const avail = profiles.find((p) => p.name === 'lhd_availability_pct')!
    expect(avail.stats!.trend.changePct!).toBeLessThan(-5)
  })

  it('derives traceable findings including the availability decline', () => {
    const table = parseCsv(SAMPLE_DATASET_CSV)
    const findings = deriveFindings(table, profileTable(table))
    expect(
      findings.some(
        (f) => f.level === 'trend' && f.column === 'lhd_availability_pct',
      ),
    ).toBe(true)
    expect(
      findings.some(
        (f) => f.level === 'anomaly' && f.column === 'shift_tonnes_hoisted',
      ),
    ).toBe(true)
  })

  it('escapes CSV output', () => {
    expect(toCsv([['a,b', 'c"d']])).toBe('"a,b","c""d"')
  })
})
