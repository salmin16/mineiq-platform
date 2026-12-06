import {
  BookOpenText,
  ChartColumnBig,
  FileSignature,
  Globe2,
  HardHat,
  Library,
  type LucideIcon,
} from 'lucide-react'

/**
 * The six MINEIQ environments. This is product configuration (not sample
 * data): it drives navigation, the landing page, the dashboard and the
 * environment overview screens. `status` describes how much of the
 * environment is live today, so the UI never implies a feature exists
 * before it does.
 */
export type EnvironmentId =
  'academy' | 'engineering' | 'data' | 'research' | 'consultancy' | 'industry'

export type EnvironmentStatus = 'live' | 'partial' | 'planned'

export interface EnvironmentCapability {
  title: string
  detail: string
  /** Whether this capability can be used in the product today. */
  live: boolean
}

export interface MineEnvironment {
  id: EnvironmentId
  code: string
  name: string
  shortName: string
  purpose: string
  summary: string
  icon: LucideIcon
  to:
    | '/app/academy'
    | '/app/engineering'
    | '/app/data'
    | '/app/research'
    | '/app/consultancy'
    | '/app/industry'
  status: EnvironmentStatus
  /** Roadmap milestone (see PLAN.md) where the core of this environment lands. */
  milestone: number
  capabilities: EnvironmentCapability[]
  coverage: string[]
}

