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
      classifyRoute({ distance_km: 3.2, elevation_gain_m: 5, surface: 'track' })
    ).toBe('just_started');
  });

  it('classifies short flat routes (<= 2.5km and < 25m gain) as just_started', () => {
    expect(
      classifyRoute({ distance_km: 1.2, elevation_gain_m: 8, surface: 'park_path' })
    ).toBe('just_started');
    expect(
      classifyRoute({ distance_km: 2.5, elevation_gain_m: 24.9, surface: 'asphalt' })
    ).toBe('just_started');
  });

  it('classifies 2.5–5.0km routes with < 60m gain as few_weeks', () => {
    expect(
      classifyRoute({ distance_km: 2.6, elevation_gain_m: 15, surface: 'park_path' })
    ).toBe('few_weeks');
    expect(
      classifyRoute({ distance_km: 5.0, elevation_gain_m: 59, surface: 'asphalt' })
    ).toBe('few_weeks');
  });

  it('classifies short punchy climbs (<= 2.5km, 25–59m gain) as few_weeks', () => {
    expect(
      classifyRoute({ distance_km: 2.0, elevation_gain_m: 40, surface: 'trail' })
    ).toBe('few_weeks');
  });

  it('classifies 5.0–10.0km routes or 60–150m gain as intermediate', () => {
    expect(
      classifyRoute({ distance_km: 5.1, elevation_gain_m: 20, surface: 'asphalt' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 10.0, elevation_gain_m: 50, surface: 'mixed' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 3.5, elevation_gain_m: 60, surface: 'trail' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 5.36, elevation_gain_m: 119, surface: 'trail' })
    ).toBe('intermediate');
    expect(
      classifyRoute({ distance_km: 4.0, elevation_gain_m: 150, surface: 'trail' })
    ).toBe('intermediate');
  });

  it('classifies routes > 10.0km or > 150m gain as challenge', () => {
    expect(
      classifyRoute({ distance_km: 10.1, elevation_gain_m: 30, surface: 'asphalt' })
    ).toBe('challenge');
    expect(
      classifyRoute({ distance_km: 4.2, elevation_gain_m: 151, surface: 'trail' })
    ).toBe('challenge');
    expect(
      classifyRoute({ distance_km: 12.5, elevation_gain_m: 210, surface: 'trail' })
    ).toBe('challenge');
    // Extreme climb on a track still becomes challenge
    expect(
      classifyRoute({ distance_km: 1.0, elevation_gain_m: 165, surface: 'track' })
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
    // 600 -> 603.5 (+3.5), dip to 602.5 resets anchor, -> 607 (+4.5), -> 610 (+3), dip to 604, -> 614 (+10)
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
    distance_km: 3.4,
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
    expect(slugify("Ambazari Park — Jogging Loop (West)")).toBe(
      'ambazari-park-jogging-loop-west'
    );
  });
});
