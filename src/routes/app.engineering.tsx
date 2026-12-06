import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  CircleX,
  Download,
  FunctionSquare,
  HardHat,
  Info,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { EnvironmentAssistant } from '@/components/app/environment-assistant'
import { PageHeader, StatusPill } from '@/components/app/status'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getEnvironment } from '@/config/environments'
import { logActivity } from '@/lib/activity'
import { CALCULATORS, formatValue, type CalculatorDef } from '@/lib/calculators'
import { downloadText, toCsv } from '@/lib/dataset'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app/engineering')({
  validateSearch: (search: Record<string, unknown>): { calc?: string } => ({
    calc: typeof search.calc === 'string' ? search.calc : undefined,
  }),
  head: () => ({ meta: [{ title: 'Engineering | MINEIQ' }] }),
  component: EngineeringPage,
})

const CATEGORIES = Array.from(new Set(CALCULATORS.map((c) => c.category)))

const ENGINEERING_STARTERS = [
  {
    label: 'Fragmentation and toe diagnosis',
    prompt:
      'Our open-pit bench blasts are producing oversize boulders and hard toe after moving into fresher granite. Apply EDSE to define missing inputs, ranked hypotheses and corrective options.',
  },
  {
    label: 'Auxiliary airflow bottleneck',
    prompt:
      'Auxiliary face airflow dropped below design velocity in a 450 m development heading. Outline an EDSE diagnostic plan, measurements required and remediation trade-offs.',
  },
  {
    label: 'Dewatering pump drop-off',
    prompt:
      'A multi-stage underground dewatering pump is delivering 18% less flow than curve at higher discharge pressure. Structure the diagnostic checks, probable causes and safe verification steps.',
  },
] as const

