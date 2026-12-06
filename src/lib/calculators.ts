/**
 * MINEIQ engineering calculators.
 *
 * Every calculator is a pure, deterministic function: no AI is involved in
 * producing a number. Each definition carries its inputs (with SI units),
 * the method shown to the user, the assumptions behind the simplified model,
 * and validation rules that produce warnings rather than silent results.
 */

export type CalculatorCategory =
  | 'Drilling & Blasting'
  | 'Mineral Processing'
  | 'Underground Mining'
  | 'Mine Planning & Production'
  | 'Mining Economics'

export interface CalcInput {
  key: string
  label: string
  unit: string
  defaultValue: number
  min?: number
  step?: number
  help?: string
}

export interface CalcOutput {
  key: string
  label: string
  unit: string
  value: number
  decimals: number
  primary?: boolean
}

export interface CalcResult {
  ok: boolean
  outputs: CalcOutput[]
  /** Values outside commonly cited ranges. The result is still shown. */
  warnings: string[]
  /** Inputs that make the calculation physically meaningless. */
  errors: string[]
  explanation: string
}

export interface CalculatorDef {
  id: string
  name: string
  category: CalculatorCategory
  summary: string
  specialistId: string
  safetyCritical: boolean
  inputs: CalcInput[]
  method: string[]
  assumptions: string[]
  compute: (v: Record<string, number>) => CalcResult
}

const fmt = (n: number, d = 2) =>
  n.toLocaleString('en-GB', {
    maximumFractionDigits: d,
    minimumFractionDigits: d,
  })

function fail(errors: string[]): CalcResult {
  return { ok: false, outputs: [], warnings: [], errors, explanation: '' }
}

function requirePositive(
  v: Record<string, number>,
  keys: string[],
  labels: Record<string, string>,
) {
  return keys
    .filter((k) => !Number.isFinite(v[k]) || v[k] <= 0)
    .map((k) => `${labels[k]} must be a number greater than zero.`)
}

const labelsOf = (inputs: CalcInput[]) =>
  Object.fromEntries(inputs.map((i) => [i.key, i.label]))

/* ------------------------------------------------------------------ */
/* Drilling & Blasting — bench blast powder factor                     */
/* ------------------------------------------------------------------ */

const blastInputs: CalcInput[] = [
  {
    key: 'd',
    label: 'Hole diameter',
    unit: 'mm',
    defaultValue: 102,
    min: 0,
    step: 1,
  },
  { key: 'B', label: 'Burden', unit: 'm', defaultValue: 3, min: 0, step: 0.1 },
  {
    key: 'S',
    label: 'Spacing',
    unit: 'm',
    defaultValue: 3.5,
    min: 0,
    step: 0.1,
  },
  {
    key: 'H',
    label: 'Bench height',
    unit: 'm',
    defaultValue: 10,
    min: 0,
    step: 0.5,
  },
  {
    key: 'J',
    label: 'Subdrill',
    unit: 'm',
    defaultValue: 1,
    min: 0,
    step: 0.1,
  },
  {
    key: 'T',
    label: 'Stemming length',
    unit: 'm',
    defaultValue: 2.5,
    min: 0,
    step: 0.1,
  },
  {
    key: 'rhoE',
    label: 'Explosive density',
    unit: 'g/cm³',
    defaultValue: 1.15,
    min: 0,
    step: 0.01,
    help: 'In-hole density of the explosive product.',
  },
  {
    key: 'rhoR',
    label: 'Rock density',
    unit: 't/m³',
    defaultValue: 2.7,
    min: 0,
    step: 0.01,
  },
]

