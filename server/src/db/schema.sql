-- Enable PostGIS spatial extension
CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Routes table: stores full GPS path as a spatial LineString
-- Idempotent for both fresh databases and existing Neon/Render deployments.
CREATE TABLE IF NOT EXISTS routes (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL DEFAULT 'pune',
  sequence_step INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'few_weeks',
  slug TEXT,
  distance_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  elevation_gain_m DOUBLE PRECISION NOT NULL DEFAULT 0,
  source_type TEXT NOT NULL DEFAULT 'curated',
  surface TEXT DEFAULT 'mixed',
  notes TEXT,
  best_time TEXT DEFAULT '6:00 AM - 7:30 AM',
  safety_tags TEXT[] DEFAULT '{}',
  geom GEOGRAPHY(LineString, 4326) NOT NULL,
  elevation_profile JSONB DEFAULT '[]'::jsonb,
  osm_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Safely add new columns to existing routes tables
ALTER TABLE routes ADD COLUMN IF NOT EXISTS slug TEXT;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'curated';
ALTER TABLE routes ADD COLUMN IF NOT EXISTS surface TEXT DEFAULT 'mixed';
ALTER TABLE routes ADD COLUMN IF NOT EXISTS notes TEXT;

-- Ensure safe defaults on existing columns
ALTER TABLE routes ALTER COLUMN city SET DEFAULT 'pune';
ALTER TABLE routes ALTER COLUMN level SET DEFAULT 'few_weeks';
ALTER TABLE routes ALTER COLUMN sequence_step SET DEFAULT 0;
ALTER TABLE routes ALTER COLUMN distance_km SET DEFAULT 0;
ALTER TABLE routes ALTER COLUMN elevation_gain_m SET DEFAULT 0;

-- Widen elevation_gain_m from integer to double precision only if needed
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'routes'
      AND column_name = 'elevation_gain_m'
      AND data_type = 'integer'
  ) THEN
    ALTER TABLE routes ALTER COLUMN elevation_gain_m TYPE DOUBLE PRECISION USING elevation_gain_m::double precision;
  END IF;
END $$;

-- Migrate legacy level check constraint and normalize existing rows safely
DO $$
DECLARE
  con RECORD;
BEGIN
  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = current_schema()
      AND t.relname = 'routes'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%level%'
  LOOP
    EXECUTE format('ALTER TABLE routes DROP CONSTRAINT IF EXISTS %I', con.conname);
  END LOOP;
END $$;

-- Normalize legacy city casing
UPDATE routes SET city = LOWER(TRIM(city)) WHERE city <> LOWER(TRIM(city));

-- Normalize legacy level labels into the 4 progression levels
UPDATE routes
SET level = CASE LOWER(TRIM(level))
  WHEN 'beginner' THEN 'few_weeks'
  WHEN 'just_started' THEN 'just_started'
  WHEN 'few_weeks' THEN 'few_weeks'
  WHEN 'intermediate' THEN 'intermediate'
  WHEN 'advanced' THEN 'challenge'
  WHEN 'challenge' THEN 'challenge'
  ELSE 'few_weeks'
END
WHERE level NOT IN ('just_started', 'few_weeks', 'intermediate', 'challenge');

-- Add 4-level CHECK constraint idempotently
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = current_schema()
      AND t.relname = 'routes'
      AND c.conname = 'routes_level_v2_check'
  ) THEN
    ALTER TABLE routes
      ADD CONSTRAINT routes_level_v2_check
      CHECK (level IN ('just_started', 'few_weeks', 'intermediate', 'challenge'));
  END IF;
END $$;

-- Add source_type CHECK constraint idempotently
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = current_schema()
      AND t.relname = 'routes'
      AND c.conname = 'routes_source_type_check'
  ) THEN
    ALTER TABLE routes
      ADD CONSTRAINT routes_source_type_check
      CHECK (source_type IN ('curated', 'osm'));
  END IF;
END $$;

-- CRITICAL: Backfill slug for existing rows BEFORE creating UNIQUE index
UPDATE routes
SET slug = 'legacy-' || id
WHERE slug IS NULL OR TRIM(slug) = '';

CREATE UNIQUE INDEX IF NOT EXISTS routes_slug_unique
  ON routes (slug);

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

-- 4. Standard indexes for fast city & level discovery queries
CREATE INDEX IF NOT EXISTS idx_routes_city
  ON routes (city);

CREATE INDEX IF NOT EXISTS idx_routes_city_level
  ON routes (city, level);

CREATE INDEX IF NOT EXISTS idx_routes_city_step
  ON routes (city, sequence_step);
