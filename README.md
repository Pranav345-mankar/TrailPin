# TrailPin
A TrailPin is a fast, distraction-free running companion built to turn every route into clear progress. Save neighborhood loops and trail pins, track distance, pace, and splits at a glance, and jot down quick post-run notes—so you spend less time wrangling menus and more time out the door.


# TrailPin — Geospatial Running Route Progression Platform

![TrailPin CI](https://github.com/Pranav345-mankar/TrailPin/actions/workflows/ci.yml/badge.svg)

A full-stack geospatial web application that organizes local running routes into difficulty progressions and discovers nearby hydration, cafe, and community-verified refreshment stops within 200m of any GPX track.

## Architecture

```text
React + TypeScript + Leaflet + Recharts (Frontend)
                    │
              REST API (JSON)
                    ▼
Node.js + Express + TypeScript API Server
          │                     │
  ST_DWithin (200m)       Cache Miss Only
          │                     ▼
          ▼            OpenStreetMap Overpass API
PostgreSQL + PostGIS (GIST Spatial Indexes + 7-Day Cache)