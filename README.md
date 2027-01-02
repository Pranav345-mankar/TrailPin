# 🧭 TrailPin

**Zero-auth, curated running route discovery platform for Nagpur & Pune.**

[![TrailPin CI](https://github.com/Pranav345-mankar/TrailPin/actions/workflows/ci.yml/badge.svg)](https://github.com/Pranav345-mankar/TrailPin/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-Express%205-339933?logo=node.js&logoColor=white)
![PostGIS](https://img.shields.io/badge/PostgreSQL-PostGIS-4169E1?logo=postgresql&logoColor=white)
![Vercel](https://img.shields.io/badge/Frontend-Vercel-000000?logo=vercel&logoColor=white)
![Render](https://img.shields.io/badge/API-Render-46E3B7?logo=render&logoColor=000000)

- **Live Frontend:** https://trail-pin-theta.vercel.app
- **Live API:** https://trailpin-api.onrender.com

![TrailPin Preview](docs/preview.png)

> Replace `docs/preview.png` with a screenshot of the live top-bar map view once captured.

---

## What TrailPin Does

TrailPin removes signup walls and cluttered route uploads so runners can immediately open the app, pick a city, choose their progression level, inspect elevation and nearby hydration spots, and head out running.

### Key Features

- **Zero-Friction Discovery:** No login or signup required. Switch between **Nagpur** and **Pune** with a single click and smoothly fly the map to that city's center.
- **4-Level Running Progression:** Routes are auto-classified (with optional metadata overrides) from short park loops up to 10K, 16K, and 21K Half Marathon corridors using [classifyRoute.ts](server/src/scripts/classifyRoute.ts):

  | Level | Key | Rule |
  | :--- | :--- | :--- |
  | **Just Started** | `just_started` | `surface === 'track'` OR (`distance_km <= 3.0` AND `elevation_gain_m < 30`) |
  | **Few Weeks In** | `few_weeks` | `3.0 < distance_km <= 7.0` AND `elevation_gain_m < 75` *(also short punchy climbs `<= 3.0 km` with `30–74m` gain)* |
  | **Intermediate** | `intermediate` | `7.0 < distance_km <= 14.0` OR `75 <= elevation_gain_m <= 160` |
  | **Challenge** | `challenge` | `distance_km > 14.0` OR `elevation_gain_m > 160` |

- **Top-Bar Strip + Full-Width Map:** Compact city toggle and level dropdown sit beside a horizontal scrollable strip of route mini-cards above a full-viewport Leaflet map with slope-colored polylines (flat/green, climb/orange, steep `>= 6%`/red).
- **Synced Elevation Profile:** Interactive full-width Recharts elevation chart hover-synced with the Leaflet map marker.
- **200m Refreshment Spot Finder:** Server-side PostGIS `ST_DWithin` spatial query backed by GIST indexes and a **7-day Overpass OSM cache** (`external_osm_id` deduplication) to surface nearby water, chai, cafe, and pharmacy stops.
- **1-Tap Route Export:**
  - **Open in Google Maps:** Direct keyless walking directions link with 4–5 evenly spaced waypoints and closed-loop handling (uses the ~95% index as destination so circular loops render properly instead of `0m`).
  - **Download `.gpx`:** Generates valid GPX 1.1 XML client-side from the selected route's coordinates and elevation profile.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Leaflet, Recharts, Lucide Icons, `oxlint` |
| **Backend** | Node.js, Express 5, TypeScript, `pg`, `cors`, `dotenv` |
| **Database / Geospatial** | PostgreSQL + PostGIS (`GEOGRAPHY(LineString, 4326)`, GIST indexing, `ST_DWithin`) |
| **Data Pipeline** | Overpass API (tracks & park loops), OSRM Foot Routing API (road/footpath snapping), Open-Meteo Elevation API (chunked elevation enrichment) |
| **Testing & CI** | Vitest, GitHub Actions (`.github/workflows/ci.yml` runs server tests + builds for both `server/` and `client/`) |
| **Hosting** | Vercel (Frontend), Render (Backend API), Neon (Managed Cloud PostGIS) |

---

## Repository & City Data Structure

Each city keeps its own isolated data workspace so Nagpur and Pune can be curated independently without overwriting one another:

```text
TrailPin/
├── .github/workflows/ci.yml        # Server tests & build + client build CI
├── client/                         # React + Vite frontend
│   └── src/
│       ├── components/
│       │   ├── ElevationChart.tsx  # Recharts elevation profile (hover-synced)
│       │   └── MapView.tsx         # Leaflet slope-colored map & spot pins
│       ├── utils/exportRoute.ts    # Google Maps URL & GPX 1.1 XML export
│       ├── App.tsx                 # Top-bar shell, city toggle, strip & floating pill
│       ├── index.css
│       └── types.ts
└── server/                         # Express + PostGIS API & CLI data pipeline
    ├── data/
    │   ├── nagpur/
    │   │   ├── manual-gpx/         # Curated 5K / 10K / 16K / 21K .gpx tracks
    │   │   ├── osm-raw.json        # Cleaned OSM candidates (from pull:osm)
    │   │   └── routes.meta.json    # Overrides (name, level, surface, notes, exclude)
    │   └── pune/
    │       ├── manual-gpx/
    │       ├── osm-raw.json
    │       └── routes.meta.json
    ├── src/
    │   ├── db/
    │   │   ├── migrate.ts          # Idempotent schema runner
    │   │   ├── pool.ts             # PostgreSQL connection pool
    │   │   ├── schema.sql          # PostGIS tables, constraints & indexes
    │   │   └── seed.ts             # Legacy safe seed (ON CONFLICT DO NOTHING)
    │   ├── scripts/
    │   │   ├── classifyRoute.ts    # Pure 4-level classifier & hysteresis gain calc
    │   │   ├── pullOsm.ts          # Overpass pull + stitching + Open-Meteo elevation
    │   │   ├── generateLongRoutes.ts # OSRM foot-snapped 5K–21K GPX generator
    │   │   └── feedCity.ts         # Upserts city routes & cleans excluded slugs
    │   ├── services/
    │   │   ├── gpxParser.ts        # GPX parser & Haversine distance utility
    │   │   └── osmCache.ts         # 7-day Overpass refreshment spot cache
    │   └── index.ts                # Express API entry point
    └── tests/
        ├── classifyRoute.test.ts   # Unit tests for 4-level rules & hysteresis
        └── gpxParser.test.ts       # Unit tests for GPX parsing & WKT output
```

---

## API Endpoints

| Method | Endpoint | Query Params | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | — | Health check returning `{ status: 'ok', service: 'trailpin-api' }` |
| `GET` | `/api/routes` | `city` (`nagpur` \| `pune` \| `all`), optional `level` (`just_started` \| `few_weeks` \| `intermediate` \| `challenge`) | Returns routes ordered by `distance_km ASC, name ASC` with geometry (`geojson`), `elevation_profile`, `slug`, `source_type`, `surface`, and `notes`. Returns `400` on invalid `city` or `level`. |
| `GET` | `/api/routes/:id/spots` | `radius` (default `200`, max `1000`) | Runs PostGIS `ST_DWithin` query for refreshment spots along the route with 7-day OSM Overpass caching. |
| `GET` | `/api/routes/:id/refreshments` | `radius` (default `200`, max `1000`) | Primary spatial endpoint sharing the exact same handler as `/api/routes/:id/spots`. |

*Example:* `GET https://trailpin-api.onrender.com/api/routes?city=nagpur&level=intermediate`

> **Note:** Legacy write endpoints (`POST /api/refreshments` and `POST /api/routes/preview-gpx`) remain mounted in Express for backward compatibility, though public GPX upload and community pin-dropping are intentionally removed from the curated frontend UI.

---

## Local Setup & Data Pipeline

### 1. Prerequisites
- Node.js 20+
- PostgreSQL with the PostGIS extension (local Docker via `docker-compose.yml` or a managed Neon database)

### 2. Configure Environment Variables (Placeholders Only)

Create `server/.env`:
```env
DATABASE_URL=postgresql://<USER>:<PASSWORD>@<HOST>:5432/<DATABASE>
PORT=4000
```

Create `client/.env` (optional for local dev — `client/vite.config.ts` already proxies `/api` to `http://localhost:4000`):
```env
VITE_API_URL=http://localhost:4000
```

### 3. Install & Run

**Backend (`server/`):**
```bash
cd server
npm ci
npm run migrate
npm run dev
```

**Frontend (`client/`):**
```bash
cd client
npm ci
npm run dev
```

### 4. CLI Data Pipeline & Verification Commands (`server/`)

| Command | Purpose |
| :--- | :--- |
| `npm run migrate` | Applies idempotent `src/db/schema.sql` to PostgreSQL/PostGIS |
| `npm run pull:osm -- --city=nagpur` | Pulls tracks/named park loops from Overpass sequentially (with mirror fallback & retry), enriches elevation via Open-Meteo, and writes `data/nagpur/osm-raw.json` (never writes directly to DB) |
| `npm run gen:routes` | Generates road/footpath-snapped 5K–21K curated `.gpx` routes via OSRM + Open-Meteo into `data/<city>/manual-gpx/` (supports optional `-- --city=nagpur\|pune`) |
| `npm run feed:city -- --city=nagpur` | Reads `manual-gpx/` + `osm-raw.json` + `routes.meta.json`, auto-classifies routes, removes DB rows flagged `exclude: true`, and upserts cleanly via `ON CONFLICT (slug) DO UPDATE` |
| `npm test` | Runs Vitest unit tests (`classifyRoute.test.ts`, `gpxParser.test.ts`) |
| `npm run build` | Compiles TypeScript to `dist/` (`npm start` runs `node dist/index.js`) |

**Client commands (`client/`):** `npm run build` (`tsc -b && vite build`), `npm run lint` (`oxlint`), `npm run preview`.

### How to Add a New Route or City

- **Add a curated route:** Drop a `.gpx` file into `server/data/nagpur/manual-gpx/` or `server/data/pune/manual-gpx/` and optionally add metadata overrides under its slug in `routes.meta.json`:
  ```json
  {
    "pune-my-new-loop": {
      "name": "My Clean Route Name",
      "level": "intermediate",
      "surface": "asphalt",
      "best_time": "5:45 AM - 7:30 AM",
      "notes": "Shaded road, water stall near gate."
    },
    "pune-bad-osm-entry": {
      "exclude": true
    }
  }
  ```
  Then run `npm run feed:city -- --city=pune`. Setting `"exclude": true` skips the route and deletes it from PostgreSQL if it was previously inserted.
- **Add a new city:** Create `server/data/<city>/{manual-gpx/,osm-raw.json,routes.meta.json}`, add the city key to `SUPPORTED_CITIES` in `classifyRoute.ts` and bounding boxes/centers in `pullOsm.ts` and `client/src/components/MapView.tsx`, then run `pull:osm` / `gen:routes` and `feed:city`.

---

## Production Deployment

- **Frontend (Vercel):** Deployed from `client/` with `VITE_API_URL` pointing to the Render API URL (trailing slashes are stripped defensively in `App.tsx`). Includes a cold-start shimmer state for Render free-tier wakeups.
- **Backend (Render):** Runs `npm run build` and `npm run migrate` on deploy (every DDL statement in `schema.sql` uses `IF NOT EXISTS` and safe backfills; Overpass is never called during build/migrate) and starts with `npm start` (`node dist/index.js`). City route refreshes are run manually via `feed:city`.
- **Database (Neon):** Managed serverless PostgreSQL with PostGIS enabled, GIST spatial indexes on `routes.geom` and `refreshments.location`, and unique `slug` indexing for idempotent upserts.
