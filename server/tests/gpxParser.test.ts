import { describe, it, expect } from 'vitest';
import { haversineKm, parseGPX } from '../src/services/gpxParser';

const SAMPLE_PUNE_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk>
    <name>Taljai Morning Climb</name>
    <trkseg>
      <trkpt lat="18.4745" lon="73.8498"><ele>600</ele></trkpt>
      <trkpt lat="18.4835" lon="73.8498"><ele>680</ele></trkpt>
      <trkpt lat="18.4925" lon="73.8498"><ele>790</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`;

const SAMPLE_NAGPUR_FLAT_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk>
    <name>Walkers Street Easy Loop</name>
    <trkseg>
      <trkpt lat="21.1458" lon="79.0882"><ele>310</ele></trkpt>
      <trkpt lat="21.1548" lon="79.0882"><ele>312</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`;

describe('gpxParser service', () => {
  it('computes accurate Haversine distance (~1 km per 0.009 deg latitude)', () => {
    const dist = haversineKm(18.4745, 73.8498, 18.4835, 73.8498);
    expect(dist).toBeGreaterThan(0.95);
    expect(dist).toBeLessThan(1.05);
  });

  it('parses Pune hill GPX, calculates gain, classifies difficulty, and formats PostGIS WKT', () => {
    const result = parseGPX(SAMPLE_PUNE_GPX, 'fallback.gpx');

    expect(result.name).toBe('Taljai Morning Climb');
    expect(result.city).toBe('Pune');
    expect(result.elevationGainM).toBe(190);
    expect(result.level).toBe('Intermediate');
    expect(result.wktLineString.startsWith('SRID=4326;LINESTRING(')).toBe(true);
    // PostGIS WKT expects LON LAT order
    expect(result.wktLineString).toContain('73.8498 18.4745');
  });

  it('detects Nagpur city and classifies short flat route as Beginner', () => {
    const result = parseGPX(SAMPLE_NAGPUR_FLAT_GPX, 'nagpur.gpx');

    expect(result.city).toBe('Nagpur');
    expect(result.level).toBe('Beginner');
    expect(result.elevationGainM).toBe(2);
  });

  it('throws an error when GPX has fewer than 2 trackpoints', () => {
    const invalidGpx = `<gpx><trk><trkseg><trkpt lat="18.5" lon="73.8"></trkpt></trkseg></trk></gpx>`;
    expect(() => parseGPX(invalidGpx, 'bad.gpx')).toThrow('at least 2 trackpoints');
  });
});