export function computeBlast(v: Record<string, number>): CalcResult {
  const errors = requirePositive(
    v,
    ['d', 'B', 'S', 'H', 'T', 'rhoE', 'rhoR'],
    labelsOf(blastInputs),
  )
  if (!Number.isFinite(v.J) || v.J < 0)
    errors.push('Subdrill cannot be negative.')
  if (errors.length) return fail(errors)

  const holeLength = v.H + v.J
  const chargeLength = holeLength - v.T
  if (chargeLength <= 0)
    return fail([
      'Stemming is equal to or longer than the hole — there is no charge column.',
    ])

  const linearCharge = (Math.PI / 4) * (v.d / 1000) ** 2 * v.rhoE * 1000 // kg/m
  const chargePerHole = linearCharge * chargeLength
  const volume = v.B * v.S * v.H
  const tonnes = volume * v.rhoR
  const pfVol = chargePerHole / volume
  const pfMass = chargePerHole / tonnes

  const warnings: string[] = []
  const sb = v.S / v.B
  if (sb < 1 || sb > 1.5)
    warnings.push(
      `Spacing-to-burden ratio is ${fmt(sb)}; a range of about 1.0–1.5 is commonly cited for bench blasting.`,
    )
  const tb = v.T / v.B
  if (tb < 0.7 || tb > 1.3)
    warnings.push(
      `Stemming is ${fmt(tb)}× burden; about 0.7–1.3× is a common rule of thumb. Short stemming raises flyrock and airblast risk.`,
    )
  const jb = v.J / v.B
  if (jb < 0.2 || jb > 0.5)
    warnings.push(
      `Subdrill is ${fmt(jb)}× burden; about 0.2–0.5× is commonly cited. Check floor conditions and toe.`,
    )
  const bd = v.B / (v.d / 1000)
  if (bd < 20 || bd > 45)
    warnings.push(
      `Burden is ${fmt(bd, 0)}× hole diameter; about 20–45× is a typical range depending on rock and explosive.`,
    )
  if (v.H / v.B < 2)
    warnings.push(
      `Stiffness ratio (bench height / burden) is ${fmt(v.H / v.B)}; below about 2 can give poor fragmentation and toe problems.`,
    )
  if (v.rhoE > 1.4)
    warnings.push(
      'Explosive density above 1.4 g/cm³ is unusual — confirm the product data sheet.',
    )

  return {
    ok: true,
    outputs: [
      {
        key: 'pfVol',
        label: 'Powder factor',
        unit: 'kg/m³',
        value: pfVol,
        decimals: 3,
        primary: true,
      },
      {
        key: 'pfMass',
        label: 'Powder factor',
        unit: 'kg/t',
        value: pfMass,
        decimals: 3,
      },
      {
        key: 'chargePerHole',
        label: 'Explosive per hole',
        unit: 'kg',
        value: chargePerHole,
        decimals: 1,
      },
      {
        key: 'linearCharge',
        label: 'Linear charge concentration',
        unit: 'kg/m',
        value: linearCharge,
        decimals: 2,
      },
      {
        key: 'chargeLength',
        label: 'Charge column length',
        unit: 'm',
        value: chargeLength,
        decimals: 2,
      },
      {
        key: 'volume',
        label: 'Rock broken per hole',
        unit: 'm³ (bank)',
        value: volume,
        decimals: 1,
      },
      {
        key: 'tonnes',
        label: 'Rock broken per hole',
        unit: 't',
        value: tonnes,
        decimals: 1,
      },
    ],
    warnings,
    errors: [],
    explanation: `Each ${fmt(v.d, 0)} mm hole holds ${fmt(linearCharge)} kg of explosive per metre. With ${fmt(chargeLength)} m of charge above ${fmt(v.T)} m of stemming, a hole carries ${fmt(chargePerHole, 1)} kg to break a ${fmt(v.B, 1)} × ${fmt(v.S, 1)} × ${fmt(v.H, 1)} m block, giving ${fmt(pfVol, 3)} kg/m³ (${fmt(pfMass, 3)} kg/t).`,
  }
}

/* ------------------------------------------------------------------ */
/* Mineral Processing — two-product formula                            */
/* ------------------------------------------------------------------ */

