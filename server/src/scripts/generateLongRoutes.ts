/**
 * CLI: Generates real road/footpath-snapped 5K / 10K / 16K / 21K curated GPX routes
 * for Nagpur and Pune using the keyless public OSRM Foot Routing API, enriches real
 * elevation via Open-Meteo (chunked <= 80 pts with 1200ms pacing + 429 retry),
 * and writes valid GPX 1.1 files into:
 *   server/data/<city>/manual-gpx/
 *
 * Usage:
 *   npm run gen:routes
 *   npm run gen:routes -- --city=nagpur
 *   npm run gen:routes -- --city=pune
 */
import fs from 'fs';
import path from 'path';
import { haversineKm } from '../services/gpxParser';
import { computeElevationGainM, type CityKey } from './classifyRoute';

const OSRM_BASE = 'https://router.project-osrm.org/route/v1/foot';
const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/elevation';
const OPEN_METEO_CHUNK_SIZE = 80;
const OPEN_METEO_DELAY_MS = 1800;
const MAX_GPX_POINTS = 150;
const REQUEST_USER_AGENT = 'TrailPin-RouteBuilder/1.0';

interface RouteSpec {
  city: CityKey;
  filename: string;
  name: string;
  /** Waypoints strictly in [longitude, latitude] order for OSRM */
  waypoints: [number, number][];
}

