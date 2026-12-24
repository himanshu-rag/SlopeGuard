import { useEffect, useState, useRef, useCallback } from 'react';
import MapView from './components/MapView';
import TopNav from './components/TopNav';
import RiskCard from './components/RiskCard';
import InfrastructureCard from './components/InfrastructureCard';
import TelemetryPanel from './components/TelemetryPanel';
import RiskModal from './components/RiskModal';
import PrecipitationChart from './components/PrecipitationChart';
import FieldReportForm from './components/FieldReportForm';
import MobileLayout from './components/MobileLayout';
import {
  SEARCH_DB,
  DVR_PROFILES,
  CUSTOM_LOCATION_ID,
  fetchRealTerrainEstimate,
} from './data/search-db';
import type {
  Zone,
  ViewState,
  SimulationResult,
  TelemetryEvent,
  FieldReportItem,
  AffectedInfraItem,
  EvacuationRouteGeoJSON,
  ModalType,
  RiskLevel,
  RiskStyleEntry,
} from './data/types';
import {
  initCapacitor,
  hideSplashScreen,
  getCurrentPosition,
  requestNotificationPermissions,
  showCriticalAlert,
  isMobile,
} from './capacitor';

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000';

const riskStyles: Record<RiskLevel, RiskStyleEntry> = {
  CRITICAL: { title: 'text-red-500', boxBg: 'bg-red-500/5', boxBorder: 'border-red-500/20', icon: 'text-red-400', iconBg: 'bg-red-500/20 group-hover:bg-red-500/30', label: 'text-red-400', desc: 'text-red-300' },
  HIGH: { title: 'text-orange-500', boxBg: 'bg-orange-500/5', boxBorder: 'border-orange-500/20', icon: 'text-orange-400', iconBg: 'bg-orange-500/20 group-hover:bg-orange-500/30', label: 'text-orange-400', desc: 'text-orange-300' },
  MEDIUM: { title: 'text-yellow-500', boxBg: 'bg-yellow-500/5', boxBorder: 'border-yellow-500/20', icon: 'text-yellow-400', iconBg: 'bg-yellow-500/20 group-hover:bg-yellow-500/30', label: 'text-yellow-400', desc: 'text-yellow-300' },
  LOW: { title: 'text-emerald-500', boxBg: 'bg-emerald-500/5', boxBorder: 'border-emerald-500/20', icon: 'text-emerald-400', iconBg: 'bg-emerald-500/20 group-hover:bg-emerald-500/30', label: 'text-emerald-400', desc: 'text-emerald-300' },
};

const INITIAL_ZONE: Zone =
  SEARCH_DB.find((z) => z.id === '5') ?? {
    id: '5',
    name: 'Guwahati, AS',
    type: 'Urban Hills',
    lng: 91.76,
    lat: 26.14,
    slope: 45.0,
    aspect: 140.0,
    curvature: -0.5,
    twi: 8.2,
    elevation: 55,
    hospitalName: 'Gauhati Medical College (GMCH)',
    hospitalCapacity: 1200,
    corridorName: 'NH-27 Guwahati Bypass',
    isCustom: false,
  };

