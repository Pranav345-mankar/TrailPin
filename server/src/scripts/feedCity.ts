/**
 * CLI: Reads curated manual GPX files + cleaned osm-raw.json + routes.meta.json
 * overrides for a single city, classifies each route into the 4 progression levels,
 * and upserts safely into PostgreSQL/PostGIS using INSERT ... ON CONFLICT (slug) DO UPDATE.
 *
 * Re-running never creates duplicates and never touches the other city's routes.
 *
 * Usage:
 *   npm run feed:city -- --city=nagpur
 *   npm run feed:city -- --city=pune
 */
import fs from 'fs';
import path from 'path';
import { pool } from '../db/pool';
import { haversineKm, parseGPX, type TrackPoint } from '../services/gpxParser';
import {
  applyRouteMetaOverride,
  computeElevationGainM,
  isValidCity,
  normalizeSurface,
  slugify,
  type CityKey,
  type ClassifiedRoute,
  type RouteLevel,
  type RouteMetaOverride,
} from './classifyRoute';
import type { OsmRawRoute } from './pullOsm';

const LEVEL_RANK: Record<RouteLevel, number> = {
  just_started: 1,
  few_weeks: 2,
  intermediate: 3,
  challenge: 4,
};

interface FeedableRoute extends ClassifiedRoute {
  points: TrackPoint[];
  wktLineString: string;
}

function parseCityArg(argv: string[]): CityKey {
  const raw =
    argv.find((a) => a.startsWith('--city='))?.split('=')[1] ??
    (() => {
      const idx = argv.indexOf('--city');
      return idx >= 0 ? argv[idx + 1] : undefined;
    })();

  if (!isValidCity(raw)) {
    throw new Error('Please specify --city=nagpur or --city=pune');
  }
  return raw.toLowerCase() as CityKey;
}