const recoveryInputs: CalcInput[] = [
  {
    key: 'f',
    label: 'Feed grade',
    unit: '% or g/t',
    defaultValue: 1.8,
    min: 0,
    step: 0.01,
    help: 'Use the same unit for all three grades.',
  },
  {
    key: 'c',
    label: 'Concentrate grade',
    unit: '% or g/t',
    defaultValue: 24.5,
    min: 0,
    step: 0.01,
  },
  {
    key: 't',
    label: 'Tailings grade',
    unit: '% or g/t',
    defaultValue: 0.21,
    min: 0,
    step: 0.01,
  },
  {
    key: 'F',
    label: 'Feed tonnage',
    unit: 't',
    defaultValue: 5000,
    min: 0,
    step: 10,
  },
]

export function computeRecovery(v: Record<string, number>): CalcResult {
  const errors = requirePositive(v, ['f', 'c', 'F'], labelsOf(recoveryInputs))
  if (!Number.isFinite(v.t) || v.t < 0)
    errors.push('Tailings grade cannot be negative.')
  if (errors.length) return fail(errors)
  if (!(v.c > v.f && v.f > v.t))
    return fail([
      'The two-product formula requires concentrate grade > feed grade > tailings grade.',
    ])

  const R = (v.c * (v.f - v.t)) / (v.f * (v.c - v.t))
  const K = (v.c - v.t) / (v.f - v.t)
  const yieldPct = ((v.f - v.t) / (v.c - v.t)) * 100
  const concT = (v.F * yieldPct) / 100
  const enrichment = v.c / v.f

  const warnings: string[] = []
  if (R > 0.98)
    warnings.push(
      'Recovery above 98% is rare for most flowsheets — check assay accuracy and sampling.',
    )
  if (v.t / v.f > 0.5)
    warnings.push(
      'Tailings grade is more than half of feed grade — separation is weak; confirm samples are representative.',
    )

  return {
    ok: true,
    outputs: [
      {
        key: 'R',
        label: 'Metallurgical recovery',
        unit: '%',
        value: R * 100,
        decimals: 2,
        primary: true,
      },
      {
        key: 'K',
        label: 'Ratio of concentration',
        unit: '—',
        value: K,
        decimals: 2,
      },
      {
        key: 'yield',
        label: 'Mass yield (mass pull)',
        unit: '%',
        value: yieldPct,
        decimals: 2,
      },
      {
        key: 'concT',
        label: 'Concentrate produced',
        unit: 't',
        value: concT,
        decimals: 1,
      },
      {
        key: 'tailT',
        label: 'Tailings produced',
        unit: 't',
        value: v.F - concT,
        decimals: 1,
      },
      {
        key: 'enrich',
        label: 'Enrichment ratio',
        unit: '—',
        value: enrichment,
        decimals: 2,
      },
    ],
    warnings,
    errors: [],
    explanation: `${fmt(R * 100)}% of the metal in the feed reports to concentrate. Every ${fmt(K, 1)} t of feed produces about 1 t of concentrate, so ${fmt(v.F, 0)} t of feed yields roughly ${fmt(concT, 1)} t of concentrate. The result is only as reliable as the three assays, which should come from the same sampling period.`,
  }
}

/* ------------------------------------------------------------------ */
/* Underground — ventilation airflow vs diesel dilution                */
/* ------------------------------------------------------------------ */

const ventInputs: CalcInput[] = [
  {
    key: 'A',
    label: 'Airway cross-section area',
    unit: 'm²',
    defaultValue: 22.5,
    min: 0,
    step: 0.1,
  },
  {
    key: 'vel',
    label: 'Measured mean air velocity',
    unit: 'm/s',
    defaultValue: 0.9,
    min: 0,
    step: 0.05,
  },
  {
    key: 'kW',
    label: 'Diesel fleet rated power in airway',
    unit: 'kW',
    defaultValue: 420,
    min: 0,
    step: 5,
  },
  {
    key: 'rate',
    label: 'Dilution rate',
    unit: 'm³/s per kW',
    defaultValue: 0.06,
    min: 0,
    step: 0.005,
    help: 'Statutory or site rate. Values differ by jurisdiction — confirm the one that applies.',
  },
]

