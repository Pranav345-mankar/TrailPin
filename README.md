# 🧭 TrailPin

![TrailPin CI](https://github.com/Pranav345-mankar/TrailPin/actions/workflows/ci.yml/badge.svg)

**Live Demo:** https://trail-pin-theta.vercel.app/  
**Live API:** https://trailpin-api.onrender.com/api/routes

**TrailPin** is a full-stack geospatial running route platform powered by **PostgreSQL/PostGIS**. Runners can upload `.gpx` tracks, inspect synchronized elevation and slope profiles, and discover hydration and refreshment spots within 200 meters of any route.

---

## ✨ Key Features

- **PostGIS Spatial Queries (`ST_DWithin`):** Server-side geospatial scanning with GIST spatial indexing to locate curated, OpenStreetMap, and community spots within 200m of a running path.
- **7-Day OSM Caching Layer:** Fetches nearby amenities via the Overpass API and caches them in PostGIS using `external_osm_id` deduplication to avoid third-party rate limits and reduce repeat load latency.
- **Interactive Map & Elevation Sync:** Built with Leaflet and Recharts featuring slope-gradient route visualization and synchronized hover tracking between the elevation profile and map marker.
- **Custom GPX Uploads & Community Pinning:** Upload custom `.gpx` files and drop verified community refreshment spots directly onto the map.
- **Automated CI Pipeline:** GitHub Actions workflow runs Vitest unit tests and TypeScript production builds on every push.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Leaflet, Recharts |
| **Backend** | Node.js, Express, TypeScript, `pg` |
| **Database** | PostgreSQL + PostGIS (GIST Spatial Indexing) |
| **Testing & CI** | Vitest, GitHub Actions |
| **Deployment** | Vercel (Frontend), Render (Backend API), Neon (Cloud PostGIS) |

---

## 📡 API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/routes` | Fetch all saved running routes with geometry and metadata |
| `POST` | `/api/routes/upload` | Parse and store a `.gpx` file, returning nearby spots within 200m |
| `GET` | `/api/routes/:id/spots` | Run `ST_DWithin` (200m) spatial query + cached Overpass lookup |
| `POST` | `/api/spots` | Add a new community-verified refreshment spot |

---

## 🚀 Local Development Setup

### 1. Clone the repository
```bash
git clone [https://github.com/Pranav345-mankar/TrailPin.git](https://github.com/Pranav345-mankar/TrailPin.git)
cd TrailPin