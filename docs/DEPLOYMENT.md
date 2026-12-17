# Deployment Plan — 100% Free Tier

> Verified against provider pricing/docs in December 2026. Every service below has a
> permanent $0 tier with **no credit card required** (noted exceptions marked ⚠).

## 1. Recommended free stack

| Layer | Provider | Free allowance | Catch |
|---|---|---|---|
| Frontend (Next.js SSR) | **Vercel Hobby** | 100 GB transfer, 1M CDN req/mo, 100 deploys/day, unlimited preview deployments | Non-commercial use only (fine for a demo/portfolio project) |
| API (Rust/Axum) | **Render Free web service** | 750 instance-hours/mo, 512 MB RAM, native Cargo build, TLS + `*.onrender.com` | Spins down after 15 idle min (~1 min cold start); ephemeral disk |
| Database (Postgres 18) | **Neon Free** | 1 GB storage, 100 CU-hours/mo, autoscale to 2 CU, 5 GB egress, scale-to-zero after 5 min | Compute suspends when idle (wakes in ~100s of ms) |
| Object storage (uploads) | **Cloudflare R2 Free** | 10 GB, 1M writes + 10M reads/mo, **$0 egress forever** | Optional — see §5 |
| CI/CD | **GitHub Actions** | Unlimited min on public repo (2,000 min/mo private) | 20 min/job build timeout |
| Uptime monitor | **UptimeRobot Free** | 50 monitors, 5-min interval, email alerts | HTTP(s) only |
| Domain | provider subdomains | `*.vercel.app`, `*.onrender.com`, `*.pages.dev` + managed TLS | Custom apex domain ≈ $10–15/yr (only real cost) |

**Why this combo**

- The web app proxies `/api/*` → backend through `next.config.ts` rewrites (same-origin,
  no CORS needed in the browser). Vercel applies `rewrites()` natively; set `API_ORIGIN`
  to the Render URL and the browser never sees a cross-origin request.
- The backend has **zero compile-time SQLx macros**, so builds need no database. Migrations
  run automatically at startup (`sqlx::migrate!` in `main.rs`), so the first boot against an
  empty Neon database creates the full schema + demo seeds.
- Render's 750 hours ≈ one always-on service (720–744 h/month). See §4 for keeping it awake.

## 2. One-time setup (≈20 minutes)

### 2.1 Neon — database (2 min)

1. Sign up at <https://console.neon.tech> (no credit card).
2. Create project → copy the **pooled** connection string (`…-pooler…`, `sslmode=require`).
3. Optional: run seeds by simply booting the API once (migrations auto-apply), or restore a dump:
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" -Fc -h 127.0.0.1 -U postgres edupro edupro.dump
   & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" --no-owner -d <NEON_URL> edupro.dump
   ```

### 2.2 Render — API (5 min)

**Fast path (recommended):** the repo root now contains a `render.yaml` blueprint.

1. Sign up at <https://dashboard.render.com> with GitHub (no credit card).
2. **New → Blueprint** → import `vinut007/Arise` → Render reads `render.yaml` and
   creates the service with the correct root directory (`backend`), build command
   (`cargo build --release --locked --jobs 2`), start command, and health check.
3. Add the two prompted env vars when asked (they are `sync: false` in the blueprint):
   `DATABASE_URL` (Neon pooled URL from §2.1) and `ALLOWED_ORIGINS`
   (`https://<your-app>.vercel.app` — or add it later, it only affects direct
   cross-origin calls; the normal flow goes through the Vercel proxy).
4. Create → first build takes ~5–15 min → note the URL `https://<name>.onrender.com`.
5. Smoke test: `https://<name>.onrender.com/api/v1/health` → `{"status":"ok"}`.

**Manual path** (if you prefer not to use the blueprint): **New → Web Service** →
import `vinut007/Arise` → settings:

