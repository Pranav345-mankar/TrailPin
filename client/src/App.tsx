import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Database,
  Download,
  ExternalLink,
  Mountain,
  RefreshCw,
  Route as RouteIcon,
} from 'lucide-react';
import { MapView } from './components/MapView';
import { ElevationChart } from './components/ElevationChart';
import { buildGoogleMapsUrl, downloadGpx } from './utils/exportRoute';
import type {
  CityKey,
  RefreshmentSpot,
  RouteItem,
  RouteLevel,
  RouteSurface,
  TrackPoint,
} from './types';

// Always read VITE_API_URL and strip trailing slashes defensively (never hardcode localhost)
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

type LevelFilter = 'all' | RouteLevel;

const CITY_OPTIONS: { key: CityKey; label: string }[] = [
  { key: 'nagpur', label: 'Nagpur' },
  { key: 'pune', label: 'Pune' },
];

const LEVEL_META: Record<
  RouteLevel,
  { label: string; optionLabel: string; dotColor: string; badgeClass: string }
> = {
  just_started: {
    label: 'Just Started',
    optionLabel: 'Just Started (0–3 km)',
    dotColor: '#22c55e',
    badgeClass: 'level-just-started',
  },
  few_weeks: {
    label: 'Few Weeks In',
    optionLabel: 'Few Weeks In (3–7 km)',
    dotColor: '#38bdf8',
    badgeClass: 'level-few-weeks',
  },
  intermediate: {
    label: 'Intermediate',
    optionLabel: 'Intermediate (7–14 km)',
    dotColor: '#f97316',
    badgeClass: 'level-intermediate',
  },
  challenge: {
    label: 'Challenge',
    optionLabel: 'Challenge (14–21+ km / Hills)',
    dotColor: '#ef4444',
    badgeClass: 'level-challenge',
  },
};

const LEVEL_OPTIONS: { key: LevelFilter; label: string }[] = [
  { key: 'all', label: 'All Levels' },
  { key: 'just_started', label: LEVEL_META.just_started.optionLabel },
  { key: 'few_weeks', label: LEVEL_META.few_weeks.optionLabel },
  { key: 'intermediate', label: LEVEL_META.intermediate.optionLabel },
  { key: 'challenge', label: LEVEL_META.challenge.optionLabel },
];

const SURFACE_LABELS: Record<RouteSurface, string> = {
  track: 'Track',
  asphalt: 'Asphalt',
  park_path: 'Park Path',
  trail: 'Trail',
  mixed: 'Mixed',
};

function formatDistance(km: number): string {
  const n = Number(km) || 0;
  return n % 1 === 0 ? `${n.toFixed(0)} km` : `${n.toFixed(1)} km`;
}

