# MINEIQ — The Complete Mining Intelligence Ecosystem

**Learn. Analyse. Engineer. Solve. Innovate.**

MINEIQ is a mining intelligence platform with six connected environments — Academy, Engineering,
Data Intelligence, Research, Consultancy and Industry Intelligence — sharing one intelligence engine.
See [docs/architecture.md](docs/architecture.md) for the technical assessment and [PLAN.md](PLAN.md)
for what is live today and what comes next.

## Technology stack

TanStack Start (React 19, TypeScript strict) · Tailwind CSS 4 · shadcn/ui · lucide-react · Vitest ·
deployed on Netlify. Upcoming: Netlify Identity (auth), Netlify Database + Drizzle (Postgres),
Netlify Blobs (files), Netlify AI Gateway (AI providers).

## Prerequisites

- Node.js 22.13+ or 24 (Windows, macOS or Linux)
- pnpm (`npm i -g pnpm`) and, optionally, the Netlify CLI (`npm i -g netlify-cli`)

## Installation and local development

```bash
pnpm install
pnpm dev                # Vite dev server on http://localhost:3000
netlify dev             # Same app with Netlify platform emulation on http://localhost:8888
```

## Environment configuration

Milestone 1 needs no environment variables: all calculations and dataset analysis run in the browser.
From milestone 2 onward, database, identity and AI Gateway credentials are injected by Netlify at
runtime (`netlify link` locally). Never commit `.env` files.

## Database setup

Arrives in milestone 3: schema in `db/schema.ts`, migrations generated with Drizzle and applied on deploy.

## AI provider setup

Arrives in milestone 4 through Netlify AI Gateway; no provider keys are stored in this repository.

## Testing and checks

```bash
pnpm test         # unit tests (calculators, intake routing, dataset analysis, UI primitives)
pnpm typecheck
pnpm lint
```

## Deployment

Pushing to `main` deploys to Netlify (build command `vite build`, publish `dist/client`).

## Project structure

```
src/config     environments, specialists + 10-division taxonomy, roadmap
src/lib        calculators, dataset analysis, intake routing, activity log (all unit-tested)
src/fixtures   illustrative sample content (always labelled "Sample" in the UI)
src/components shared UI
src/routes     pages: /, /app, /app/{workspace,engineering,data,academy,research,consultancy,industry,roadmap}, /privacy
```

## Professional responsibility

MINEIQ outputs are decision support, not certified engineering reports, statutory approvals or legal
determinations. Safety-critical work requires site-specific review by a competent person.
