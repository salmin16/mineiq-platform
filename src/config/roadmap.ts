/** Product roadmap shown in-app. Keep in sync with PLAN.md at the project root. */
export interface Milestone {
  n: number
  title: string
  outcome: string
  items: string[]
  state: 'done' | 'next' | 'planned'
}

export const MILESTONES: Milestone[] = [
  {
    n: 1,
    title: 'Product surface and engineering calculators',
    outcome:
      'The branded platform, navigation, dashboard and the first working tools.',
    items: [
      'Landing page and app shell',
      'Six environment overviews',
      'Six deterministic engineering calculators with CSV export',
      'Browser-side CSV analysis',
      'Rule-based intake and specialist pre-routing',
    ],
    state: 'done',
  },
  {
    n: 2,
    title: 'Accounts, onboarding and roles',
    outcome:
      'Sign up, sign in, email verification, password reset and role-based access.',
    items: [
      'Sign up / sign in / reset screens',
      'Onboarding: discipline, experience level, country of interest, units',
      'Account categories and roles; admin roles never self-assigned',
      'Profile and settings',
    ],
    state: 'next',
  },
  {
    n: 3,
    title: 'Data foundation, projects and history',
    outcome:
      'Persistent projects, saved calculations, analyses and conversation history.',
    items: [
      'Relational schema with migrations',
      'Projects with jurisdiction, commodity, method, stage',
      'Server-side authorisation on every query; tenant isolation',
      'Audit log',
    ],
    state: 'planned',
  },
  {
    n: 4,
    title: 'Central intelligence engine',
    outcome:
      'Active MINEIQ Intelligence Engine (mineiq-analyse) powering live synthesis across the Intelligence Workspace and all six environments.',
    items: [
      'Live Supabase Edge Function synthesis (mineiq-analyse) active in all environments',
      'Specialist routing seeded by the intake rules and environment context',
      'Planned: persistent multi-turn follow-ups and streaming responses',
      'Planned: token, cost and usage tracking with rate limits',
    ],
    state: 'done',
  },
  {
    n: 5,
    title: 'Knowledge base and Research',
    outcome:
      'Retrieval over attributed sources with citations that are never invented.',
    items: [
      'Document ingestion, extraction and chunking',
      'Embeddings and vector retrieval',
      'Jurisdiction-aware source registry',
      'Citation display with source context',
    ],
    state: 'planned',
  },
  {
    n: 6,
    title: 'Engineering and EDSE',
    outcome: 'Structured diagnosis from problem definition to verification.',
    items: [
      'Ten-step EDSE workflow',
      'Five Whys, fishbone, fault tree, FMEA, risk matrix',
      'Evidence classification: confirmed → unsupported',
      'Calculator library expansion',
    ],
    state: 'planned',
  },
  {
    n: 7,
    title: 'Data Intelligence at scale',
    outcome: 'Secure uploads, richer formats, saved analyses and reports.',
    items: [
      'Private file storage with ownership',
      'XLSX, PDF, DOCX extraction',
      'Analysis history per project',
      'Downloadable reports',
    ],
    state: 'planned',
  },
  {
    n: 8,
    title: 'Academy and Consultancy',
    outcome:
      'Courses, quizzes, progress tracking and draft professional deliverables.',
    items: [
      'Courses, modules, lessons, quizzes',
      'Progress and completion records',
      'Assessment workflows and report builder',
      'PDF / DOCX / XLSX export with “preliminary” labelling',
    ],
    state: 'planned',
  },
  {
    n: 9,
    title: 'Industry Intelligence',
    outcome:
      'Attributed news and time-stamped market observations from real providers.',
    items: [
      'News source integrations',
      'Commodity data provider integration',
      'Interest filters by commodity, country and topic',
    ],
    state: 'planned',
  },
  {
    n: 10,
    title: 'Administration and commercial readiness',
    outcome:
      'Manage users, knowledge, specialists and usage; entitlements ready for plans.',
    items: [
      'Admin dashboard, user and role management',
      'Knowledge management',
      'Usage analytics and system monitoring',
      'Configurable subscriptions and entitlements (inactive until agreed)',
    ],
    state: 'planned',
  },
  {
    n: 11,
    title: 'Quality, security and global readiness',
    outcome: 'Release candidate for controlled production use.',
    items: [
      'Security and access-control testing',
      'Accessibility and mobile testing',
      'Multilingual interface (Swahili, French, Spanish, Portuguese, Arabic)',
      'SI / Imperial unit preference',
      'Backup, retention and account deletion',
    ],
    state: 'planned',
  },
]