export const ENVIRONMENTS: MineEnvironment[] = [
  {
    id: 'academy',
    code: '01',
    name: 'MINEIQ Academy',
    shortName: 'Academy',
    purpose: 'Mining education and learning',
    summary:
      'Structured courses and learning paths from mining fundamentals to professional practice, adapting depth to the learner’s level.',
    icon: BookOpenText,
    to: '/app/academy',
    status: 'partial',
    milestone: 8,
    capabilities: [
      {
        title: 'Live MINEIQ Intelligence synthesis',
        detail:
          'Concept explanations, worked derivations and study guides powered by mineiq-analyse.',
        live: true,
      },
      {
        title: 'Learning paths by discipline',
        detail: 'Beginner, intermediate, advanced and professional tracks.',
        live: false,
      },
      {
        title: 'Lessons with worked calculations',
        detail: 'Every worked example links to a live Engineering calculator.',
        live: false,
      },
      {
        title: 'Quizzes and assessments',
        detail: 'Question banks per module with attempt history.',
        live: false,
      },
      {
        title: 'Progress and completion records',
        detail: 'Per-user progress, notes and saved materials.',
        live: false,
      },
      {
        title: 'Mining terminology',
        detail: 'Searchable glossary of technical definitions.',
        live: false,
      },
    ],
    coverage: [
      'Mining fundamentals',
      'Exploration geology',
      'Surface mining',
      'Underground mining',
      'Mine planning and design',
      'Shaft sinking and development',
      'Drilling and blasting',
      'Rock mechanics and geotechnics',
      'Mine ventilation',
      'Mine surveying',
      'Dewatering and hydrogeology',
      'Mineral processing',
      'Extractive metallurgy',
      'Mining equipment',
      'Mine safety',
      'Environmental management',
      'Mineral economics',
      'Mine closure and rehabilitation',
      'Mining law and regulation',
    ],
  },
  {
    id: 'engineering',
    code: '02',
    name: 'MINEIQ Engineering',
    shortName: 'Engineering',
    purpose: 'Technical engineering intelligence',
    summary:
      'Deterministic engineering calculators and the EDSE diagnosis framework for real operational problems — with inputs, units, methods and warnings shown.',
    icon: HardHat,
    to: '/app/engineering',
    status: 'partial',
    milestone: 6,
    capabilities: [
      {
        title: 'Engineering calculators',
        detail:
          'Drilling and blasting, processing, ventilation, pumping, haulage and economics.',
        live: true,
      },
      {
        title: 'Live engineering synthesis and EDSE framing',
        detail:
          'Structured operational diagnosis, missing-evidence checks and trade-offs powered by mineiq-analyse.',
        live: true,
      },
      {
        title: 'Input validation and warnings',
        detail:
          'Unreasonable values are flagged against stated rules of thumb.',
        live: true,
      },
      {
        title: 'CSV export of calculations',
        detail: 'Inputs, method and results exported for your records.',
        live: true,
      },
      {
        title: 'EDSE problem diagnosis',
        detail:
          'Ten-step structured investigation with evidence classification.',
        live: false,
      },
      {
        title: 'Root-cause tools',
        detail: 'Five Whys, fishbone, fault tree, FMEA and risk matrices.',
        live: false,
      },
    ],
    coverage: [
      'Mine planning and design',
      'Underground mining',
      'Surface mining',
      'Drilling and blasting',
      'Geotechnical engineering',
      'Ventilation and occupational safety',
      'Mineral processing and metallurgy',
      'Infrastructure and operations',
    ],
  },
  {
    id: 'data',
    code: '03',
    name: 'MINEIQ Data Intelligence',
    shortName: 'Data Intelligence',
    purpose: 'Mining data analysis',
    summary:
      'Load a CSV of production, grade, equipment or cost records and get column profiling, data-quality flags, trends and outliers explained in plain language.',
    icon: ChartColumnBig,
    to: '/app/data',
    status: 'partial',
    milestone: 7,
    capabilities: [
      {
        title: 'CSV analysis in the browser',
        detail: 'Files are parsed locally and never leave your device.',
        live: true,
      },
      {
        title: 'Data-quality profiling',
        detail: 'Missing values, column types and non-numeric entries.',
        live: true,
      },
      {
        title: 'Trend and outlier detection',
        detail: 'Linear trend, period change and IQR-based anomalies.',
        live: true,
      },
      {
        title: 'Live operational data synthesis',
        detail:
          'Reconciliation guidance and KPI interpretation powered by mineiq-analyse.',
        live: true,
      },
      {
        title: 'Excel, PDF and DOCX ingestion',
        detail: 'Server-side extraction for richer file formats.',
        live: false,
      },
      {
        title: 'Saved analyses and reports',
        detail: 'Analysis history tied to projects.',
        live: false,
      },
    ],
    coverage: [
      'Daily production',
      'Shift reports',
      'Drilling and blasting records',
      'Equipment utilisation',
      'Maintenance records',
      'Ore grade',
      'Mill feed and recovery',
      'Tailings',
      'Water and fuel',
      'Ventilation measurements',
      'Development metres',
      'Safety incidents',
      'Sampling results',
    ],
  },
  {
    id: 'research',
    code: '04',
    name: 'MINEIQ Research',
    shortName: 'Research',
    purpose: 'Mining knowledge and evidence',
    summary:
      'Traceable research over a curated mining knowledge base: source discovery, literature summaries, evidence comparison and citations that are never invented.',
    icon: Library,
    to: '/app/research',
    status: 'partial',
    milestone: 5,
    capabilities: [
      {
        title: 'Live technical literature synthesis',
        detail:
          'Structured comparisons of standards, methods and technical evidence powered by mineiq-analyse.',
        live: true,
      },
      {
        title: 'Knowledge base retrieval',
        detail: 'Vector search over ingested, attributed source documents.',
        live: false,
      },
      {
        title: 'Citations with page context',
        detail: 'Title, issuer, date, link and the quoted passage.',
        live: false,
      },
      {
        title: 'Evidence comparison',
        detail:
          'Conflicting sources are shown side by side, not silently merged.',
        live: false,
      },
      {
        title: 'Jurisdiction-aware sources',
        detail: 'Official regulator sources prioritised per country.',
        live: false,
      },
      {
        title: 'Reference management',
        detail: 'Save, organise and export references.',
        live: false,
      },
    ],
    coverage: [
      'Mining engineering',
      'Mineral exploration',
      'Geology',
      'Mineral processing',
      'Mining economics',
      'Environmental management',
      'Occupational health and safety',
      'Mining legislation',
      'Automation and AI in mining',
      'Sustainable mining',
      'ASM',
      'Critical minerals',
      'Mine closure',
    ],
  },
  {
    id: 'consultancy',
    code: '05',
    name: 'MINEIQ Consultancy',
    shortName: 'Consultancy',
    purpose: 'Professional mining consultancy',
    summary:
      'Structured technical assessments and draft deliverables — scope, methodology, assumptions, findings and recommendations — clearly labelled as preliminary.',
    icon: FileSignature,
    to: '/app/consultancy',
    status: 'partial',
    milestone: 8,
    capabilities: [
      {
        title: 'Live preliminary advisory synthesis',
        detail:
          'Structured scopes of work, risk registers and draft briefing sections powered by mineiq-analyse.',
        live: true,
      },
      {
        title: 'Assessment workflows',
        detail: 'Technical audits, risk assessments, due diligence support.',
        live: false,
      },
      {
        title: 'Report builder',
        detail: 'Formal report structure with versioning and review status.',
        live: false,
      },
      {
        title: 'Export to PDF, DOCX and XLSX',
        detail: 'Professional deliverables for review.',
        live: false,
      },
      {
        title: 'Review and approval records',
        detail: 'Who reviewed what, and when.',
        live: false,
      },
    ],
    coverage: [
      'Preliminary technical assessments',
      'Feasibility study support',
      'Risk assessments',
      'Technical audits',
      'Shaft development assessments',
      'Production improvement studies',
      'Processing assessments',
      'Equipment selection',
      'Due diligence support',
    ],
  },
  {
    id: 'industry',
    code: '06',
    name: 'MINEIQ Industry Intelligence',
    shortName: 'Industry Intelligence',
    purpose: 'Global mining industry',
    summary:
      'Source-attributed news, commodity observations and regulatory developments, filtered by the commodities, countries and topics you follow.',
    icon: Globe2,
    to: '/app/industry',
    status: 'partial',
    milestone: 9,
    capabilities: [
      {
        title: 'Live industry and policy synthesis',
        detail:
          'Value-chain briefings, regulatory comparisons and operational trend analysis powered by mineiq-analyse.',
        live: true,
      },
      {
        title: 'Attributed news feeds',
        detail: 'Every item shows its publisher and publication date.',
        live: false,
      },
      {
        title: 'Time-stamped market observations',
        detail: 'Prices only from a connected data provider, with source.',
        live: false,
      },
      {
        title: 'Interest filters',
        detail: 'Commodities, countries and industry topics.',
        live: false,
      },
      {
        title: 'Events and careers',
        detail: 'Conferences, professional events and opportunities.',
        live: false,
      },
    ],
    coverage: [
      'Gold',
      'Copper',
      'Lithium',
      'Graphite',
      'Nickel',
      'Cobalt',
      'Uranium',
      'Gemstones',
      'Projects and exploration',
      'Technology and equipment',
      'Investment and mergers and acquisitions',
      'Policy and regulation',
      'Sustainability',
      'Mine safety',
    ],
  },
]

export function getEnvironment(id: EnvironmentId): MineEnvironment {
  const env = ENVIRONMENTS.find((e) => e.id === id)
  if (!env) throw new Error(`Unknown environment: ${id}`)
  return env
}

export const STATUS_LABEL: Record<EnvironmentStatus, string> = {
  live: 'Live',
  partial: 'Partly live',
  planned: 'In development',
}
