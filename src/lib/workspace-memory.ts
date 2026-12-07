import type { IntakeResult } from '@/lib/intake'
import type { ConversationSession } from '@/lib/workspace-sessions'
import { sanitizeSharedText } from '@/lib/workspace-share'

export type SupportedLanguageCode = 'en' | 'sw' | 'fr' | 'es' | 'pt'

export interface DetectedLanguage {
  code: SupportedLanguageCode
  label: string
  bilingualMiningMix: boolean
}

export interface AdaptiveUserMemory {
  preferredLanguage: string
  languageCode: SupportedLanguageCode
  bilingualMiningMix: boolean
  communicationTone: string
  recurringInterests: string[]
  recentSessionSummaries: string[]
}

const SWAHILI_MARKERS =
  /\b(habari|shikamoo|mambo|tafadhali|naomba|ninaomba|nieleze|eleza|kuhusu|uchimbaji|madini|mgodi|migodi|dhahabu|shaba|mwamba|miamba|mlipuko|baruti|hewa|usalama|sheria|leseni|maji|pampu|hesabu|jinsi|gani|kwa\s+nini|nini|vipi|asante|sawa|ndiyo|hapana|katika|kwenye|lakini|pia|zaidi|kazi|eneo|shimo|handaki|mchakato|uchenjuaji|tathmini|mbinu|hatua|vifaa|tunaweza|tunataka|je|hii|hiyo|hapa|pale|kwa|na|ya|wa|za|la|cha|vya)\b/gi

const SWAHILI_STRONG_MARKERS =
  /\b(habari|tafadhali|naomba|ninaomba|nieleze|eleza|kuhusu|uchimbaji|madini|mgodi|migodi|dhahabu|mlipuko|baruti|uchenjuaji|tathmini|usalama|sheria|leseni|handaki|miamba|jinsi|gani|kwa\s+nini|asante|tunaweza|mbinu|hatua)\b/gi

const FRENCH_STRONG_MARKERS =
  /\b(bonjour|merci|comment|pourquoi|expliquer|exploitation|minière|forage|dynamitage|sécurité|traitement|minerai|calculer|paramètres|réglementation|veuillez|pouvez-vous|quelle|quels)\b/gi

const SPANISH_STRONG_MARKERS =
  /\b(hola|gracias|por\s+favor|explica|minería|voladura|perforación|seguridad|ventilación|geotecnia|cálculo|regulación|cómo|cuál|cuáles|podemos)\b/gi

const PORTUGUESE_STRONG_MARKERS =
  /\b(olá|obrigado|obrigada|por\s+favor|mineração|desmonte|perfuração|segurança|ventilação|minério|cálculo|regulamentação|como|qual|quais|podemos)\b/gi

const ENGLISH_MINING_TERMS =
  /\b(powder factor|burden|spacing|fragmentation|stope|ventilation|flotation|cyanide|cil|cip|tailings|haulage|lhd|rockbolt|rmr|dewatering|grade|recovery|bench|anfo|emulsion|cut-off)\b/i

