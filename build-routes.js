const fs = require('fs');
const path = require('path');

const GPX_DIR = path.join(__dirname, 'data', 'gpx');
const OUTPUT_FILE = path.join(__dirname, 'data', 'routes.json');

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function detectCity(lat, lon) {
  if (lat >= 18.3 && lat <= 18.8 && lon >= 73.6 && lon <= 74.1) return 'Pune';
  if (lat >= 20.9 && lat <= 21.35 && lon >= 78.85 && lon <= 79.3) return 'Nagpur';
  return 'Other';
}

function prettifyName(filename) {
  return filename
    .replace(/\.gpx$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

function parseGPX(xmlText, filename) {
  const trkptRegex = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>|<trkpt\b([^>]*)\/>/gi;
  const pts = [];
  let match;

  while ((match = trkptRegex.exec(xmlText)) !== null) {
    const attrs = match[1] || match[3] || '';
    const body = match[2] || '';
    const latMatch = attrs.match(/lat=["']([^"']+)["']/i);
    const lonMatch = attrs.match(/lon=["']([^"']+)["']/i);
    if (!latMatch || !lonMatch) continue;

    const eleMatch = body.match(/<ele>([^<]+)<\/ele>/i);
    pts.push({
      lat: parseFloat(latMatch[1]),
      lon: parseFloat(lonMatch[1]),
      ele: eleMatch ? parseFloat(eleMatch[1]) : 0
    });
  }

  let distKm = 0;
  let gainM = 0;
  for (let i = 1; i < pts.length; i++) {
    distKm += haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
    const diff = pts[i].ele - pts[i - 1].ele;
    if (diff > 0) gainM += diff;
  }

  // Extract GPX name if meaningful
  const nameMatch = xmlText.match(/<trk>[\s\S]*?<name>([^<]+)<\/name>/i);
  const rawName = nameMatch ? nameMatch[1].trim() : '';
  const cleanName =
    rawName && rawName.toLowerCase() !== 'new file'
      ? rawName
      : prettifyName(filename);

  const start = pts[0] || { lat: 0, lon: 0 };
  const city = detectCity(start.lat, start.lon);

  // Difficulty score combines distance + hills
  const score = distKm + gainM / 40;
  let level = 'Beginner';
  let safety_tags = ['Flat / Easy', 'Morning Friendly'];

  if (score >= 8.5) {
    level = 'Advanced';
    safety_tags = ['Endurance', 'Carry Water'];
  } else if (score >= 4.5) {
    level = 'Intermediate';
    safety_tags = ['Rolling Hills', 'Morning Crowd'];
  }

  return {
    name: cleanName,
    city,
    level,
    score,
    distance_km: Number(distKm.toFixed(2)),
    elevation_gain_m: Math.round(gainM),
    safety_tags
  };
}

// Load existing routes.json to preserve manual edits (curated refreshments, custom names, etc.)
let existingByFile = {};
if (fs.existsSync(OUTPUT_FILE)) {
  try {
    const existing = JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8'));
    for (const r of existing) {
      if (r.gpx_file) existingByFile[r.gpx_file] = r;
    }
  } catch (e) {
    console.warn('Could not parse existing routes.json, creating fresh.');
  }
}

if (!fs.existsSync(GPX_DIR)) {
  console.error('Folder data/gpx not found!');
  process.exit(1);
}

const gpxFiles = fs.readdirSync(GPX_DIR).filter(f => f.toLowerCase().endsWith('.gpx'));

const routes = gpxFiles.map(file => {
  const relPath = `data/gpx/${file}`;
  const xmlText = fs.readFileSync(path.join(GPX_DIR, file), 'utf8');
  const parsed = parseGPX(xmlText, file);
  const prev = existingByFile[relPath] || {};

  return {
    id: prev.id || file.replace(/\.gpx$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    city: prev.city || parsed.city,
    sequence_step: 1, // calculated below
    name: prev.name || parsed.name,
    level: prev.level || parsed.level,
    distance_km: parsed.distance_km,
    elevation_gain_m: parsed.elevation_gain_m,
    best_time: prev.best_time || '6:00 AM - 7:30 AM',
    safety_tags: prev.safety_tags || parsed.safety_tags,
    gpx_file: relPath,
    refreshments: prev.refreshments || [],
    _score: parsed.score
  };
});

// Sort easiest -> hardest within each city and assign sequence_step
const cityCounters = {};
routes.sort((a, b) => a.city.localeCompare(b.city) || a._score - b._score);

const finalRoutes = routes.map(({ _score, ...route }) => {
  cityCounters[route.city] = (cityCounters[route.city] || 0) + 1;
  route.sequence_step = cityCounters[route.city];
  return route;
});

fs.writeFileSync(OUTPUT_FILE, JSON.stringify(finalRoutes, null, 2));
console.log(`✅ Generated data/routes.json with ${finalRoutes.length} route(s)!`);