import {
  Link,
  createFileRoute,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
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
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Logo } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  loadAuthSession,
  sanitizeRedirectPath,
  signInWithPassword,
  signUpWithPassword,
  useAuth,
  validatePasswordStrength,
} from '@/lib/auth'
import {
  resetNewChatGreetingCounter,
  setActiveWorkspaceSessionId,
} from '@/lib/workspace-sessions'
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
  beforeLoad: ({ search }) => {
    if (typeof window !== 'undefined' && loadAuthSession()) {
      throw redirect({
        to: sanitizeRedirectPath(search.redirect) as '/app/workspace',
        replace: true,
      })
    }
  },
  head: () => ({ meta: [{ title: 'Sign in and Sign up | MINEIQ' }] }),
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
      (mountedAtRef.current > 0 &&
        now - mountedAtRef.current < MIN_HUMAN_SUBMIT_MS)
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
        setError('Enter your full name.')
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
        setActiveWorkspaceSessionId(null)
        resetNewChatGreetingCounter()
        toast.success('Welcome to MINEIQ')
        void navigate({ to: safeRedirect as '/app/workspace', replace: true })
      } else {
        await signInWithPassword({
          email: cleanEmail,
          password,
          captchaToken,
        })
        setFailedAttempts(0)
        setActiveWorkspaceSessionId(null)
        resetNewChatGreetingCounter()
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
    <div className="flex min-h-[100dvh] flex-col overflow-x-hidden bg-background pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto w-full max-w-content px-4 pt-4 sm:px-6 sm:pt-5">
        <Link
          to="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> Home
        </Link>
      </div>

      {/* Minimalist centered auth card */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div className="w-full min-w-0 rounded-2xl border border-border/75 bg-card p-5 shadow-xs sm:p-8">
          {/* Centered MINEIQ logo above single clean heading */}
          <div className="flex flex-col items-center text-center">
            <Link to="/" aria-label="MINEIQ home">
              <Logo tone="dark" />
            </Link>
            <h1 className="mt-5 text-2xl font-medium tracking-tight text-foreground">
              {mode === 'signup'
                ? 'Create your MINEIQ account'
                : 'Sign in to MINEIQ'}
            </h1>
          </div>

          <div className="mt-6 space-y-5">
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
                  'min-h-[40px] rounded-md py-2 text-xs font-semibold transition-colors motion-reduce:transition-none sm:min-h-0',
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
                  'min-h-[40px] rounded-md py-2 text-xs font-semibold transition-colors motion-reduce:transition-none sm:min-h-0',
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
                      Verification link sent to{' '}
                      <strong className="font-semibold">
                        {confirmationEmail}
                      </strong>
                      .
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
                    Full name
                  </Label>
                  <Input
                    id="auth-name"
                    type="text"
                    required
                    maxLength={100}
                    autoComplete="name"
                    placeholder="Your full name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    disabled={isSubmitting}
                    className="h-11 bg-background text-base sm:h-10 sm:text-sm"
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
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isSubmitting}
                  className="h-11 bg-background text-base sm:h-10 sm:text-sm"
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
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={isSubmitting}
                    className="h-11 bg-background pr-11 text-base sm:h-10 sm:pr-10 sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                    className="absolute inset-y-0 right-1 flex min-w-[40px] items-center justify-center text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                {/* Live password rule feedback on Sign up */}
                {mode === 'signup' ? (
                  <div
                    className="mt-2.5 rounded-lg border border-border bg-muted/40 p-3"
                    aria-live="polite"
                  >
                    <div className="flex items-center justify-between text-[0.7rem]">
                      <span className="font-medium text-foreground/85">
                        Password requirements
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
                className="h-11 w-full bg-graphite text-graphite-foreground hover:bg-graphite-2 sm:h-10"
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
          </div>
        </div>
      </main>
    </div>
  )
}
