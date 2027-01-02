/**
 * CLI: Pulls candidate running tracks, route relations, and named park loops
 * from OpenStreetMap (Overpass API), stitches fragmented park footpaths,
 * enriches elevation via Open-Meteo (keyless), and writes cleaned output to:
 *   server/data/<city>/osm-raw.json
 *
 * NEVER writes directly to PostgreSQL/PostGIS and NEVER runs during build/migrate.
 *
 * Usage:
 *   npm run pull:osm -- --city=nagpur
 *   npm run pull:osm -- --city=pune
 */
import fs from 'fs';
import path from 'path';
import { haversineKm } from '../services/gpxParser';
import {
  computeElevationGainM,
  isValidCity,
  normalizeSurface,
  slugify,
  type CityKey,
  type RouteSurface,
} from './classifyRoute';

interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

const CITY_BBOXES: Record<CityKey, BBox> = {
  nagpur: { south: 21.05, west: 78.95, north: 21.25, east: 79.18 },
  pune: { south: 18.42, west: 73.73, north: 18.63, east: 73.98 },
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const OVERPASS_QUERY_DELAY_MS = 3000;
const OVERPASS_RETRY_DELAY_MS = 5000;
const OVERPASS_MAX_RETRIES = 2;
const OVERPASS_RETRY_STATUSES = new Set([429, 502, 503, 504]);
const REQUEST_USER_AGENT = 'TrailPin-RouteBuilder/1.0';

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/elevation';
const OPEN_METEO_CHUNK_SIZE = 80;
const OPEN_METEO_DELAY_MS = 1200;
const MAX_ENRICHED_POINTS = 240;

interface LatLon {
  lat: number;
  lon: number;
}

interface OverpassGeomPoint {
  lat: number;
  lon: number;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  geometry?: OverpassGeomPoint[];
  members?: Array<{
    type: string;
    ref: number;
    role?: string;
    geometry?: OverpassGeomPoint[];
  }>;
}

interface NamedPark {
  id: number;
  name: string;
  polygon: LatLon[];
  bbox: BBox;
}

export interface OsmRawRoute {
  slug: string;
  osm_id: string;
  name: string;
  surface: RouteSurface;
  distance_km: number;
  elevation_gain_m: number;
  is_loop: boolean;
  /** GeoJSON coordinate order: [longitude, latitude] */
  coordinates: [number, number][];
  elevations: number[];
  tags?: Record<string, string>;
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function coordKey(pt: LatLon): string {
  // Snap to ~11m grid to stitch OSM ways sharing nearly identical nodes
  return `${Math.round(pt.lat * 10000)}:${Math.round(pt.lon * 10000)}`;
}

function computeLineLengthKm(pts: LatLon[]): number {
  let km = 0;
  for (let i = 1; i < pts.length; i++) {
    km += haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
  }
  return km;
}

function isClosedLoop(pts: LatLon[], lengthKm: number): boolean {
  if (pts.length < 4 || lengthKm <= 0) return false;
  const gapKm = haversineKm(
    pts[0].lat,
    pts[0].lon,
    pts[pts.length - 1].lat,
    pts[pts.length - 1].lon
  );
  return gapKm <= 0.08 || gapKm / lengthKm <= 0.05;
}

function dedupeConsecutive(pts: LatLon[]): LatLon[] {
  const out: LatLon[] = [];
  for (const pt of pts) {
    const prev = out[out.length - 1];
    if (
      !prev ||
      Math.abs(prev.lat - pt.lat) > 1e-6 ||
      Math.abs(prev.lon - pt.lon) > 1e-6
    ) {
      out.push(pt);
    }
  }
  return out;
}

function computeBBox(pts: LatLon[]): BBox {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const p of pts) {
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
    if (p.lon < west) west = p.lon;
    if (p.lon > east) east = p.lon;
  }
  return { south, west, north, east };
}

function pointInPolygon(pt: LatLon, polygon: LatLon[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lon;
    const yi = polygon[i].lat;
    const xj = polygon[j].lon;
    const yj = polygon[j].lat;
    const intersect =
      yi > pt.lat !== yj > pt.lat &&
      pt.lon < ((xj - xi) * (pt.lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findEnclosingPark(pts: LatLon[], parks: NamedPark[]): NamedPark | null {
  if (!pts.length) return null;
  const sampleIndices = [0, Math.floor(pts.length / 2), pts.length - 1];

  for (const park of parks) {
    for (const idx of sampleIndices) {
      const p = pts[idx];
      if (
        p.lat < park.bbox.south ||
        p.lat > park.bbox.north ||
        p.lon < park.bbox.west ||
        p.lon > park.bbox.east
      ) {
        continue;
      }
      if (pointInPolygon(p, park.polygon)) {
        return park;
      }
    }
  }
  return null;
}

/**
 * Stitches connected OSM way segments that share endpoints (snapped via coordKey).
 * Handles reversed segments automatically so fragmented park paths become usable loops.
 */
function stitchSegments(rawSegments: LatLon[][]): LatLon[][] {
  const remaining = rawSegments
    .map((s) => dedupeConsecutive(s))
    .filter((s) => s.length >= 2);

  const stitched: LatLon[][] = [];

  while (remaining.length > 0) {
    let current = remaining.shift()!;
    let merged = true;

    while (merged) {
      merged = false;
      const startKey = coordKey(current[0]);
      const endKey = coordKey(current[current.length - 1]);

      for (let i = 0; i < remaining.length; i++) {
        const seg = remaining[i];
        const segStart = coordKey(seg[0]);
        const segEnd = coordKey(seg[seg.length - 1]);

        if (endKey === segStart) {
          current = dedupeConsecutive([...current, ...seg.slice(1)]);
          remaining.splice(i, 1);
          merged = true;
          break;
        }
        if (endKey === segEnd) {
          const rev = [...seg].reverse();
          current = dedupeConsecutive([...current, ...rev.slice(1)]);
          remaining.splice(i, 1);
          merged = true;
          break;
        }
        if (startKey === segEnd) {
          current = dedupeConsecutive([...seg.slice(0, -1), ...current]);
          remaining.splice(i, 1);
          merged = true;
          break;
        }
        if (startKey === segStart) {
          const rev = [...seg].reverse();
          current = dedupeConsecutive([...rev.slice(0, -1), ...current]);
          remaining.splice(i, 1);
          merged = true;
          break;
        }
      }
    }

    stitched.push(current);
  }

  return stitched;
}

function downsamplePoints(pts: LatLon[], maxPoints: number): LatLon[] {
  if (pts.length <= maxPoints) return pts;
  const step = (pts.length - 1) / (maxPoints - 1);
  const out: LatLon[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(pts[Math.round(i * step)]);
  }
  return out;
}

async function fetchOverpass(query: string): Promise<OverpassElement[]> {
  let lastError: unknown;
  let retriesUsed = 0;

  for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
    const endpoint = OVERPASS_ENDPOINTS[i];
    const hasNext = i < OVERPASS_ENDPOINTS.length - 1;

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': REQUEST_USER_AGENT,
        },
        body: 'data=' + encodeURIComponent(query),
      });

      if (!res.ok) {
        lastError = new Error(`Overpass ${endpoint} returned HTTP ${res.status}`);
        if (OVERPASS_RETRY_STATUSES.has(res.status)) {
          if (!hasNext || retriesUsed >= OVERPASS_MAX_RETRIES) {
            break;
          }
          retriesUsed++;
          console.warn(
            `  ⚠️ Overpass ${endpoint} returned HTTP ${res.status}. Waiting ${OVERPASS_RETRY_DELAY_MS}ms before trying next mirror (retry ${retriesUsed}/${OVERPASS_MAX_RETRIES})...`
          );
          await sleep(OVERPASS_RETRY_DELAY_MS);
          continue;
        }
        continue;
      }

      const data = (await res.json()) as { elements?: OverpassElement[] };
      return data.elements || [];
    } catch (err) {
      lastError = err;
      if (!hasNext || retriesUsed >= OVERPASS_MAX_RETRIES) {
        break;
      }
      retriesUsed++;
      console.warn(
        `  ⚠️ Overpass ${endpoint} request failed. Waiting ${OVERPASS_RETRY_DELAY_MS}ms before trying next mirror (retry ${retriesUsed}/${OVERPASS_MAX_RETRIES})...`
      );
      await sleep(OVERPASS_RETRY_DELAY_MS);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All Overpass API endpoints failed');
}

/**
 * Fetches elevations from the keyless Open-Meteo Elevation API in chunks of <= 80 points.
 * Open-Meteo expects separate comma-separated `latitude` and `longitude` strings.
 * Defaults any failed chunk to 0m so a partial API blip never crashes the whole pull.
 */
async function fetchElevations(pts: LatLon[]): Promise<number[]> {
  const result: number[] = [];

  for (let i = 0; i < pts.length; i += OPEN_METEO_CHUNK_SIZE) {
    const chunk = pts.slice(i, i + OPEN_METEO_CHUNK_SIZE);
    const lats = chunk.map((p) => p.lat.toFixed(6)).join(',');
    const lons = chunk.map((p) => p.lon.toFixed(6)).join(',');
    const url = `${OPEN_METEO_URL}?latitude=${lats}&longitude=${lons}`;

    let chunkEles: number[] | null = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': REQUEST_USER_AGENT },
        });
        if (!res.ok) {
          const waitMs = res.status === 429 ? 3000 * (attempt + 1) : 1500;
          console.warn(
            `  ⚠️ Open-Meteo returned HTTP ${res.status} (attempt ${attempt + 1}/3). Waiting ${waitMs}ms...`
          );
          await sleep(waitMs);
          continue;
        }
        const data = (await res.json()) as { elevation?: number[] };
        if (Array.isArray(data.elevation) && data.elevation.length === chunk.length) {
          chunkEles = data.elevation.map((v) =>
            Number.isFinite(v) ? Math.round(v * 10) / 10 : 0
          );
          break;
        }
      } catch {
        await sleep(1500);
      }
    }

    if (!chunkEles) {
      console.warn(
        `  ⚠️ Open-Meteo elevation fallback (0m) for chunk offset ${i} (${chunk.length} pts)`
      );
      chunkEles = new Array(chunk.length).fill(0);
    }

    result.push(...chunkEles);
    if (i + OPEN_METEO_CHUNK_SIZE < pts.length) {
      await sleep(OPEN_METEO_DELAY_MS);
    }
  }

  return result;
}

