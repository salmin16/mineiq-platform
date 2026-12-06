import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'

import { Logo } from '@/components/brand/logo'

export const Route = createFileRoute('/privacy')({
  head: () => ({ meta: [{ title: 'Privacy and support | MINEIQ' }] }),
  component: Privacy,
})

function Privacy() {
  return (
    <div className="min-h-screen bg-background">
      <header className="bg-graphite">
        <div className="mx-auto flex max-w-content items-center justify-between px-4 py-5 sm:px-6">
          <Link to="/" aria-label="MINEIQ home">
            <Logo />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-graphite-foreground/75 hover:text-gold"
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> Home
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-reading px-4 py-14 sm:px-6">
        <p className="eyebrow text-gold-strong">Privacy</p>
        <h1 className="mt-2 text-4xl font-medium">
          How MINEIQ handles your data today
        </h1>
        <div className="mt-8 space-y-5 leading-relaxed text-muted-foreground">
          <p>
            MINEIQ uses Supabase Authentication to protect workspace access,
            essential browser storage for your sign-in session and local chat
            history, and local browser execution for engineering calculators and
            CSV dataset profiling. Prompts submitted to the active MINEIQ
            Intelligence Engine (mineiq-analyse) are processed by our edge
            function to generate structured technical responses.
          </p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-foreground">
                Engineering calculators
              </strong>{' '}
              run entirely in your browser.
            </li>
            <li>
              <strong className="text-foreground">Datasets</strong> you open in
              Data Intelligence are read and analysed locally; the file is never
              uploaded.
            </li>
            <li>
              <strong className="text-foreground">Recent activity</strong> shown
              on the dashboard is stored in your browser’s local storage and can
              be cleared from the dashboard at any time.
            </li>
            <li>
              <strong className="text-foreground">
                Intelligence Workspace and environment prompts
              </strong>{' '}
              are pre-routed locally and sent to the active MINEIQ Intelligence
              Engine (mineiq-analyse) when you request a synthesis. Avoid
              including confidential personal credentials or restricted client
              secrets in guest sessions.
            </li>
          </ul>
          <p>
            When user accounts and persistent project storage are introduced,
            this page will be replaced by a full privacy policy covering data
            retention, tenant isolation, account deletion and the obligations in
            the jurisdictions where MINEIQ operates.
          </p>
          <h2
            id="support"
            className="scroll-mt-8 pt-6 text-2xl font-medium text-foreground"
          >
            Support
          </h2>
          <p>
            A help centre and support ticketing arrive together with user
            accounts. The current scope and the order of upcoming features are
            on the{' '}
            <Link
              to="/app/roadmap"
              className="text-gold-strong underline underline-offset-4"
            >
              product roadmap
            </Link>
            .
          </p>
        </div>
      </main>
    </div>
  )
}