| Field | Value |
|---|---|
| Root directory | `backend` |
| Runtime | `Rust` |
| Build command | `cargo build --release --locked --jobs 2` |
| Start command | `./target/release/edupro-api` |
| Health check path | `/api/v1/health` |
| Instance type | **Free** (0.1 CPU / 512 MB) |

Environment (Env tab): `DATABASE_URL`, `ALLOWED_ORIGINS`, and
`RUST_LOG=edupro_api=info,tower_http=info`. `PORT` is injected by Render —
the API binds to it automatically (`config.rs`: `BIND_ADDR` → `PORT` → `127.0.0.1:3001`).

> ⚠ If the free build dies with an out-of-memory or timeout error, switch the build
> command to `cargo build --locked --jobs 1` and the start command to
> `./target/debug/edupro-api` (a debug-profile build compiles ~3× faster and fits
> comfortably in 512 MB; slightly slower responses, fine for a demo).

> ⚠ Render's free Postgres **expires after 30 days** — that is why Neon (permanent) is the
> database and Render only runs the API.

### 2.3 Vercel — frontend (3 min)

1. Sign up at <https://vercel.com> with GitHub (Hobby plan, no credit card).
2. **Add New Project → Import `vinut007/Arise`** → settings:
   | Field | Value |
   |---|---|
   | Root Directory | `web` |
   | Framework preset | Next.js (auto-detected) |
3. **Environment variables** (Project → Settings → Environment Variables):
   | Key | Value | Required |
   |---|---|---|
   | `API_ORIGIN` | `https://<name>.onrender.com` (from §2.2) | **yes** — used by the `/api/*` rewrite *and* by server-side data fetches |
   | `NEXT_PUBLIC_SITE_URL` | `https://<project>.vercel.app` | optional — canonical URLs in `sitemap.ts`/`robots.ts` |
   | `NEXT_PUBLIC_API_URL` | *(leave unset)* | the client then calls `/api/...` relative → same-origin proxy |
4. Deploy → `https://<project>.vercel.app`.
5. Re-run smoke test through the proxy: `https://<project>.vercel.app/api/v1/health`.

### 2.4 Uptime monitor (2 min)

1. <https://uptimerobot.com> → add monitor for `https://<name>.onrender.com/api/v1/health`
   every 5 minutes. This both alerts you on outages **and** keeps the free instance awake (§4).

### 2.5 CI on every push (already wired)

`.github/workflows/ci.yml` runs lint + build on each push; Render and Vercel each auto-deploy
on push to `main`. No manual deploys needed after first setup.

## 3. Environment variable reference

| Variable | Where | Purpose |
|---|---|---|
| `DATABASE_URL` | Render | Postgres connection (Neon pooled, `sslmode=require`) |
| `ALLOWED_ORIGINS` | Render | CORS allowlist; comma-separated, e.g. `https://x.vercel.app,http://localhost:3000` |
| `RUST_LOG` | Render | `edupro_api=info,tower_http=info` |
| `PORT` | Render (auto) | Injected by Render; the API binds to it (`BIND_ADDR` is an optional local override) |
| `API_ORIGIN` | Vercel | Backend base URL — used by the `/api/*` rewrite **and** by server-side fetches in `web/src/lib/api.ts` |
| `NEXT_PUBLIC_SITE_URL` | Vercel (optional) | Canonical origin for `sitemap.ts` / `robots.ts` |
| `NEXT_PUBLIC_API_URL` | leave unset | When unset, the browser calls `/api/...` relative → same-origin proxy (no CORS) |
| `cookie_secure()` | code (auto) | Session cookies get `Secure` automatically when served over HTTPS |

Local dev is unchanged: `.env` + `npm run dev` + API on `127.0.0.1:3001`.

## 4. Free-tier limits & how to live inside them

- **Render cold start** (~1 min after 15 min idle): the UptimeRobot ping every 5 min keeps it
  warm. Cost: ~720–744 instance-hours/month, inside the 750 free hours. If you exceed 750,
  Render suspends services until the next month — remove the monitor if you'd rather sleep
  and accept cold starts.
