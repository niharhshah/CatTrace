# Cat Telemetry PWA

A mobile-first Progressive Web App (PWA) for tracking feline health telemetry, weight trends, preventive care, symptoms, and AI-parsed veterinary diagnostic reports.

## Tech Stack

- **Framework:** Next.js 15 (App Router, TypeScript)
- **Styling & UI:** Tailwind CSS v4, shadcn/ui primitives, Lucide Icons
- **Charts:** Recharts
- **Database:** Turso (libSQL) + Drizzle ORM *(with local-first `localStorage` persistence)*
- **AI / OCR:** Google Gemini API (`@google/generative-ai`, `gemini-3.5-flash-lite` primary with fallback)
- **Deployment Target:** Vercel Serverless

## Features

- **Cat Profile Management**
  - Starts clean with no pre-seeded cats; sequential quick-fill defaults when adding cats manually (`Name`, `Date of Birth`, `Breed`, `Vaccination`, `Neutered / Spayed?`).
  - Top-left **Manage Cats** drawer to edit profiles or mark a cat as deceased (with confirmation, memorial toast, grayed-out name, and read-only lock).
- **30-Day Weight Telemetry**
  - Interactive Recharts `LineChart` showing weight trajectory and signed 30-day delta from `(today - 30 days)` through `today`.
  - Prevents future dates and duplicate same-day weight entries.
- **Preventive Care & Symptoms**
  - Lower-right quick-action FAB to log weight, deworming dates, vaccine records (`Vaccine Date` + `Next Due Date`), and common symptoms (`Vomit`, `Diarrhea`, `Hairball`, or custom notes).
  - Disabled automatically for deceased cats; blocks duplicate entries per cat.
- **AI Diagnostic Report Extraction (`/api/parse-pdf`)**
  - Accepts PDFs up to `4.5 MB` (Vercel serverless limit) and validates `%PDF-` headers and page bounds before calling Gemini.
  - Rejects non-medical/non-vet documents early (`422 Not a lab report`).
  - Adapts dynamically to any report type (`CBC`, `LFT`, `KFT`, `Urinalysis`, `USG`, `MRI`, `X-Ray`, etc.) with `AbnormalValues`, tabular `Parameters`, or narrative `Findings` + `Impression`.
  - Per-cat background upload tracking allows switching cats safely while a report is processing.
  - Collapsible **Past Lab reports** section under Weight with 2-line High/Low summaries and inline full-report expansion.

## Project Structure

- `app/page.tsx` — Mobile-first dashboard UI and local-first state sync
- `app/api/parse-pdf/route.ts` — Serverless PDF validation & Gemini extraction endpoint
- `app/api/pets/route.ts` & `app/api/pets/[id]/route.ts` — Pet profile CRUD endpoints
- `app/api/logs/route.ts` — Weight, deworming, vaccine, and symptom logging endpoint
- `db/schema.ts` & `db/index.ts` — Drizzle ORM SQLite/Turso schema and lazy client
- `lib/pets.ts` — Shared types, validation, date helpers, and browser-safe ID generation

## Environment Variables

Copy `.env.example` to `.env.local` and configure your keys:

```bash
GEMINI_API_KEY=your_gemini_api_key
TURSO_DATABASE_URL=libsql://your-db.turso.io
TURSO_AUTH_TOKEN=your_turso_auth_token
```

> **Note:** If `TURSO_DATABASE_URL` is omitted during local development, the app runs in local-first mode using `localStorage`.

## Getting Started

```bash
npm install
npm run db:push   # Optional: push Drizzle schema to Turso
npm run dev
```

To verify a production build and strict typecheck:

```bash
npm run build
npx tsc --noEmit
```