export function computeVentilation(v: Record<string, number>): CalcResult {
  const errors = requirePositive(v, ['A', 'vel', 'rate'], labelsOf(ventInputs))
  if (!Number.isFinite(v.kW) || v.kW < 0)
    errors.push('Diesel power cannot be negative.')
  if (errors.length) return fail(errors)

  const Q = v.A * v.vel
  const Qd = v.kW * v.rate
  const ratio = Qd > 0 ? Q / Qd : Infinity
  const vReq = Qd / v.A

  const warnings: string[] = []
  if (Qd > 0 && Q < Qd)
    warnings.push(
      `Measured airflow is ${fmt((1 - Q / Qd) * 100, 1)}% below the diesel dilution requirement at the stated rate.`,
    )
  if (v.vel > 6)
    warnings.push(
      'Velocity above about 6 m/s may exceed limits for travelling ways and raise dust entrainment — check site limits.',
    )
  if (v.vel < 0.25)
    warnings.push(
      'Velocity below about 0.25 m/s is generally too low for reliable dilution and may be below statutory minimums.',
    )

  return {
    ok: true,
    outputs: [
      {
        key: 'Q',
        label: 'Measured airflow',
        unit: 'm³/s',
        value: Q,
        decimals: 2,
        primary: true,
      },
      {
        key: 'Qd',
        label: 'Diesel dilution requirement',
        unit: 'm³/s',
        value: Qd,
        decimals: 2,
      },
      {
        key: 'ratio',
        label: 'Supply ÷ requirement',
        unit: '—',
        value: Number.isFinite(ratio) ? ratio : 0,
        decimals: 2,
      },
      {
        key: 'vReq',
        label: 'Velocity needed to meet requirement',
        unit: 'm/s',
        value: vReq,
        decimals: 2,
      },
    ],
    warnings,
    errors: [],
    explanation:
      Qd === 0
        ? `The airway carries ${fmt(Q)} m³/s. No diesel power was entered, so no dilution requirement applies in this check.`
        : `The airway carries ${fmt(Q)} m³/s against a diesel dilution requirement of ${fmt(Qd)} m³/s (${fmt(v.kW, 0)} kW × ${v.rate} m³/s/kW). ${Q >= Qd ? 'Supply meets the requirement at this rate.' : `Supply falls short; about ${fmt(vReq)} m/s would be needed in this airway.`} This is a single-criterion check — gas, heat, dust and personnel requirements must also be assessed.`,
  }
}

/* ------------------------------------------------------------------ */
/* Underground / infrastructure — pumping power                        */
/* ------------------------------------------------------------------ */

const pumpInputs: CalcInput[] = [
  {
    key: 'Qh',
    label: 'Flow rate',
    unit: 'm³/h',
    defaultValue: 180,
    min: 0,
    step: 1,
  },
  {
    key: 'Hs',
    label: 'Static head',
    unit: 'm',
    defaultValue: 320,
    min: 0,
    step: 1,
  },
  {
    key: 'Hf',
    label: 'Friction and minor losses',
    unit: 'm',
    defaultValue: 28,
    min: 0,
    step: 1,
  },
  {
    key: 'SG',
    label: 'Fluid specific gravity',
    unit: '—',
    defaultValue: 1.02,
    min: 0,
    step: 0.01,
  },
  {
    key: 'etaP',
    label: 'Pump efficiency',
    unit: '%',
    defaultValue: 72,
    min: 0,
    step: 1,
  },
  {
    key: 'etaM',
    label: 'Motor efficiency',
    unit: '%',
    defaultValue: 94,
    min: 0,
    step: 1,
  },
  {
    key: 'hours',
    label: 'Running hours per day',
    unit: 'h',
    defaultValue: 20,
    min: 0,
    step: 0.5,
  },
]

