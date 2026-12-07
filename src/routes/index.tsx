import {
  Link,
  createFileRoute,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BookMarked,
  Calculator,
  FileWarning,
  Globe2,
  Loader2,
  Scale,
  ShieldCheck,
  UserCheck,
} from 'lucide-react'
import { useEffect } from 'react'

import { StatusPill } from '@/components/app/status'
import { Logo } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'
import { ENVIRONMENTS } from '@/config/environments'
import { DIVISIONS } from '@/config/specialists'
import {
  loadAuthSession,
  refreshSessionIfNeeded,
  useAuth,
} from '@/lib/auth'

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    if (typeof window !== 'undefined' && loadAuthSession()) {
      throw redirect({ to: '/app/workspace', replace: true })
    }
  },
  component: Home,
})

const img = (file: string, w: number) =>
  `/.netlify/images?url=/img/${file}&w=${w}&fm=webp&q=72`

const TAGLINE = ['Learn', 'Analyse', 'Engineer', 'Solve', 'Innovate']

const EDSE_STEPS = [
  'Problem definition',
  'Evidence and information collection',
  'Identification of missing information',
  'Technical investigation',
  'Root-cause analysis',
  'Evaluation of possible solutions',
  'Recommendation',
  'Implementation methodology',
  'Safety, environmental, operational and financial review',
  'Verification and monitoring',
]

const EVIDENCE = [
  { label: 'Confirmed', tone: 'bg-success/15 text-success border-success/30' },
  { label: 'Probable', tone: 'bg-gold/15 text-gold border-gold/30' },
  {
    label: 'Possible',
    tone: 'bg-graphite-foreground/10 text-graphite-foreground border-graphite-foreground/25',
  },
  {
    label: 'Ruled out',
    tone: 'bg-transparent text-graphite-foreground/55 border-graphite-foreground/20 line-through decoration-1',
  },
  {
    label: 'Unsupported by evidence',
    tone: 'bg-destructive/15 text-[oklch(0.78_0.12_28)] border-destructive/35',
  },
]

const PRINCIPLES = [
  {
    icon: BookMarked,
    title: 'No invented sources',
    text: 'Citations show title, issuer, date and link. If a source cannot be verified, MINEIQ says so instead of filling the gap.',
  },
  {
    icon: Calculator,
    title: 'Deterministic numbers',
    text: 'Engineering results come from validated functions with stated inputs, units and methods — never from a language model guessing.',
  },
  {
    icon: Scale,
    title: 'Jurisdiction, not location',
    text: 'Legal and statutory answers follow the project’s country. A user in Tanzania asking about Ghana gets Ghana’s framework.',
  },
  {
    icon: FileWarning,
    title: 'Assumptions in the open',
    text: 'Missing data, simplified models and uncertain findings are flagged where they occur, not buried in a footnote.',
  },
  {
    icon: UserCheck,
    title: 'Competent review required',
    text: 'Explosives, hoisting, ground support, ventilation and slope stability outputs call for qualified, site-specific review.',
  },
  {
    icon: ShieldCheck,
    title: 'Your data stays yours',
    text: 'Project documents are private by default and never used to answer another organisation’s questions.',
  },
]

const JOURNEY = [
  {
    env: 'Data Intelligence',
    step: 'A 30-day production log shows hoisted tonnes falling 14% while LHD availability slides from 87% to 75%.',
  },
  {
    env: 'Engineering',
    step: 'EDSE frames the problem, lists missing evidence — downtime by cause, PM compliance — and tests haulage capacity against the new availability.',
  },
  {
    env: 'Research',
    step: 'Relevant maintenance-strategy literature and manufacturer guidance are retrieved with full attribution.',
  },
  {
    env: 'Consultancy',
    step: 'Findings become a draft operational improvement report, labelled preliminary and routed for professional review.',
  },
]

