import type { ConversationSession } from '@/lib/workspace-sessions'

export type MiningTheme =
  | 'blasting'
  | 'ventilation'
  | 'processing'
  | 'geotechnical'
  | 'planning'
  | 'dewatering'
  | 'regulatory'
  | 'general'

const THEME_PATTERNS: Array<{ theme: Exclude<MiningTheme, 'general'>; pattern: RegExp }> = [
  {
    theme: 'blasting',
    pattern:
      /\b(blast|blasting|powder factor|burden|spacing|fragmentation|explosive|anfo|emulsion|detonator|bench|toe|drill|mlipuko|baruti|ulipuaji)\b/i,
  },
  {
    theme: 'ventilation',
    pattern:
      /\b(ventilation|airflow|fan|diesel|dpm|methane|dust|heat stress|cooling|airway|velocity|hewa|vumbi|joto)\b/i,
  },
  {
    theme: 'processing',
    pattern:
      /\b(recovery|mill|flotation|cil|cip|leach|cyanide|tailings|grind|crusher|metallurg|concentrate|reagent|grade|uchenjuaji|dhahabu|shaba|mtambo)\b/i,
  },
  {
    theme: 'geotechnical',
    pattern:
      /\b(geotech|rock mechanics|ground support|rockbolt|stope|slope|rmr|q-system|seismic|subsidence|backfill|paste fill|pillar|mwamba|miamba|handaki|nguzo)\b/i,
  },
  {
    theme: 'planning',
    pattern:
      /\b(mine plan|haulage|lhd|truck|hoist|shaft|decline|development|schedule|cut-off|open pit|dilution|production|fleet|availability|usafirishaji|uzalishaji|shimo)\b/i,
  },
  {
    theme: 'dewatering',
    pattern:
      /\b(pump|dewatering|hydrogeolog|inflow|sump|groundwater|discharge head|pipeline|pampu|maji)\b/i,
  },
  {
    theme: 'regulatory',
    pattern:
      /\b(licence|license|permit|royalty|regulation|compliance|statutory|gistm|closure|environmental|legislation|esg|sheria|leseni|kibali|mazingira|mrabaha)\b/i,
  },
]

export function detectRecentMiningTheme(
  sessions: ConversationSession[],
): MiningTheme {
  if (sessions.length === 0) return 'general'

  const scores = new Map<MiningTheme, number>()
  const recentSessions = sessions.slice(0, 6)

  recentSessions.forEach((session, idx) => {
    const recencyWeight = Math.max(1, 6 - idx)
    const corpus = [
      session.title,
      ...session.messages
        .filter((m) => m.role === 'user')
        .slice(-3)
        .map((m) => m.content),
    ].join(' ')

    for (const { theme, pattern } of THEME_PATTERNS) {
      if (pattern.test(corpus)) {
        scores.set(theme, (scores.get(theme) ?? 0) + recencyWeight)
      }
    }
  })

  let bestTheme: MiningTheme = 'general'
  let bestScore = 0
  for (const [theme, score] of scores.entries()) {
    if (score > bestScore) {
      bestTheme = theme
      bestScore = score
    }
  }

  return bestTheme
}

const THEME_NEW_CHAT_PROMPTS: Record<MiningTheme, readonly string[]> = {
  blasting: [
    'Ready for your next drilling and blasting design check?',
    'Let us sharpen fragmentation, burden or powder factor next.',
    'What bench geometry or blast performance question is on deck?',
  ],
  ventilation: [
    'Ready to evaluate airflow, fan duty or underground air quality?',
    'What ventilation network or diesel dilution challenge is next?',
    'Let us review your next underground airway and safety check.',
  ],
  processing: [
    'What recovery, grind or plant reconciliation question is next?',
    'Ready to diagnose circuit performance and metallurgical trade-offs?',
    'Let us examine feed grade, reagents or tailings performance next.',
  ],
  geotechnical: [
    'Ready to assess ground conditions, stope stability or support design?',
    'What rock mechanics or slope stability decision shall we tackle?',
    'Let us review rock mass parameters and excavation risk next.',
  ],
  planning: [
    'Where is the next bottleneck in your mine plan or haulage cycle?',
    'Ready to optimise production, dilution or development advance?',
    'What scheduling, fleet utilisation or cut-off question is next?',
  ],
  dewatering: [
    'Ready to size pumping head, inflow control or sump capacity?',
    'What dewatering or hydrogeological challenge shall we solve next?',
    'Let us evaluate pump efficiency and water management next.',
  ],
  regulatory: [
    'Which jurisdictional permitting or compliance question is next?',
    'Ready to review statutory obligations, closure or governance standards?',
    'Let us map the regulatory requirements for your next project step.',
  ],
  general: [
    'What mining engineering or operational challenge shall we tackle?',
    'Ready to turn site data into a clear engineering decision?',
    'Bring your next operational, technical or planning question.',
  ],
}

const INITIAL_SUBTITLES: Record<MiningTheme, string> = {
  blasting:
    'Ready to continue your drilling and blasting work or start a new technical brief.',
  ventilation:
    'Ready to continue your ventilation and safety checks or start a new investigation.',
  processing:
    'Ready to continue your mineral processing and recovery work or explore a new challenge.',
  geotechnical:
    'Ready to continue your geotechnical and stability review or start a fresh assessment.',
  planning:
    'Ready to continue your mine planning and production work or tackle a new operational question.',
  dewatering:
    'Ready to continue your dewatering and water management analysis or explore a new brief.',
  regulatory:
    'Ready to continue your regulatory and compliance work or start a new technical inquiry.',
  general:
    'What operational challenge or engineering decision shall we tackle first?',
}

export interface WorkspaceGreeting {
  heading: string
  subtitle?: string
  theme: MiningTheme
}

export function buildWorkspaceGreeting(params: {
  userName?: string | null
  sessions: ConversationSession[]
  newChatCount: number
}): WorkspaceGreeting {
  const theme = detectRecentMiningTheme(params.sessions)
  const cleanName = params.userName?.trim() || ''

  // Initial login / workspace entry: warm personalized greeting + motivating mining line
  if (params.newChatCount === 0) {
    return {
      heading: cleanName ? `Welcome back, ${cleanName}` : 'Welcome back',
      subtitle: INITIAL_SUBTITLES[theme],
      theme,
    }
  }

  // Subsequent New chat clicks: concise, adaptive mining prompt driven by recent patterns
  const prompts = THEME_NEW_CHAT_PROMPTS[theme]
  const prompt = prompts[(params.newChatCount - 1) % prompts.length]
  return {
    heading: prompt,
    theme,
  }
}