function surfaceFromTags(tags: Record<string, string> | undefined, fallback: RouteSurface): RouteSurface {
  if (!tags) return fallback;
  if (tags.leisure === 'track') return 'track';
  if (tags.surface) return normalizeSurface(tags.surface);
  return fallback;
}

async function main() {
  const city = parseCityArg(process.argv.slice(2));
  const bbox = CITY_BBOXES[city];
  const bboxStr = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;

  console.log(`🌍 Pulling OSM running candidates for ${city} (${bboxStr})...`);

  // Query 1: Dedicated running tracks & route relations
  const trackAndRelationQuery = `
    [out:json][timeout:45];
    (
      way["leisure"="track"](${bboxStr});
      relation["route"~"running|hiking|fitness_trail"](${bboxStr});
    );
    out geom;
  `;

  // Query 2: Named parks and footways/paths inside them
  const parksQuery = `
    [out:json][timeout:60];
    way["leisure"="park"]["name"](${bboxStr})->.parks;
    .parks out geom;
    .parks map_to_area->.parkAreas;
    way(area.parkAreas)["highway"~"footway|path"](${bboxStr});
    out geom;
  `;

  // Run Overpass queries sequentially with a cooldown delay to avoid HTTP 429 rate limits
  const overpassQueries = [
    { label: 'tracks & route relations', query: trackAndRelationQuery },
    { label: 'named parks & footpaths', query: parksQuery },
  ];
  const queryResults: OverpassElement[][] = [];

  for (let i = 0; i < overpassQueries.length; i++) {
    const { label, query } = overpassQueries[i];
    console.log(`  → Fetching ${label} (${i + 1}/${overpassQueries.length})...`);
    queryResults.push(await fetchOverpass(query));
    if (i < overpassQueries.length - 1) {
      console.log(`  ⏳ Waiting ${OVERPASS_QUERY_DELAY_MS}ms before next Overpass request...`);
      await sleep(OVERPASS_QUERY_DELAY_MS);
    }
  }

  const [primaryElements, parkElements] = queryResults;

  const rawCandidates: Array<{
    osm_id: string;
    name: string;
    surface: RouteSurface;
    isTrack: boolean;
    points: LatLon[];
    tags?: Record<string, string>;
  }> = [];

  // 1. Dedicated tracks & route relations
  for (const el of primaryElements) {
    const tags = el.tags || {};

    if (el.type === 'way' && tags.leisure === 'track' && el.geometry?.length) {
      const pts = dedupeConsecutive(el.geometry.map((g) => ({ lat: g.lat, lon: g.lon })));
      if (pts.length < 2) continue;
      const trackName = tags.name?.trim();
      if (!trackName) continue;
      rawCandidates.push({
        osm_id: `way-${el.id}`,
        name: trackName,
        surface: 'track',
        isTrack: true,
        points: pts,
        tags,
      });
    } else if (el.type === 'relation' && el.members?.length) {
      const segs = el.members
        .filter((m) => m.type === 'way' && m.geometry && m.geometry.length >= 2)
        .map((m) => m.geometry!.map((g) => ({ lat: g.lat, lon: g.lon })));
      const stitched = stitchSegments(segs);
      const longest = stitched.sort((a, b) => computeLineLengthKm(b) - computeLineLengthKm(a))[0];
      const relName = tags.name?.trim();
      if (!longest || !relName) continue;
      rawCandidates.push({
        osm_id: `relation-${el.id}`,
        name: relName,
        surface: surfaceFromTags(tags, 'trail'),
        isTrack: false,
        points: longest,
        tags,
      });
    }
  }

  // 2. Named parks and stitched internal footpaths
  const parks: NamedPark[] = [];
  const parkFootways: Array<{ id: number; name?: string; pts: LatLon[]; tags: Record<string, string> }> = [];

  for (const el of parkElements) {
    if (el.type !== 'way' || !el.geometry?.length) continue;
    const tags = el.tags || {};
    const pts = dedupeConsecutive(el.geometry.map((g) => ({ lat: g.lat, lon: g.lon })));
    if (pts.length < 2) continue;

    if (tags.leisure === 'park' && tags.name?.trim() && pts.length >= 4) {
      parks.push({
        id: el.id,
        name: tags.name.trim(),
        polygon: pts,
        bbox: computeBBox(pts),
      });
    } else if (tags.highway === 'footway' || tags.highway === 'path') {
      parkFootways.push({ id: el.id, name: tags.name?.trim(), pts, tags });
    }
  }

  // Group footways by enclosing named park (or discard unnamed orphan paths)
  const pathsByPark = new Map<
    string,
    { parkName: string; segments: LatLon[][]; sampleTags: Record<string, string>; refId: number }
  >();

  for (const fw of parkFootways) {
    const park = findEnclosingPark(fw.pts, parks);
    const groupName = park?.name || fw.name;
    if (!groupName) continue; // Discard paths where neither path nor park has a name

    const groupKey = park ? `park-${park.id}` : `named-${slugify(groupName)}`;
    const existing = pathsByPark.get(groupKey);
    if (existing) {
      existing.segments.push(fw.pts);
    } else {
      pathsByPark.set(groupKey, {
        parkName: groupName,
        segments: [fw.pts],
        sampleTags: fw.tags,
        refId: fw.id,
      });
    }
  }

  for (const [groupKey, group] of pathsByPark.entries()) {
    const stitched = stitchSegments(group.segments);
    const longest = stitched.sort((a, b) => computeLineLengthKm(b) - computeLineLengthKm(a))[0];
    if (!longest || longest.length < 2) continue;

    const label = group.parkName.toLowerCase().includes('loop') ||
      group.parkName.toLowerCase().includes('trail') ||
      group.parkName.toLowerCase().includes('track')
      ? group.parkName
      : `${group.parkName} — Jogging Loop`;

    rawCandidates.push({
      osm_id: groupKey,
      name: label,
      surface: surfaceFromTags(group.sampleTags, 'park_path'),
      isTrack: false,
      points: longest,
      tags: group.sampleTags,
    });
  }

  // 3. Apply minimum length filters & deduplicate slugs
  const seenSlugs = new Set<string>();
  const filtered = rawCandidates.filter((cand) => {
    const lenKm = computeLineLengthKm(cand.points);
    const loop = isClosedLoop(cand.points, lenKm);
    const minKm = cand.isTrack || loop ? 0.25 : 0.4;
    if (lenKm < minKm) return false;

    const baseSlug = slugify(`${city}-${cand.name}`);
    if (!baseSlug || seenSlugs.has(baseSlug)) return false;
    seenSlugs.add(baseSlug);
    return true;
  });

  console.log(
    `Found ${filtered.length} cleaned OSM candidates (from ${rawCandidates.length} stitched segments). Enriching elevation via Open-Meteo...`
  );

  // 4. Enrich each candidate with Open-Meteo elevation (chunked + hysteresis)
  const output: OsmRawRoute[] = [];
  for (const cand of filtered) {
    const pts = downsamplePoints(cand.points, MAX_ENRICHED_POINTS);
    const distKm = Math.round(computeLineLengthKm(pts) * 100) / 100;
    const loop = isClosedLoop(pts, distKm);
    const elevations = await fetchElevations(pts);
    const gainM = computeElevationGainM(elevations, 2.0);
    const slug = slugify(`${city}-${cand.name}`);

    output.push({
      slug,
      osm_id: cand.osm_id,
      name: cand.name,
      surface: cand.surface,
      distance_km: distKm,
      elevation_gain_m: gainM,
      is_loop: loop,
      // GeoJSON order: [longitude, latitude]
      coordinates: pts.map((p) => [
        Math.round(p.lon * 1e6) / 1e6,
        Math.round(p.lat * 1e6) / 1e6,
      ]),
      elevations,
      tags: cand.tags,
    });

    console.log(`  • ${cand.name}: ${distKm} km, +${gainM}m (${cand.surface})`);
  }

  output.sort((a, b) => a.distance_km - b.distance_km);

  const outPath = path.resolve(__dirname, `../../data/${city}/osm-raw.json`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');

  console.log(`✅ Saved ${output.length} candidate routes to ${outPath}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('OSM pull failed:', err);
    process.exit(1);
  });
}