export function Home() {
  const { isAuthenticated, ready } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (!ready || !isAuthenticated) return
    void refreshSessionIfNeeded()
    void navigate({ to: '/app/workspace', replace: true })
  }, [ready, isAuthenticated, navigate])

  // Signed-in users move directly into the working dashboard without flashing the public landing screen
  if (ready && isAuthenticated) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2
            className="size-4 animate-spin text-gold-strong motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span>Opening your MINEIQ workspace…</span>
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-x-hidden bg-background">
      {/* ------------------------------------------------------------ HERO */}
      <section className="relative isolate overflow-hidden bg-graphite text-graphite-foreground">
        <img
          src={img('hero-open-pit.png', 1920)}
          alt=""
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[60%_center] opacity-80"
          fetchPriority="high"
        />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,var(--graphite)_0%,oklch(0.2_0.006_65/0.92)_38%,oklch(0.2_0.006_65/0.35)_75%,oklch(0.2_0.006_65/0.15)_100%)]" />
        <div className="absolute inset-0 -z-10 survey-grid opacity-60" />
        <div className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-gradient-to-t from-graphite to-transparent" />

        <header className="mx-auto flex max-w-content items-center justify-between gap-3 px-4 py-4 sm:px-6 sm:py-5">
          <Link to="/" aria-label="MINEIQ home" className="shrink-0">
            <Logo />
          </Link>
          <nav
            aria-label="Main"
            className="hidden items-center gap-7 text-sm text-graphite-foreground/75 md:flex"
          >
            <a
              href="#environments"
              className="transition-colors hover:text-gold"
            >
              Environments
            </a>
            <a href="#edse" className="transition-colors hover:text-gold">
              EDSE
            </a>
            <a href="#principles" className="transition-colors hover:text-gold">
              Evidence principles
            </a>
            <Link
              to="/app/roadmap"
              className="transition-colors hover:text-gold"
            >
              Roadmap
            </Link>
          </nav>
          <Button
            asChild
            size="sm"
            className="min-h-[40px] shrink-0 whitespace-nowrap bg-gold text-gold-foreground hover:bg-gold/90 sm:min-h-0"
          >
            <Link to="/auth" search={{ mode: 'signin' }}>
              Sign up / Sign in
            </Link>
          </Button>
        </header>

        <div className="mx-auto grid max-w-content gap-10 px-4 pt-16 pb-24 sm:px-6 md:pt-24 md:pb-32 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="eyebrow rise text-gold">
              The Complete Mining Intelligence Ecosystem
            </p>
            <h1 className="rise mt-5 text-[2.15rem] leading-[1.08] font-medium text-white [animation-delay:80ms] sm:text-6xl lg:text-[4.4rem]">
              The intelligence behind better mining decisions.
            </h1>
            <p className="rise mt-6 max-w-xl text-lg leading-relaxed text-graphite-foreground/80 [animation-delay:160ms]">
              An integrated mining intelligence ecosystem for learning,
              engineering, technical problem-solving, research, data analysis
              and industry knowledge.
            </p>
            <div className="rise mt-9 flex flex-wrap gap-3 [animation-delay:240ms]">
              <Button
                asChild
                size="lg"
                className="bg-gold text-gold-foreground hover:bg-gold/90"
              >
                <Link to="/auth" search={{ mode: 'signup' }}>
                  Sign up / Sign in <ArrowRight />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="border-graphite-foreground/25 bg-transparent text-graphite-foreground hover:bg-graphite-foreground/10 hover:text-white"
              >
                <a href="#environments">Explore environments</a>
              </Button>
            </div>
            <ul className="rise mt-14 flex flex-wrap items-center gap-x-4 gap-y-2 font-data text-[0.78rem] tracking-[0.14em] text-graphite-foreground/70 uppercase [animation-delay:320ms]">
              {TAGLINE.map((t, i) => (
                <li key={t} className="flex items-center gap-4">
                  {i > 0 ? (
                    <span
                      className="size-1 rounded-full bg-gold"
                      aria-hidden="true"
                    />
                  ) : null}
                  {t}.
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- PROMISE */}
      <section className="border-b border-border bg-card">
        <div className="mx-auto grid max-w-content gap-8 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:items-center">
          <p className="font-display text-2xl leading-snug text-foreground md:text-[1.9rem]">
            From mining problem to{' '}
            <em className="text-gold-strong not-italic">evidence-based</em>{' '}
            engineering solution.
          </p>
          <ol className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-5">
            {[
              'Problem',
              'Evidence',
              'Diagnosis',
              'Solution',
              'Verification',
            ].map((s, i) => (
              <li key={s} className="bg-card px-4 py-4">
                <span className="font-data text-[0.7rem] text-gold-strong">
                  0{i + 1}
                </span>
                <p className="mt-1 text-sm font-medium text-foreground">{s}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------------------------------------------------- ENVIRONMENTS */}
      <section id="environments" className="scroll-mt-8">
        <div className="mx-auto grid max-w-content gap-12 px-4 py-20 sm:px-6 lg:grid-cols-12 lg:py-28">
          <div className="lg:sticky lg:top-10 lg:col-span-4 lg:self-start">
            <p className="eyebrow text-gold-strong">
              Six environments · one engine
            </p>
            <h2 className="mt-3 text-3xl font-medium md:text-4xl">
              Each discipline its own workspace. One intelligence underneath.
            </h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              Move a dataset into an engineering investigation, pull the
              literature behind it and turn the result into a report — without
              re-explaining your project at every step.
            </p>
            <Button asChild variant="outline" className="mt-6">
              {isAuthenticated ? (
                <Link to="/app/workspace">
                  Open workspace <ArrowRight />
                </Link>
              ) : (
                <Link to="/auth" search={{ mode: 'signup' }}>
                  Sign up / Sign in <ArrowRight />
                </Link>
              )}
            </Button>
          </div>
          <ol className="divide-y divide-border border-y border-border lg:col-span-8">
            {ENVIRONMENTS.map((env) => (
              <li key={env.id}>
                <Link
                  to={isAuthenticated ? env.to : '/auth'}
                  search={
                    isAuthenticated
                      ? undefined
                      : { mode: 'signin', redirect: env.to }
                  }
                  className="group grid grid-cols-[3rem_1fr] gap-x-4 gap-y-2 py-7 transition-colors sm:grid-cols-[4rem_1fr_auto]"
                >
                  <span className="font-data text-sm text-muted-foreground transition-colors group-hover:text-gold-strong">
                    {env.code}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="text-xl font-medium md:text-2xl">
                        {env.name}
                      </h3>
                      <StatusPill status={env.status} />
                    </div>
                    <p className="eyebrow mt-1.5 text-muted-foreground">
                      {env.purpose}
                    </p>
                    <p className="mt-3 max-w-xl text-[0.95rem] leading-relaxed text-muted-foreground">
                      {env.summary}
                    </p>
                  </div>
                  <ArrowUpRight
                    className="col-start-2 size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-gold-strong motion-reduce:transition-none sm:col-start-3 sm:row-start-1"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------------------ EDSE */}
      <section
        id="edse"
        className="relative isolate scroll-mt-8 overflow-hidden bg-graphite text-graphite-foreground"
      >
        <img
          src={img('underground-drive.png', 1600)}
          alt=""
          loading="lazy"
          className="absolute inset-y-0 right-0 -z-20 hidden h-full w-1/2 object-cover opacity-55 lg:block"
        />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,var(--graphite)_45%,oklch(0.2_0.006_65/0.55)_75%,oklch(0.2_0.006_65/0.3))]" />
        <div className="mx-auto grid max-w-content gap-12 px-4 py-20 sm:px-6 lg:grid-cols-12 lg:py-28">
          <div className="lg:col-span-6">
            <p className="eyebrow text-gold">
              Engineering Diagnosis and Solution Engine
            </p>
            <h2 className="mt-3 text-3xl font-medium text-white md:text-[2.6rem] md:leading-tight">
              EDSE asks before it answers.
            </h2>
            <p className="mt-4 max-w-lg leading-relaxed text-graphite-foreground/75">
              Real operational problems need diagnosis, not a generic paragraph.
              EDSE works through ten steps, names the evidence it is missing,
              and classifies every finding.
            </p>
            <ol className="mt-10 grid gap-x-8 gap-y-3 sm:grid-cols-2">
              {EDSE_STEPS.map((s, i) => (
                <li
                  key={s}
                  className="flex gap-3 border-t border-graphite-foreground/15 pt-3 text-[0.92rem]"
                >
                  <span className="font-data text-[0.75rem] text-gold">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="text-graphite-foreground/90">{s}</span>
                </li>
              ))}
            </ol>
            <div className="mt-10">
              <p className="eyebrow text-graphite-foreground/55">
                Every finding is classified
              </p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {EVIDENCE.map((e) => (
                  <li
                    key={e.label}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${e.tone}`}
                  >
                    {e.label}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- JOURNEY */}
      <section className="border-b border-border">
        <div className="mx-auto max-w-content px-4 py-20 sm:px-6 lg:py-24">
          <div className="max-w-2xl">
            <p className="eyebrow text-gold-strong">
              One connected investigation
            </p>
            <h2 className="mt-3 text-3xl font-medium md:text-4xl">
              A productivity drop, followed end to end.
            </h2>
          </div>
          <ol className="mt-12 grid gap-6 md:grid-cols-4">
            {JOURNEY.map((j, i) => (
              <li key={j.env} className="relative">
                <div className="flex items-center gap-3">
                  <span className="flex size-8 items-center justify-center rounded-full border border-gold/50 bg-gold-soft font-data text-xs text-gold-foreground">
                    {i + 1}
                  </span>
                  <span
                    className="h-px flex-1 bg-border md:block"
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-4 text-sm font-semibold text-foreground">
                  {j.env}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {j.step}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------- WHO IT SERVES */}
      <section className="bg-card">
        <div className="mx-auto grid max-w-content gap-12 px-4 py-20 sm:px-6 lg:grid-cols-12 lg:py-24">
          <div className="lg:col-span-4">
            <p className="eyebrow text-gold-strong">Who MINEIQ serves</p>
            <h2 className="mt-3 text-3xl font-medium md:text-4xl">
              Ten professional divisions. From artisanal pit to boardroom.
            </h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              The role taxonomy drives specialist routing, learning paths and
              profiles — and grows by adding roles, not by restructuring.
            </p>
          </div>
          <ol className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:col-span-8">
            {DIVISIONS.map((d) => (
              <li key={d.id} className="bg-card p-5">
                <p className="font-data text-[0.7rem] text-gold-strong">
                  Division {String(d.id).padStart(2, '0')}
                </p>
                <p className="mt-1 font-medium text-foreground">{d.name}</p>
                <p className="mt-2 text-[0.82rem] leading-relaxed text-muted-foreground">
                  {d.roles.slice(0, 4).join(' · ')}
                  {d.roles.length > 4 ? ` · +${d.roles.length - 4} more` : ''}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------------ PRINCIPLES */}
      <section id="principles" className="scroll-mt-8 border-y border-border">
        <div className="mx-auto max-w-content px-4 py-20 sm:px-6 lg:py-24">
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <p className="eyebrow text-gold-strong">
                Trust and evidence principles
              </p>
              <h2 className="mt-3 text-3xl font-medium md:text-4xl">
                Built for decisions that carry consequences.
              </h2>
            </div>
            <p className="self-end leading-relaxed text-muted-foreground lg:col-span-6 lg:col-start-7">
              MINEIQ distinguishes universal principles, international guidance,
              country law, site procedure, engineering judgement and assumptions
              — and tells you which one you are reading.
            </p>
          </div>
          <ul className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {PRINCIPLES.map((p) => (
              <li key={p.title} className="border-t border-gold/60 pt-5">
                <p.icon
                  className="size-5 text-gold-strong"
                  aria-hidden="true"
                />
                <h3 className="mt-3 font-sans text-base font-semibold tracking-normal">
                  {p.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {p.text}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ------------------------------------------------ RESPONSIBILITY */}
      <section id="responsibility" className="scroll-mt-8 bg-card">
        <div className="mx-auto flex max-w-content flex-col gap-6 px-4 py-14 sm:px-6 md:flex-row md:items-start">
          <BadgeCheck
            className="size-7 shrink-0 text-gold-strong"
            aria-hidden="true"
          />
          <div className="max-w-3xl">
            <h2 className="font-sans text-lg font-semibold tracking-normal">
              Professional responsibility
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              MINEIQ supports learning and engineering judgement. Its outputs —
              including calculations and AI-assisted assessments — are not
              statutory approvals, certified engineering reports or legal
              determinations. Safety-critical work such as blasting, hoisting,
              ground support, ventilation, slope stability and hazardous
              chemical processing requires site-specific assessment by
              competent, qualified persons under the regulations that apply to
              the project.
            </p>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ CTA */}
      <section className="relative isolate overflow-hidden bg-graphite text-graphite-foreground">
        <div className="absolute inset-0 -z-10 contour-lines" />
        <div className="mx-auto flex max-w-content flex-col items-start gap-8 px-4 py-20 sm:px-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-medium text-white md:text-[2.6rem] md:leading-tight">
              Start with a calculation. Stay for the whole investigation.
            </h2>
            <p className="mt-4 text-graphite-foreground/75">
              Live MINEIQ Intelligence Engine synthesis, six engineering
              calculators and dataset profiling are ready inside your workspace.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              asChild
              size="lg"
              className="bg-gold text-gold-foreground hover:bg-gold/90"
            >
              <Link to="/auth" search={{ mode: 'signup' }}>
                Sign up / Sign in <ArrowRight />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-graphite-foreground/25 bg-transparent text-graphite-foreground hover:bg-graphite-foreground/10 hover:text-white"
            >
              <Link to="/auth" search={{ mode: 'signin' }}>
                Sign in
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- FOOTER */}
      <footer className="bg-graphite text-graphite-foreground/70">
        <div className="mx-auto grid max-w-content gap-10 border-t border-graphite-foreground/10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-4 max-w-xs text-sm leading-relaxed">
              Learn. Analyse. Engineer. Solve. Innovate.
            </p>
            <p className="mt-4 flex items-center gap-2 text-xs">
              <Globe2 className="size-3.5 text-gold" aria-hidden="true" /> Built
              for mining operations worldwide
            </p>
          </div>
          <FooterCol
            title="Platform"
            links={[
              { label: 'Dashboard', to: '/app' },
              { label: 'Intelligence Workspace', to: '/app/workspace' },
              { label: 'Engineering', to: '/app/engineering' },
              { label: 'Data Intelligence', to: '/app/data' },
            ]}
          />
          <FooterCol
            title="Company"
            links={[
              { label: 'Product roadmap', to: '/app/roadmap' },
              { label: 'Evidence principles', href: '#principles' },
              { label: 'Professional responsibility', href: '#responsibility' },
            ]}
          />
          <FooterCol
            title="Legal and support"
            links={[
              { label: 'Privacy', to: '/privacy' },
              { label: 'Support', to: '/privacy', hash: 'support' },
            ]}
          />
        </div>
        <div className="mx-auto max-w-content px-4 pb-10 text-xs text-graphite-foreground/45 sm:px-6">
          © {new Date().getFullYear()} MINEIQ. Outputs are decision support, not
          certified engineering advice.
        </div>
      </footer>
    </div>
  )
}

type FooterLink =
  | {
      label: string
      to:
        | '/app'
        | '/app/workspace'
        | '/app/engineering'
        | '/app/data'
        | '/app/roadmap'
        | '/privacy'
      hash?: string
      href?: never
    }
  | { label: string; href: string; to?: never; hash?: never }

function FooterCol({ title, links }: { title: string; links: FooterLink[] }) {
  return (
    <div>
      <p className="eyebrow text-graphite-foreground/45">{title}</p>
      <ul className="mt-4 space-y-2.5 text-sm">
        {links.map((l) => (
          <li key={l.label}>
            {l.to ? (
              <Link
                to={l.to}
                hash={l.hash}
                className="transition-colors hover:text-gold"
              >
                {l.label}
              </Link>
            ) : (
              <a href={l.href} className="transition-colors hover:text-gold">
                {l.label}
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
