import { describe, expect, it } from 'vitest'

import {
  appendTranscriptToDraft,
  formatSpeechErrorMessage,
  markdownToSpokenText,
  resolveVoiceLocale,
  selectVoiceForLanguage,
} from '@/lib/workspace-voice'

describe('workspace-voice helpers', () => {
  it('appends dictated transcripts without overwriting existing draft text', () => {
    expect(appendTranscriptToDraft('', 'Check powder factor')).toBe(
      'Check powder factor',
    )
    expect(
      appendTranscriptToDraft('Check burden', 'and spacing in granite'),
    ).toBe('Check burden and spacing in granite')
    expect(
      appendTranscriptToDraft('Line one\n', 'Line two'),
    ).toBe('Line one\nLine two')
  })

  it('resolves voice locales for English and Swahili', () => {
    expect(resolveVoiceLocale('en')).toBe('en-US')
    expect(resolveVoiceLocale('sw')).toBe('sw-TZ')
  })

  it('strips Markdown symbols, tables and tags into clean spoken prose', () => {
    const markdown = [
      '## Blast Summary',
      '',
      'Use **0.65 kg/m3** for `granite` benches and check [blast guide](https://example.com).',
      '',
      '- Verify burden geometry',
      '- Confirm stemming height',
      '',
      '| Parameter | Target |',
      '| --- | --- |',
      '| Burden | 3.0 m |',
      '<mineiq_followups>["Hidden"]</mineiq_followups>',
    ].join('\n')

    const spoken = markdownToSpokenText(markdown)
    expect(spoken).not.toContain('##')
    expect(spoken).not.toContain('**')
    expect(spoken).not.toContain('`')
    expect(spoken).not.toContain('|')
    expect(spoken).not.toContain('<mineiq_followups>')
    expect(spoken).toContain('Blast Summary.')
    expect(spoken).toContain('Use 0.65 kg/m3 for granite benches and check blast guide.')
    expect(spoken).toContain('Burden, 3.0 m.')
  })

  it('maps speech recognition error codes to clear user guidance', () => {
    expect(formatSpeechErrorMessage('aborted')).toBeNull()
    expect(formatSpeechErrorMessage('not-allowed')).toMatch(
      /Microphone permission was denied/i,
    )
    expect(formatSpeechErrorMessage('audio-capture')).toMatch(
      /No microphone was detected/i,
    )
  })

  it('selects matching voices by exact locale or language prefix', () => {
    const voices = [
      { lang: 'en-GB', name: 'English UK' },
      { lang: 'sw-TZ', name: 'Swahili TZ' },
    ] as unknown as SpeechSynthesisVoice[]

    expect(selectVoiceForLanguage(voices, 'sw')?.lang).toBe('sw-TZ')
    expect(selectVoiceForLanguage(voices, 'en')?.lang).toBe('en-GB')
    expect(selectVoiceForLanguage(voices, 'fr')).toBeNull()
  })
})