function loadMetaOverrides(metaPath: string): Record<string, RouteMetaOverride> {
  if (!fs.existsSync(metaPath)) return {};
  const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Expected ${metaPath} to be a JSON object keyed by route slug.`);
  }
  return raw as Record<string, RouteMetaOverride>;
}

function buildTrackPointsFromGeoJson(
  coordinates: [number, number][],
  elevations?: number[]
): { points: TrackPoint[]; distanceKm: number; elevationGainM: number; wktLineString: string } {
  if (coordinates.length < 2) {
    throw new Error('Route must contain at least 2 coordinates.');
  }

  let distKm = 0;
  const points: TrackPoint[] = coordinates.map(([lon, lat], i) => {
    if (i > 0) {
      const [prevLon, prevLat] = coordinates[i - 1];
      distKm += haversineKm(prevLat, prevLon, lat, lon);
    }
    const rawEle = elevations?.[i];
    const ele = Number.isFinite(rawEle) ? Number(rawEle) : 0;
    return {
      lat,
      lon,
      ele: Math.round(ele * 10) / 10,
      distKm: Number(distKm.toFixed(3)),
    };
  });

  const elevationGainM = computeElevationGainM(
    points.map((p) => p.ele),
    2.0
  );

  // PostGIS WKT strictly uses LON LAT order
  const coordsWkt = points.map((p) => `${p.lon} ${p.lat}`).join(', ');
  return {
    points,
    distanceKm: Math.round(distKm * 100) / 100,
    elevationGainM,
    wktLineString: `SRID=4326;LINESTRING(${coordsWkt})`,
  };
}

function loadManualGpxRoutes(
  city: CityKey,
  manualDir: string,
  metaMap: Record<string, RouteMetaOverride>
): FeedableRoute[] {
  if (!fs.existsSync(manualDir)) return [];

  const files = fs
    .readdirSync(manualDir)
    .filter((f) => f.toLowerCase().endsWith('.gpx'))
    .sort();

  const results: FeedableRoute[] = [];

  for (const file of files) {
    const fileStem = file.replace(/\.gpx$/i, '');
    const slug = fileStem.toLowerCase().startsWith(`${city}-`)
      ? slugify(fileStem)
      : slugify(`${city}-${fileStem}`);

    const override = metaMap[slug] || metaMap[slugify(fileStem)];
    if (override?.exclude) {
      console.log(`  ⏭️  Skipped excluded GPX route: ${slug}`);
      continue;
    }

    const xml = fs.readFileSync(path.join(manualDir, file), 'utf8');
    const parsed = parseGPX(xml, file);
    const elevationGainM = computeElevationGainM(
      parsed.points.map((p) => p.ele),
      2.0
    );

    const applied = applyRouteMetaOverride(
      {
        slug,
        city,
        name: parsed.name,
        distance_km: parsed.distanceKm,
        elevation_gain_m: elevationGainM,
        surface: override?.surface ? normalizeSurface(override.surface) : 'mixed',
        source_type: 'curated',
        safety_tags: [],
      },
      override
    );

    if (applied.excluded) continue;

    results.push({
      ...applied.route,
      points: parsed.points,
      wktLineString: parsed.wktLineString,
    });
  }

  return results;
}

function loadOsmRoutes(
  city: CityKey,
  osmPath: string,
  metaMap: Record<string, RouteMetaOverride>
): FeedableRoute[] {
  if (!fs.existsSync(osmPath)) return [];

  const rawList = JSON.parse(fs.readFileSync(osmPath, 'utf8')) as OsmRawRoute[];
  if (!Array.isArray(rawList)) return [];

  const results: FeedableRoute[] = [];

  for (const entry of rawList) {
    const slug = entry.slug?.trim()
      ? slugify(entry.slug)
      : slugify(`${city}-${entry.name}`);

    const override = metaMap[slug];
    if (override?.exclude) {
      console.log(`  ⏭️  Skipped excluded OSM route: ${slug}`);
      continue;
    }

    if (!Array.isArray(entry.coordinates) || entry.coordinates.length < 2) {
      console.warn(`  ⚠️ Skipping invalid OSM entry without coordinates: ${slug}`);
      continue;
    }

    const geom = buildTrackPointsFromGeoJson(entry.coordinates, entry.elevations);
    const distanceKm = geom.distanceKm;
    const elevationGainM =
      entry.elevations && entry.elevations.length === entry.coordinates.length
        ? geom.elevationGainM
        : Number(entry.elevation_gain_m) || 0;

    const applied = applyRouteMetaOverride(
      {
        slug,
        city,
        name: entry.name,
        distance_km: distanceKm,
        elevation_gain_m: elevationGainM,
        surface: entry.surface || 'park_path',
        source_type: 'osm',
        safety_tags: [],
      },
      override
    );

    if (applied.excluded) continue;

    results.push({
      ...applied.route,
      points: geom.points,
      wktLineString: geom.wktLineString,
    });
  }

  return results;
}

async function feedCity() {
  const city = parseCityArg(process.argv.slice(2));
  const cityDir = path.resolve(__dirname, `../../data/${city}`);
  const manualDir = path.join(cityDir, 'manual-gpx');
  const osmPath = path.join(cityDir, 'osm-raw.json');
  const metaPath = path.join(cityDir, 'routes.meta.json');

  console.log(`📦 Feeding city "${city}" from ${cityDir}...`);

  const metaMap = loadMetaOverrides(metaPath);
  const manualRoutes = loadManualGpxRoutes(city, manualDir, metaMap);
  const osmRoutes = loadOsmRoutes(city, osmPath, metaMap);

  // Clean up any previously inserted routes explicitly flagged with exclude: true
  const excludedSlugs = Object.entries(metaMap)
    .filter(([, meta]) => meta?.exclude)
    .map(([slug]) => slugify(slug))
    .filter(Boolean);

  if (excludedSlugs.length > 0) {
    const delRes = await pool.query(
      `DELETE FROM routes WHERE LOWER(city) = $1 AND slug = ANY($2::text[])`,
      [city, excludedSlugs]
    );
    if ((delRes.rowCount ?? 0) > 0) {
      console.log(
        `  🗑️  Removed ${delRes.rowCount} excluded junk route(s) for ${city} from DB.`
      );
    }
  }

  // Deduplicate by slug — manual GPX always wins over OSM if both share a slug
  const bySlug = new Map<string, FeedableRoute>();
  for (const r of osmRoutes) bySlug.set(r.slug, r);
  for (const r of manualRoutes) bySlug.set(r.slug, r);

  const routes = Array.from(bySlug.values()).sort((a, b) => {
    const levelDiff = LEVEL_RANK[a.level] - LEVEL_RANK[b.level];
    return levelDiff !== 0 ? levelDiff : a.distance_km - b.distance_km;
  });

  if (routes.length === 0) {
    console.log(`No routes found for ${city}. Add GPX files or run pull:osm first.`);
    await pool.end();
    return;
  }

  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    const sequenceStep = i + 1;

    await pool.query(
      `INSERT INTO routes
        (id, slug, city, sequence_step, name, level, distance_km, elevation_gain_m,
         source_type, surface, notes, best_time, safety_tags, geom, elevation_profile)
       VALUES
        ($1, $2, $3, $4, $5, $6, $7, $8,
         $9, $10, $11, $12, $13, ST_GeogFromText($14), $15)
       ON CONFLICT (slug) DO UPDATE SET
        city = EXCLUDED.city,
        sequence_step = EXCLUDED.sequence_step,
        name = EXCLUDED.name,
        level = EXCLUDED.level,
        distance_km = EXCLUDED.distance_km,
        elevation_gain_m = EXCLUDED.elevation_gain_m,
        source_type = EXCLUDED.source_type,
        surface = EXCLUDED.surface,
        notes = EXCLUDED.notes,
        best_time = EXCLUDED.best_time,
        safety_tags = EXCLUDED.safety_tags,
        geom = EXCLUDED.geom,
        elevation_profile = EXCLUDED.elevation_profile`,
      [
        route.slug,
        route.slug,
        route.city,
        sequenceStep,
        route.name,
        route.level,
        route.distance_km,
        route.elevation_gain_m,
        route.source_type,
        route.surface,
        route.notes,
        route.best_time,
        route.safety_tags,
        route.wktLineString,
        JSON.stringify(route.points),
      ]
    );

    console.log(
      `  ✅ [${route.level}] ${route.name} (${route.distance_km} km, +${route.elevation_gain_m}m, ${route.source_type})`
    );
  }

  console.log(`🎉 Upserted ${routes.length} routes for ${city}.`);
  await pool.end();
}

feedCity().catch((err) => {
  console.error('City feed failed:', err);
  process.exit(1);
});
