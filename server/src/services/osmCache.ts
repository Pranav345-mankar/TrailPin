import { pool } from '../db/pool';

const CACHE_TTL_DAYS = 7;

function mapCategory(tags: Record<string, string>): string {
  const labels: Record<string, string> = {
    cafe: 'Cafe',
    drinking_water: 'Drinking Water',
    pharmacy: 'Pharmacy',
    fast_food: 'Quick Bite',
    toilets: 'Restroom',
    convenience: 'Convenience Store',
    beverages: 'Juice / Drinks',
    supermarket: 'Supermarket',
  };
  return labels[tags.amenity] || labels[tags.shop] || 'Refreshment Stop';
}

export async function syncOsmForRouteIfNeeded(routeId: string): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT
       ST_YMin(geom::geometry) AS s,
       ST_YMax(geom::geometry) AS n,
       ST_XMin(geom::geometry) AS w,
       ST_XMax(geom::geometry) AS e,
       osm_synced_at
     FROM routes
     WHERE id = $1`,
    [routeId]
  );

  if (!rows.length) return false;
  const route = rows[0];

  if (route.osm_synced_at) {
    const ageMs = Date.now() - new Date(route.osm_synced_at).getTime();
    if (ageMs < CACHE_TTL_DAYS * 24 * 60 * 60 * 1000) {
      return false; // Cache hit! Skip Overpass API
    }
  }

  const pad = 0.0025;
  const s = route.s - pad;
  const n = route.n + pad;
  const w = route.w - pad;
  const e = route.e + pad;

  const query = `
    [out:json][timeout:15];
    (
      node["amenity"~"cafe|drinking_water|pharmacy|fast_food|toilets"](${s},${w},${n},${e});
      node["shop"~"convenience|beverages|supermarket"](${s},${w},${n},${e});
      way["amenity"~"cafe|drinking_water|pharmacy|fast_food|toilets"](${s},${w},${n},${e});
      way["shop"~"convenience|beverages|supermarket"](${s},${w},${n},${e});
    );
    out center;
  `;

  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { elements?: any[] };

    for (const el of data.elements || []) {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (!lat || !lon) continue;

      const tags = el.tags || {};
      const category = mapCategory(tags);
      const name = tags.name || category;
      const opensAt = tags.opening_hours || 'Hours not listed';

      await pool.query(
        `INSERT INTO refreshments (external_osm_id, name, category, source, opens_at, location)
         VALUES ($1, $2, $3, 'osm', $4, ST_GeogFromText($5))
         ON CONFLICT (external_osm_id) DO NOTHING`,
        [`osm-${el.type}-${el.id}`, name, category, opensAt, `SRID=4326;POINT(${lon} ${lat})`]
      );
    }

    await pool.query(`UPDATE routes SET osm_synced_at = NOW() WHERE id = $1`, [routeId]);
    return true;
  } catch {
    return false;
  }
}