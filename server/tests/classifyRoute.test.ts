import { describe, it, expect } from 'vitest';
import {
  applyRouteMetaOverride,
  classifyRoute,
  computeElevationGainM,
  slugify,
} from '../src/scripts/classifyRoute';

describe('classifyRoute', () => {
  it('classifies dedicated running tracks as just_started regardless of moderate length', () => {
    expect(
      classifyRoute({ distance_km: 0.4, elevation_gain_m: 1, surface: 'track' })
    ).toBe('just_started');
    expect(
      classifyRoute({ distance_km: 3.5, elevation_gain_m: 5, surface: 'track' })
    ).toBe('just_started');
  });

  it('classifies short flat routes (<= 3.0km and < 30m gain) as just_started', () => {
    expect(
      classifyRoute({ distance_km: 1.2, elevation_gain_m: 8, surface: 'park_path' })
    ).toBe('just_started');
    expect(
      classifyRoute({ distance_km: 3.0, elevation_gain_m: 29.9, surface: 'asphalt' })
    ).toBe('just_started');
  });

  it('classifies 3.0–7.0km routes with < 75m gain as few_weeks', () => {
    expect(
      classifyRoute({ distance_km: 3.1, elevation_gain_m: 15, surface: 'park_path' })
    ).toBe('few_weeks');
    expect(
      classifyRoute({ distance_km: 5.5, elevation_gain_m: 42, surface: 'asphalt' })
    ).toBe('few_weeks');
    expect(
      classifyRoute({ distance_km: 7.0, elevation_gain_m: 74, surface: 'asphalt' })
    ).toBe('few_weeks');
  });

  it('classifies short punchy climbs (<= 3.0km, 30–74m gain) as few_weeks', () => {
    expect(
      classifyRoute({ distance_km: 2.2, elevation_gain_m: 50, surface: 'trail' })
    ).toBe('few_weeks');
  });

  it('classifies 7.0–14.0km routes or 75–160m gain as intermediate', () => {
    expect(
      classifyRoute({ distance_km: 7.1, elevation_gain_m: 25, surface: 'asphalt' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 10.5, elevation_gain_m: 60, surface: 'asphalt' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 14.0, elevation_gain_m: 50, surface: 'mixed' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 4.5, elevation_gain_m: 75, surface: 'trail' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 5.36, elevation_gain_m: 119, surface: 'trail' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 6.0, elevation_gain_m: 160, surface: 'trail' })
    ).toBe('intermediate');
  });

  it('classifies routes > 14.0km or > 160m gain as challenge', () => {
    expect(
      classifyRoute({ distance_km: 14.1, elevation_gain_m: 35, surface: 'asphalt' })
    ).toBe('challenge');
    expect(
      classifyRoute({ distance_km: 16.5, elevation_gain_m: 120, surface: 'trail' })
    ).toBe('challenge');
    expect(
      classifyRoute({ distance_km: 21.1, elevation_gain_m: 110, surface: 'asphalt' })
    ).toBe('challenge');
    expect(
      classifyRoute({ distance_km: 4.2, elevation_gain_m: 161, surface: 'trail' })
    ).toBe('challenge');
    // Extreme climb on a track still becomes challenge
    expect(
      classifyRoute({ distance_km: 1.0, elevation_gain_m: 175, surface: 'track' })
    ).toBe('challenge');
  });
});

describe('computeElevationGainM', () => {
  it('ignores 1-2m DEM jitter on flat loops', () => {
    const flatNoisy = [310, 311.2, 310.1, 311.5, 310.4, 311.8, 310.0, 311.1];
    expect(computeElevationGainM(flatNoisy, 2.0)).toBe(0);
  });

  it('accumulates genuine climbs that exceed the hysteresis threshold', () => {
    const hill = [600, 601, 603.5, 602.5, 607, 610, 604, 614];
    expect(computeElevationGainM(hill, 2.0)).toBe(21);
  });

  it('returns 0 for empty or single-point elevation arrays', () => {
    expect(computeElevationGainM([])).toBe(0);
    expect(computeElevationGainM([312])).toBe(0);
  });
});

describe('applyRouteMetaOverride', () => {
  const base = {
    slug: 'nagpur-walkers-street-loop',
    city: 'nagpur' as const,
    name: 'Walkers Street OSM',
    distance_km: 3.8,
    elevation_gain_m: 12,
    surface: 'park_path' as const,
    source_type: 'osm' as const,
  };

  it('supports manual override of name, level, surface, and notes', () => {
    const result = applyRouteMetaOverride(base, {
      name: 'Walkers Street Morning Loop',
      level: 'just_started',
      surface: 'asphalt',
      notes: 'Shaded tree cover, well lit from 5:30 AM.',
    });

    expect(result.excluded).toBe(false);
    if (!result.excluded) {
      expect(result.route.name).toBe('Walkers Street Morning Loop');
      expect(result.route.level).toBe('just_started');
      expect(result.route.surface).toBe('asphalt');
      expect(result.route.notes).toBe('Shaded tree cover, well lit from 5:30 AM.');
    }
  });

  it('excludes routes flagged with exclude: true', () => {
    const result = applyRouteMetaOverride(base, { exclude: true });
    expect(result.excluded).toBe(true);
  });
});

describe('slugify', () => {
  it('builds clean URL-safe slugs', () => {
    expect(slugify('Ambazari Park — Jogging Loop (West)')).toBe(
      'ambazari-park-jogging-loop-west'
    );
  });
});