function useIsMobileLayout(): boolean {
  const [mobile, setMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return isMobile() || window.innerWidth < 768;
  });

  useEffect(() => {
    if (isMobile()) {
      setMobile(true);
      return;
    }
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return mobile;
}

function App() {
  const isMobileLayout = useIsMobileLayout();
  const [data, setData] = useState<SimulationResult | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    initCapacitor();
    hideSplashScreen();
    requestNotificationPermissions();
  }, []);

  const [activeModal, setActiveModal] = useState<ModalType | null>(null);
  const [showFieldReport, setShowFieldReport] = useState(false);
  const [fieldReportLocation, setFieldReportLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [fieldReports, setFieldReports] = useState<FieldReportItem[]>([]);
  const [affectedInfra, setAffectedInfra] = useState<AffectedInfraItem[]>([]);

  const [baseMap, setBaseMap] = useState<'dark' | 'satellite'>('satellite');
  const [showTerrainLayer, setShowTerrainLayer] = useState(false);
  const [showFieldReports, setShowFieldReports] = useState(true);

  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>([]);
  const [rainData, setRainData] = useState<number[]>([]);

  const [viewState, setViewState] = useState<ViewState>({ longitude: 91.76, latitude: 26.14, zoom: 14 });
  const [currentZone, setCurrentZone] = useState<Zone>(INITIAL_ZONE);

  const [evacuationRoute, setEvacuationRoute] = useState<EvacuationRouteGeoJSON | null>(null);
  const [isRouting, setIsRouting] = useState(false);
  const [routeStatusMessage, setRouteStatusMessage] = useState<string | null>(null);

  const [dvrMode, setDvrMode] = useState(false);
  const [dvrEvent, setDvrEvent] = useState<string | null>(null);

  // BUG-13 FIX: Fetch persisted field reports from GET /reports
  const fetchFieldReports = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/reports`);
      if (res.ok) {
        const items: FieldReportItem[] = await res.json();
        setFieldReports(Array.isArray(items) ? items : []);
      }
    } catch {
      // Backend offline — keep current list
    }
  }, []);

  useEffect(() => {
    fetchFieldReports();
  }, [fetchFieldReports]);

  // BUG-07 FIX: Query /zones/{id}/impact for numeric zones
  useEffect(() => {
    if (!/^\d+$/.test(currentZone.id)) {
      setAffectedInfra([]);
      return;
    }
    const controller = new AbortController();
    fetch(`${API_BASE}/zones/${currentZone.id}/impact`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.affected_infrastructure) {
          setAffectedInfra(json.affected_infrastructure);
        } else {
          setAffectedInfra([]);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setAffectedInfra([]);
      });
    return () => controller.abort();
  }, [currentZone.id]);

  // BUG-03 FIX: Use HTTPS OSRM with 6s timeout + deterministic safe-vector offline fallback
  const calculateEvacuation = async () => {
    setIsRouting(true);
    setRouteStatusMessage(null);
    const startLng = currentZone.lng - 0.01;
    const startLat = currentZone.lat + 0.01;
    const safeLng = currentZone.lng + 0.08;
    const safeLat = currentZone.lat - 0.05;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${safeLng},${safeLat}?overview=full&geometries=geojson`,
        { signal: controller.signal }
      );
      if (!res.ok) throw new Error('OSRM HTTP error');
      const routeData = await res.json();
      if (routeData.routes && routeData.routes.length > 0 && routeData.routes[0]) {
        setEvacuationRoute({
          type: 'FeatureCollection',
          features: [
            { type: 'Feature', geometry: routeData.routes[0].geometry, properties: { type: 'route' } },
            { type: 'Feature', geometry: { type: 'Point', coordinates: [safeLng, safeLat] }, properties: { type: 'safezone', name: 'Evacuation Center Alpha' } },
          ],
        });
        setViewState({ longitude: (startLng + safeLng) / 2, latitude: (startLat + safeLat) / 2, zoom: 11.5 });
        setRouteStatusMessage('Live road evacuation route mapped via OSRM');
      } else {
        throw new Error('No road route returned');
      }
    } catch {
      // Offline / no road network fallback: render deterministic downslope evacuation vector
      const midLng = (startLng + safeLng) / 2 + 0.012;
      const midLat = (startLat + safeLat) / 2 - 0.008;
      setEvacuationRoute({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [startLng, startLat],
                [midLng, midLat],
                [safeLng, safeLat],
              ],
            },
            properties: { type: 'route', isFallback: true },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [safeLng, safeLat] },
            properties: { type: 'safezone', name: 'Evacuation Center Alpha (Fallback Vector)' },
          },
        ],
      });
      setViewState({ longitude: (startLng + safeLng) / 2, latitude: (startLat + safeLat) / 2, zoom: 11.5 });
      setRouteStatusMessage('Offline fallback vector shown (OSRM unreachable)');
    } finally {
      clearTimeout(timer);
      setIsRouting(false);
    }
  };

  const startDvrReplay = (eventName: string) => {
    const profile = DVR_PROFILES[eventName];
    if (!profile) return;
    setEvacuationRoute(null);
    setRouteStatusMessage(null);
    setDvrEvent(eventName);
    setDvrMode(true);
    setViewState({
      longitude: profile.zone.lng,
      latitude: profile.zone.lat,
      zoom: eventName === '2024 Wayanad' ? 14.5 : 14.0,
    });
    setCurrentZone(profile.zone);
  };

  // BUG-04 & BUG-08 FIX: Depend only on [dvrMode, dvrEvent] and use distinct historical rainfall profiles
  useEffect(() => {
    if (!dvrMode || !dvrEvent) return;
    const profile = DVR_PROFILES[dvrEvent];
    if (!profile) return;

    setLoading(true);
    setTelemetry([]);
    const controller = new AbortController();

    const runDvrSimulation = async () => {
      try {
        setRainData(profile.rainfall);

        const simRes = await fetch(`${API_BASE}/simulate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zone_id: profile.zone.id,
            slope_deg: profile.zone.slope,
            aspect_deg: profile.zone.aspect,
            curvature: profile.zone.curvature,
            twi: profile.zone.twi,
            rainfall_seq: profile.rainfall,
          }),
          signal: controller.signal,
        });
        if (!simRes.ok) throw new Error('Simulate endpoint error');
        const simJson: SimulationResult = await simRes.json();
        setData(simJson);
      } catch (e: unknown) {
        if ((e as Error)?.name !== 'AbortError') {
          console.error('[SlopeGuard] DVR simulate error:', (e as Error).message);
          setData({
            final_score: 0,
            risk_level: 'LOW',
            reason_code: 'API_UNAVAILABLE',
            susceptibility_probability: 0,
            trigger_probability: 0,
            confidence: 0,
          });
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    runDvrSimulation();

    setTelemetry([
      { id: '1', node_id: 'NODE-Alpha (Crest)', type: 'GPS Displacement', val: dvrEvent === '2024 Wayanad' ? '45.2mm' : '62.8mm', status: 'warning', time: '-1hr' },
      { id: '2', node_id: 'NODE-Beta (Mid-Slope)', type: 'Inclinometer', val: dvrEvent === '2024 Wayanad' ? '4.5°/h' : '5.8°/h', status: 'warning', time: '-1hr' },
      { id: '3', node_id: 'NODE-Gamma (Base)', type: 'Soil Moisture', val: '99.9%', status: 'warning', time: '-2hr' },
    ]);

    return () => controller.abort();
  }, [dvrMode, dvrEvent]);

  // Live data fetch + WebSocket
  useEffect(() => {
    if (dvrMode) return;
    setLoading(true);
    setTelemetry([]);
    setData(null);

    const controller = new AbortController();
    const { signal } = controller;

    const fetchRain = async () => {
      try {
        let fetchedRainData: number[] = [];
        try {
          const res = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${currentZone.lat}&longitude=${currentZone.lng}&daily=precipitation_sum&past_days=30&forecast_days=1`,
            { signal }
          );
          if (!res.ok) throw new Error('Open-Meteo API error');
          const json = await res.json();
          const series: (number | null)[] = json?.daily?.precipitation_sum ?? [];
          fetchedRainData = series.slice(-30).map((r) => (r === null ? 0 : r));
        } catch (meteoErr: unknown) {
          if ((meteoErr as Error)?.name === 'AbortError') throw meteoErr;
          // Fallback to backend cached rainfall for numeric zones, or dry baseline
          if (/^\d+$/.test(currentZone.id)) {
            const dbRes = await fetch(`${API_BASE}/zones/${currentZone.id}/rainfall`, { signal });
            if (dbRes.ok) {
              const dbJson = await dbRes.json();
              fetchedRainData = Array.isArray(dbJson) ? dbJson.slice(-30) : Array(30).fill(0);
            } else {
              fetchedRainData = Array(30).fill(0);
            }
          } else {
            fetchedRainData = Array(30).fill(0);
          }
        }
        if (fetchedRainData.length === 0) fetchedRainData = Array(30).fill(0);
        setRainData(fetchedRainData);

        const simRes = await fetch(`${API_BASE}/simulate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zone_id: currentZone.id,
            slope_deg: currentZone.slope,
            aspect_deg: currentZone.aspect ?? 180.0,
            curvature: currentZone.curvature ?? -0.5,
            twi: currentZone.twi,
            rainfall_seq: fetchedRainData,
          }),
          signal,
        });
        if (!simRes.ok) throw new Error('Simulate endpoint error');
        const simJson: SimulationResult = await simRes.json();
        setData(simJson);

        if (simJson.final_score >= 75) {
          showCriticalAlert({
            title: `CRITICAL Landslide Alert: ${currentZone.name}`,
            body: `Joint Risk Score ${simJson.final_score.toFixed(1)}. Initiate evacuation readiness immediately.`,
            zoneName: currentZone.name,
          });
        }
      } catch (e: unknown) {
        if ((e as Error)?.name !== 'AbortError') {
          console.error('[SlopeGuard] Fetch error:', (e as Error).message);
          setData({
            final_score: 0,
            risk_level: 'LOW',
            reason_code: 'API_UNAVAILABLE',
            susceptibility_probability: 0,
            trigger_probability: 0,
            confidence: 0,
          });
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };

    fetchRain();

    if (wsRef.current && wsRef.current.readyState !== WebSocket.CLOSING && wsRef.current.readyState !== WebSocket.CLOSED) {
      wsRef.current.close();
    }
    const wsUrl = `${API_BASE.replace(/^http/, 'ws')}/ws/telemetry/${encodeURIComponent(currentZone.id)}?slope=${currentZone.slope}&twi=${currentZone.twi}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.onmessage = (event) => {
      try {
        const parsed: TelemetryEvent = JSON.parse(event.data);
        setTelemetry((prev) => [parsed, ...prev].slice(0, 5));
      } catch {
        // Ignore malformed telemetry frame
      }
    };
    ws.onerror = () => console.warn('[SlopeGuard] WebSocket error for zone', currentZone.id);

    return () => {
      controller.abort();
      ws.close();
      wsRef.current = null;
    };
  }, [currentZone.id, currentZone.name, currentZone.lat, currentZone.lng, currentZone.slope, currentZone.aspect, currentZone.curvature, currentZone.twi, dvrMode]);

  const handleFlyTo = async (zone: Zone) => {
    setEvacuationRoute(null);
    setRouteStatusMessage(null);

    if (zone.isHistorical && zone.eventName) {
      startDvrReplay(zone.eventName);
      return;
    }

    setDvrMode(false);
    setDvrEvent(null);
    setViewState({ longitude: zone.lng, latitude: zone.lat, zoom: 15.5 });

    if (zone.isGlobal) {
      // BUG-02 & BUG-17 FIX: Fetch actual 90m Copernicus DEM terrain slope/elevation for searched city
      const dem = await fetchRealTerrainEstimate(zone.lat, zone.lng);
      setCurrentZone({
        ...zone,
        ...dem,
        type: `DEM Estimated (${dem.elevation}m)`,
        isCustom: false,
      });
    } else {
      setCurrentZone({ ...zone, isCustom: false });
    }
  };

  const handleMyLocation = async () => {
    try {
      const pos = await getCurrentPosition();
      const { latitude, longitude } = pos;

      setEvacuationRoute(null);
      setRouteStatusMessage(null);
      setViewState({ longitude, latitude, zoom: 15 });
      setFieldReportLocation({ lat: latitude, lng: longitude });

      let placeName = 'Your Location';
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&accept-language=en`,
          { headers: { 'Accept-Language': 'en' } }
        );
        const geo = await res.json();
        if (geo?.display_name) {
          placeName = geo.display_name.split(',').slice(0, 3).join(', ');
        }
      } catch {
        // Keep fallback name
      }

      // Compute real local DEM slope/elevation (falls back to flat 3° if offline)
      const dem = await fetchRealTerrainEstimate(latitude, longitude);

      setDvrMode(false);
      setDvrEvent(null);
      setCurrentZone({
        id: CUSTOM_LOCATION_ID,
        name: placeName,
        type: `Custom Location (${dem.elevation}m)`,
        lng: longitude,
        lat: latitude,
        slope: dem.slope,
        aspect: dem.aspect,
        curvature: dem.curvature,
        twi: dem.twi,
        elevation: dem.elevation,
        isEstimated: true,
        isCustom: true,
      });

      setShowFieldReport(true);
    } catch (err: unknown) {
      console.error('[SlopeGuard] Geolocation error:', (err as Error).message);
      alert('Unable to get your location. Please enable location services.');
    }
  };

  return (
    <div className="relative w-screen h-[100dvh] bg-[#0a0a0a] overflow-hidden">
      <style>{`
        .dark-map-layer .maplibregl-canvas { filter: invert(100%) hue-rotate(180deg) brightness(85%) contrast(110%); }
        .glass-panel { background: rgba(17, 17, 17, 0.75); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(255, 255, 255, 0.08); box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5); }
        .glass-button { background: rgba(0, 0, 0, 0.4); backdrop-filter: blur(12px); border: 1px solid rgba(255, 255, 255, 0.1); }
      `}</style>

      <MapView
        viewState={viewState}
        baseMap={baseMap}
        showTerrainLayer={showTerrainLayer}
        showFieldReports={showFieldReports}
        currentZone={currentZone}
        fieldReports={fieldReports}
        evacuationRoute={evacuationRoute}
        onMove={(evt) => setViewState(evt.viewState)}
      />

      {isMobileLayout ? (
        <MobileLayout
          currentZone={currentZone}
          data={data}
          loading={loading}
          dvrMode={dvrMode}
          dvrEvent={dvrEvent}
          rainData={rainData}
          telemetry={telemetry}
          affectedInfra={affectedInfra}
          baseMap={baseMap}
          showTerrainLayer={showTerrainLayer}
          showFieldReports={showFieldReports}
          isRouting={isRouting}
          routeStatusMessage={routeStatusMessage}
          riskStyles={riskStyles}
          SEARCH_DB={SEARCH_DB}
          setViewState={setViewState}
          setActiveModal={setActiveModal}
          setDvrMode={setDvrMode}
          setDvrEvent={setDvrEvent}
          startDvrReplay={startDvrReplay}
          handleFlyTo={handleFlyTo}
          onBaseMapChange={setBaseMap}
          onToggleTerrain={() => setShowTerrainLayer((prev) => !prev)}
          onToggleFieldReports={() => setShowFieldReports((prev) => !prev)}
          onReportClick={() => setShowFieldReport(true)}
          onMyLocation={handleMyLocation}
          calculateEvacuation={calculateEvacuation}
        />
      ) : (
        <>
          <TopNav
            dvrMode={dvrMode}
            dvrEvent={dvrEvent}
            baseMap={baseMap}
            showTerrainLayer={showTerrainLayer}
            showFieldReports={showFieldReports}
            setDvrMode={setDvrMode}
            setDvrEvent={setDvrEvent}
            startDvrReplay={startDvrReplay}
            handleFlyTo={handleFlyTo}
            onBaseMapChange={setBaseMap}
            onToggleTerrain={() => setShowTerrainLayer((prev) => !prev)}
            onToggleFieldReports={() => setShowFieldReports((prev) => !prev)}
            onReportClick={() => setShowFieldReport(true)}
            onMyLocation={handleMyLocation}
            SEARCH_DB={SEARCH_DB}
          />

          <div className="absolute top-28 left-6 z-10 w-96 flex flex-col gap-5 pointer-events-auto">
            <RiskCard
              currentZone={currentZone}
              data={data}
              loading={loading}
              dvrEvent={dvrEvent}
              rainData={rainData}
              riskStyles={riskStyles}
              setActiveModal={setActiveModal}
            />
            <InfrastructureCard
              currentZone={currentZone}
              data={data}
              affectedInfrastructure={affectedInfra}
              setViewState={setViewState}
              setActiveModal={setActiveModal}
              calculateEvacuation={calculateEvacuation}
              isRouting={isRouting}
              routeStatusMessage={routeStatusMessage}
            />
          </div>

          <TelemetryPanel telemetry={telemetry} dvrEvent={dvrEvent} />

          <div className="absolute bottom-6 left-[420px] right-[320px] z-10 pointer-events-auto min-w-[400px]">
            <PrecipitationChart rainData={rainData} />
          </div>
        </>
      )}

      <RiskModal
        activeModal={activeModal}
        currentZone={currentZone}
        data={data}
        rainData={rainData}
        onClose={() => setActiveModal(null)}
        onInitiateEvacuation={calculateEvacuation}
      />

      <FieldReportForm
        isOpen={showFieldReport}
        onClose={() => {
          setShowFieldReport(false);
          setFieldReportLocation(null);
        }}
        onReportSubmitted={() => {
          setShowFieldReport(false);
          setFieldReportLocation(null);
          fetchFieldReports();
        }}
        initialLocation={fieldReportLocation || undefined}
      />
    </div>
  );
}

export default App;
