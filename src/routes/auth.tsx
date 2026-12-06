import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Circle,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Logo } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  sanitizeRedirectPath,
  signInWithPassword,
  signUpWithPassword,
  useAuth,
  validatePasswordStrength,
} from '@/lib/auth'
import { cn } from '@/lib/utils'

type AuthMode = 'signin' | 'signup'

interface AuthSearch {
  mode?: AuthMode
  redirect?: string
}

export const Route = createFileRoute('/auth')({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    mode:
      search.mode === 'signup' || search.mode === 'signin'
        ? search.mode
        : undefined,
    redirect:
      typeof search.redirect === 'string' && search.redirect.trim()
        ? sanitizeRedirectPath(search.redirect)
        : undefined,
  }),
  head: () => ({ meta: [{ title: 'Sign up and Sign in | MINEIQ' }] }),
  component: AuthPage,
})

const MIN_HUMAN_SUBMIT_MS = 500
const MAX_FAILED_ATTEMPTS = 5
const COOLDOWN_MS = 15000

export function AuthPage() {
  const { mode: initialMode, redirect: rawRedirect } = Route.useSearch()
  const navigate = useNavigate()
  const { isAuthenticated, ready } = useAuth()

  const safeRedirect = useMemo(
    () => sanitizeRedirectPath(rawRedirect),
    [rawRedirect],
  )

  const [mode, setMode] = useState<AuthMode>(initialMode ?? 'signin')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  // Bot and automation defense: hidden honeypot field and mount timestamp
  const [honeypot, setHoneypot] = useState('')
  const mountedAtRef = useRef<number>(0)

  const [error, setError] = useState<string | null>(null)
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(
    null,
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [failedAttempts, setFailedAttempts] = useState(0)
  const [cooldownUntil, setCooldownUntil] = useState<number>(0)

  useEffect(() => {
    mountedAtRef.current = Date.now()
  }, [])

  // Redirect already authenticated users straight into the safe workspace target
  useEffect(() => {
    if (ready && isAuthenticated) {
      void navigate({ to: safeRedirect as '/app/workspace', replace: true })
    }
  }, [ready, isAuthenticated, navigate, safeRedirect])

  const passwordStrength = useMemo(
    () => validatePasswordStrength(password),
    [password],
  )

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode)
    setError(null)
    setConfirmationEmail(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    setError(null)
    setConfirmationEmail(null)

    const now = Date.now()
    if (cooldownUntil > now) {
      const remaining = Math.ceil((cooldownUntil - now) / 1000)
      setError(
        `Please wait ${remaining} second${remaining === 1 ? '' : 's'} before trying again.`,
      )
      return
    }

    // Bot and automation checks: reject filled honeypot or sub-500ms automated bursts
    if (
      honeypot.trim().length > 0 ||
      (mountedAtRef.current > 0 && now - mountedAtRef.current < MIN_HUMAN_SUBMIT_MS)
    ) {
      setError(
        'Verification check did not pass. Please confirm your details and submit again.',
      )
      return
    }

    const cleanEmail = email.trim()
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid email address.')
      return
    }

    if (mode === 'signup') {
      if (!fullName.trim() || fullName.trim().length < 2) {
        setError('Enter your name or professional title (for example, Eng. Mwenesi).')
        return
      }
      if (!passwordStrength.valid) {
        setError(
          'Your password must be more than 8 characters and include uppercase letters, lowercase letters, numbers and symbols.',
        )
        return
      }
    } else if (!password) {
      setError('Enter your password to sign in.')
      return
    }

    setIsSubmitting(true)

    try {
      // Optional provider verification hook (e.g. Cloudflare Turnstile token if mounted)
      const captchaToken =
        typeof window !== 'undefined'
          ? (
              window as unknown as {
                __mineiqCaptchaToken?: string
              }
            ).__mineiqCaptchaToken
          : undefined

      if (mode === 'signup') {
        const res = await signUpWithPassword({
          fullName: fullName.trim(),
          email: cleanEmail,
          password,
          captchaToken,
        })
        setFailedAttempts(0)
        if (res.requiresEmailConfirmation) {
          setConfirmationEmail(cleanEmail)
          toast.success('Account created — check your email to confirm')
          return
        }
        toast.success('Welcome to MINEIQ')
        void navigate({ to: safeRedirect as '/app/workspace', replace: true })
      } else {
        await signInWithPassword({
          email: cleanEmail,
          password,
          captchaToken,
        })
        setFailedAttempts(0)
        toast.success('Signed in to MINEIQ')
        void navigate({ to: safeRedirect as '/app/workspace', replace: true })
      }
    } catch (err) {
      const nextFailures = failedAttempts + 1
      setFailedAttempts(nextFailures)
      if (nextFailures >= MAX_FAILED_ATTEMPTS) {
        setCooldownUntil(Date.now() + COOLDOWN_MS)
        setFailedAttempts(0)
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to complete authentication right now. Please try again.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Top bar */}
      <header className="bg-graphite">
        <div className="mx-auto flex max-w-content items-center justify-between px-4 py-4 sm:px-6">
          <Link to="/" aria-label="MINEIQ home">
            <Logo />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-graphite-foreground/75 transition-colors hover:text-gold"
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> Home
          </Link>
        </div>
      </header>

      {/* Centered executive auth card */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6">
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          {/* Graphite header accent */}
          <div className="relative overflow-hidden bg-graphite px-6 py-6 text-graphite-foreground">
            <div
              className="pointer-events-none absolute inset-0 survey-grid opacity-55"
              aria-hidden="true"
            />
            <div className="relative">
              <p className="eyebrow text-gold">Account access</p>
              <h1 className="mt-1.5 text-2xl font-medium text-white">
                {mode === 'signup'
                  ? 'Create your MINEIQ account'
                  : 'Sign in to MINEIQ'}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-graphite-foreground/75">
                {mode === 'signup'
                  ? 'Access the Intelligence Workspace, engineering calculators and live synthesis across all six environments.'
                  : 'Continue directly to your Intelligence Workspace and saved sessions.'}
              </p>
            </div>
          </div>

          <div className="space-y-5 p-6">
            {/* Segmented Sign in / Sign up toggle */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="grid grid-cols-2 rounded-lg border border-border bg-muted/60 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                onClick={() => switchMode('signin')}
                className={cn(
                  'rounded-md py-2 text-xs font-semibold transition-colors motion-reduce:transition-none',
                  mode === 'signin'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={cn(
                  'rounded-md py-2 text-xs font-semibold transition-colors motion-reduce:transition-none',
                  mode === 'signup'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Sign up
              </button>
            </div>

            {/* Email confirmation banner */}
            {confirmationEmail ? (
              <div
                role="status"
                className="space-y-3 rounded-xl border border-gold/45 bg-gold-soft/50 p-4 text-sm"
              >
                <div className="flex gap-2.5">
                  <MailCheck
                    className="mt-0.5 size-4 shrink-0 text-gold-strong"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-foreground">
                      Check your email to confirm your account
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-foreground/80">
                      We sent a verification link to{' '}
                      <strong className="font-semibold">
                        {confirmationEmail}
                      </strong>
                      . Confirm your email address, then return here to sign in.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => switchMode('signin')}
                  className="w-full"
                >
                  Continue to Sign in
                </Button>
              </div>
            ) : null}

            {/* Inline error banner */}
            {error ? (
              <div
                role="alert"
                className="flex gap-2.5 rounded-xl border border-destructive/40 bg-destructive/8 p-3.5 text-xs leading-relaxed text-foreground"
              >
                <AlertTriangle
                  className="mt-0.5 size-4 shrink-0 text-destructive"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            ) : null}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {/* Hidden honeypot field for automated bot detection */}
              <div
                aria-hidden="true"
                className="pointer-events-none fixed -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
              >
                <label htmlFor="auth-company-website">Company website</label>
                <input
                  id="auth-company-website"
                  name="companyWebsite"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              {mode === 'signup' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-name" className="text-xs font-medium">
                    Full name or professional title
                  </Label>
                  <Input
                    id="auth-name"
                    type="text"
                    required
                    maxLength={100}
                    autoComplete="name"
                    placeholder="e.g. Eng. Mwenesi"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    disabled={isSubmitting}
                    className="h-10 bg-background"
                  />
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="auth-email" className="text-xs font-medium">
                  Email address
                </Label>
                <Input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isSubmitting}
                  className="h-10 bg-background"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="auth-password" className="text-xs font-medium">
                  Password
                </Label>
                <div className="relative">
                  <Input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={
                      mode === 'signup' ? 'new-password' : 'current-password'
                    }
                    placeholder={
                      mode === 'signup'
                        ? 'At least 9 characters with mixed case, number and symbol'
                        : 'Enter your password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={isSubmitting}
                    className="h-10 bg-background pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                    className="absolute inset-y-0 right-2.5 flex items-center text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                {/* Live password strength requirements on Sign up */}
                {mode === 'signup' ? (
                  <div
                    className="mt-2.5 rounded-lg border border-border bg-muted/40 p-3"
                    aria-live="polite"
                  >
                    <div className="flex items-center justify-between text-[0.7rem]">
                      <span className="font-medium text-foreground/85">
                        Password security requirements
                      </span>
                      <span className="font-data text-muted-foreground">
                        {passwordStrength.score}/5
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-border">
                      <div
                        className={cn(
                          'h-full transition-all duration-200 motion-reduce:transition-none',
                          passwordStrength.valid
                            ? 'bg-success'
                            : passwordStrength.score >= 3
                              ? 'bg-gold'
                              : 'bg-destructive/70',
                        )}
                        style={{
                          width: `${(passwordStrength.score / 5) * 100}%`,
                        }}
                      />
                    </div>
                    <ul className="mt-2.5 space-y-1 text-[0.72rem]">
                      {passwordStrength.checks.map((check) => (
                        <li
                          key={check.id}
                          className={cn(
                            'flex items-center gap-1.5',
                            check.met
                              ? 'text-foreground'
                              : 'text-muted-foreground',
                          )}
                        >
                          {check.met ? (
                            <Check
                              className="size-3.5 shrink-0 text-success"
                              aria-hidden="true"
                            />
                          ) : (
                            <Circle
                              className="size-3 shrink-0 text-muted-foreground/50"
                              aria-hidden="true"
                            />
                          )}
                          <span>{check.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="h-10 w-full bg-graphite text-graphite-foreground hover:bg-graphite-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                    {mode === 'signup' ? 'Creating account…' : 'Signing in…'}
                  </>
                ) : (
                  <>
                    {mode === 'signup' ? 'Create account' : 'Sign in'}
                    <ArrowRight className="size-4 text-gold" />
                  </>
                )}
              </Button>
            </form>

            <div className="flex items-start gap-2 border-t border-border/70 pt-4 text-[0.74rem] leading-relaxed text-muted-foreground">
              <ShieldCheck
                className="mt-0.5 size-3.5 shrink-0 text-gold-strong"
                aria-hidden="true"
              />
              <p>
                Protected by Supabase Authentication with strict password
                verification and safe redirect validation. See{' '}
                <Link
                  to="/privacy"
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Privacy and support
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
