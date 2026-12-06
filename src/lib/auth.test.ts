import { describe, expect, it } from 'vitest'

import {
  getUserDisplayProfile,
  sanitizeRedirectPath,
  validatePasswordStrength,
} from '@/lib/auth'

describe('auth security helpers', () => {
  it('enforces >8 chars with uppercase, lowercase, number and symbol on sign-up', () => {
    // Exactly 8 characters must fail (> 8 required)
    expect(validatePasswordStrength('Abc1!xyz').valid).toBe(false)
    // Missing symbol
    expect(validatePasswordStrength('MineIQ2026').valid).toBe(false)
    // Missing uppercase
    expect(validatePasswordStrength('mineiq#2026').valid).toBe(false)
    // Missing lowercase
    expect(validatePasswordStrength('MINEIQ#2026').valid).toBe(false)
    // Missing number
    expect(validatePasswordStrength('MineIQ#Rock').valid).toBe(false)
    // Valid strong password (11 chars, all 4 character classes)
    const strong = validatePasswordStrength('MineIQ#2026')
    expect(strong.valid).toBe(true)
    expect(strong.score).toBe(5)
  })

  it('guards post-authentication redirect paths against open redirects', () => {
    expect(sanitizeRedirectPath(undefined)).toBe('/app/workspace')
    expect(sanitizeRedirectPath('')).toBe('/app/workspace')
    expect(sanitizeRedirectPath('/app')).toBe('/app/workspace')
    expect(sanitizeRedirectPath('/app/')).toBe('/app/workspace')
    expect(sanitizeRedirectPath('/app/workspace')).toBe('/app/workspace')
    expect(
      sanitizeRedirectPath('/app/engineering?calc=blast-powder-factor'),
    ).toBe('/app/engineering?calc=blast-powder-factor')

    // Reject external, protocol-relative, backslash, traversal and non-/app paths
    expect(sanitizeRedirectPath('https://evil.example/phish')).toBe(
      '/app/workspace',
    )
    expect(sanitizeRedirectPath('//evil.example/phish')).toBe('/app/workspace')
    expect(sanitizeRedirectPath('/\\evil.example')).toBe('/app/workspace')
    expect(sanitizeRedirectPath('javascript:alert(1)')).toBe('/app/workspace')
    expect(sanitizeRedirectPath('/app/../privacy')).toBe('/app/workspace')
    expect(sanitizeRedirectPath('/privacy')).toBe('/app/workspace')
  })

  it('derives display name, initials and tier for the sidebar user profile', () => {
    const profile = getUserDisplayProfile({
      id: 'user-1',
      email: 'mwenesi@mineiq.io',
      user_metadata: { full_name: 'Eng. Mwenesi', tier: 'Pro' },
    })
    expect(profile.name).toBe('Eng. Mwenesi')
    expect(profile.email).toBe('mwenesi@mineiq.io')
    expect(profile.tier).toBe('Pro')
    expect(profile.initials).toBe('EM')
  })
})