const ROUTE_SPECS: RouteSpec[] = [
  // ===================== NAGPUR =====================
  {
    city: 'nagpur',
    filename: 'walkers-street-civil-lines-loop.gpx',
    name: 'Walkers Street – Civil Lines Loop',
    waypoints: [
      [79.0708, 21.1519], // Walkers St
      [79.0748, 21.1470], // Maharaj Bagh Rd
      [79.0772, 21.1512], // GPO Square / Civil Lines east
      [79.0740, 21.1552], // Civil Lines (High Court / Ravi Bhavan)
      [79.0708, 21.1519], // Back to Walkers St
    ],
  },
  {
    city: 'nagpur',
    filename: 'futala-lake-telankhedi-loop.gpx',
    name: 'Futala Lake – Telankhedi Loop',
    waypoints: [
      [79.0452, 21.1544], // Futala Lake promenade
      [79.0488, 21.1515], // Telankhedi Garden
      [79.0518, 21.1460], // Bharat Nagar / Amravati Rd
      [79.0422, 21.1485], // West Amravati Rd
      [79.0452, 21.1544], // Back to Futala Lake
    ],
  },
  {
    city: 'nagpur',
    filename: 'seminary-hills-japanese-garden-10k.gpx',
    name: 'Seminary Hills – Japanese Garden – Civil Lines 10K',
    waypoints: [
      [79.0708, 21.1519], // Walkers St
      [79.0649, 21.1612], // Japanese Garden
      [79.0562, 21.1628], // Seminary Hills
      [79.0528, 21.1688], // TV Tower Rd
      [79.0620, 21.1585], // Civil Lines north
      [79.0708, 21.1519], // Walkers St
    ],
  },
  {
    city: 'nagpur',
    filename: 'ambazari-vnit-futala-10k.gpx',
    name: 'Ambazari Lake – VNIT – Futala 10K',
    waypoints: [
      [79.0440, 21.1292], // Ambazari Garden
      [79.0516, 21.1258], // VNIT Campus Rd
      [79.0608, 21.1322], // Shankar Nagar south
      [79.0535, 21.1408], // Dharampeth / Bharat Nagar
      [79.0470, 21.1445], // Amravati Rd
      [79.0440, 21.1292], // Ambazari Garden
    ],
  },
  {
    city: 'nagpur',
    filename: 'nagpur-classic-half-marathon-21k.gpx',
    name: 'Nagpur Classic Half Marathon 21K',
    waypoints: [
      [79.0708, 21.1519], // Civil Lines (Walkers St)
      [79.0452, 21.1544], // Futala Lake
      [79.0440, 21.1292], // Ambazari Lake
      [79.0516, 21.1258], // VNIT
      [79.0628, 21.1228], // Laxmi Nagar
      [79.0668, 21.1282], // Deekshabhoomi
      [79.0790, 21.1325], // Dhantoli
      [79.0833, 21.1430], // Sitabuldi
      [79.0806, 21.1498], // Zero Mile
      [79.0708, 21.1519], // Back to Walkers St
    ],
  },
  {
    city: 'nagpur',
    filename: 'seminary-hills-gorewada-endurance-16k.gpx',
    name: 'Seminary Hills – Gorewada Endurance 16K',
    waypoints: [
      [79.0708, 21.1519], // Civil Lines
      [79.0598, 21.1608], // Seminary Hills
      [79.0498, 21.1745], // Katol Rd
      [79.0425, 21.1795], // Gorewada approach turnaround
      [79.0498, 21.1745], // Katol Rd return
      [79.0649, 21.1612], // Japanese Garden
      [79.0708, 21.1519], // Civil Lines
    ],
  },

  // ===================== PUNE =====================
  {
    city: 'pune',
    filename: 'pashan-lake-baner-loop.gpx',
    name: 'Pashan Lake – Baner Loop',
    waypoints: [
      [73.7905, 18.5385], // Pashan Lake
      [73.7865, 18.5408], // Sus Rd approach
      [73.7918, 18.5432], // Baner–Pashan link edge
      [73.7950, 18.5398], // Pashan east
      [73.7905, 18.5385], // Back to Pashan Lake
    ],
  },
  {
    city: 'pune',
    filename: 'empress-garden-race-course-5k.gpx',
    name: 'Empress Garden – Pune Race Course 5K',
    waypoints: [
      [73.8965, 18.5042], // Empress Botanical Garden
      [73.9035, 18.5088], // Race Course Rd
      [73.9025, 18.4990], // Wanowrie Rd
      [73.8965, 18.5042], // Empress Garden
    ],
  },
  {
    city: 'pune',
    filename: 'sppu-senapati-bapat-10k.gpx',
    name: 'SPPU (Pune University) – Senapati Bapat 10K',
    waypoints: [
      [73.8330, 18.5370], // University Circle / Chatushrungi
      [73.8295, 18.5285], // SB Rd
      [73.8330, 18.5175], // Law College Rd
      [73.8418, 18.5260], // FC Rd
      [73.8425, 18.5385], // Shivajinagar / Ganeshkhind Rd
      [73.8330, 18.5370], // University Circle
    ],
  },
  {
    city: 'pune',
    filename: 'vetal-tekdi-law-college-pashan-10k.gpx',
    name: 'Vetal Tekdi – Law College – Pashan 10K',
    waypoints: [
      [73.8330, 18.5175], // Law College Rd
      [73.8285, 18.5180], // Vetal Tekdi foothill access
      [73.8260, 18.5315], // Gokhalenagar
      [73.8330, 18.5370], // University Rd / Circle
      [73.8390, 18.5260], // Bhandarkar / FC Rd
      [73.8330, 18.5175], // Law College Rd
    ],
  },
  {
    city: 'pune',
    filename: 'pune-classic-half-marathon-21k.gpx',
    name: 'Pune Classic Half Marathon 21K',
    waypoints: [
      [73.8531, 18.5015], // Sarasbaug
      [73.8525, 18.5105], // Tilak Rd
      [73.8415, 18.5158], // Deccan
      [73.8418, 18.5260], // FC Rd
      [73.8330, 18.5370], // University Circle
      [73.8165, 18.5445], // Pashan Rd / Aundh corridor
      [73.8295, 18.5285], // SB Rd
      [73.8515, 18.5305], // Shivajinagar
      [73.8531, 18.5015], // Back to Sarasbaug
    ],
  },
  {
    city: 'pune',
    filename: 'taljai-parvati-sinhagad-endurance-16k.gpx',
    name: 'Taljai – Parvati – Sinhagad Rd 16K Endurance',
    waypoints: [
      [73.8531, 18.5015], // Sarasbaug
      [73.8475, 18.4955], // Parvati Foothills
      [73.8415, 18.4875], // Sinhagad Rd corridor
      [73.8525, 18.4855], // Sahakarnagar
      [73.8485, 18.4775], // Taljai Hills access
      [73.8575, 18.4795], // Padmavati
      [73.8625, 18.4885], // Bibwewadi
      [73.8585, 18.5010], // Swargate
      [73.8531, 18.5015], // Sarasbaug
    ],
  },
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function downsampleCoords(coords: [number, number][], maxPoints: number): [number, number][] {
  if (coords.length <= maxPoints) return coords;
  const step = (coords.length - 1) / (maxPoints - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  return out;
}

function computeDistanceKm(coords: [number, number][]): number {
  let km = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lon1, lat1] = coords[i - 1];
    const [lon2, lat2] = coords[i];
    km += haversineKm(lat1, lon1, lat2, lon2);
  }
  return Math.round(km * 100) / 100;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildGpxXml(name: string, coords: [number, number][], elevations: number[]): string {
  const safeName = escapeXml(name);
  const trkpts = coords
    .map(([lon, lat], i) => {
      const ele = Number.isFinite(elevations[i]) ? elevations[i] : 0;
      return `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele.toFixed(1)}</ele></trkpt>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="TrailPin-OSRM" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${safeName}</name>
  </metadata>
  <trk>
    <name>${safeName}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

async function fetchOsrmRoute(waypoints: [number, number][]): Promise<[number, number][]> {
  // OSRM strictly expects lng,lat separated by semicolons
  const coordStr = waypoints.map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join(';');
  const url = `${OSRM_BASE}/${coordStr}?overview=full&geometries=geojson`;

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': REQUEST_USER_AGENT },
      });
      if (!res.ok) {
        lastErr = new Error(`OSRM returned HTTP ${res.status}`);
        await sleep(1500 * (attempt + 1));
        continue;
      }
      const data = (await res.json()) as {
        code?: string;
        routes?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
      };
      const coords = data.routes?.[0]?.geometry?.coordinates;
      if (!coords || coords.length < 2) {
        throw new Error(`OSRM returned no valid route (code=${data.code || 'unknown'})`);
      }
      return coords;
    } catch (err) {
      lastErr = err;
      await sleep(1500 * (attempt + 1));
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('OSRM routing failed');
}

async function fetchOpenMeteoElevations(coords: [number, number][]): Promise<number[]> {
  const result: number[] = [];

  for (let i = 0; i < coords.length; i += OPEN_METEO_CHUNK_SIZE) {
    const chunk = coords.slice(i, i + OPEN_METEO_CHUNK_SIZE);
    // Open-Meteo expects separate comma-separated latitude & longitude strings
    const lats = chunk.map(([, lat]) => lat.toFixed(6)).join(',');
    const lons = chunk.map(([lon]) => lon.toFixed(6)).join(',');
    const url = `${OPEN_METEO_URL}?latitude=${lats}&longitude=${lons}`;

    let chunkEles: number[] | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': REQUEST_USER_AGENT },
        });
        if (!res.ok) {
          const waitMs = res.status === 429 ? 4000 * (attempt + 1) : 2000;
          console.warn(
            `    ⚠️ Open-Meteo HTTP ${res.status} (attempt ${attempt + 1}/4), waiting ${waitMs}ms...`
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
        await sleep(2000 * (attempt + 1));
      }
    }

    if (!chunkEles) {
      const carryEle = result.length > 0 ? result[result.length - 1] : 0;
      console.warn(
        `    ⚠️ Open-Meteo failed for chunk ${i} (${chunk.length} pts), carrying forward ${carryEle}m instead of 0m spike`
      );
      chunkEles = new Array(chunk.length).fill(carryEle);
    }

    result.push(...chunkEles);
    if (i + OPEN_METEO_CHUNK_SIZE < coords.length) {
      await sleep(OPEN_METEO_DELAY_MS);
    }
  }

  return result;
}

function parseCityFilter(argv: string[]): CityKey | null {
  const raw =
    argv.find((a) => a.startsWith('--city='))?.split('=')[1] ??
    (() => {
      const idx = argv.indexOf('--city');
      return idx >= 0 ? argv[idx + 1] : undefined;
    })();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower !== 'nagpur' && lower !== 'pune') {
    throw new Error('Optional --city must be nagpur or pune');
  }
  return lower;
}

async function main() {
  const cityFilter = parseCityFilter(process.argv.slice(2));
  const specs = cityFilter ? ROUTE_SPECS.filter((s) => s.city === cityFilter) : ROUTE_SPECS;

  console.log(`🛣️  Generating ${specs.length} OSRM road-snapped GPX routes...`);

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    console.log(`\n[${i + 1}/${specs.length}] (${spec.city}) ${spec.name}`);

    const rawCoords = await fetchOsrmRoute(spec.waypoints);
    const coords = downsampleCoords(rawCoords, MAX_GPX_POINTS);
    const distKm = computeDistanceKm(coords);

    console.log(
      `  → OSRM returned ${rawCoords.length} pts (downsampled to ${coords.length}, ${distKm} km). Fetching elevation...`
    );

    const elevations = await fetchOpenMeteoElevations(coords);
    const nonZeroCount = elevations.filter((e) => e > 0).length;
    const gainM = computeElevationGainM(elevations, 2.0);
    const minEle = Math.min(...elevations);
    const maxEle = Math.max(...elevations);

    const gpxXml = buildGpxXml(spec.name, coords, elevations);
    const outPath = path.resolve(__dirname, `../../data/${spec.city}/manual-gpx/${spec.filename}`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, gpxXml, 'utf8');

    console.log(
      `  ✅ Saved ${spec.filename} | ${distKm} km | +${gainM}m gain | ele ${minEle}–${maxEle}m (${nonZeroCount}/${elevations.length} non-zero)`
    );

    // Pacing between routes to stay polite with public OSRM & Open-Meteo APIs
    if (i < specs.length - 1) {
      await sleep(OPEN_METEO_DELAY_MS);
    }
  }

  console.log(`\n🎉 Done generating ${specs.length} curated GPX files!`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Route generation failed:', err);
    process.exit(1);
  });
}
