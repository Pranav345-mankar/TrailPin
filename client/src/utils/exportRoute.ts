import type { RouteItem } from '../types';

interface SimplePoint {
  lat: number;
  lon: number;
  ele: number;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getRoutePoints(route: RouteItem): SimplePoint[] {
  if (route.elevation_profile && route.elevation_profile.length >= 2) {
    return route.elevation_profile.map((p) => ({
      lat: p.lat,
      lon: p.lon,
      ele: Number.isFinite(p.ele) ? p.ele : 0,
    }));
  }

  // GeoJSON strictly stores [longitude, latitude]
  return (route.geojson?.coordinates || []).map(([lon, lat]) => ({
    lat,
    lon,
    ele: 0,
  }));
}

function totalDistanceKm(pts: SimplePoint[]): number {
  let km = 0;
  for (let i = 1; i < pts.length; i++) {
    km += haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
  }
  return km;
}

function isClosedLoop(pts: SimplePoint[]): boolean {
  if (pts.length < 4) return false;
  const lengthKm = totalDistanceKm(pts);
  if (lengthKm <= 0) return false;
  const startEndGapKm = haversineKm(
    pts[0].lat,
    pts[0].lon,
    pts[pts.length - 1].lat,
    pts[pts.length - 1].lon
  );
  return startEndGapKm <= 0.08 || startEndGapKm / lengthKm <= 0.05;
}

function formatLatLng(pt: SimplePoint): string {
  return `${pt.lat.toFixed(6)},${pt.lon.toFixed(6)}`;
}

/**
 * Builds a keyless Google Maps walking directions URL.
 *
 * - Google Maps expects `latitude,longitude` order (opposite of GeoJSON).
 * - Samples 4-5 evenly spaced waypoints so mobile/web links never break.
 * - For closed loops, sets destination to ~95% index with waypoints at
 *   20%, 40%, 60%, 80% so Google Maps draws the full loop instead of a 0m route.
 */
export function buildGoogleMapsUrl(route: RouteItem): string {
  const pts = getRoutePoints(route);
  if (pts.length < 2) {
    return 'https://www.google.com/maps';
  }

  const closed = isClosedLoop(pts);
  const origin = pts[0];
  let destination: SimplePoint;
  let waypoints: SimplePoint[] = [];

  if (closed) {
    const destIdx = Math.max(1, Math.min(pts.length - 2, Math.floor((pts.length - 1) * 0.95)));
    destination = pts[destIdx];
    const fractions = [0.2, 0.4, 0.6, 0.8];
    const seen = new Set<number>([0, destIdx]);
    for (const frac of fractions) {
      const idx = Math.round((pts.length - 1) * frac);
      if (!seen.has(idx) && idx > 0 && idx < destIdx) {
        seen.add(idx);
        waypoints.push(pts[idx]);
      }
    }
  } else {
    const lastIdx = pts.length - 1;
    destination = pts[lastIdx];
    const maxWaypoints = Math.min(5, Math.max(0, pts.length - 2));
    if (maxWaypoints > 0) {
      const count = Math.max(4, maxWaypoints);
      const seen = new Set<number>([0, lastIdx]);
      for (let i = 1; i <= count; i++) {
        const idx = Math.round((lastIdx * i) / (count + 1));
        if (!seen.has(idx) && idx > 0 && idx < lastIdx) {
          seen.add(idx);
          waypoints.push(pts[idx]);
        }
      }
    }
  }

  const params = new URLSearchParams({
    api: '1',
    origin: formatLatLng(origin),
    destination: formatLatLng(destination),
    travelmode: 'walking',
  });

  if (waypoints.length > 0) {
    params.set('waypoints', waypoints.map(formatLatLng).join('|'));
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildGpxXml(route: RouteItem): string {
  const pts = getRoutePoints(route);
  const safeName = escapeXml(route.name);
  const safeDesc = escapeXml(
    `${route.city.toUpperCase()} • ${route.distance_km} km • +${Math.round(route.elevation_gain_m)}m${route.notes ? ` — ${route.notes}` : ''}`
  );

  const trackPointsXml = pts
    .map(
      (p) =>
        `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><ele>${p.ele.toFixed(1)}</ele></trkpt>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="TrailPin" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${safeName}</name>
    <desc>${safeDesc}</desc>
  </metadata>
  <trk>
    <name>${safeName}</name>
    <trkseg>
${trackPointsXml}
    </trkseg>
  </trk>
</gpx>
`;
}

export function downloadGpx(route: RouteItem): void {
  const xml = buildGpxXml(route);
  const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const fileSlug = (route.slug || route.id || 'trailpin-route').replace(/[^a-z0-9-_]+/gi, '-');
  link.href = url;
  link.download = `${fileSlug}.gpx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