export function computePumping(v: Record<string, number>): CalcResult {
  const errors = requirePositive(
    v,
    ['Qh', 'SG', 'etaP', 'etaM'],
    labelsOf(pumpInputs),
  )
  if (!Number.isFinite(v.Hs) || v.Hs < 0)
    errors.push('Static head cannot be negative.')
  if (!Number.isFinite(v.Hf) || v.Hf < 0)
    errors.push('Friction losses cannot be negative.')
  if (!Number.isFinite(v.hours) || v.hours < 0 || v.hours > 24)
    errors.push('Running hours must be between 0 and 24.')
  if (v.etaP > 100 || v.etaM > 100)
    errors.push('Efficiencies cannot exceed 100%.')
  if (errors.length) return fail(errors)

  const g = 9.81
  const H = v.Hs + v.Hf
  const Qs = v.Qh / 3600
  const hydraulic = (1000 * v.SG * g * Qs * H) / 1000 // kW
  const shaft = hydraulic / (v.etaP / 100)
  const electrical = shaft / (v.etaM / 100)
  const energy = electrical * v.hours

  const warnings: string[] = []
  if (v.etaP > 90)
    warnings.push(
      'Pump efficiency above 90% is unusual — confirm from the pump curve at the duty point.',
    )
  if (v.SG > 1.3)
    warnings.push(
      'Specific gravity above 1.3 suggests slurry; slurry head and efficiency derating factors are not included in this model.',
    )
  if (H > 0 && v.Hf / H > 0.3)
    warnings.push(
      'Friction is more than 30% of total head — check pipe diameter and velocity.',
    )

  return {
    ok: true,
    outputs: [
      {
        key: 'electrical',
        label: 'Electrical input power',
        unit: 'kW',
        value: electrical,
        decimals: 1,
        primary: true,
      },
      {
        key: 'shaft',
        label: 'Pump shaft power',
        unit: 'kW',
        value: shaft,
        decimals: 1,
      },
      {
        key: 'hydraulic',
        label: 'Hydraulic power',
        unit: 'kW',
        value: hydraulic,
        decimals: 1,
      },
      {
        key: 'H',
        label: 'Total dynamic head',
        unit: 'm',
        value: H,
        decimals: 1,
      },
      {
        key: 'energy',
        label: 'Daily energy use',
        unit: 'kWh/day',
        value: energy,
        decimals: 0,
      },
    ],
    warnings,
    errors: [],
    explanation: `Lifting ${fmt(v.Qh, 0)} m³/h against ${fmt(H, 0)} m of total head needs ${fmt(hydraulic, 1)} kW of hydraulic power. After pump (${v.etaP}%) and motor (${v.etaM}%) losses the drive draws about ${fmt(electrical, 1)} kW, or ${fmt(energy, 0)} kWh per day at ${v.hours} h running. Motor sizing should add a service margin per the pump supplier.`,
  }
}

/* ------------------------------------------------------------------ */
/* Production — haul truck fleet productivity                          */
/* ------------------------------------------------------------------ */

const haulInputs: CalcInput[] = [
  {
    key: 'payload',
    label: 'Average payload',
    unit: 't',
    defaultValue: 91,
    min: 0,
    step: 1,
  },
  {
    key: 'cycle',
    label: 'Average cycle time',
    unit: 'min',
    defaultValue: 23.5,
    min: 0,
    step: 0.1,
    help: 'Load + haul + dump + return + queue + spot.',
  },
  {
    key: 'eff',
    label: 'Operating efficiency',
    unit: 'min/h',
    defaultValue: 50,
    min: 0,
    step: 1,
  },
  {
    key: 'trucks',
    label: 'Trucks in fleet',
    unit: 'units',
    defaultValue: 8,
    min: 0,
    step: 1,
  },
  {
    key: 'avail',
    label: 'Mechanical availability',
    unit: '%',
    defaultValue: 86,
    min: 0,
    step: 0.5,
  },
  {
    key: 'util',
    label: 'Utilisation of available time',
    unit: '%',
    defaultValue: 82,
    min: 0,
    step: 0.5,
  },
  {
    key: 'shift',
    label: 'Shift length',
    unit: 'h',
    defaultValue: 12,
    min: 0,
    step: 0.5,
  },
]

