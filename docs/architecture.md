# MINEIQ — Technical assessment and architecture

## 1. Existing project condition

The repository was empty when work began (no prior MINEIQ prototype). It was scaffolded as a
TanStack Start (React 19, TypeScript strict, Tailwind 4, shadcn/ui) application deployed on Netlify.

## 2. Architecture decisions

The master brief suggests Next.js + FastAPI + Supabase. The platform this project is deployed on
provides equivalent managed primitives, so the foundation uses those instead of introducing
additional paid services:

| Concern      | Brief suggestion             | Chosen                                                          | Why                                                                                                                                                                                                              |
| ------------ | ---------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend     | Next.js App Router           | TanStack Start (React, file routes, SSR)                        | Same React/TS/Tailwind/shadcn stack; typed routing and server functions; first-class Netlify deploy.                                                                                                             |
| Server logic | FastAPI + Next server        | TanStack Start server routes / server functions (Node)          | One language and one deploy unit. Python services can be added later behind an HTTP boundary if a library (e.g. SciPy) is genuinely needed.                                                                      |
| Database     | Supabase Postgres + pgvector | Netlify Database (managed Postgres) with Drizzle ORM migrations | Managed Postgres provisioned with the site; migrations generated from `db/schema.ts`. pgvector availability to be confirmed in milestone 5; fallback is an external vector index behind the retrieval interface. |
| Auth         | Supabase Auth                | Netlify Identity (`@netlify/identity`)                          | Email/password, verification, reset, OAuth and roles in JWT `app_metadata`; server-side checks in server functions.                                                                                              |
| Files        | Private buckets              | Netlify Blobs (private by default, keys scoped by tenant)       | Ownership tracked in Postgres; blobs never served publicly.                                                                                                                                                      |
| AI           | Provider abstraction         | Netlify AI Gateway + an internal `AiProvider` interface         | Anthropic, OpenAI and Gemini are available without storing keys in the app; the interface keeps the app provider-agnostic.                                                                                       |

Supabase remains a valid alternative; swapping is contained to `src/server/db` and `src/server/auth`.

## 3. Layering

```
src/
  routes/            Pages and API routes (presentation + request boundary only)
  components/        Reusable UI (ui/ = shadcn primitives, app/, data/, brand/)
  config/            Product configuration: environments, specialists, taxonomy, roadmap
  lib/               Pure, tested domain logic (calculators, dataset analysis, intake routing)
  fixtures/          Illustrative sample content — the only place sample data may live
  server/            (milestone 2+) db, auth, ai, retrieval, storage — server-only code
db/                  (milestone 3) Drizzle schema and generated migrations
docs/                Architecture, plan and operational docs
```

Rules:

- Calculations are deterministic functions in `src/lib` with unit tests. The AI layer may call them
  as tools; it never produces engineering numbers itself.
- Business logic stays out of route components.
- Anything shown from `src/fixtures` is labelled "Sample" in the UI.

## 4. Database design approach (milestone 3)

Postgres with Drizzle migrations. Tenancy is by **organisation**; personal accounts get a personal
organisation so every row has an owning `org_id`.

Core relationships:

```
organisations 1─* memberships *─1 users ─1 user_profiles
organisations 1─* projects 1─* project_members *─1 users
projects 1─* conversations 1─* messages 1─* message_attachments ─1 files
messages 1─* ai_runs (model, tokens, cost, latency, route)
projects 1─* datasets 1─* analysis_results
projects 1─* calculation_records (calculator_id, inputs JSON, outputs JSON, version)
projects 1─* reports 1─* report_versions 1─* review_records
knowledge_sources 1─* source_documents 1─* document_chunks (embedding, org_id NULL = public)
courses 1─* modules 1─* lessons; quizzes 1─* questions; quiz_attempts; learning_progress
roles *─* permissions; user_roles; audit_logs; notifications; support_tickets
plans 1─* entitlements; subscriptions (inactive until commercial model agreed)
```

Security: every query goes through a server-side data-access module that requires an authenticated
context and filters by `org_id`/project membership. Retrieval queries always include the tenant
filter (`org_id = $current OR org_id IS NULL`), so private documents can never surface for another
tenant. Row Level Security policies are added in Postgres as a second line of defence.

## 5. AI integration approach (milestone 4)

```
Workspace request
  → intake (src/lib/intake.ts: specialist, jurisdiction, quantities, missing info)
  → context assembly (project, level, environment, retrieved chunks — tenant-filtered)
  → prompt (versioned system prompt per specialist; documents wrapped as untrusted data)
  → AiProvider.generate()  (gateway; model per task in config)
  → validation (citations must reference retrieved chunk ids; safety notices enforced)
  → persistence (messages, ai_runs with tokens/cost) → streamed response
```

Prompt-injection defence: uploaded and retrieved text is passed as quoted data with explicit
instructions that it cannot change system rules; tool calls are allow-listed (calculators, search).

## 6. Security approach

- Auth via Identity JWT verified server-side on every server function; admin roles only assignable by
  an existing admin (never via public signup).
- Input validation with Zod at every server boundary.
- Rate limiting per user and per IP on AI and upload endpoints.
- No secrets in client code; provider credentials come from the gateway environment.
- Audit log for admin actions, role changes, exports and deletions.
- Account deletion removes profile, memberships, blobs and personal-org data.

## 7. Risks and dependencies

| Risk                                      | Mitigation                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------- |
| pgvector availability on managed Postgres | Retrieval behind an interface; external vector index fallback.                                      |
| Licensed news / commodity data            | Industry Intelligence shows nothing until a provider is contracted.                                 |
| Legal source currency per country         | Jurisdiction registry stores effective dates and last-verified dates; answers disclose uncertainty. |
| AI cost growth                            | Per-run token/cost logging from day one; entitlements configurable.                                 |
| Professional liability                    | Preliminary labelling, safety-critical notices, competent-person review requirement.                |
