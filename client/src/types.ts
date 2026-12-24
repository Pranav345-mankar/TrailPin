export interface TrackPoint {
  lat: number;
  lon: number;
  ele: number;
  distKm: number;
}

export interface RouteItem {
  id: string;
  city: string;
  sequence_step: number;
  name: string;
  level: 'Beginner' | 'Intermediate' | 'Advanced';
  distance_km: number;
  elevation_gain_m: number;
  best_time: string;
  safety_tags: string[];
  geojson: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  elevation_profile: TrackPoint[];
  _isUploaded?: boolean;
  _uploadedSpots?: RefreshmentSpot[];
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