const INTEREST_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  {
    label: 'Drilling and blasting',
    pattern:
      /\b(blast|blasting|powder factor|burden|spacing|fragmentation|explosive|anfo|emulsion|detonator|bench|toe|drill|mlipuko|baruti|ulipuaji|uchimbaji wa mashimo)\b/i,
  },
  {
    label: 'Underground ventilation and air quality',
    pattern:
      /\b(ventilation|airflow|fan|diesel|dpm|methane|dust|heat stress|cooling|airway|velocity|hewa|mzunguko wa hewa|vumbi|joto)\b/i,
  },
  {
    label: 'Mineral processing and metallurgy',
    pattern:
      /\b(recovery|mill|flotation|cil|cip|leach|cyanide|tailings|grind|crusher|metallurg|concentrate|reagent|grade|uchenjuaji|dhahabu|shaba|mtambo|kemikali)\b/i,
  },
  {
    label: 'Geotechnical engineering and rock mechanics',
    pattern:
      /\b(geotech|rock mechanics|ground support|rockbolt|stope|slope|rmr|q-system|seismic|subsidence|backfill|paste fill|pillar|mwamba|miamba|nguzo|handaki|mteremko)\b/i,
  },
  {
    label: 'Mine planning, haulage and production',
    pattern:
      /\b(mine plan|haulage|lhd|truck|hoist|shaft|decline|development|schedule|cut-off|open pit|dilution|production|fleet|availability|mpango wa mgodi|usafirishaji|uzalishaji|shimo)\b/i,
  },
  {
    label: 'Mine dewatering and hydrogeology',
    pattern:
      /\b(pump|dewatering|hydrogeolog|inflow|sump|groundwater|discharge head|pipeline|pampu|maji|mifereji)\b/i,
  },
  {
    label: 'Mining law, permitting and compliance',
    pattern:
      /\b(licence|license|permit|royalty|regulation|compliance|statutory|gistm|closure|environmental|legislation|esg|sheria|leseni|kibali|mazingira|mrabaha)\b/i,
  },
]

function countMatches(text: string, regex: RegExp): number {
  const matches = text.match(regex)
  return matches ? matches.length : 0
}

export function detectPreferredLanguage(
  currentPrompt: string,
  sessions: ConversationSession[] = [],
): DetectedLanguage {
  const cleanPrompt = currentPrompt.trim()
  const evaluate = (sample: string): DetectedLanguage | null => {
    const swStrong = countMatches(sample, SWAHILI_STRONG_MARKERS)
    const swAll = countMatches(sample, SWAHILI_MARKERS)
    if (swStrong >= 1 || swAll >= 3) {
      return {
        code: 'sw',
        label: 'Swahili',
        bilingualMiningMix: ENGLISH_MINING_TERMS.test(sample),
      }
    }

    const frStrong = countMatches(sample, FRENCH_STRONG_MARKERS)
    if (frStrong >= 2) {
      return { code: 'fr', label: 'French', bilingualMiningMix: false }
    }

    const esStrong = countMatches(sample, SPANISH_STRONG_MARKERS)
    if (esStrong >= 2) {
      return { code: 'es', label: 'Spanish', bilingualMiningMix: false }
    }

    const ptStrong = countMatches(sample, PORTUGUESE_STRONG_MARKERS)
    if (ptStrong >= 2) {
      return { code: 'pt', label: 'Portuguese', bilingualMiningMix: false }
    }

    return null
  }

  // Always prioritize the user's active prompt language
  const direct = evaluate(cleanPrompt)
  if (direct) return direct

  // Only inherit prior session language when the current prompt is very short/ambiguous
  if (cleanPrompt.split(/\s+/).length <= 3 && sessions.length > 0) {
    const recentUserText = sessions
      .slice(0, 3)
      .flatMap((s) => s.messages.filter((m) => m.role === 'user').slice(-2))
      .map((m) => m.content)
      .join(' ')
    const inherited = evaluate(recentUserText)
    if (inherited) return inherited
  }

  return {
    code: 'en',
    label: 'English',
    bilingualMiningMix: false,
  }
}