export function computeHaulage(v: Record<string, number>): CalcResult {
  const errors = requirePositive(
    v,
    ['payload', 'cycle', 'eff', 'trucks', 'avail', 'util', 'shift'],
    labelsOf(haulInputs),
  )
  if (v.eff > 60) errors.push('Operating efficiency cannot exceed 60 min/h.')
  if (v.avail > 100 || v.util > 100)
    errors.push('Availability and utilisation cannot exceed 100%.')
  if (v.shift > 24) errors.push('Shift length cannot exceed 24 h.')
  if (errors.length) return fail(errors)

  const tripsPerHour = v.eff / v.cycle
  const tph = tripsPerHour * v.payload
  const effectiveHours = v.shift * (v.avail / 100) * (v.util / 100)
  const perTruckShift = tph * effectiveHours
  const fleetShift = perTruckShift * Math.floor(v.trucks)

  const warnings: string[] = []
  if (v.eff > 55)
    warnings.push(
      'Operating efficiency above 55 min/h is optimistic for most sites — check against delay records.',
    )
  if (v.avail > 92)
    warnings.push(
      'Availability above 92% is high for a haul fleet — confirm the definition used.',
    )
  if (!Number.isInteger(v.trucks))
    warnings.push('Truck count rounded down to a whole number.')

  return {
    ok: true,
    outputs: [
      {
        key: 'fleetShift',
        label: 'Fleet tonnes per shift',
        unit: 't/shift',
        value: fleetShift,
        decimals: 0,
        primary: true,
      },
      {
        key: 'perTruckShift',
        label: 'Tonnes per truck per shift',
        unit: 't',
        value: perTruckShift,
        decimals: 0,
      },
      {
        key: 'tph',
        label: 'Productivity per operating truck',
        unit: 't/h',
        value: tph,
        decimals: 1,
      },
      {
        key: 'trips',
        label: 'Trips per operating hour',
        unit: 'trips/h',
        value: tripsPerHour,
        decimals: 2,
      },
      {
        key: 'effH',
        label: 'Effective hours per truck',
        unit: 'h/shift',
        value: effectiveHours,
        decimals: 2,
      },
    ],
    warnings,
    errors: [],
    explanation: `A truck completing a ${fmt(v.cycle, 1)} min cycle at ${v.eff} effective min/h makes ${fmt(tripsPerHour)} trips per hour, moving ${fmt(tph, 1)} t/h. After availability and utilisation each truck works ${fmt(effectiveHours)} h of a ${v.shift} h shift, so the fleet of ${Math.floor(v.trucks)} moves about ${fmt(fleetShift, 0)} t per shift. Loader matching and queueing are not modelled.`,
  }
}

/* ------------------------------------------------------------------ */
/* Economics — gold break-even grade                                   */
/* ------------------------------------------------------------------ */

const TROY_OZ_G = 31.1034768

const breakEvenInputs: CalcInput[] = [
  {
    key: 'cost',
    label: 'Total cost per tonne milled',
    unit: 'USD/t',
    defaultValue: 64.3,
    min: 0,
    step: 0.1,
    help: 'Mining + processing + G&A per tonne of ore.',
  },
  {
    key: 'price',
    label: 'Gold price assumption',
    unit: 'USD/oz',
    defaultValue: 2400,
    min: 0,
    step: 10,
    help: 'Your planning assumption — not a live market price.',
  },
  {
    key: 'rec',
    label: 'Metallurgical recovery',
    unit: '%',
    defaultValue: 91.5,
    min: 0,
    step: 0.1,
  },
  {
    key: 'royalty',
    label: 'Royalty on revenue',
    unit: '%',
    defaultValue: 6,
    min: 0,
    step: 0.1,
  },
  {
    key: 'refining',
    label: 'Refining and selling cost',
    unit: 'USD/oz',
    defaultValue: 6.5,
    min: 0,
    step: 0.1,
  },
]

