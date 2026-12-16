# EduPro — Multi-College Education & Examination Platform

Multi-tenant SaaS for colleges: accounts & approvals, examinations with
auto-evaluation, rankings, XLSX exports, events, communities and analytics.

## Stack

| Layer        | Technology                                   |
|--------------|----------------------------------------------|
| Backend      | Rust · Axum · Tokio · sqlx · PostgreSQL      |
| Frontend     | Next.js (App Router) · React · TypeScript    |
| Database     | PostgreSQL 17 with Row-Level Security (RLS)  |
| Media        | Local storage now → Cloudflare R2 later      |
| Jobs         | Postgres-backed job table (no extra service) |

## Repository layout

```
edupro/
├── backend/        # Rust API (Axum)
│   ├── src/
│   ├── migrations/ # SQL migrations (sqlx)
│   └── tests/
├── web/            # Next.js frontend (SSR/SEO for public pages)
├── storage/        # Local media files (uploads, exports)
└── docs/           # SRS, API, security documentation
```

## Local setup (Windows)

### 1. Prerequisites

- Rust (rustup) — `winget install Rustlang.Rustup`
- Node.js 20+ — already installed
- PostgreSQL 17 — `winget install PostgreSQL.PostgreSQL.17`

### 2. Database

```powershell
createdb edupro          # or: createdb -U postgres edupro
```

Set the connection string in `backend/.env`:

```
DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/edupro
BIND_ADDR=127.0.0.1:3001
```

### 3. Backend

```powershell
cd backend
cargo run                # runs migrations automatically, listens on :3001
```

### 4. Frontend

```powershell
cd web
npm install              # already done during scaffold
npm run dev              # http://localhost:3000
```

Production build + serve:

```powershell
cd web
npm run build
npm run start            # http://localhost:3000
```

### 5. Demo data (optional)

```powershell
# college + posts + events + privacy test cases
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" `
  -U postgres -h 127.0.0.1 -d edupro -w -f backend\seed\demo.sql

# roster with real logins: 1 admin + 4 teachers + 100 students
$env:Path = "C:\Arise\tools\mingw64\bin;$env:USERPROFILE\.cargo\bin;$env:Path"
cargo run --bin seed_roster
```

`seed_roster` is idempotent — re-running refreshes names and password hashes
instead of duplicating rows. It creates (or re-approves) **Sunrise College of
Engineering & Technology** with real Argon2id-hashed credentials:

| Role | Email | Password |
|---|---|---|
| College admin | `admin@sunrise.demo` | `Admin@1234` |
| Teacher | `teacher1@sunrise.demo` … `teacher4@` | `Teacher@1234` |
| Student | `student001@sunrise.demo` … `student100@` | `Student@1234` |
| Super admin | `super@edupro.demo` | `Super@1234` |

Every 10th student is seeded with `allow_public_ranking = FALSE` (10 opt-outs),
so the public rankings tab must show at most 90 of the 100 students.

The `demo.sql` seed also creates **privacy test cases** that must stay hidden:

| Seeded row | Must be hidden because |
|---|---|
| `greenfield-poly` college | status = `pending` |
| `INTERNAL: staff meeting notes` post | status = `draft` |
| `INTERNAL faculty retreat` event | status = `draft` |
| student **Vikram Singh** in rankings | `allow_public_ranking = FALSE` |
| student **Ananya Das** in rankings | membership status = `pending` |

### 6. Verification

Two PowerShell suites assert the privacy invariants end-to-end (backend on
`:3001`, frontend on `:3000`):

```powershell
# 18 checks — API responses + privacy invariants
powershell -ExecutionPolicy Bypass -File backend\scripts\verify.ps1

# 28 checks — pages actually render the right (and only the right) data
powershell -ExecutionPolicy Bypass -File backend\scripts\verify-web.ps1
```

Both exit `0` only when every check passes, so they can gate CI.

> **Windows note:** these scripts are UTF-8 **with BOM**. PowerShell 5.1 reads
> BOM-less UTF-8 as CP1252, which turns a UTF-8 em-dash byte into `"` and
> breaks parsing. Keep the BOM when editing them.

## Public college discovery (no login required)

Anonymous visitors can search colleges and view what the college chooses to
publish:

| Route | Content |
|---|---|
| `/colleges` | Search directory — search bar + filters (city, course, name) |
| `/colleges/[slug]` | Profile: logo, about, courses, contact, affiliation |
| `/colleges/[slug]/posts` | Public posts (text / image / video / audio) |
| `/colleges/[slug]/events` | Events conducted — dates, venue, status |
| `/colleges/[slug]/rankings` | Highlighted toppers — ranks 1/2/3, batch-wise |

Privacy rules enforced server-side:

- Only `approved` colleges with `public_visible = TRUE` appear publicly.
- Only posts/events explicitly marked public are ever served — drafts and
  internal notices cannot leak.
- Rankings expose **name + institutional ID + score only**, and only for
  students with `allow_public_ranking = TRUE` (opt-out anytime).
- Phone numbers, emails, mark sheets and student lookups are never public.
- Public endpoints are rate-limited and cacheable (bot-safe).

## SEO strategy

- **SSG/ISR** for public college pages — pre-rendered, crawlable, fast.
- **`generateMetadata`** — unique title/description/OG image per college.
- **JSON-LD** structured data: `EducationalOrganization`, `Event`,
  `BreadcrumbList` → eligible for Google rich results.
- **`sitemap.xml` + `robots.txt`** generated from approved colleges.
- Canonical URLs, Open Graph + Twitter cards for shared links.
- Dashboard/login routes are `noindex` (behind authentication).
- Core Web Vitals: `next/image`, Brotli compression (API), zero CLS.

## Security model (summary)

- **Tenant isolation** — every college-owned row carries `tenant_id`; PostgreSQL
  RLS policies enforce it at the database layer (second line of defence after
  application authorization).
- **Passwords** — Argon2id hashing; never plaintext.
- **Sessions** — server-side sessions, HttpOnly + Secure + SameSite cookies.
- **Authorization** — role + resource checks in every handler; frontend hiding
  is never trusted.
- **Audit log** — every sensitive mutation records actor, action, old/new value.
- **Media** — MIME/magic-byte validation, random storage keys, 50 MB limit,
  signed expiring download URLs.

## Roadmap

- **Release 1 (MVP)** — auth, college approval, students/teachers, unique IDs,
  exam engine, auto-evaluation, ranks 1/2/3, XLSX/CSV/PDF export.
- **Release 2** — attendance, assignments, re-evaluation, notifications,
  live exam monitor.
- **Release 3** — events + participant CSV, communities, 50 MB media, certificates.
- **Release 4** — analytics/AI assists, load testing (5,000 concurrent), cloud
  deployment, Android app.
