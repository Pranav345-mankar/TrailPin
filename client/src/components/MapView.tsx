import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { RefreshmentSpot, RouteItem, TrackPoint } from '../types';

interface Props {
  route: RouteItem | null;
  spots: RefreshmentSpot[];
  hoveredPoint: TrackPoint | null;
  pinMode: boolean;
  onMapClickForPin: (lat: number, lng: number) => void;
}

function getSlopeColor(p1: TrackPoint, p2: TrackPoint): string {
  const distM = (p2.distKm - p1.distKm) * 1000;
  if (distM <= 1) return '#22c55e';
  const grade = ((p2.ele - p1.ele) / distM) * 100;
  if (grade >= 6) return '#ef4444'; // Steep climb
  if (grade >= 2.5) return '#f97316'; // Moderate climb
  return '#22c55e'; // Flat / downhill
}

export function MapView({
  route,
  spots,
  hoveredPoint,
  pinMode,
  onMapClickForPin,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const spotsLayerRef = useRef<L.LayerGroup | null>(null);
  const hoverMarkerRef = useRef<L.CircleMarker | null>(null);
  const pinModeRef = useRef(pinMode);

  pinModeRef.current = pinMode;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current).setView([18.478, 73.847], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    spotsLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pinModeRef.current) {
        onMapClickForPin(e.latlng.lat, e.latlng.lng);
      }
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [onMapClickForPin]);

  // Update cursor when pin mode is active
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.style.cursor = pinMode ? 'crosshair' : '';
    }
  }, [pinMode]);

  // Draw selected route with gradient colors
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (!route) return;

    const pts = route.elevation_profile || [];
    const latlngs: [number, number][] = pts.length
      ? pts.map((p) => [p.lat, p.lon])
      : route.geojson.coordinates.map(([lon, lat]) => [lat, lon]);

    if (!latlngs.length) return;

    if (pts.length > 1) {
      for (let i = 1; i < pts.length; i++) {
        L.polyline(
          [
            [pts[i - 1].lat, pts[i - 1].lon],
            [pts[i].lat, pts[i].lon],
          ],
          { color: getSlopeColor(pts[i - 1], pts[i]), weight: 5, opacity: 0.92 }
        ).addTo(layer);
      }
    } else {
      L.polyline(latlngs, { color: '#f97316', weight: 5 }).addTo(layer);
    }

    // Start marker
    L.circleMarker(latlngs[0], {
      radius: 8,
      color: '#14532d',
      fillColor: '#22c55e',
      fillOpacity: 1,
      weight: 2,
    })
      .bindPopup(`<b>Start / Finish</b><br/>${route.name}`)
      .addTo(layer);

    map.fitBounds(L.latLngBounds(latlngs), { padding: [36, 36] });
  }, [route]);

  // Draw PostGIS refreshment spots
  useEffect(() => {
    const layer = spotsLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    spots.forEach((spot) => {
      const styleMap = {
        curated: { color: '#1d4ed8', fillColor: '#3b82f6' },
        osm: { color: '#0f766e', fillColor: '#14b8a6' },
        community: { color: '#a16207', fillColor: '#facc15' },
      };
      const colors = styleMap[spot.source] || styleMap.osm;

      L.circleMarker([spot.lat, spot.lng], {
        radius: spot.source === 'osm' ? 6.5 : 8,
        ...colors,
        fillOpacity: 0.92,
        weight: 2,
      })
        .bindPopup(
          `<b>${spot.name}</b><br/>
           ${spot.category} • <i>${spot.source}</i><br/>
           ${spot.distance_m != null ? `📏 ~${spot.distance_m}m from route<br/>` : ''}
           ⏰ ${spot.opens_at}`
        )
        .addTo(layer);
    });
  }, [spots]);

  // Sync hover marker from ElevationChart
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!hoveredPoint) {
      if (hoverMarkerRef.current) {
        hoverMarkerRef.current.remove();
        hoverMarkerRef.current = null;
      }
      return;
    }

    if (!hoverMarkerRef.current) {
      hoverMarkerRef.current = L.circleMarker([hoveredPoint.lat, hoveredPoint.lon], {
        radius: 9,
        color: '#ffffff',
        fillColor: '#38bdf8',
        fillOpacity: 1,
        weight: 3,
      }).addTo(map);
    } else {
      hoverMarkerRef.current.setLatLng([hoveredPoint.lat, hoveredPoint.lon]);
    }
  }, [hoveredPoint]);

  return <div ref={containerRef} className="map-canvas" />;
}