- **Neon scale-to-zero**: after 5 idle minutes compute suspends; first query after that takes
  ~100–500 ms extra. Irrelevant for a demo. The 1 GB storage cap is the real ceiling — export
  with `pg_dump` monthly if the DB grows.
- **Vercel Hobby**: pauses features at 100 GB/mo instead of billing you. Non-commercial only.
- **Ephemeral disk on Render**: files written under `storage/uploads` are lost on every
  redeploy/spin-down (§5 fixes this for uploads that must persist).
- **Never** commit `.env` — it is git-ignored; only `.env.example` is tracked.

## 5. File uploads (optional, still free)

The API stores uploads on local disk (`storage/uploads`), which is ephemeral on Render.
Two free options:

- **Demo (no code change):** accept the limitation — uploads survive until the next redeploy.
- **Persistent:** Cloudflare R2 free tier (10 GB, no egress fees) via any S3-compatible SDK;
  add an `STORAGE_BACKEND=r2` mode to the upload handler. Bucket + access token are created
  in the R2 dashboard (⚠ R2 may ask for a card on file; usage stays $0 inside the free tier).

## 6. Future migration — "move to the next best platform"

The stack is deliberately portable. Nothing vendor-specific is in the code:

| Portability lever | Status |
|---|---|
| All config via env vars (`DATABASE_URL`, `BIND_ADDR`, `ALLOWED_ORIGINS`, `API_ORIGIN`) | ✅ done |
| Standard Postgres — any host works (`pg_dump`/`pg_restore` or auto-migrated by `sqlx::migrate!`) | ✅ done |
| Frontend is stock Next.js — deployable to Vercel, Netlify, Cloudflare, or `next start` behind any reverse proxy | ✅ done |
| Backend is one static binary — runs anywhere a Linux/macOS process runs | ✅ done |
| Container image (`backend/Dockerfile`) — the universal migration ticket | ➕ add when you move |

**Migration runbook (any target platform):**

1. `pg_dump -Fc` from the old DB → `pg_restore` into the new one (or point the new platform
   at a Neon project — Neon itself is host-agnostic and can move with you).
2. Deploy backend: either the binary (§2.2 build/start commands) or a Dockerfile
   (`FROM rust:1.xx AS build … FROM debian:bookworm-slim`), setting the same env vars.
3. Deploy frontend: set `API_ORIGIN` to the new backend URL.
4. Update `ALLOWED_ORIGINS` on the backend to the new frontend URL.
5. Repoint the uptime monitor; keep the old stack up until the new one passes
   `verify-w3.ps1` + `verify-w2.ps1` against the production URL
   (`$env:EDURO_API="https://<new-backend>"; powershell -File backend\scripts\verify-w3.ps1`).

**Candidate targets when you outgrow free (cheapest-first):**

| Platform | Approx. cost | Why move |
|---|---|---|
| **Hetzner CX22** (VPS + Docker Compose) | ~€4/mo | Full control, no spin-down, runs API + Postgres + web on one box |
| **Railway** | $5/mo credit then usage | Git-push deploys with zero config, managed Postgres |
| **Fly.io** | per-machine ~$5/mo | Global anycast, Dockerfile-native, WebSockets |
| **Render/Neon paid tiers** you already use | $7 + $19/mo | Zero migration effort — just upgrade the plan in place |

Recommended order: **stay on free until traffic or the 1 GB DB cap forces a decision**, then
Hetzner (cheapest) or Railway (least effort).

## 7. Cost summary

| Scenario | Monthly cost |
|---|---|
| Demo / portfolio, inside free limits (§4) | **$0** |
| + custom domain (optional) | ~$10/year |
| First paid upgrade (Hetzner CX22, everything on one box) | ~€4/mo |