function EngineeringPage() {
  const { calc } = Route.useSearch()
  const navigate = useNavigate({ from: '/app/engineering' })
  const active = CALCULATORS.find((c) => c.id === calc) ?? CALCULATORS[0]
  const env = getEnvironment('engineering')

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`${env.code} · ${env.purpose}`}
        title="MINEIQ Engineering"
        description="Deterministic calculators with the method, units and assumptions on show. Values outside common practice are flagged — the result still appears, with the reason."
        actions={<StatusPill status={env.status} />}
      />

      <div className="grid gap-8 lg:grid-cols-[15rem_1fr]">
        <nav
          aria-label="Calculators"
          className="lg:sticky lg:top-20 lg:self-start"
        >
          {/* Mobile: compact select */}
          <div className="lg:hidden">
            <Label
              htmlFor="calc-select"
              className="mb-1.5 text-xs text-muted-foreground"
            >
              Calculator
            </Label>
            <select
              id="calc-select"
              value={active.id}
              onChange={(e) =>
                void navigate({ search: { calc: e.target.value } })
              }
              className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              {CATEGORIES.map((cat) => (
                <optgroup key={cat} label={cat}>
                  {CALCULATORS.filter((c) => c.category === cat).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="hidden space-y-5 lg:block">
            {CATEGORIES.map((cat) => (
              <div key={cat}>
                <p className="eyebrow mb-1.5 px-2 text-muted-foreground">
                  {cat}
                </p>
                <ul className="space-y-0.5">
                  {CALCULATORS.filter((c) => c.category === cat).map((c) => (
                    <li key={c.id}>
                      <Link
                        to="/app/engineering"
                        search={{ calc: c.id }}
                        className={cn(
                          'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors',
                          c.id === active.id
                            ? 'bg-graphite text-graphite-foreground'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                        )}
                      >
                        <span className="flex-1">{c.name}</span>
                        {c.safetyCritical ? (
                          <ShieldAlert
                            className={cn(
                              'size-3.5',
                              c.id === active.id ? 'text-gold' : 'text-warning',
                            )}
                            aria-label="Safety-critical"
                          />
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        {/* key resets local input state when switching calculators */}
        <CalculatorPanel key={active.id} def={active} />
      </div>

      <EnvironmentAssistant
        environmentId="engineering"
        environmentName="MINEIQ Engineering"
        routeTo="/app/engineering"
        specialist="Mining Engineering and EDSE Diagnostics"
        title="Live Engineering Synthesis and EDSE Diagnostic Brief"
        description="Combine deterministic calculator outputs with structured EDSE problem framing, missing-evidence checklists, ranked hypotheses and practical engineering trade-offs."
        placeholder="Describe an operational bottleneck, equipment performance drop or engineering trade-off (include site parameters and jurisdiction where relevant)..."
        starterPrompts={ENGINEERING_STARTERS}
        contextNote={`Active calculator: ${active.name} (${active.category.replace(/&/g, 'and')})`}
      />

      <EdseTeaser />
    </div>
  )
}

function CalculatorPanel({ def }: { def: CalculatorDef }) {
  const defaults = useMemo(
    () =>
      Object.fromEntries(
        def.inputs.map((i) => [i.key, String(i.defaultValue)]),
      ),
    [def],
  )
  const [raw, setRaw] = useState<Record<string, string>>(defaults)
  const touched = useRef(false)

  const values = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(raw).map(([k, v]) => [
          k,
          v.trim() === '' ? NaN : Number(v),
        ]),
      ),
    [raw],
  )
  const result = useMemo(() => def.compute(values), [def, values])
  const primary = result.outputs.find((o) => o.primary)

  // Record real user calculations (debounced) in the browser-local activity log.
  useEffect(() => {
    if (!touched.current || !result.ok || !primary) return
    const t = window.setTimeout(() => {
      logActivity({
        kind: 'calculation',
        title: def.name,
        detail: `${primary.label}: ${formatValue(primary.value, primary.decimals)} ${primary.unit}`,
        to: '/app/engineering',
      })
    }, 1500)
    return () => window.clearTimeout(t)
  }, [result, primary, def.name])

  const exportCsv = () => {
    const rows: (string | number)[][] = [
      ['MINEIQ calculation export'],
      ['Calculator', def.name],
      ['Generated', new Date().toISOString()],
      [],
      ['Input', 'Value', 'Unit'],
      ...def.inputs.map((i) => [i.label, raw[i.key] ?? '', i.unit]),
      [],
      ['Result', 'Value', 'Unit'],
      ...result.outputs.map((o) => [
        o.label,
        formatValue(o.value, o.decimals).replace(/,/g, ''),
        o.unit,
      ]),
      [],
      ['Method'],
      ...def.method.map((m) => [m]),
      [],
      ['Assumptions'],
      ...def.assumptions.map((a) => [a]),
      ...(result.warnings.length
        ? [[], ['Warnings'], ...result.warnings.map((w) => [w])]
        : []),
      [],
      [
        'Notice',
        'Decision support only. Not a certified engineering result. Site-specific review by a competent person is required before implementation.',
      ],
    ]
    downloadText(
      `mineiq-${def.id}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(rows),
    )
    toast.success('Calculation exported', {
      description: 'Inputs, results, method and assumptions saved as CSV.',
    })
    if (primary) {
      logActivity({
        kind: 'calculation',
        title: def.name,
        detail: `Exported · ${primary.label} ${formatValue(primary.value, primary.decimals)} ${primary.unit}`,
        to: '/app/engineering',
      })
    }
  }

  return (
    <section aria-labelledby="calc-title" className="min-w-0 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="eyebrow text-gold-strong">{def.category}</p>
          <h2 id="calc-title" className="mt-1 text-2xl font-medium">
            {def.name}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{def.summary}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              touched.current = false
              setRaw(defaults)
            }}
          >
            <RotateCcw /> Defaults
          </Button>
          <Button size="sm" onClick={exportCsv} disabled={!result.ok}>
            <Download /> Export CSV
          </Button>
        </div>
      </div>

      {def.safetyCritical ? (
        <div
          role="note"
          className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3.5 text-sm"
        >
          <ShieldAlert
            className="mt-0.5 size-4 shrink-0 text-warning"
            aria-hidden="true"
          />
          <p className="text-foreground/85">
            <strong className="font-semibold">Safety-critical subject.</strong>{' '}
            This calculation supports, but cannot authorise, operational
            activity. Designs must be prepared and approved by a competent
            person under the regulations and site procedures that apply to your
            project.
          </p>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1fr_1.05fr]">
        {/* Inputs */}
        <fieldset className="rounded-lg border border-border bg-card p-5">
          <legend className="eyebrow px-1 text-muted-foreground">
            Inputs · SI units
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {def.inputs.map((input) => {
              const id = `${def.id}-${input.key}`
              const invalid = !Number.isFinite(values[input.key])
              return (
                <div key={input.key} className="space-y-1.5">
                  <Label htmlFor={id} className="text-[0.8rem] font-medium">
                    {input.label}
                  </Label>
                  <div className="relative">
                    <Input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      step={input.step ?? 'any'}
                      min={input.min}
                      value={raw[input.key] ?? ''}
                      aria-invalid={invalid}
                      aria-describedby={input.help ? `${id}-help` : undefined}
                      onChange={(e) => {
                        touched.current = true
                        setRaw((r) => ({ ...r, [input.key]: e.target.value }))
                      }}
                      className="tabular bg-background pr-20 font-data text-sm"
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-data text-[0.72rem] text-muted-foreground">
                      {input.unit}
                    </span>
                  </div>
                  {input.help ? (
                    <p
                      id={`${id}-help`}
                      className="text-[0.72rem] leading-snug text-muted-foreground"
                    >
                      {input.help}
                    </p>
                  ) : null}
                </div>
              )
            })}
          </div>
        </fieldset>

        {/* Results */}
        <div className="space-y-4" aria-live="polite">
          {result.errors.length > 0 ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/5 p-5"
            >
              <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
                <CircleX className="size-4" aria-hidden="true" /> Cannot
                calculate
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground/80">
                {result.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg bg-graphite text-graphite-foreground">
              {primary ? (
                <div className="border-b border-graphite-foreground/10 p-5">
                  <p className="eyebrow text-graphite-foreground/55">
                    {primary.label}
                  </p>
                  <p className="mt-2 flex items-baseline gap-2">
                    <span className="tabular font-data text-4xl font-medium text-white md:text-5xl">
                      {formatValue(primary.value, primary.decimals)}
                    </span>
                    <span className="font-data text-sm text-gold">
                      {primary.unit}
                    </span>
                  </p>
                </div>
              ) : null}
              <dl className="grid grid-cols-2 gap-px bg-graphite-foreground/10">
                {result.outputs
                  .filter((o) => !o.primary)
                  .map((o) => (
                    <div key={o.key + o.unit} className="bg-graphite p-4">
                      <dt className="text-[0.72rem] text-graphite-foreground/60">
                        {o.label}
                      </dt>
                      <dd className="mt-1 font-data text-base text-white tabular">
                        {formatValue(o.value, o.decimals)}{' '}
                        <span className="text-[0.7rem] text-graphite-foreground/55">
                          {o.unit}
                        </span>
                      </dd>
                    </div>
                  ))}
              </dl>
            </div>
          )}

          {result.ok ? (
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Info className="size-4 text-gold-strong" aria-hidden="true" />{' '}
                What this means
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {result.explanation}
              </p>
            </div>
          ) : null}

          {result.warnings.length > 0 ? (
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <AlertTriangle
                  className="size-4 text-warning"
                  aria-hidden="true"
                />{' '}
                Check these values
              </p>
              <ul className="mt-2 space-y-1.5 text-sm text-foreground/80">
                {result.warnings.map((w) => (
                  <li key={w} className="flex gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-2 size-1 shrink-0 rounded-full bg-warning"
                    />
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-5">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <FunctionSquare
              className="size-4 text-gold-strong"
              aria-hidden="true"
            />{' '}
            Method
          </p>
          <ol className="mt-3 space-y-1.5">
            {def.method.map((m) => (
              <li
                key={m}
                className="rounded bg-muted px-3 py-1.5 font-data text-[0.78rem] text-foreground/85"
              >
                {m}
              </li>
            ))}
          </ol>
        </div>
        <div className="rounded-lg border border-border bg-card p-5">
          <p className="text-sm font-semibold">Assumptions and limits</p>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            {def.assumptions.map((a) => (
              <li key={a} className="flex gap-2">
                <span
                  aria-hidden="true"
                  className="mt-2 size-1 shrink-0 rounded-full bg-gold"
                />
                {a}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function EdseTeaser() {
  return (
    <section className="grid gap-6 rounded-xl border border-border bg-card p-6 md:grid-cols-[auto_1fr_auto] md:items-center">
      <span className="flex size-11 items-center justify-center rounded-lg bg-graphite text-gold">
        <HardHat className="size-5" aria-hidden="true" />
      </span>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-sans text-base font-semibold tracking-normal">
            EDSE — Engineering Diagnosis and Solution Engine
          </h2>
          <StatusPill status="partial" />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          The MINEIQ Intelligence Engine (mineiq-analyse) is active and applies
          EDSE principles — problem definition, missing evidence, classified
          hypotheses and trade-offs — here and in the Intelligence Workspace.
          Interactive Five Whys, fishbone, fault tree and FMEA worksheets remain
          in development.
        </p>
      </div>
      <Button asChild variant="outline">
        <Link to="/app/workspace">
          Describe a problem <ArrowRight />
        </Link>
      </Button>
    </section>
  )
}