export function detectCommunicationTone(
  currentPrompt: string,
  sessions: ConversationSession[] = [],
): string {
  const recentUserPrompts = [
    currentPrompt,
    ...sessions
      .slice(0, 4)
      .flatMap((s) => s.messages.filter((m) => m.role === 'user').slice(-2))
      .map((m) => m.content),
  ]
    .map((t) => t.trim())
    .filter(Boolean)

  const combined = recentUserPrompts.join(' ')
  const avgWords =
    recentUserPrompts.reduce((sum, t) => sum + t.split(/\s+/).length, 0) /
    Math.max(1, recentUserPrompts.length)

  const hasWarmGreeting =
    /\b(habari|mambo|hello|hi|hey|good morning|good afternoon|please|tafadhali|naomba|thanks|asante|bonjour|hola)\b/i.test(
      combined,
    )
  const hasDetailedParameters =
    /\d+(?:\.\d+)?\s*(?:m|mm|cm|t|kt|mt|g\/t|kg\/m3|m3\/s|kpa|mpa|kw|%|hrs?|tpd|tph)\b/i.test(
      combined,
    )

  if (hasDetailedParameters && avgWords >= 16) {
    return 'Formal, data-driven and technical'
  }
  if (hasWarmGreeting) {
    return 'Warm, conversational and practically grounded'
  }
  if (avgWords <= 11) {
    return 'Concise, direct and operational'
  }
  return 'Clear, balanced and engineering-focused'
}

export function detectRecurringMiningInterests(
  sessions: ConversationSession[],
  currentPrompt = '',
): string[] {
  const scores = new Map<string, number>()

  if (currentPrompt.trim()) {
    for (const { label, pattern } of INTEREST_PATTERNS) {
      if (pattern.test(currentPrompt)) {
        scores.set(label, (scores.get(label) ?? 0) + 4)
      }
    }
  }

  sessions.slice(0, 8).forEach((session, idx) => {
    const weight = (session.pinned ? 3 : 1) + Math.max(1, 6 - idx)
    const corpus = [
      session.title,
      ...session.messages
        .filter((m) => m.role === 'user')
        .slice(-3)
        .map((m) => m.content),
    ].join(' ')

    for (const { label, pattern } of INTEREST_PATTERNS) {
      if (pattern.test(corpus)) {
        scores.set(label, (scores.get(label) ?? 0) + weight)
      }
    }
  })

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([label]) => label)
}

export function buildAdaptiveUserMemory(params: {
  currentPrompt: string
  sessions: ConversationSession[]
  activeSessionId?: string | null
}): AdaptiveUserMemory {
  const language = detectPreferredLanguage(params.currentPrompt, params.sessions)
  const communicationTone = detectCommunicationTone(
    params.currentPrompt,
    params.sessions,
  )
  const recurringInterests = detectRecurringMiningInterests(
    params.sessions,
    params.currentPrompt,
  )

  // Compact, sanitized summaries of recent conversations (excluding the current active session)
  const recentSessionSummaries = params.sessions
    .filter((s) => s.id !== params.activeSessionId && s.messages.length > 0)
    .slice(0, 4)
    .map((session) => {
      const cleanTitle = sanitizeSharedText(session.title).slice(0, 70)
      const lastUser = [...session.messages]
        .reverse()
        .find((m) => m.role === 'user' && !m.error)
      const snippet = lastUser
        ? sanitizeSharedText(lastUser.content).slice(0, 110)
        : ''
      return snippet && snippet.toLowerCase() !== cleanTitle.toLowerCase()
        ? `${cleanTitle} — ${snippet}`
        : cleanTitle
    })
    .filter(Boolean)

  return {
    preferredLanguage: language.label,
    languageCode: language.code,
    bilingualMiningMix: language.bilingualMiningMix,
    communicationTone,
    recurringInterests,
    recentSessionSummaries,
  }
}

