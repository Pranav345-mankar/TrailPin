import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { pool } from './db/pool';
import { parseGPX } from './services/gpxParser';
import { syncOsmForRouteIfNeeded } from './services/osmCache';
import { isValidCity, isValidLevel } from './scripts/classifyRoute';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'trailpin-api' });
});

// 1. Get curated/OSM routes filtered by city and optional progression level, ordered by distance_km ASC
app.get('/api/routes', async (req, res) => {
  try {
    const rawCity = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
    const rawLevel = typeof req.query.level === 'string' ? req.query.level.trim().toLowerCase() : '';

    const params: string[] = [];
    const clauses: string[] = [];

    if (rawCity && rawCity !== 'all') {
      if (!isValidCity(rawCity)) {
        return res.status(400).json({ error: 'Invalid city. Supported values: nagpur, pune' });
      }
      params.push(rawCity);
      clauses.push(`LOWER(city) = $${params.length}`);
    }

    if (rawLevel && rawLevel !== 'all') {
      if (!isValidLevel(rawLevel)) {
        return res.status(400).json({
          error: 'Invalid level. Supported values: just_started, few_weeks, intermediate, challenge',
        });
      }
      params.push(rawLevel);
      clauses.push(`level = $${params.length}`);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT
         id,
         LOWER(city) AS city,
         sequence_step,
         name,
         level,
         COALESCE(slug, 'legacy-' || id) AS slug,
         distance_km,
         elevation_gain_m,
         COALESCE(source_type, 'curated') AS source_type,
         COALESCE(surface, 'mixed') AS surface,
         notes,
         best_time,
         safety_tags,
         ST_AsGeoJSON(geom)::json AS geojson,
         elevation_profile
       FROM routes
       ${where}
       ORDER BY distance_km ASC, name ASC`,
      params
    );

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load routes' });
  }
});

// 2. Get refreshment spots within radius (default 200m) using PostGIS GIST spatial index + 7-day OSM cache
async function handleGetRouteSpots(req: express.Request, res: express.Response) {
  try {
    const id = String(req.params.id);
    const radiusM = Math.min(Number(req.query.radius) || 200, 1000);

    const syncedFresh = await syncOsmForRouteIfNeeded(id);

    const { rows } = await pool.query(
      `SELECT
         rf.id,
         rf.name,
         rf.category,
         rf.source,
         rf.opens_at,
         rf.verified_count,
         ST_Y(rf.location::geometry) AS lat,
         ST_X(rf.location::geometry) AS lng,
         ROUND(ST_Distance(r.geom, rf.location))::int AS distance_m
       FROM refreshments rf
       JOIN routes r ON r.id = $1
       WHERE ST_DWithin(r.geom, rf.location, $2)
       ORDER BY distance_m ASC`,
      [id, radiusM]
    );

    res.json({
      routeId: id,
      radiusM,
      cacheStatus: syncedFresh ? 'MISS_SYNCED_OSM' : 'HIT_POSTGIS',
      count: rows.length,
      spots: rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Spatial query failed' });
  }
}

app.get('/api/routes/:id/refreshments', handleGetRouteSpots);
app.get('/api/routes/:id/spots', handleGetRouteSpots);

// 3. Community-pinned refreshment spot (for spots OSM misses like nariyal pani / water cooler)
app.post('/api/refreshments', async (req, res) => {
  try {
    const { name, category, opens_at, lat, lng } = req.body;
    if (!name || !category || lat == null || lng == null) {
      return res.status(400).json({ error: 'name, category, lat, lng are required' });
    }

    const { rows } = await pool.query(
      `INSERT INTO refreshments (name, category, source, opens_at, location)
       VALUES ($1, $2, 'community', $3, ST_GeogFromText($4))
       RETURNING id, name, category, source, opens_at, verified_count,
                 ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng`,
      [name, category, opens_at || '06:00', `SRID=4326;POINT(${lng} ${lat})`]
    );

    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save spot' });
  }
});

// 4. Parse an uploaded GPX and find PostGIS spots within 200m on the fly
app.post('/api/routes/preview-gpx', async (req, res) => {
  try {
    const { xmlText, fileName } = req.body;
    if (!xmlText) return res.status(400).json({ error: 'xmlText is required' });

    const parsed = parseGPX(xmlText, fileName || 'Uploaded Route');
    const { rows } = await pool.query(
      `SELECT
         id, name, category, source, opens_at, verified_count,
         ST_Y(location::geometry) AS lat,
         ST_X(location::geometry) AS lng,
         ROUND(ST_Distance(ST_GeogFromText($1), location))::int AS distance_m
       FROM refreshments
       WHERE ST_DWithin(ST_GeogFromText($1), location, 200)
       ORDER BY distance_m ASC`,
      [parsed.wktLineString]
    );

    res.json({
      route: {
        id: 'uploaded-' + Date.now(),
        city: parsed.city,
        sequence_step: 0,
        name: parsed.name,
        level: parsed.level,
        distance_km: parsed.distanceKm,
        elevation_gain_m: parsed.elevationGainM,
        best_time: 'Anytime',
        safety_tags: [...parsed.safetyTags, 'Uploaded GPX'],
        geojson: {
          type: 'LineString',
          coordinates: parsed.points.map((p) => [p.lon, p.lat]),
        },
        elevation_profile: parsed.points,
      },
      spots: rows,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Invalid GPX' });
  }
});

const PORT = Number(process.env.PORT) || 4000;
app.listen(PORT, () => {
  console.log(`🚀 TrailPin API running on http://localhost:${PORT}`);
});