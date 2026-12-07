import {
  BookOpenText,
  ChartColumnBig,
  FileSignature,
  Globe2,
  HardHat,
  Library,
  type LucideIcon,
} from 'lucide-react'

import type { EnvironmentId } from '@/config/environments'

export const WORKSPACE_ENVIRONMENT_ALLOWLIST = [
  'general',
  'academy',
  'engineering',
  'consultancy',
  'data-intelligence',
  'research',
  'industry-intelligence',
] as const

export type WorkspaceEnvironmentKey =
  (typeof WORKSPACE_ENVIRONMENT_ALLOWLIST)[number]

export type DedicatedEnvironmentKey = Exclude<
  WorkspaceEnvironmentKey,
  'general'
>

export interface EnvironmentStarterCard {
  id: string
  title: string
  summary: string
  prompt: string
}

export interface WorkspaceEnvironmentConfig {
  key: DedicatedEnvironmentKey
  legacyId: EnvironmentId
  name: string
  purpose: string
  placeholder: string
  icon: LucideIcon
  starters: readonly [
    EnvironmentStarterCard,
    EnvironmentStarterCard,
    EnvironmentStarterCard,
  ]
}

export const WORKSPACE_ENVIRONMENTS: readonly WorkspaceEnvironmentConfig[] = [
  {
    key: 'academy',
    legacyId: 'academy',
    name: 'Academy',
    purpose:
      'Step-by-step mining concepts, worked engineering calculations and structured study breakdowns.',
    placeholder: 'Ask MINEIQ Academy…',
    icon: BookOpenText,
    starters: [
      {
        id: 'academy-blast',
        title: 'Worked drill and blast calculation',
        summary: 'Burden, spacing and powder factor with SI formulas',
        prompt:
          'Walk step by step through calculating burden, spacing and powder factor for a 10 m granite bench using 102 mm blastholes, showing formulas, SI units and common field errors.',
      },
      {
        id: 'academy-ventilation',
        title: 'Underground ventilation fundamentals',
        summary: 'Diesel airflow sizing, resistance and air quality checks',
        prompt:
          'Explain underground mine ventilation from first principles, including diesel fleet airflow sizing, Atkinson airway resistance and statutory air quality verification checks.',
      },
      {
        id: 'academy-rock-mechanics',
        title: 'Rock mechanics classification breakdown',
        summary: 'RMR and Q-system inputs linked to ground support',
        prompt:
          'Break down RMR and Q-system rock mass classification step by step, comparing required field inputs and explaining how each translates into preliminary ground support.',
      },
    ],
  },
  {
    key: 'engineering',
    legacyId: 'engineering',
    name: 'Engineering',
    purpose:
      'Mine design parameters, pit and underground stability checks, fleet sizing and cycle-time optimization.',
    placeholder: 'Ask MINEIQ Engineering…',
    icon: HardHat,
    starters: [
      {
        id: 'eng-stability',
        title: 'Pit and underground stability check',
        summary: 'Design parameters, ground support and sign-off controls',
        prompt:
          'Structure a geotechnical stability check for transitioning from an open pit into a sublevel stope in fractured host rock, listing critical design parameters and verification checks.',
      },
      {
        id: 'eng-fleet',
        title: 'Fleet sizing and cycle-time table',
        summary: 'Haulage productivity, ramp gradient and bottlenecks',
        prompt:
          'Build a haulage fleet sizing and cycle-time optimization table for a 12,000 tpd open-pit operation with a 4.2 km ramp at 10% gradient, highlighting the main bottleneck levers.',
      },
      {
        id: 'eng-blast-design',
        title: 'Bench blast parameter optimization',
        summary: 'Burden, spacing and stemming sensitivity for hard rock',
        prompt:
          'Review open-pit drill and blast design parameters to reduce oversize boulders and hard toe in fresh granite, showing a sensitivity table across burden, spacing and stemming.',
      },
    ],
  },
  {
    key: 'consultancy',
    legacyId: 'consultancy',
    name: 'Consultancy',
    purpose:
      'Feasibility scoping, regulatory and licensing roadmaps, local-content compliance and executive investment briefs.',
    placeholder: 'Ask MINEIQ Consultancy…',
    icon: FileSignature,
    starters: [
      {
        id: 'cons-feasibility',
        title: 'Feasibility study scoping brief',
        summary: 'Technical workstreams, capital staging and key risks',
        prompt:
          'Draft a preliminary feasibility scoping framework for a mid-tier gold deposit, covering technical workstreams, key risk registers, capital staging and study deliverables.',
      },
      {
        id: 'cons-licensing',
        title: 'Licensing and local-content roadmap',
        summary: 'Statutory milestones, environmental and compliance steps',
        prompt:
          'Outline a regulatory, environmental permitting and local-content compliance roadmap for a mining project in Tanzania, separating statutory milestones from site-specific verification items.',
      },
      {
        id: 'cons-investment',
        title: 'Executive investment decision brief',
        summary: 'Due diligence, metallurgical risk and capital trade-offs',
        prompt:
          'Prepare an executive technical due-diligence brief evaluating project readiness, metallurgical risk, infrastructure constraints and phased capital options.',
      },
    ],
  },
  {
    key: 'data-intelligence',
    legacyId: 'data',
    name: 'Data Intelligence',
    purpose:
      'Assay and production spreadsheet reconciliation, grade-tonnage analysis, cost diagnostics and anomaly detection.',
    placeholder: 'Ask MINEIQ Data Intelligence…',
    icon: ChartColumnBig,
    starters: [
      {
        id: 'data-reconciliation',
        title: 'Assay and production reconciliation',
        summary: 'Grade-control, haulage tallies and plant head grade',
        prompt:
          'Outline a structured mine-to-mill reconciliation framework for comparing grade-control assays, truck tally sheets and plant head grades, highlighting variance diagnostics.',
      },
      {
        id: 'data-grade-tonnage',
        title: 'Grade-tonnage and cut-off analysis',
        summary: 'Tonnage, head grade and metal sensitivity diagnostics',
        prompt:
          'Analyse how cut-off grade shifts impact ore tonnage, average head grade and contained metal in a spreadsheet dataset, with a concise diagnostic summary table.',
      },
      {
        id: 'data-cost-anomalies',
        title: 'Cost-per-tonne and anomaly diagnostics',
        summary: 'Unit cost variance drivers and outlier checks',
        prompt:
          'Diagnose rising unit mining cost per tonne across drilling, haulage and processing logs, detailing key KPI checks and statistical outlier flags to investigate first.',
      },
    ],
  },
  {
    key: 'research',
    legacyId: 'research',
    name: 'Research',
    purpose:
      'Technical methodology comparisons, mineral processing and tailings recovery studies and structured synthesis.',
    placeholder: 'Ask MINEIQ Research…',
    icon: Library,
    starters: [
      {
        id: 'res-processing',
        title: 'Mineral processing method comparison',
        summary: 'Gravity, CIL and flotation recovery trade-off matrix',
        prompt:
          'Compare gravity concentration, CIL and flotation recovery pathways for refractory gold-sulphide ore in a structured technical matrix covering recovery, reagent intensity and operational trade-offs.',
      },
      {
        id: 'res-tailings',
        title: 'Tailings recovery and reprocessing study',
        summary: 'Metallurgical testwork stages and environmental bounds',
        prompt:
          'Synthesise technical methodologies for evaluating historical gold tailings reprocessing, including metallurgical testwork stages, geo-environmental constraints and recovery benchmarks.',
      },
      {
        id: 'res-evidence',
        title: 'Dry-stack versus conventional tailings review',
        summary: 'Water recovery, stability and closure risk synthesis',
        prompt:
          'Design a structured technical evidence comparison of dry-stack filtered tailings versus conventional thickened tailings across water recovery, geotechnical stability and closure risk.',
      },
    ],
  },
  {
    key: 'industry-intelligence',
    legacyId: 'industry',
    name: 'Industry Intelligence',
    purpose:
      'Commodity market dynamics, Tanzanian and regional mining developments and strategic project intelligence.',
    placeholder: 'Ask MINEIQ Industry Intelligence…',
    icon: Globe2,
    starters: [
      {
        id: 'ind-tanzania',
        title: 'Tanzanian and regional sector outlook',
        summary: 'Gold, graphite, critical minerals and infrastructure',
        prompt:
          'Provide a strategic briefing on Tanzanian and East African mining sector developments across gold, graphite and critical minerals, highlighting infrastructure and regulatory themes.',
      },
      {
        id: 'ind-commodities',
        title: 'Commodity market and value-chain dynamics',
        summary: 'Supply, processing bottlenecks and demand drivers',
        prompt:
          'Analyse global supply, demand and processing value-chain dynamics for battery-grade graphite and gold, distinguishing established fundamentals from metrics requiring live market verification.',
      },
      {
        id: 'ind-projects',
        title: 'Strategic project intelligence brief',
        summary: 'Regional benchmarking across logistics and readiness',
        prompt:
          'Build a project intelligence framework to benchmark competing East African mining projects across jurisdiction risk, power and logistics access, and development readiness.',
      },
    ],
  },
] as const

const LEGACY_ENV_ALIAS: Record<string, WorkspaceEnvironmentKey> = {
  auto: 'general',
  general: 'general',
  academy: 'academy',
  engineering: 'engineering',
  consultancy: 'consultancy',
  data: 'data-intelligence',
  'data-intelligence': 'data-intelligence',
  research: 'research',
  industry: 'industry-intelligence',
  'industry-intelligence': 'industry-intelligence',
}

/**
 * Strictly validates and normalizes any environment value against the canonical allowlist.
 * Unrecognized or untrusted strings safely fall back to 'general'.
 */
export function normalizeWorkspaceEnvironment(
  value: unknown,
): WorkspaceEnvironmentKey {
  if (typeof value !== 'string') return 'general'
  const cleaned = value.trim().toLowerCase()
  return LEGACY_ENV_ALIAS[cleaned] ?? 'general'
}

export function getWorkspaceEnvironmentConfig(
  value: unknown,
): WorkspaceEnvironmentConfig | null {
  const key = normalizeWorkspaceEnvironment(value)
  if (key === 'general') return null
  return WORKSPACE_ENVIRONMENTS.find((env) => env.key === key) ?? null
}
