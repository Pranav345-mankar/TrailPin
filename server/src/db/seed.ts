import fs from 'fs';
import path from 'path';
import { pool } from './pool';
import { parseGPX } from '../services/gpxParser';

const DATA_DIR = path.resolve(__dirname, '../../../data');
const GPX_DIR = path.join(DATA_DIR, 'gpx');
const ROUTES_JSON = path.join(DATA_DIR, 'routes.json');

async function seed() {
  let metadataByFile: Record<string, any> = {};
  if (fs.existsSync(ROUTES_JSON)) {
    const list = JSON.parse(fs.readFileSync(ROUTES_JSON, 'utf8'));
    for (const r of list) {
      if (r.gpx_file) metadataByFile[path.basename(r.gpx_file)] = r;
    }
  }

  const files = fs.readdirSync(GPX_DIR).filter((f) => f.toLowerCase().endsWith('.gpx'));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const xml = fs.readFileSync(path.join(GPX_DIR, file), 'utf8');
    const parsed = parseGPX(xml, file);
    const meta = metadataByFile[file] || {};

    const id = meta.id || file.replace(/\.gpx$/i, '').toLowerCase();

    await pool.query(
      `INSERT INTO routes
        (id, city, sequence_step, name, level, distance_km, elevation_gain_m, best_time, safety_tags, geom, elevation_profile)
       VALUES
        ($1, $2, $3, $4, $5, $6, $7, $8, $9, ST_GeogFromText($10), $11)
       ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        level = EXCLUDED.level,
        distance_km = EXCLUDED.distance_km,
        elevation_gain_m = EXCLUDED.elevation_gain_m,
        geom = EXCLUDED.geom,
        elevation_profile = EXCLUDED.elevation_profile`,
      [
        id,
        meta.city || parsed.city,
        meta.sequence_step || i + 1,
        meta.name || parsed.name,
        meta.level || parsed.level,
        parsed.distanceKm,
        parsed.elevationGainM,
        meta.best_time || '6:00 AM - 7:30 AM',
        meta.safety_tags || parsed.safetyTags,
        parsed.wktLineString,
        JSON.stringify(parsed.points),
      ]
    );

    // Seed curated refreshments from routes.json
    for (const spot of meta.refreshments || []) {
      const extId = `curated-${id}-${spot.lat}-${spot.lng}`;
      await pool.query(
        `INSERT INTO refreshments (external_osm_id, name, category, source, opens_at, location)
         VALUES ($1, $2, $3, 'curated', $4, ST_GeogFromText($5))
         ON CONFLICT (external_osm_id) DO NOTHING`,
        [
          extId,
          spot.name,
          spot.type || 'hydration',
          spot.opens_at || '06:00',
          `SRID=4326;POINT(${spot.lng} ${spot.lat})`,
        ]
      );
    }

    console.log(`✅ Seeded route: ${id} (${parsed.distanceKm} km, +${parsed.elevationGainM}m)`);
  }

  await pool.end();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});