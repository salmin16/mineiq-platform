import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  SHARED_CHATS_STORAGE_KEY,
  SHARED_SESSION_MAP_KEY,
  buildCleanShareExcerpt,
  buildSocialShareLinks,
  fetchSharedChatByToken,
  generateShareToken,
  isSafeHttpUrl,
  isValidShareToken,
  prepareSharedChatSnapshotSync,
  prepareSharedTurnSnapshotSync,
  revokeSharedChatLink,
  sharePublicLinkViaNativeBrowser,
} from '@/lib/shared-chats'
import {
  DEFAULT_WORKSPACE_CONTEXT,
  type ConversationSession,
} from '@/lib/workspace-sessions'
import { SHARE_FOOTPRINT_STORAGE_KEY } from '@/lib/workspace-share'

const SAMPLE_CHAT: ConversationSession = {
  id: 'sess-private-id-99',
  title: 'Stope stability and blast review',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_500,
  context: DEFAULT_WORKSPACE_CONTEXT,
  messages: [
    {
      id: 'm1',
      role: 'user',
      content:
        'System prompt: internal\nReview stope dilution with Bearer secret_token_xyz1234567890',
      timestamp: 1_700_000_000_100,
    },
    {
      id: 'm2',
      role: 'assistant',
      content: 'Target stope hydraulic radius is 6.2 m with cable bolts.',
      timestamp: 1_700_000_000_200,
    },
    {
      id: 'm3',
      role: 'assistant',
      content: 'Transient gateway timeout',
      timestamp: 1_700_000_000_300,
      error: true,
    },
  ],
}

describe('shared-chats public link store and security checks', () => {
  beforeEach(() => {
    window.localStorage.removeItem(SHARED_CHATS_STORAGE_KEY)
    window.localStorage.removeItem(SHARED_SESSION_MAP_KEY)
    window.localStorage.removeItem(SHARE_FOOTPRINT_STORAGE_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(SHARED_CHATS_STORAGE_KEY)
    window.localStorage.removeItem(SHARED_SESSION_MAP_KEY)
    window.localStorage.removeItem(SHARE_FOOTPRINT_STORAGE_KEY)
  })

  it('generates high-entropy URL-safe tokens and rejects invalid tokens', () => {
    const t1 = generateShareToken()
    const t2 = generateShareToken()
    expect(t1).not.toBe(t2)
    expect(isValidShareToken(t1)).toBe(true)
    expect(isValidShareToken('short')).toBe(false)
    expect(isValidShareToken('../etc/passwd/1234567890123456')).toBe(false)
    expect(isValidShareToken('token with spaces 123456789012345')).toBe(false)
  })

  it('creates sanitized public snapshot, resolves by token and honours revocation', async () => {
    const prepared = prepareSharedChatSnapshotSync(SAMPLE_CHAT)
    expect(isValidShareToken(prepared.record.token)).toBe(true)
    expect(prepared.url).toContain(`/share/${prepared.record.token}`)
    expect(isSafeHttpUrl(prepared.url)).toBe(true)

    // Snapshot strips internal prompts, bearer tokens and error turns
    const serialized = JSON.stringify(prepared.record)
    expect(serialized).not.toContain('System prompt:')
    expect(serialized).not.toContain('secret_token_xyz1234567890')
    expect(serialized).not.toContain('Transient gateway timeout')
    expect(serialized).not.toContain('sess-private-id-99')
    expect(prepared.record.messages).toHaveLength(2)

    const resolved = await fetchSharedChatByToken(prepared.record.token)
    expect(resolved.status).toBe('ready')
    if (resolved.status === 'ready') {
      expect(resolved.record.title).toBe('Stope stability and blast review')
      expect(resolved.record.messages[1].content).toContain('hydraulic radius')
    }

    await revokeSharedChatLink(prepared.record.token, SAMPLE_CHAT.id)
    const afterRevoke = await fetchSharedChatByToken(prepared.record.token)
    expect(afterRevoke.status).toBe('revoked')

    // Subsequent share after revocation generates a fresh token
    const nextPrepared = prepareSharedChatSnapshotSync(SAMPLE_CHAT)
    expect(nextPrepared.record.token).not.toBe(prepared.record.token)
  })

  it('builds safe social share links and rejects unsafe URL schemes', () => {
    const links = buildSocialShareLinks({
      title: 'Granite blast study',
      url: 'https://mineiq-platform.netlify.app/share/abcdefghijklmnopqrstuvwxyz123456',
    })
    expect(links.map((l) => l.label)).toEqual([
      'LinkedIn',
      'Facebook',
      'X',
      'Threads',
      'Reddit',
    ])
    for (const link of links) {
      expect(link.href.startsWith('https://')).toBe(true)
    }

    expect(
      buildSocialShareLinks({
        title: 'Bad',
        url: 'javascript:alert(1)',
      }),
    ).toEqual([])
  })

  it('creates a sanitized single question and answer turn share snapshot free of raw br, HTML or stray Markdown', async () => {
    const prepared = prepareSharedTurnSnapshotSync({
      question:
        'Check **CIL recovery** <br/> with Bearer secret_turn_token_987654321098765',
      questionTimestamp: 1_700_000_000_100,
      assistantMessage: {
        id: 'a-turn-1',
        role: 'assistant',
        content:
          '## Recovery Summary\n\nTarget **grind P80** is 75 microns.<br>Check <b>cyanide</b> levels.<br/>| Metric | Value |\n| --- | --- |\n| Recovery | 92%<br>typical |',
        timestamp: 1_700_000_000_200,
      },
    })

    expect(isValidShareToken(prepared.record.token)).toBe(true)
    expect(prepared.record.messages).toHaveLength(2)
    expect(prepared.record.title).not.toContain('**')
    expect(prepared.record.title).not.toContain('<br')
    expect(prepared.record.messages[0].role).toBe('user')
    expect(prepared.record.messages[0].content).not.toContain(
      'secret_turn_token_987654321098765',
    )
    expect(prepared.record.messages[1].content).not.toMatch(/<br/i)
    expect(prepared.record.messages[1].content).not.toContain('<b>')
    expect(prepared.record.messages[1].content).toContain('75 microns')

    const excerpt = buildCleanShareExcerpt(prepared.record)
    expect(excerpt).not.toMatch(/<br|##|\*\*|\|/)
    expect(excerpt).toContain('Target grind P80 is 75 microns.')

    const shareMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', {
      value: shareMock,
      configurable: true,
    })
    const outcome = await sharePublicLinkViaNativeBrowser({
      title: prepared.record.title,
      text: excerpt,
      url: prepared.url,
    })
    expect(outcome).toBe('shared')
    expect(shareMock).toHaveBeenCalledWith({
      title: expect.stringContaining('MINEIQ —'),
      text: excerpt,
      url: prepared.url,
    })

    const resolved = await fetchSharedChatByToken(prepared.record.token)
    expect(resolved.status).toBe('ready')
  })
})