export function computeBreakEven(v: Record<string, number>): CalcResult {
  const errors = requirePositive(
    v,
    ['cost', 'price', 'rec'],
    labelsOf(breakEvenInputs),
  )
  if (!Number.isFinite(v.royalty) || v.royalty < 0 || v.royalty >= 100)
    errors.push('Royalty must be between 0 and 100%.')
  if (!Number.isFinite(v.refining) || v.refining < 0)
    errors.push('Refining cost cannot be negative.')
  if (v.rec > 100) errors.push('Recovery cannot exceed 100%.')
  if (errors.length) return fail(errors)

  const netPerOz = v.price * (1 - v.royalty / 100) - v.refining
  if (netPerOz <= 0)
    return fail([
      'Royalty and refining costs exceed the gold price — no grade breaks even.',
    ])
  const netPerGramRecovered = netPerOz / TROY_OZ_G
  const netPerGramInSitu = netPerGramRecovered * (v.rec / 100)
  const grade = v.cost / netPerGramInSitu

  const warnings: string[] = []
  if (v.rec > 98)
    warnings.push('Recovery above 98% is optimistic for most gold circuits.')
  warnings.push(
    'Gold price is your planning assumption. MINEIQ does not yet connect to a live market data feed.',
  )

  return {
    ok: true,
    outputs: [
      {
        key: 'grade',
        label: 'Break-even head grade',
        unit: 'g/t',
        value: grade,
        decimals: 3,
        primary: true,
      },
      {
        key: 'netOz',
        label: 'Net revenue per ounce',
        unit: 'USD/oz',
        value: netPerOz,
        decimals: 2,
      },
      {
        key: 'netG',
        label: 'Net revenue per gram in feed',
        unit: 'USD/g',
        value: netPerGramInSitu,
        decimals: 2,
      },
    ],
    warnings,
    errors: [],
    explanation: `After a ${v.royalty}% royalty and ${fmt(v.refining)} USD/oz refining, each ounce returns ${fmt(netPerOz)} USD. At ${v.rec}% recovery each gram of gold in the feed is worth ${fmt(netPerGramInSitu)} USD, so ore must carry ${fmt(grade, 3)} g/t to cover ${fmt(v.cost)} USD/t. This is a simplified break-even; it excludes sustaining capital, dilution, tax and exchange-rate effects.`,
  }
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

export const CALCULATORS: CalculatorDef[] = [
  {
    id: 'blast-powder-factor',
    name: 'Bench blast powder factor',
    category: 'Drilling & Blasting',
    summary:
      'Charge per hole, linear charge concentration and powder factor from bench geometry.',
    specialistId: 'drill-blast',
    safetyCritical: true,
    inputs: blastInputs,
    method: [
      'Hole length L = H + J',
      'Charge length Lc = L − T',
      'Linear charge q = (π/4) · d² · ρe   [kg/m, d in m, ρe in kg/m³]',
      'Charge per hole Q = q · Lc',
      'Volume per hole V = B · S · H',
      'Powder factor = Q / V  (kg/m³),  Q / (V · ρr)  (kg/t)',
    ],
    assumptions: [
      'Single-deck, fully coupled column charge; no decking or air gaps.',
      'Volume excludes subdrill; uses bank (in-situ) volume.',
      'Warning ranges are commonly cited rules of thumb, not design limits.',
    ],
    compute: computeBlast,
  },
  {
    id: 'two-product-recovery',
    name: 'Metallurgical recovery (two-product)',
    category: 'Mineral Processing',
    summary:
      'Recovery, ratio of concentration and mass yield from feed, concentrate and tailings assays.',
    specialistId: 'processing',
    safetyCritical: false,
    inputs: recoveryInputs,
    method: [
      'Recovery R = c (f − t) / [ f (c − t) ]',
      'Ratio of concentration K = (c − t) / (f − t)',
      'Mass yield = (f − t) / (c − t) × 100',
      'Concentrate tonnes = F × yield',
    ],
    assumptions: [
      'Steady-state, two-product separation (one concentrate, one tailing).',
      'Assays are representative and from the same period.',
      'No in-circuit accumulation or losses.',
    ],
    compute: computeRecovery,
  },
  {
    id: 'vent-diesel-airflow',
    name: 'Airflow vs diesel dilution check',
    category: 'Underground Mining',
    summary:
      'Compares measured airway airflow to the diesel dilution requirement at a stated rate.',
    specialistId: 'ventilation',
    safetyCritical: true,
    inputs: ventInputs,
    method: [
      'Airflow Q = A · v',
      'Diesel requirement Qd = kW × dilution rate',
      'Required velocity = Qd / A',
    ],
    assumptions: [
      'Velocity is a representative mean across the section (e.g. traverse measurement).',
      'Dilution rate is jurisdiction- and site-specific; the default is an input, not a standard.',
      'Single criterion only: gas, heat, dust and personnel requirements are separate.',
    ],
    compute: computeVentilation,
  },
  {
    id: 'pumping-power',
    name: 'Dewatering pump power',
    category: 'Underground Mining',
    summary:
      'Hydraulic, shaft and electrical power and daily energy for a pumping duty.',
    specialistId: 'maintenance',
    safetyCritical: false,
    inputs: pumpInputs,
    method: [
      'Total head H = Hs + Hf',
      'Hydraulic power P = ρ · g · Q · H',
      'Shaft power = P / ηpump',
      'Electrical power = shaft power / ηmotor',
    ],
    assumptions: [
      'Clear water or dilute slurry; no slurry derating applied.',
      'g = 9.81 m/s², ρ = 1000 × SG kg/m³.',
      'Friction losses supplied by the user from a hydraulic calculation.',
    ],
    compute: computePumping,
  },
  {
    id: 'haul-fleet-productivity',
    name: 'Haul fleet productivity',
    category: 'Mine Planning & Production',
    summary:
      'Tonnes per hour and per shift for a truck fleet from cycle time and time-usage factors.',
    specialistId: 'surface',
    safetyCritical: false,
    inputs: haulInputs,
    method: [
      'Trips per operating hour = efficiency (min/h) / cycle time (min)',
      'Productivity = trips/h × payload',
      'Effective hours = shift × availability × utilisation',
      'Fleet tonnes per shift = productivity × effective hours × trucks',
    ],
    assumptions: [
      'Average cycle time and payload are representative of the shift.',
      'Loader capacity is not limiting; queueing is included in cycle time.',
    ],
    compute: computeHaulage,
  },
  {
    id: 'gold-break-even-grade',
    name: 'Gold break-even grade',
    category: 'Mining Economics',
    summary:
      'Head grade that covers operating cost at a stated price, recovery and royalty.',
    specialistId: 'economics',
    safetyCritical: false,
    inputs: breakEvenInputs,
    method: [
      'Net per oz = price × (1 − royalty) − refining',
      'Net per g in feed = (net per oz / 31.1035) × recovery',
      'Break-even grade = cost per tonne / net per g in feed',
    ],
    assumptions: [
      '1 troy ounce = 31.1035 g.',
      'Operating cost only; excludes sustaining capital, tax and dilution.',
      'Price is a user assumption, not market data.',
    ],
    compute: computeBreakEven,
  },
]

export function defaultValues(def: CalculatorDef): Record<string, number> {
  return Object.fromEntries(def.inputs.map((i) => [i.key, i.defaultValue]))
}

export function formatValue(value: number, decimals: number): string {
  return fmt(value, decimals)
}
