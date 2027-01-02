<div align="center">

<!-- Animated Telemetry Header -->
<a href="https://trail-pin-theta.vercel.app">
  <img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&weight=700&size=26&duration=2600&pause=900&color=10B981&center=true&vCenter=true&width=760&height=52&lines=TRAILPIN+%E2%80%94+ZERO-FRICTION+RUN+DISCOVERY;NAGPUR+%26+PUNE+%C2%B7+5K+%E2%86%92+10K+%E2%86%92+21K;POSTGIS+SPATIAL+INTELLIGENCE+FOR+RUNNERS" alt="TrailPin Animated Header" />
</a>

<p align="center">
  <strong>Open the map. Pick your level. Lace up.</strong><br/>
  A zero-auth, PostGIS-powered running corridor explorer for <strong>Nagpur</strong> &amp; <strong>Pune</strong> — from your first 500m park loop to a full 21K Half Marathon.
</p>

<!-- Action Pills -->
<p align="center">
  <a href="https://trail-pin-theta.vercel.app">
    <img src="https://img.shields.io/badge/LAUNCH_LIVE_APP-10B981?style=for-the-badge&logo=vercel&logoColor=0B1120" alt="Live App" />
  </a>
  <a href="https://trailpin-api.onrender.com/api/routes?city=nagpur">
    <img src="https://img.shields.io/badge/LIVE_API_JSON-0EA5E9?style=for-the-badge&logo=render&logoColor=0B1120" alt="Live API" />
  </a>
  <a href="#-architecture--spatial-pipeline">
    <img src="https://img.shields.io/badge/ARCHITECTURE-F59E0B?style=for-the-badge&logo=postgresql&logoColor=0B1120" alt="Architecture" />
  </a>
</p>

<!-- Tech Badges -->
<p align="center">
  <img src="https://img.shields.io/badge/CI-passing-10B981?style=flat-square&logo=githubactions&logoColor=white" />
  <img src="https://img.shields.io/badge/React_19-0F172A?style=flat-square&logo=react&logoColor=38BDF8" />
  <img src="https://img.shields.io/badge/TypeScript-0F172A?style=flat-square&logo=typescript&logoColor=3178C6" />
  <img src="https://img.shields.io/badge/Express_5-0F172A?style=flat-square&logo=nodedotjs&logoColor=22C55E" />
  <img src="https://img.shields.io/badge/PostGIS_%2B_Neon-0F172A?style=flat-square&logo=postgresql&logoColor=60A5FA" />
  <img src="https://img.shields.io/badge/Leaflet_%2B_OSRM-0F172A?style=flat-square&logo=leaflet&logoColor=10B981" />
</p>

<br/>

<a href="https://trail-pin-theta.vercel.app">
  <img src="docs/preview.png" alt="TrailPin Live Top-Bar Map & Elevation Interface" width="96%" />
</a>

<sub><em>TrailPin Cockpit — Top-bar city/level controls, slope-colored polyline, floating Google Maps &amp; GPX export bar, and hover-synced Recharts elevation profile.</em></sub>

</div>

---

## ⚡ The Problem With Running Apps at 5:45 AM

> Most running platforms force you through **4 onboarding screens, a paywall, and a social feed** just to answer one simple question:  
> *"Where can I run 10K in my city this morning without guessing the elevation or where to find water?"*

| Typical Fitness Apps | **TrailPin** |
| :--- | :--- |
| Login walls, subscriptions, cluttered social feeds | **Zero-Auth.** Instant access in under 2 clicks. |
| Raw crowdsourced GPS spaghetti with bad segments | **Curated + Cleaned** hybrid OSM & road-snapped OSRM tracks. |
| Guesswork difficulty labels | **Telemetry-classified progression** (`distance` + `elevation gain`). |
| Trapped inside one proprietary app | **1-Tap Escape:** Open directly in **Google Maps** or export **`.gpx`**. |

---

## 🎯 The 4-Stage Runner Progression Engine

Every route ingested into TrailPin passes through a deterministic, unit-tested classifier (`server/src/scripts/classifyRoute.ts`) with optional manual overrides in `routes.meta.json`:

