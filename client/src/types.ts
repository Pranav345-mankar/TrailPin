export type CityKey = 'nagpur' | 'pune';

export type RouteLevel =
  | 'just_started'
  | 'few_weeks'
  | 'intermediate'
  | 'challenge';

export type RouteSourceType = 'curated' | 'osm';

export type RouteSurface = 'track' | 'asphalt' | 'park_path' | 'trail' | 'mixed';

export interface TrackPoint {
  lat: number;
  lon: number;
  ele: number;
  distKm: number;
}

export interface RouteItem {
  id: string;
  slug: string;
  city: CityKey;
  sequence_step: number;
  name: string;
  level: RouteLevel;
  distance_km: number;
  elevation_gain_m: number;
  source_type: RouteSourceType;
  surface: RouteSurface;
  notes?: string | null;
  best_time: string;
  safety_tags: string[];
  geojson: {
    type: 'LineString';
    /** GeoJSON strict order: [longitude, latitude] */
    coordinates: [number, number][];
  };
  elevation_profile: TrackPoint[];
}

export interface RefreshmentSpot {
  id: number;
  name: string;
  category: string;
  source: 'curated' | 'osm' | 'community';
  opens_at: string;
  verified_count: number;
  lat: number;
  lng: number;
  distance_m?: number;
}