export function buildDynamicFollowUpPrompts(params: {
  userPrompt: string
  assistantReply?: string
  intake: IntakeResult
  jurisdiction: string | null
  languageCode: SupportedLanguageCode
  recurringInterests?: string[]
}): string[] {
  const corpus = `${params.userPrompt} ${params.assistantReply ?? ''}`
  const place = params.jurisdiction

  if (params.languageCode === 'sw') {
    if (
      /\b(blast|blasting|powder factor|burden|spacing|fragmentation|explosive|anfo|mlipuko|baruti|ulipuaji)\b/i.test(
        corpus,
      )
    ) {
      return [
        'Tengeneza jedwali la kulinganisha burden, spacing na powder factor kwa mwamba huu',
        'Ni vipimo gani vya uwanjani vya kukagua kabla ya kubadilisha mzigo wa baruti?',
        'Eleza hatua za usalama na uhakiki wa mhandisi kabla ya ulipuaji',
      ]
    }
    if (
      /\b(ventilation|airflow|fan|diesel|methane|dust|hewa|vumbi|joto)\b/i.test(
        corpus,
      )
    ) {
      return [
        'Kokotoa mahitaji ya mtiririko wa hewa kwa vifaa vya dizeli na wafanyakazi',
        'Linganisha chaguo za feni na njia za kupunguza upotevu wa shinikizo',
        'Orodhesha ukaguzi wa usalama wa hewa na gesi za hatari chini ya ardhi',
      ]
    }
    if (
      /\b(recovery|mill|flotation|cil|cip|leach|cyanide|tailings|grind|grade|uchenjuaji|dhahabu|mtambo)\b/i.test(
        corpus,
      )
    ) {
      return [
        'Chambua sababu kuu zinazoshusha recovery na vipimo vya maabara vya kuanza navyo',
        'Linganisha mabadiliko ya ukubwa wa kusaga (P80) na matumizi ya kemikali kwenye jedwali',
        'Pendekeza hatua za haraka za kuimarisha utendaji wa mtambo na usalama wa tailings',
      ]
    }
    if (
      /\b(geotech|rock|support|stope|slope|pillar|mwamba|miamba|handaki|nguzo)\b/i.test(
        corpus,
      )
    ) {
      return [
        'Orodhesha vigezo muhimu vya mwamba (RMR/Q) vya kupima kwenye eneo husika',
        'Linganisha mifumo ya ground support na gharama zake za utekelezaji',
        'Eleza hatua za ufuatiliaji wa uthabiti na uthibitisho wa mhandisi mwenye sifa',
      ]
    }
    if (
      params.intake.kind === 'regulatory' ||
      /\b(sheria|leseni|kibali|mazingira|mrabaha|licence|permit|compliance)\b/i.test(
        corpus,
      )
    ) {
      const jur = place ? ` nchini ${place}` : ''
      return [
        `Ainisha hatua kuu za kupata vibali na mamlaka husika${jur}`,
        'Fupisha masharti ya mazingira, usalama na taarifa za kisheria',
        'Andaa orodha ya nyaraka muhimu zinazohitajika kwa ukaguzi wa kisheria',
      ]
    }
    if (params.intake.edse) {
      return [
        'Orodhesha vipimo vya kwanza vya uwanjani na kumbukumbu za mgodi za kukusanya',
        'Linganisha suluhu za muda mfupi na za kudumu za kihandisi katika jedwali',
        'Eleza hatua za uhakiki wa usalama kabla ya kutekeleza mabadiliko',
      ]
    }
    return [
      'Fupisha mambo makuu ya kihandisi na vipaumbele katika jedwali fupi',
      'Linganisha mbinu bora za utekelezaji pamoja na faida na changamoto zake',
      'Bainisha taarifa za mgodi zinazokosekana ambazo zitaboresha tathmini hii',
    ]
  }

  if (params.languageCode === 'fr') {
    return [
      'Résumer les points techniques essentiels et paramètres SI dans un tableau',
      'Comparer les options opérationnelles à court et long terme avec leurs compromis',
      'Lister les mesures de terrain et vérifications de sécurité prioritaires',
    ]
  }

  if (params.languageCode === 'es') {
    return [
      'Resumir los puntos clave de ingeniería y parámetros SI en una tabla',
      'Comparar opciones operativas a corto y largo plazo con sus ventajas y riesgos',
      'Enumerar las mediciones de campo y verificaciones de seguridad prioritarias',
    ]
  }

  if (params.languageCode === 'pt') {
    return [
      'Resumir os principais pontos de engenharia e parâmetros SI em uma tabela',
      'Comparar opções operacionais de curto e longo prazo com seus trade-offs',
      'Listar as medições de campo e verificações de segurança prioritárias',
    ]
  }

  // English context-aware domain follow-ups
  if (
    /\b(blast|blasting|powder factor|burden|spacing|fragmentation|explosive|anfo|emulsion|bench|toe|drill)\b/i.test(
      corpus,
    )
  ) {
    return [
      'Build a sensitivity table across burden, spacing and powder factor for this rock type',
      'List priority bench measurements and drill logs to check before adjusting charge weight',
      'Outline flyrock, vibration and competent-person verification checks before blasting',
    ]
  }
  if (
    /\b(ventilation|airflow|fan|diesel|dpm|methane|dust|heat stress|cooling|airway)\b/i.test(
      corpus,
    )
  ) {
    return [
      'Calculate required airflow dilution for the active diesel fleet and heading cross-section',
      'Compare fan duty upgrades against airway resistance reductions in a table',
      'Outline underground gas, dust and ventilation verification checks before execution',
    ]
  }
  if (
    /\b(recovery|mill|flotation|cil|cip|leach|cyanide|tailings|grind|crusher|concentrate|reagent|grade)\b/i.test(
      corpus,
    )
  ) {
    return [
      'Rank the most likely metallurgical drivers of recovery loss and lab checks to run first',
      'Compare grind size (P80), residence time and reagent trade-offs in a table',
      'Outline plant mass-balance reconciliation and tailings compliance checks',
    ]
  }
  if (
    /\b(geotech|rock mechanics|ground support|rockbolt|stope|slope|rmr|q-system|seismic|backfill|pillar)\b/i.test(
      corpus,
    )
  ) {
    return [
      'List priority rock-mass mapping and instrumentation inputs (RMR/Q) to confirm stability',
      'Compare primary and secondary ground support options with installation trade-offs',
      'Outline geotechnical sign-off and trigger action response checks before mining',
    ]
  }
  if (
    /\b(pump|dewatering|hydrogeolog|inflow|sump|groundwater|discharge head|pipeline)\b/i.test(
      corpus,
    )
  ) {
    return [
      'Size pump duty, total dynamic head and standby redundancy across peak inflow scenarios',
      'Compare sump staging, pipe friction losses and power consumption in a table',
      'List hydrogeological monitoring and emergency inundation controls to verify on site',
    ]
  }
  if (
    /\b(mine plan|haulage|lhd|truck|hoist|shaft|decline|development|schedule|cut-off|open pit|dilution|fleet)\b/i.test(
      corpus,
    )
  ) {
    return [
      'Identify the primary haulage or development bottleneck and cycle-time levers to test',
      'Compare production, dilution and unit-cost trade-offs in a structured table',
      'List mine-to-mill reconciliation inputs needed to tighten the schedule estimate',
    ]
  }
  if (params.intake.kind === 'regulatory') {
    const suffix = place ? ` in ${place}` : ''
    return [
      `Outline the primary permitting stages and statutory authorities${suffix}`,
      'Summarise core environmental, safety and reporting obligations',
      'Provide a document checklist typically required for regulatory review',
    ]
  }
  if (params.intake.edse) {
    return [
      'List the top field measurements and site logs to collect first',
      'Compare short-term containment and permanent engineering options in a table',
      'Outline safety verification checks before implementing changes',
    ]
  }
  if (params.intake.kind === 'calculation') {
    return [
      'Show a compact sensitivity table across typical SI parameter ranges',
      'List the key engineering assumptions and validity limits to check',
      'Explain how field measurements are reconciled against this design estimate',
    ]
  }

  return [
    'Summarise the core engineering takeaways in a structured table',
    'Compare practical implementation options and operational trade-offs',
    'Highlight critical assumptions and site inputs that would refine this brief',
  ]
}
