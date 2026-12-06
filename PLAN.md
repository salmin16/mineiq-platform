# MINEIQ delivery plan

Milestones mirror `src/config/roadmap.ts`, which drives the in-app roadmap page. A milestone is
complete only when its functionality is implemented and tested.

| #   | Milestone                                                                      | Status    |
| --- | ------------------------------------------------------------------------------ | --------- |
| 1   | Product surface and engineering calculators                                    | Delivered |
| 2   | Accounts, onboarding and roles (Netlify Identity)                              | Next      |
| 3   | Data foundation, projects and history (Netlify Database + Drizzle)             | Planned   |
| 4   | Central intelligence engine (AI Gateway, provider abstraction, usage tracking) | Planned   |
| 5   | Knowledge base and Research (ingestion, embeddings, citations)                 | Planned   |
| 6   | Engineering and EDSE (diagnosis workflow, RCA tools, more calculators)         | Planned   |
| 7   | Data Intelligence at scale (secure uploads, XLSX/PDF/DOCX, saved analyses)     | Planned   |
| 8   | Academy and Consultancy (courses, quizzes, report builder, exports)            | Planned   |
| 9   | Industry Intelligence (licensed news and market data)                          | Planned   |
| 10  | Administration and commercial readiness                                        | Planned   |
| 11  | Quality, security and global readiness (i18n, units, backups)                  | Planned   |

## Milestone 1 — delivered

- Landing page, app shell with desktop sidebar and mobile navigation, dashboard, roadmap, privacy page.
- Six environment pages. Engineering and Data Intelligence are partly live; the other four show scope
  and status without fake content.
- Six deterministic calculators with method, assumptions, validation, warnings and CSV export.
- Browser-side CSV profiling: typing, missing values, statistics, trend, IQR outliers, findings, chart, export.
- Intelligence Workspace with rule-based specialist routing, jurisdiction detection (from the question,
  not the user's location), quantity extraction and EDSE intake lists. No AI responses are shown.
- 34 unit tests covering calculators, intake routing and dataset analysis.

## Decisions needed from the product owner

- Which AI provider/model to default to (Anthropic, OpenAI or Gemini are all available through the gateway).
- News and commodity data providers (licensed feeds are paid services; not introduced without approval).
- Commercial plans and entitlements (no payments or restrictions are active).