| Stage | Level | Difficulty | Telemetry Rule | Signature Corridors |
| :---: | :--- | :---: | :--- | :--- |
| `01` | 🟢 **Just Started** | `█░░░` | `Track` or `≤ 3.0 km` & `< 30m gain` | Maharaj Bagh Loop, Sarasbaug, Kamala Nehru Park |
| `02` | 🔵 **Few Weeks In** | `██░░` | `3.0 – 7.0 km` & `< 75m gain` | Walkers St – Civil Lines, Futala Lake, Pashan Lake – Baner |
| `03` | 🟠 **Intermediate** | `███░` | `7.0 – 14.0 km` or `75 – 160m gain` | Seminary Hills 10K, Ambazari–VNIT 10K, Vetal Tekdi 10K |
| `04` | 🔴 **Challenge** | `████` | `> 14.0 km` or `> 160m gain` | Nagpur Classic 21K, Gorewada 16K, Pune Half Marathon 21K |

---

## 🗺️ Inside the Cockpit

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧭 Top-Bar Discovery + Full-Bleed Map</h3>
      No cramped sidebars. Switch seamlessly between <strong>Nagpur</strong> and <strong>Pune</strong> with smooth Leaflet <code>flyTo</code> transitions, filter via the level dropdown, and scroll compact route mini-cards over a full-viewport map.
    </td>
    <td width="50%" valign="top">
      <h3>📈 Slope-Colored Tracks & Live Elevation Sync</h3>
      Polylines shift dynamically by grade (<strong>Flat</strong> → <strong>Climb</strong> → <strong>Steep ≥6%</strong>). Hover anywhere along the bottom Recharts elevation profile to scrub a synced live marker across the route.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>💧 PostGIS 200m Aid-Station Radar</h3>
      Selecting a route fires a server-side <code>ST_DWithin(geom, 200m)</code> PostGIS spatial query backed by a <strong>7-day OSM Overpass cache</strong> — surfacing nearby water points, tea stalls, and cafes along the track.
    </td>
    <td width="50%" valign="top">
      <h3>📲 1-Tap Google Maps & GPX Export</h3>
      Zero paid Maps API keys. TrailPin samples smart waypoints along the geometry to launch walking directions directly in <strong>Google Maps</strong>, or generates a valid <strong><code>.gpx</code></strong> file client-side for Garmin &amp; Strava.
    </td>
  </tr>
</table>

---

## 🏗️ Architecture & Spatial Pipeline

TrailPin separates **offline geospatial curation** (so runners never wait on external map crawlers) from a **low-latency spatial serving layer**:

```mermaid
flowchart LR
    subgraph Curation["🛰️ Offline Geospatial Pipeline (Per-City Workspace)"]
        direction TB
        OSM["Overpass API\n(Parks & Tracks)"] --> Clean["Segment Stitcher\n& Filter"]
        OSRM["OSRM Foot Router\n(5K / 10K / 16K / 21K)"] --> GPX["manual-gpx/*.gpx"]
        Clean --> DEM["Open-Meteo DEM\n(Elevation + Hysteresis)"]
        GPX --> DEM
        Meta["routes.meta.json\n(Overrides & Exclusions)"] --> Feed["feedCity.ts\n+ classifyRoute.ts"]
        DEM --> Feed
    end

    subgraph Cloud["☁️ Production Stack"]
        DB[("Neon PostGIS\n(routes + spots)")]
        API["Render Express 5 API\nGET /api/routes\nST_DWithin 200m"]
        UI["Vercel React 19 + Leaflet\nTop-Bar HUD + Recharts"]
    end

    Feed -- "Idempotent UPSERT\n(ON CONFLICT slug)" --> DB
    DB <--> API
    API <--> UI
    UI -- "Sampled Waypoints" --> GMaps["Google Maps / .GPX"]
```

---

## 🧠 Engineering War Stories (Problems Solved Under the Hood)

<details>
<summary><strong>1. The Google Maps Closed-Loop "0 Meter Route" Bug</strong></summary>

When a circular park or lake loop starts and ends at the exact same coordinate (`origin === destination`), Google Maps often collapses the directions into a `0m` route.  
**Fix:** TrailPin detects closed loops, samples **4–5 evenly spaced waypoints** around the perimeter (`20% → 40% → 60% → 80%`), and sets `destination` at the **95% index** so Google Maps traces the full loop cleanly with zero paid API keys.
</details>

<details>
<summary><strong>2. DEM Elevation Jitter Falsely Flagging Flat Parks as "Hills"</strong></summary>

Free satellite elevation APIs (Open-Meteo DEM) introduce `1–2m` micro-noise between adjacent points. Summing raw positive deltas turns a flat garden into a fake hill climb.  
**Fix:** Applied a **2.0m hysteresis filter** during elevation gain calculation, plus chunked `≤ 80`-point batching with paced delays and retry fallback to prevent HTTP 429 drops.
</details>

