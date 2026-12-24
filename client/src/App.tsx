import { useCallback, useEffect, useRef, useState } from 'react';
import { MapPinPlus, Upload, Database, Compass } from 'lucide-react';
import { MapView } from './components/MapView';
import { ElevationChart } from './components/ElevationChart';
import type { RefreshmentSpot, RouteItem, TrackPoint } from './types';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function App() {
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [activeCity, setActiveCity] = useState('All');
  const [selectedRoute, setSelectedRoute] = useState<RouteItem | null>(null);
  const [spots, setSpots] = useState<RefreshmentSpot[]>([]);
  const [cacheStatus, setCacheStatus] = useState<string>('');
  const [loadingSpots, setLoadingSpots] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState<TrackPoint | null>(null);

  // Community pin state
  const [pinMode, setPinMode] = useState(false);
  const [pendingPin, setPendingPin] = useState<{ lat: number; lng: number } | null>(null);
  const [pinName, setPinName] = useState('');
  const [pinCategory, setPinCategory] = useState('Nariyal Pani / Juice');
  const [pinOpensAt, setPinOpensAt] = useState('06:00 AM');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load seeded routes from PostGIS API
  useEffect(() => {
    fetch(`${API_URL}/api/routes`)
      .then((res) => res.json())
      .then((data: RouteItem[]) => {
        setRoutes(data);
        if (data.length > 0) setSelectedRoute(data[0]);
      })
      .catch((err) => console.error('Failed to load routes:', err));
  }, []);

  // Load refreshments via PostGIS ST_DWithin whenever route changes
  useEffect(() => {
    if (!selectedRoute) return;

    if (selectedRoute._isUploaded) {
      setSpots(selectedRoute._uploadedSpots || []);
      setCacheStatus('LIVE_POSTGIS_GPX');
      return;
    }

    setLoadingSpots(true);
    fetch(`${API_URL}/api/routes/${selectedRoute.id}/refreshments?radius=200`)
      .then((res) => res.json())
      .then((data) => {
        setSpots(data.spots || []);
        setCacheStatus(data.cacheStatus || 'HIT_POSTGIS');
      })
      .catch(() => setCacheStatus('ERROR'))
      .finally(() => setLoadingSpots(false));
  }, [selectedRoute]);

  const handleUploadGPX = async (file: File) => {
    const xmlText = await file.text();
    const res = await fetch(`${API_URL}/api/routes/preview-gpx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xmlText, fileName: file.name }),
    });
    if (!res.ok) {
      alert('Could not parse GPX file.');
      return;
    }
    const data = await res.json();
    const uploadedRoute: RouteItem = {
      ...data.route,
      _isUploaded: true,
      _uploadedSpots: data.spots,
    };
    setRoutes((prev) => [uploadedRoute, ...prev]);
    setActiveCity('All');
    setSelectedRoute(uploadedRoute);
  };

  const handleMapClickForPin = useCallback((lat: number, lng: number) => {
    setPendingPin({ lat, lng });
    setPinMode(false);
  }, []);

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPin || !pinName.trim()) return;

    const res = await fetch(`${API_URL}/api/refreshments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: pinName.trim(),
        category: pinCategory,
        opens_at: pinOpensAt,
        lat: pendingPin.lat,
        lng: pendingPin.lng,
      }),
    });

    if (res.ok) {
      const saved: RefreshmentSpot = await res.json();
      setSpots((prev) => [saved, ...prev]);
      setPendingPin(null);
      setPinName('');
    }
  };

  const cities = ['All', ...Array.from(new Set(routes.map((r) => r.city)))];
  const visibleRoutes =
    activeCity === 'All' ? routes : routes.filter((r) => r.city === activeCity);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <header className="brand">
          <div className="brand-row">
            <Compass size={22} color="#38bdf8" />
            <h1>TrailPin</h1>
          </div>
          <p>PostGIS Geospatial Route Progression</p>
        </header>

        {/* GPX Uploader */}
        <div
          className="upload-box"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={16} color="#38bdf8" />
          <div>
            <strong>Upload .GPX Route</strong>
            <span>Runs server-side ST_DWithin (200m) scan</span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".gpx"
            hidden
            onChange={(e) => {
              if (e.target.files?.[0]) handleUploadGPX(e.target.files[0]);
            }}
          />
        </div>

        {/* Spatial Status + Pin Tool */}
        <div className="status-card">
          <div className="status-row">
            <Database size={14} color="#14b8a6" />
            <span>
              {loadingSpots
                ? 'Running PostGIS spatial query...'
                : `${spots.length} spots within 200m`}
            </span>
            {cacheStatus && <span className="cache-pill">{cacheStatus}</span>}
          </div>

          <button
            className={`pin-btn ${pinMode ? 'active' : ''}`}
            onClick={() => {
              setPinMode((v) => !v);
              setPendingPin(null);
            }}
          >
            <MapPinPlus size={15} />
            {pinMode ? 'Click anywhere on map...' : 'Drop Community Spot'}
          </button>

          <div className="legend">
            <span><i className="dot" style={{ background: '#3b82f6' }} />Curated</span>
            <span><i className="dot" style={{ background: '#14b8a6' }} />Cached OSM</span>
            <span><i className="dot" style={{ background: '#facc15' }} />Community</span>
          </div>
        </div>

        {/* Pending Community Pin Form */}
        {pendingPin && (
          <form className="pin-form" onSubmit={handleSavePin}>
            <div className="pin-form-title">New Runner Spot</div>
            <input
              type="text"
              placeholder="e.g., Taljai Gate Nariyal Pani"
              value={pinName}
              onChange={(e) => setPinName(e.target.value)}
              required
            />
            <select value={pinCategory} onChange={(e) => setPinCategory(e.target.value)}>
              <option>Nariyal Pani / Juice</option>
              <option>Drinking Water</option>
              <option>Morning Chai / Cafe</option>
              <option>Pharmacy / First Aid</option>
              <option>Safety Alert</option>
            </select>
            <input
              type="text"
              placeholder="Opens at (e.g., 06:00 AM)"
              value={pinOpensAt}
              onChange={(e) => setPinOpensAt(e.target.value)}
            />
            <div className="pin-form-actions">
              <button type="submit" className="save-btn">Save to PostGIS</button>
              <button type="button" className="cancel-btn" onClick={() => setPendingPin(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* City Filter */}
        <div className="city-filters">
          {cities.map((city) => (
            <button
              key={city}
              className={`city-btn ${activeCity === city ? 'active' : ''}`}
              onClick={() => setActiveCity(city)}
            >
              {city}
            </button>
          ))}
        </div>

        {/* Route Progression Cards */}
        <div className="route-list">
          {visibleRoutes.map((route) => (
            <div
              key={route.id}
              className={`route-card ${selectedRoute?.id === route.id ? 'active' : ''}`}
              onClick={() => setSelectedRoute(route)}
            >
              <span className={`badge ${route._isUploaded ? 'uploaded' : ''}`}>
                {route._isUploaded
                  ? 'Uploaded GPX'
                  : `Step ${route.sequence_step} • ${route.level}`}
              </span>
              <div className="route-title">{route.name}</div>
              <div className="meta">
                📍 {route.city} • 📏 {route.distance_km} km • ⛰️ +{route.elevation_gain_m}m
                <br />⏰ {route.best_time}
              </div>
              <div className="tags">
                {(route.safety_tags || []).map((tag) => (
                  <span key={tag} className="tag">{tag}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </aside>

      <main className="main-stage">
        <MapView
          route={selectedRoute}
          spots={spots}
          hoveredPoint={hoveredPoint}
          pinMode={pinMode}
          onMapClickForPin={handleMapClickForPin}
        />
        <ElevationChart
          points={selectedRoute?.elevation_profile || []}
          onHoverPoint={setHoveredPoint}
        />
      </main>
    </div>
  );
}