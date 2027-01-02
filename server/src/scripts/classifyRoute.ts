export const SUPPORTED_CITIES = ['nagpur', 'pune'] as const;
export type CityKey = (typeof SUPPORTED_CITIES)[number];

export const ROUTE_LEVELS = [
  'just_started',
  'few_weeks',
  'intermediate',
  'challenge',
] as const;
export type RouteLevel = (typeof ROUTE_LEVELS)[number];

export const ROUTE_SURFACES = [
  'track',
  'asphalt',
  'park_path',
  'trail',
  'mixed',
] as const;
export type RouteSurface = (typeof ROUTE_SURFACES)[number];

export type RouteSourceType = 'curated' | 'osm';

export interface ClassifyRouteInput {
  distance_km: number;
  elevation_gain_m: number;
  surface?: string | null;
}

export interface RouteMetaOverride {
  name?: string;
  level?: RouteLevel;
  surface?: RouteSurface;
  notes?: string;
  best_time?: string;
  safety_tags?: string[];
  exclude?: boolean;
}

export interface BaseRouteCandidate {
  slug: string;
  city: CityKey;
  name: string;
  distance_km: number;
  elevation_gain_m: number;
  surface: RouteSurface;
  source_type: RouteSourceType;
  notes?: string | null;
  best_time?: string;
  safety_tags?: string[];
}

export interface ClassifiedRoute extends BaseRouteCandidate {
  level: RouteLevel;
  safety_tags: string[];
  best_time: string;
  notes: string | null;
}

export function isValidCity(value: string | undefined | null): value is CityKey {
  if (!value) return false;
  return (SUPPORTED_CITIES as readonly string[]).includes(value.trim().toLowerCase());
}

export function isValidLevel(value: string | undefined | null): value is RouteLevel {
  if (!value) return false;
  return (ROUTE_LEVELS as readonly string[]).includes(value.trim().toLowerCase());
}

export function normalizeSurface(value: string | undefined | null): RouteSurface {
  const s = (value || '').trim().toLowerCase();
  if ((ROUTE_SURFACES as readonly string[]).includes(s)) {
    return s as RouteSurface;
  }
  if (s === 'tartan' || s === 'running_track' || s === 'athletics') return 'track';
  if (s === 'paved' || s === 'concrete' || s === 'road') return 'asphalt';
  if (s === 'footway' || s === 'park' || s === 'gravel' || s === 'dirt') return 'park_path';
  if (s === 'ground' || s === 'earth' || s === 'mud' || s === 'unpaved') return 'trail';
  return 'mixed';
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
}

/**
 * Computes cumulative positive elevation gain using a hysteresis threshold
 * so 1-2m DEM jitter on flat park loops does not falsely inflate gain.
 */
export function computeElevationGainM(
  elevations: number[],
  hysteresisM = 2.0
): number {
  if (!elevations.length) return 0;

  let anchor = elevations[0];
  let totalGain = 0;

  for (let i = 1; i < elevations.length; i++) {
    const ele = elevations[i];
    if (!Number.isFinite(ele)) continue;

    if (ele < anchor) {
      // Reset baseline downward so subsequent climbs are measured cleanly
      anchor = ele;
    } else if (ele - anchor >= hysteresisM) {
      totalGain += ele - anchor;
      anchor = ele;
    }
  }

  return Math.round(totalGain * 10) / 10;
}

/**
 * Pure 4-level auto-classification for curated and OSM running routes.
 *
 * Rules:
 * - challenge:    distance_km > 14.0 OR elevation_gain_m > 160
 * - just_started: surface === 'track' OR (distance_km <= 3.0 AND elevation_gain_m < 30)
 * - intermediate: (distance_km > 7.0 && distance_km <= 14.0) OR (elevation_gain_m >= 75 && elevation_gain_m <= 160)
 * - few_weeks:    distance_km > 3.0 && distance_km <= 7.0 AND elevation_gain_m < 75
 *                 (also handles punchy short routes with distance_km <= 3.0 and 30 <= gain < 75)
 */
export function classifyRoute(input: ClassifyRouteInput): RouteLevel {
  const distanceKm = Math.max(0, Number(input.distance_km) || 0);
  const gainM = Math.max(0, Number(input.elevation_gain_m) || 0);
  const surface = normalizeSurface(input.surface);

  if (distanceKm > 14.0 || gainM > 160) {
    return 'challenge';
  }

  if (surface === 'track') {
    return 'just_started';
  }

  if ((distanceKm > 7.0 && distanceKm <= 14.0) || (gainM >= 75 && gainM <= 160)) {
    return 'intermediate';
  }

  if (distanceKm > 3.0 && distanceKm <= 7.0 && gainM < 75) {
    return 'few_weeks';
  }

  if (distanceKm <= 3.0 && gainM < 30) {
    return 'just_started';
  }

  // Remaining slice: short (<= 3.0 km) with moderate climb (30m to < 75m)
  return 'few_weeks';
}

export function defaultSafetyTagsForLevel(
  level: RouteLevel,
  surface: RouteSurface
): string[] {
  const surfaceLabel =
    surface === 'track'
      ? 'Running Track'
      : surface === 'park_path'
        ? 'Park Path'
        : surface === 'trail'
          ? 'Trail Surface'
          : surface === 'asphalt'
            ? 'Paved Road'
            : 'Mixed Surface';

  switch (level) {
    case 'just_started':
      return ['Flat / Easy', surfaceLabel];
    case 'few_weeks':
      return ['Steady Pace', surfaceLabel];
    case 'intermediate':
      return ['Rolling Hills', 'Morning Crowd'];
    case 'challenge':
      return ['Endurance / Hills', 'Carry Water'];
  }
}

export function applyRouteMetaOverride(
  candidate: BaseRouteCandidate,
  override?: RouteMetaOverride
): { excluded: true } | { excluded: false; route: ClassifiedRoute } {
  if (override?.exclude) {
    return { excluded: true };
  }

  const name = override?.name?.trim() || candidate.name;
  const surface = override?.surface
    ? normalizeSurface(override.surface)
    : normalizeSurface(candidate.surface);

  const level =
    override?.level && isValidLevel(override.level)
      ? override.level
      : classifyRoute({
          distance_km: candidate.distance_km,
          elevation_gain_m: candidate.elevation_gain_m,
          surface,
        });

  const notes = override?.notes?.trim() ?? candidate.notes?.trim() ?? null;
  const best_time =
    override?.best_time?.trim() || candidate.best_time || '6:00 AM - 7:30 AM';
  const safety_tags =
    override?.safety_tags && override.safety_tags.length > 0
      ? override.safety_tags
      : candidate.safety_tags && candidate.safety_tags.length > 0
        ? candidate.safety_tags
        : defaultSafetyTagsForLevel(level, surface);

  return {
    excluded: false,
    route: {
      ...candidate,
      name,
      surface,
      level,
      notes,
      best_time,
      safety_tags,
    },
  };
}