<details>
<summary><strong>3. Fragmented OSM Footpaths & Overpass 429 Rate Limits</strong></summary>

Indian parks in OpenStreetMap are often split into dozens of unnamed `20–50m` footpath ways, and parallel Overpass calls trigger immediate `HTTP 429` blocks.  
**Fix:** Built a sequential multi-mirror Overpass fetcher (`overpass-api.de` → `mail.ru` → `kumi.systems`) with cooldown delays, endpoint-stitching for connected park paths, and parent-park name inheritance.
</details>

<details>
<summary><strong>4. City-Isolated Workspaces & Idempotent Cloud Sync</strong></summary>

Nagpur and Pune live in completely isolated data workspaces (`server/data/nagpur/` and `server/data/pune/`). Updating one city never mutates the other, and Render deploys run idempotent PostGIS migrations + `slug`-based upserts + automatic pruning of `"exclude": true` junk entries.
</details>

---

## 📂 City-Isolated Workspace Blueprint

```text
TrailPin/
├── docs/
│   └── preview.png                 # Live interface screenshot
├── client/                         # React 19 + Vite + TypeScript + Leaflet + Recharts (Vercel)
└── server/                         # Node.js + Express 5 + PostGIS + Vitest (Render)
    ├── data/
    │   ├── nagpur/                 # 🍊 Independent Nagpur Workspace
    │   │   ├── manual-gpx/         #    OSRM-snapped 5K / 10K / 16K / 21K corridors
    │   │   ├── osm-raw.json        #    Cleaned Overpass park loops
    │   │   └── routes.meta.json    #    Surface tags, runner notes, exclusions
    │   └── pune/                   # ⛰️ Independent Pune Workspace
    │       ├── manual-gpx/
    │       ├── osm-raw.json
    │       └── routes.meta.json
    └── src/
        ├── db/                     # Idempotent PostGIS migrations
        ├── routes/                 # GET /api/routes?city=&level=, GET /api/routes/:id/spots
        └── scripts/
            ├── pullOsm.ts          # Overpass park/track crawler + Open-Meteo elevation
            ├── generateLongRoutes.ts # OSRM road-snapped 5K–21K GPX generator
            ├── classifyRoute.ts    # Pure 4-level classifier (Vitest covered)
            └── feedCity.ts         # City-scoped PostGIS upserter & exclusion pruner
```

---

## 🔌 API Reference

| Endpoint | Query / Params | What It Returns |
| :--- | :--- | :--- |
| `GET /api/routes` | `?city=nagpur\|pune` & `&level=just_started\|few_weeks\|intermediate\|challenge` | Sorted routes (`distance_km ASC`) with GeoJSON geometry, elevation profile, surface, level, and runner notes. |
| `GET /api/routes/:id/spots` | `:id` (route ID) | Refreshment spots within **200m** (`ST_DWithin`) powered by PostGIS + 7-day Overpass cache. |

---

## 🚀 Run Locally or Expand to a New City

### 1. Environment Setup
```bash
# Server (server/.env)
DATABASE_URL=postgresql://<user>:<password>@<host>/<db>?sslmode=require
PORT=4000

# Client (client/.env)
VITE_API_URL=http://localhost:4000
```

### 2. Boot & Test
```bash
# Backend
cd server && npm install && npm run migrate && npm test && npm run dev

# Frontend (new terminal)
cd client && npm install && npm run dev
```

### 3. Curate & Feed Routes (CLI Pipeline)
```bash
cd server

npm run pull:osm -- --city=nagpur      # Crawl & clean OSM parks + elevation
npm run gen:routes                     # Generate OSRM-snapped 5K–21K GPX corridors
npm run feed:city -- --city=nagpur     # Upsert Nagpur routes into PostGIS
npm run feed:city -- --city=pune       # Upsert Pune routes into PostGIS
```

> **Want to add your own local loop?** Drop any `.gpx` file into `server/data/<city>/manual-gpx/`, optionally add runner notes in `routes.meta.json`, and run `npm run feed:city -- --city=<city>`.

---

<div align="center">

Built with sweat, PostGIS, and early-morning miles in **Nagpur** & **Pune** 🏃‍♂️  
If TrailPin helped you discover your next 10K, drop a ⭐ on the repo!

</div>