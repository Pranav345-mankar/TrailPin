-- Enable PostGIS spatial extension
CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Routes table: stores full GPS path as a spatial LineString
CREATE TABLE IF NOT EXISTS routes (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  sequence_step INTEGER NOT NULL,
  name TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('Beginner', 'Intermediate', 'Advanced')),
  distance_km DOUBLE PRECISION NOT NULL,
  elevation_gain_m INTEGER NOT NULL,
  best_time TEXT DEFAULT '6:00 AM - 7:30 AM',
  safety_tags TEXT[] DEFAULT '{}',
  geom GEOGRAPHY(LineString, 4326) NOT NULL,
  elevation_profile JSONB DEFAULT '[]'::jsonb,
  osm_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Refreshments table: stores curated, cached OSM, and community-pinned spots
CREATE TABLE IF NOT EXISTS refreshments (
  id SERIAL PRIMARY KEY,
  external_osm_id TEXT UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('curated', 'osm', 'community')),
  opens_at TEXT DEFAULT 'Hours not listed',
  verified_count INTEGER DEFAULT 0,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Spatial GIST indexes (makes 200m radius queries instant)
CREATE INDEX IF NOT EXISTS idx_routes_geom
  ON routes USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_refreshments_location
  ON refreshments USING GIST (location);

-- 4. Standard index for fast city progression sorting
CREATE INDEX IF NOT EXISTS idx_routes_city_step
  ON routes (city, sequence_step);