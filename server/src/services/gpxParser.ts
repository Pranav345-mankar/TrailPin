export interface TrackPoint {
  lat: number;
  lon: number;
  ele: number;
  distKm: number;
}

export interface ParsedGPX {
  name: string;
  city: string;
  level: 'Beginner' | 'Intermediate' | 'Advanced';
  distanceKm: number;
  elevationGainM: number;
  safetyTags: string[];
  points: TrackPoint[];
  wktLineString: string;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function detectCity(lat: number, lon: number): string {
  if (lat >= 18.3 && lat <= 18.8 && lon >= 73.6 && lon <= 74.1) return 'Pune';
  if (lat >= 20.9 && lat <= 21.35 && lon >= 78.85 && lon <= 79.3) return 'Nagpur';
  return 'Other';
}

export function parseGPX(xmlText: string, fallbackName: string): ParsedGPX {
  const trkptRegex = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>|<trkpt\b([^>]*)\/>/gi;
  const rawPts: { lat: number; lon: number; ele: number }[] = [];
  let match: RegExpExecArray | null;

  while ((match = trkptRegex.exec(xmlText)) !== null) {
    const attrs = match[1] || match[3] || '';
    const body = match[2] || '';
    const latM = attrs.match(/lat=["']([^"']+)["']/i);
    const lonM = attrs.match(/lon=["']([^"']+)["']/i);
    if (!latM || !lonM) continue;

    const eleM = body.match(/<ele>([^<]+)<\/ele>/i);
    rawPts.push({
      lat: parseFloat(latM[1]),
      lon: parseFloat(lonM[1]),
      ele: eleM ? parseFloat(eleM[1]) : 0,
    });
  }

  if (rawPts.length < 2) {
    throw new Error('GPX file must contain at least 2 trackpoints.');
  }

  let distKm = 0;
  let gainM = 0;
  const points: TrackPoint[] = rawPts.map((pt, i) => {
    if (i > 0) {
      distKm += haversineKm(rawPts[i - 1].lat, rawPts[i - 1].lon, pt.lat, pt.lon);
      const diff = pt.ele - rawPts[i - 1].ele;
      if (diff > 0) gainM += diff;
    }
    return { ...pt, distKm: Number(distKm.toFixed(3)) };
  });

  const nameM = xmlText.match(/<trk>[\s\S]*?<name>([^<]+)<\/name>/i);
  const rawName = nameM ? nameM[1].trim() : '';
  const name =
    rawName && rawName.toLowerCase() !== 'new file'
      ? rawName
      : fallbackName.replace(/\.gpx$/i, '').replace(/[-_]+/g, ' ');

  const score = distKm + gainM / 40;
  let level: ParsedGPX['level'] = 'Beginner';
  let safetyTags = ['Flat / Easy', 'Morning Friendly'];

  if (score >= 8.5) {
    level = 'Advanced';
    safetyTags = ['Endurance', 'Carry Water'];
  } else if (score >= 4.5) {
    level = 'Intermediate';
    safetyTags = ['Rolling Hills', 'Morning Crowd'];
  }

  // PostGIS WKT uses LON LAT order
  const coordsWkt = points.map((p) => `${p.lon} ${p.lat}`).join(', ');

  return {
    name,
    city: detectCity(points[0].lat, points[0].lon),
    level,
    distanceKm: Number(distKm.toFixed(2)),
    elevationGainM: Math.round(gainM),
    safetyTags,
    points,
    wktLineString: `SRID=4326;LINESTRING(${coordsWkt})`,
  };
}