export default function App() {
  const [activeCity, setActiveCity] = useState<CityKey>('nagpur');
  const [activeLevel, setActiveLevel] = useState<LevelFilter>('all');
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [loadingRoutes, setLoadingRoutes] = useState(true);
  const [isSlowWake, setIsSlowWake] = useState(false);
  const [routesError, setRoutesError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [spotsState, setSpotsState] = useState<{
    routeId: string | null;
    spots: RefreshmentSpot[];
    cacheStatus: string;
  }>({ routeId: null, spots: [], cacheStatus: '' });
  const [hoveredPoint, setHoveredPoint] = useState<TrackPoint | null>(null);

  const stripRef = useRef<HTMLDivElement>(null);
  const activeCardRef = useRef<HTMLButtonElement>(null);

  // Fetch routes for active city with cold-start handling
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const slowTimer = window.setTimeout(() => {
      if (!cancelled) setIsSlowWake(true);
    }, 3500);

    async function loadRoutes() {
      try {
        const res = await fetch(`${API_BASE}/api/routes?city=${activeCity}`, {
          signal: controller.signal,
        });

        const contentType = res.headers.get('content-type') || '';
        if (!res.ok) {
          throw new Error(`Server returned ${res.status}. It may still be waking up.`);
        }
        if (!contentType.includes('application/json')) {
          throw new Error('Server returned an unexpected response while starting up.');
        }

        const data = (await res.json()) as RouteItem[];
        if (cancelled) return;

        const safeList = Array.isArray(data) ? data : [];
        setRoutes(safeList);
        setSelectedRouteId(safeList[0]?.id ?? null);
        setRoutesError(null);
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setRoutes([]);
        setSelectedRouteId(null);
        setRoutesError(
          err instanceof Error
            ? err.message
            : 'Unable to reach the TrailPin server right now.'
        );
      } finally {
        window.clearTimeout(slowTimer);
        if (!cancelled) setLoadingRoutes(false);
      }
    }

    loadRoutes();

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      controller.abort();
    };
  }, [activeCity, reloadNonce]);

  // Compute level counts from the city's full route list
  const levelCounts = useMemo(() => {
    const counts: Record<LevelFilter, number> = {
      all: routes.length,
      just_started: 0,
      few_weeks: 0,
      intermediate: 0,
      challenge: 0,
    };
    for (const r of routes) {
      if (r.level in counts) counts[r.level] += 1;
    }
    return counts;
  }, [routes]);

  const visibleRoutes = useMemo(() => {
    if (activeLevel === 'all') return routes;
    return routes.filter((r) => r.level === activeLevel);
  }, [routes, activeLevel]);

  // Derive selected route cleanly without extra effects
  const selectedRoute = useMemo(() => {
    if (!visibleRoutes.length) return null;
    return visibleRoutes.find((r) => r.id === selectedRouteId) ?? visibleRoutes[0];
  }, [visibleRoutes, selectedRouteId]);

  const activeRouteId = selectedRoute?.id ?? null;

  // Smoothly scroll the active mini card into view inside the horizontal strip
  useEffect(() => {
    if (activeCardRef.current) {
      activeCardRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
    }
  }, [activeRouteId]);

  // Load 200m refreshment spots via PostGIS ST_DWithin whenever route changes
  useEffect(() => {
    if (!activeRouteId) return;

    const controller = new AbortController();
    let cancelled = false;

    async function loadSpots() {
      try {
        const res = await fetch(
          `${API_BASE}/api/routes/${encodeURIComponent(activeRouteId!)}/refreshments?radius=200`,
          { signal: controller.signal }
        );
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          throw new Error('Spatial query failed');
        }
        const data = await res.json();
        if (cancelled) return;
        setSpotsState({
          routeId: activeRouteId,
          spots: Array.isArray(data.spots) ? data.spots : [],
          cacheStatus: data.cacheStatus || 'HIT_POSTGIS',
        });
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setSpotsState({
          routeId: activeRouteId,
          spots: [],
          cacheStatus: 'ERROR',
        });
      }
    }

    loadSpots();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeRouteId]);

  const spots = spotsState.routeId === activeRouteId ? spotsState.spots : [];
  const cacheStatus =
    spotsState.routeId === activeRouteId ? spotsState.cacheStatus : '';
  const loadingSpots = Boolean(activeRouteId) && spotsState.routeId !== activeRouteId;

  const handleCitySwitch = useCallback((city: CityKey) => {
    setActiveCity(city);
    setActiveLevel('all');
    setLoadingRoutes(true);
    setIsSlowWake(false);
    setRoutesError(null);
    setSelectedRouteId(null);
    setHoveredPoint(null);
    if (stripRef.current) stripRef.current.scrollLeft = 0;
  }, []);

  const handleRetry = useCallback(() => {
    setLoadingRoutes(true);
    setIsSlowWake(false);
    setRoutesError(null);
    setReloadNonce((n) => n + 1);
  }, []);

  const scrollStrip = useCallback((direction: -1 | 1) => {
    if (!stripRef.current) return;
    stripRef.current.scrollBy({ left: direction * 260, behavior: 'smooth' });
  }, []);

  const handleStripWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = stripRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  }, []);

  const googleMapsUrl = useMemo(
    () => (selectedRoute ? buildGoogleMapsUrl(selectedRoute) : null),
    [selectedRoute]
  );

  const selectedLevelMeta = selectedRoute
    ? LEVEL_META[selectedRoute.level] || LEVEL_META.few_weeks
    : null;

  return (
    <div className="app-shell">
      {/* Top Control & Horizontal Route Strip */}
      <header className="top-bar">
        {/* Left Zone: Brand + City Toggle + Level Dropdown */}
        <div className="controls-zone">
          <div className="controls-top-row">
            <div className="brand-inline">
              <Compass size={18} color="#38bdf8" />
              <h1>TrailPin</h1>
            </div>

            <div className="city-toggle" role="tablist" aria-label="Select city">
              {CITY_OPTIONS.map((city) => (
                <button
                  key={city.key}
                  type="button"
                  role="tab"
                  aria-selected={activeCity === city.key}
                  className={`city-pill ${activeCity === city.key ? 'active' : ''}`}
                  onClick={() => handleCitySwitch(city.key)}
                >
                  {city.label}
                </button>
              ))}
            </div>
          </div>

          <div className="level-select-wrap">
            <select
              aria-label="Filter by running level"
              className="level-select"
              value={activeLevel}
              onChange={(e) => setActiveLevel(e.target.value as LevelFilter)}
            >
              {LEVEL_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({levelCounts[opt.key]})
                </option>
              ))}
            </select>
            <ChevronDown size={15} className="level-select-icon" />
          </div>
        </div>

        {/* Right Zone: Horizontal Scrollable Route Mini-Card Strip */}
        <div className="route-strip-zone">
          <button
            type="button"
            className="strip-arrow"
            aria-label="Scroll routes left"
            onClick={() => scrollStrip(-1)}
          >
            <ChevronLeft size={16} />
          </button>

          <div
            ref={stripRef}
            className="route-strip"
            onWheel={handleStripWheel}
            aria-label="Curated running routes"
          >
            {loadingRoutes && (
              <div className="strip-loading" aria-live="polite">
                <div className="strip-loading-text">
                  <RefreshCw size={13} className="spin" />
                  <span>
                    {isSlowWake
                      ? 'Waking up server (15–30s)...'
                      : `Loading ${activeCity === 'nagpur' ? 'Nagpur' : 'Pune'} routes...`}
                  </span>
                </div>
                <div className="strip-skeleton" />
                <div className="strip-skeleton" />
                <div className="strip-skeleton" />
              </div>
            )}

            {!loadingRoutes && routesError && (
              <div className="strip-empty error">
                <span>{routesError}</span>
                <button type="button" className="retry-pill" onClick={handleRetry}>
                  <RefreshCw size={12} />
                  Retry
                </button>
              </div>
            )}

            {!loadingRoutes && !routesError && visibleRoutes.length === 0 && (
              <div className="strip-empty">
                <span>
                  No {activeCity === 'nagpur' ? 'Nagpur' : 'Pune'} routes at this level.
                </span>
                {activeLevel !== 'all' && (
                  <button
                    type="button"
                    className="retry-pill"
                    onClick={() => setActiveLevel('all')}
                  >
                    Show All
                  </button>
                )}
              </div>
            )}

            {!loadingRoutes &&
              !routesError &&
              visibleRoutes.map((route) => {
                const meta = LEVEL_META[route.level] || LEVEL_META.few_weeks;
                const surfaceLabel =
                  SURFACE_LABELS[route.surface] || route.surface || 'Mixed';
                const isActive = selectedRoute?.id === route.id;

                return (
                  <button
                    key={route.id}
                    ref={isActive ? activeCardRef : undefined}
                    type="button"
                    className={`mini-route-card ${isActive ? 'active' : ''}`}
                    onClick={() => setSelectedRouteId(route.id)}
                    title={route.name}
                  >
                    <div className="mini-card-top">
                      <span
                        className="level-dot"
                        style={{ background: meta.dotColor }}
                        aria-hidden="true"
                      />
                      <span className="mini-card-title">{route.name}</span>
                    </div>
                    <div className="mini-card-meta">
                      <span className="mini-stat">
                        <RouteIcon size={11} />
                        {formatDistance(route.distance_km)}
                      </span>
                      <span className="mini-stat">
                        <Mountain size={11} />+{Math.round(route.elevation_gain_m)}m
                      </span>
                      <span className="mini-surface">{surfaceLabel}</span>
                    </div>
                  </button>
                );
              })}
          </div>

          <button
            type="button"
            className="strip-arrow"
            aria-label="Scroll routes right"
            onClick={() => scrollStrip(1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </header>

      {/* Full-Width Map + Compact Floating Info/Action Pill */}
      <main className="map-stage">
        <MapView
          activeCity={activeCity}
          route={selectedRoute}
          spots={spots}
          hoveredPoint={hoveredPoint}
        />

        {/* Compact Spots Legend (top-right corner) */}
        <div className="map-legend-pill" aria-label="Refreshment pin legend">
          <span>
            <i className="dot" style={{ background: '#3b82f6' }} />
            Curated
          </span>
          <span>
            <i className="dot" style={{ background: '#14b8a6' }} />
            OSM
          </span>
          <span>
            <i className="dot" style={{ background: '#facc15' }} />
            Community
          </span>
        </div>

        {/* Compact Floating Route Action Pill (bottom-left over map) */}
        {selectedRoute && selectedLevelMeta && (
          <div className="floating-route-pill">
            <div className="floating-route-info">
              <div className="floating-title-row">
                <span className={`level-badge ${selectedLevelMeta.badgeClass}`}>
                  {selectedLevelMeta.label}
                </span>
                <strong className="floating-title" title={selectedRoute.name}>
                  {selectedRoute.name}
                </strong>
                <span className="floating-metrics">
                  {formatDistance(selectedRoute.distance_km)} • +
                  {Math.round(selectedRoute.elevation_gain_m)}m
                </span>
              </div>

              <div className="floating-sub-row">
                <span className="spots-badge">
                  <Database size={11} color="#14b8a6" />
                  {loadingSpots
                    ? 'Finding 200m spots...'
                    : `${spots.length} spots within 200m`}
                  {cacheStatus && cacheStatus !== 'ERROR' && (
                    <em className="spots-cache-tag">{cacheStatus === 'MISS_SYNCED_OSM' ? 'synced' : 'cached'}</em>
                  )}
                </span>
                {selectedRoute.notes && (
                  <span className="floating-note" title={selectedRoute.notes}>
                    • {selectedRoute.notes}
                  </span>
                )}
              </div>
            </div>

            <div className="floating-actions">
              {googleMapsUrl && (
                <a
                  href={googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pill-action-btn primary"
                >
                  <ExternalLink size={13} />
                  Open in Google Maps
                </a>
              )}
              <button
                type="button"
                className="pill-action-btn secondary"
                onClick={() => downloadGpx(selectedRoute)}
              >
                <Download size={13} />
                Download .gpx
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Full-Width Bottom Elevation Profile */}
      <ElevationChart
        points={selectedRoute?.elevation_profile || []}
        onHoverPoint={setHoveredPoint}
      />
    </div>
  );
}
