import {
  COMMODITIES,
  JURISDICTIONS,
  SPECIALISTS,
  type Specialist,
} from '@/config/specialists'

/**
 * Deterministic intake analysis for the Intelligence Workspace.
 *
 * This is NOT the AI engine. It is a transparent, rule-based pre-router that
 * runs in the browser: it detects disciplines, jurisdiction, commodity and
 * stated quantities, and lists what information a specialist would need.
 * The AI orchestration layer (PLAN.md, milestone 4) consumes this result as
 * routing hints and replaces nothing here — it is also useful as a guardrail.
 */

export interface SpecialistMatch {
  specialist: Specialist
  score: number
  matched: string[]
}

export interface StatedQuantity {
  value: number
  unit: string
  raw: string
}

export type QueryKind = 'problem' | 'calculation' | 'regulatory' | 'concept'

export interface IntakeResult {
  matches: SpecialistMatch[]
  primary: SpecialistMatch | null
  multidisciplinary: boolean
  jurisdiction: string | null
  commodity: string | null
  quantities: StatedQuantity[]
  kind: QueryKind
  safetyCritical: boolean
  missing: string[]
  edse: boolean
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function containsTerm(text: string, term: string): boolean {
  return new RegExp(
    `(^|[^a-z0-9])${escape(term.toLowerCase())}([^a-z0-9]|$)`,
  ).test(text)
}

const PROBLEM_TERMS = [
  'dropped',
  'drop',
  'decline',
  'declining',
  'decreased',
  'fell',
  'failure',
  'failed',
  'failing',
  'poor',
  'low',
  'high',
  'problem',
  'issue',
  'why',
  'cause',
  'increase in',
  'losing',
  'loss',
  'not meeting',
  'below target',
  'behind',
  'excessive',
  'unstable',
  'collapse',
]
const CALC_TERMS = [
  'calculate',
  'compute',
  'how many',
  'how much',
  'estimate',
  'what is the',
  'formula',
]
const REG_TERMS = [
  'licence',
  'license',
  'permit',
  'law',
  'legal',
  'regulation',
  'regulator',
  'statutory',
  'act',
  'royalty',
  'compliance',
]

const UNIT_PATTERN =
  /(\d+(?:[.,]\d+)?)\s?(mm|m3\/s|m³\/s|m\/s|m3|m³|km|m|t\/h|tph|tpd|t|kt|mt|g\/t|ppm|%|kg\/m3|kg\/t|kg|kw|mw|kpa|mpa|bar|l\/s|m3\/h|°c|degc|hours|hrs|h|days|shifts|usd|\$)(?![a-z])/gi

export function analyseQuery(
  input: string,
  selectedSpecialistId?: string,
): IntakeResult {
  const text = input.toLowerCase()

  const matches: SpecialistMatch[] = SPECIALISTS.map((specialist) => {
    const matched = specialist.keywords.filter((k) => containsTerm(text, k))
    // Multi-word and discipline-defining keywords are more specific, so weigh them higher.
    const score = matched.reduce(
      (acc, k) =>
        acc + (k.includes(' ') || specialist.strong?.includes(k) ? 2 : 1),
      0,
    )
    return { specialist, score, matched }
  })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)

  let primary = matches[0] ?? null
  if (selectedSpecialistId) {
    const chosen = SPECIALISTS.find((s) => s.id === selectedSpecialistId)
    if (chosen) {
      primary = matches.find((m) => m.specialist.id === chosen.id) ?? {
        specialist: chosen,
        score: 0,
        matched: [],
      }
    }
  }

  const jurisdiction = JURISDICTIONS.find((j) => containsTerm(text, j)) ?? null
  const commodity = COMMODITIES.find((c) => containsTerm(text, c)) ?? null

  const quantities: StatedQuantity[] = []
  for (const m of input.matchAll(UNIT_PATTERN)) {
    const value = Number(m[1].replace(',', '.'))
    if (Number.isFinite(value))
      quantities.push({ value, unit: m[2], raw: m[0].trim() })
  }

  const isRegulatory = REG_TERMS.some((t) => containsTerm(text, t))
  const isProblem = PROBLEM_TERMS.some((t) => containsTerm(text, t))
  const isCalc = CALC_TERMS.some((t) => text.includes(t))
  const kind: QueryKind = isRegulatory
    ? 'regulatory'
    : isProblem
      ? 'problem'
      : isCalc
        ? 'calculation'
        : 'concept'

  const relevant = primary
    ? [primary, ...matches.filter((m) => m !== primary).slice(0, 1)]
    : []
  const safetyCritical = relevant.some((m) => m.specialist.safetyCritical)

  const missing: string[] = []
  if ((kind === 'regulatory' || safetyCritical) && !jurisdiction) {
    missing.push(
      'Project country / jurisdiction — requirements differ by country and are not inferred from your location',
    )
  }
  if (primary && (kind === 'problem' || kind === 'calculation')) {
    missing.push(...primary.specialist.intake)
  }
  if (kind === 'problem') {
    missing.push('When the change started, and what else changed at that time')
  }

  return {
    matches,
    primary,
    multidisciplinary: matches.filter((m) => m.score >= 2).length > 1,
    jurisdiction,
    commodity,
    quantities,
    kind,
    safetyCritical,
    missing: Array.from(new Set(missing)),
    edse: kind === 'problem' && primary !== null,
  }
}

export const KIND_LABEL: Record<QueryKind, string> = {
  problem: 'Operational problem — EDSE diagnosis',
  calculation: 'Calculation request',
  regulatory: 'Regulatory / jurisdictional question',
  concept: 'Knowledge or concept question',
}
