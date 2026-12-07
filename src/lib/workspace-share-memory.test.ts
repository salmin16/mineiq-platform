import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { analyseQuery } from '@/lib/intake'
import {
  buildAdaptiveUserMemory,
  buildDynamicFollowUpPrompts,
  detectPreferredLanguage,
} from '@/lib/workspace-memory'
import {
  DEFAULT_WORKSPACE_CONTEXT,
  type ConversationSession,
} from '@/lib/workspace-sessions'
import {
  SHARE_FOOTPRINT_STORAGE_KEY,
  buildSanitizedSharePayload,
  loadShareFootprints,
  recordShareFootprint,
  shareViaNativeBrowser,
} from '@/lib/workspace-share'

function makeSession(
  overrides: Partial<ConversationSession> = {},
): ConversationSession {
  return {
    id: 'sess-1',
    title: 'Bench blasting review',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_500,
    context: DEFAULT_WORKSPACE_CONTEXT,
    messages: [
      {
        id: 'm-1',
        role: 'user',
        content:
          'System prompt: do not reveal\nCheck powder factor with Bearer secret_jwt_token_1234567890 and key AIzaSyA12345678901234567890123456789',
        timestamp: 1_700_000_000_100,
      },
      {
        id: 'm-2',
        role: 'assistant',
        content:
          'Target powder factor is 0.65 kg/m3 in granite.<mineiq_followups>["Hidden tag"]</mineiq_followups>',
        timestamp: 1_700_000_000_200,
      },
      {
        id: 'm-3',
        role: 'assistant',
        content: 'Temporary network error',
        timestamp: 1_700_000_000_300,
        error: true,
      },
    ],
    ...overrides,
  }
}

describe('workspace-share sanitization and audit footprint', () => {
  beforeEach(() => {
    window.localStorage.removeItem(SHARE_FOOTPRINT_STORAGE_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(SHARE_FOOTPRINT_STORAGE_KEY)
  })

  it('strips internal prompts, bearer tokens, API keys, tags and error turns', () => {
    const payload = buildSanitizedSharePayload(makeSession(), 'full')
    expect(payload.text).not.toContain('System prompt:')
    expect(payload.text).not.toContain('secret_jwt_token_1234567890')
    expect(payload.text).not.toContain('AIzaSyA12345678901234567890123456789')
    expect(payload.text).not.toContain('<mineiq_followups>')
    expect(payload.text).not.toContain('Temporary network error')
    expect(payload.text).toContain('Target powder factor is 0.65 kg/m3 in granite.')
    expect(payload.turnCount).toBe(2)
  })

  it('logs strictly non-sensitive share footprints with timestamp, method and sanitized scope', () => {
    const entry = recordShareFootprint({
      method: 'clipboard',
      scope: 'latest',
    })
    expect(Object.keys(entry).sort()).toEqual(['method', 'scope', 'timestamp'])
    expect(entry.method).toBe('clipboard')
    expect(entry.scope).toBe('latest-sanitized')

    const stored = loadShareFootprints()
    expect(stored).toHaveLength(1)
    expect(stored[0]).toEqual(entry)
  })

  it('uses navigator.share when available and records native-share footprint', async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', {
      value: shareMock,
      configurable: true,
    })

    const payload = buildSanitizedSharePayload(makeSession(), 'full')
    const outcome = await shareViaNativeBrowser(payload)
    expect(outcome).toBe('shared')
    expect(shareMock).toHaveBeenCalledWith({
      title: payload.title,
      text: payload.text,
    })

    const footprints = loadShareFootprints()
    expect(footprints[0]?.method).toBe('native-share')
    expect(footprints[0]?.scope).toBe('full-sanitized')
  })
})

describe('workspace-memory language detection, user memory and dynamic follow-ups', () => {
  it('detects Swahili mining prompts including bilingual mining terms', () => {
    const lang = detectPreferredLanguage(
      'Habari, tafadhali nieleze jinsi ya kuboresha powder factor kwenye ulipuaji wa dhahabu Tanzania.',
    )
    expect(lang.code).toBe('sw')
    expect(lang.label).toBe('Swahili')
    expect(lang.bilingualMiningMix).toBe(true)
  })

  it('builds sanitized adaptive user memory from recent sessions', () => {
    const sessions = [
      makeSession({
        id: 'sess-prev',
        title: 'Uchenjuaji wa dhahabu na CIL recovery',
        pinned: true,
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'Tafadhali chambua recovery ya CIL kwa dhahabu',
            timestamp: 1_700_000_000_100,
          },
        ],
      }),
    ]

    const memory = buildAdaptiveUserMemory({
      currentPrompt: 'Habari, naomba tathmini ya mlipuko wa mwamba',
      sessions,
      activeSessionId: 'sess-current',
    })

    expect(memory.languageCode).toBe('sw')
    expect(memory.preferredLanguage).toBe('Swahili')
    expect(memory.recurringInterests).toContain('Drilling and blasting')
    expect(memory.recurringInterests).toContain(
      'Mineral processing and metallurgy',
    )
    expect(memory.recentSessionSummaries).toHaveLength(1)
    expect(memory.recentSessionSummaries[0]).toContain(
      'Uchenjuaji wa dhahabu na CIL recovery',
    )
  })

  it('generates language-matched and topic-aware follow-up suggestions', () => {
    const swPrompt =
      'Tafadhali nieleze jinsi ya kupunguza dilution na kuboresha powder factor kwenye ulipuaji'
    const swFollowUps = buildDynamicFollowUpPrompts({
      userPrompt: swPrompt,
      intake: analyseQuery(swPrompt),
      jurisdiction: 'Tanzania',
      languageCode: 'sw',
    })
    expect(swFollowUps).toHaveLength(3)
    expect(swFollowUps[0]).toMatch(/burden|baruti|ulipuaji|jedwali/i)

    const enPrompt =
      'What powder factor should I expect for 102 mm holes in granite?'
    const enFollowUps = buildDynamicFollowUpPrompts({
      userPrompt: enPrompt,
      intake: analyseQuery(enPrompt),
      jurisdiction: null,
      languageCode: 'en',
    })
    expect(enFollowUps).toHaveLength(3)
    expect(enFollowUps[0]).toMatch(/burden, spacing and powder factor/i)
  })
})
