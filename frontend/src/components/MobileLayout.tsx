import { useState, useEffect } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import {
  Radio,
  Search,
  Layers,
  MapPin,
  Activity,
  CloudRain,
  ShieldAlert,
  Navigation,
  ChevronUp,
  ChevronDown,
  Map as MapIcon,
  Wifi,
  Cpu,
  X,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import SearchResults from './SearchResults';
import PrecipitationChart from './PrecipitationChart';
import InfrastructureCard from './InfrastructureCard';
import type {
  Zone,
  ViewState,
  SimulationResult,
  TelemetryEvent,
  AffectedInfraItem,
  ModalType,
  RiskLevel,
  RiskStyleEntry,
} from '../data/types';

interface MobileLayoutProps {
  currentZone: Zone;
  data: SimulationResult | null;
  loading: boolean;
  dvrMode: boolean;
  dvrEvent: string | null;
  rainData: number[];
  telemetry: TelemetryEvent[];
  affectedInfra: AffectedInfraItem[];
  baseMap: 'dark' | 'satellite';
  showTerrainLayer: boolean;
  showFieldReports: boolean;
  isRouting: boolean;
  routeStatusMessage: string | null;
  riskStyles: Record<RiskLevel, RiskStyleEntry>;
  SEARCH_DB: Zone[];
  setViewState: (state: ViewState) => void;
  setActiveModal: (modal: ModalType | null) => void;
  setDvrMode: (mode: boolean) => void;
  setDvrEvent: (event: string | null) => void;
  startDvrReplay: (eventName: string) => void;
  handleFlyTo: (zone: Zone) => void;
  onBaseMapChange: (map: 'dark' | 'satellite') => void;
  onToggleTerrain: () => void;
  onToggleFieldReports: () => void;
  onReportClick: () => void;
  onMyLocation: () => void;
  calculateEvacuation: () => Promise<void>;
}

type SheetTab = 'risk' | 'rain' | 'sensors' | 'evac';

interface NominatimItem {
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
}

export default function MobileLayout({
  currentZone,
  data,
  loading,
  dvrMode,
  dvrEvent,
  rainData,
  telemetry,
  affectedInfra,
  baseMap,
  showTerrainLayer,
  showFieldReports,
  isRouting,
  routeStatusMessage,
  riskStyles,
  SEARCH_DB,
  setViewState,
  setActiveModal,
  setDvrMode,
  setDvrEvent,
  startDvrReplay,
  handleFlyTo,
  onBaseMapChange,
  onToggleTerrain,
  onToggleFieldReports,
  onReportClick,
  onMyLocation,
  calculateEvacuation,
}: MobileLayoutProps) {
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<SheetTab>('risk');
  const [showSearch, setShowSearch] = useState(false);
  const [showLayers, setShowLayers] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [globalResults, setGlobalResults] = useState<Zone[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const style = riskStyles[data?.risk_level ?? 'LOW'] || riskStyles.LOW;
  const confidenceVal = data?.confidence ?? null;
  const confidenceLabel =
    confidenceVal === null
      ? 'Computing'
      : confidenceVal >= 75
        ? `High (${confidenceVal.toFixed(0)}%)`
        : confidenceVal >= 45
          ? `Moderate (${confidenceVal.toFixed(0)}%)`
          : `Low (${confidenceVal.toFixed(0)}%)`;

  const totalRain30d = rainData.reduce((a, b) => a + b, 0);
  const peakRain = rainData.length > 0 ? Math.max(...rainData) : 0;
  const recent7dRain = rainData.slice(-7).reduce((a, b) => a + b, 0);

  const computeRainTrend = () => {
    if (rainData.length < 10) {
      return { label: `${(rainData[rainData.length - 1] ?? 0).toFixed(0)}mm 24h`, isUp: false, isDown: false };
    }
    const recent3 = rainData.slice(-3).reduce((a, b) => a + b, 0) / 3;
    const prev7 = rainData.slice(-10, -3).reduce((a, b) => a + b, 0) / 7;
    if (prev7 < 0.5 && recent3 < 0.5) return { label: 'DRY', isUp: false, isDown: false };
    const pct = Math.min(999, Math.round(((recent3 - prev7) / Math.max(1, prev7)) * 100));
    if (pct > 5) return { label: `+${pct}% 3d`, isUp: true, isDown: false };
    if (pct < -5) return { label: `${pct}% 3d`, isUp: false, isDown: true };
    return { label: 'STEADY', isUp: false, isDown: false };
  };
  const rainTrend = computeRainTrend();

  // Respect Nominatim 1 req/s policy
  useEffect(() => {
    if (searchQuery.trim().length < 3) {
      setGlobalResults([]);
      setIsSearching(false);
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(searchQuery.trim())}&format=json&limit=3`,
          { headers: { 'Accept-Language': 'en' }, signal: controller.signal }
        );
        if (!res.ok) throw new Error('Nominatim search error');
        const items: NominatimItem[] = await res.json();
        setGlobalResults(
          items
            .filter((d) => d.lat && d.lon)
            .map((d) => ({
              id: `global_${d.lat}_${d.lon}`,
              name: d.display_name?.split(',').slice(0, 2).join(',') || d.name || 'Unknown Location',
              lat: parseFloat(d.lat!),
              lng: parseFloat(d.lon!),
              type: 'Global DEM Query',
              slope: 3.0,
              aspect: 180.0,
              curvature: 0.0,
              twi: 4.5,
              isGlobal: true,
              isEstimated: true,
            }))
        );
      } catch (e: unknown) {
        if ((e as Error)?.name !== 'AbortError') setGlobalResults([]);
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, 1000);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [searchQuery]);

  const searchResults = SEARCH_DB.filter(
    (z) =>
      z.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      z.id.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleSelectZone = (zone: Zone) => {
    handleFlyTo(zone);
    setShowSearch(false);
    setSearchQuery('');
  };

  const handleExitDvr = () => {
    setDvrMode(false);
    setDvrEvent(null);
    const guwahati = SEARCH_DB.find((z) => z.id === '5');
    if (guwahati) handleFlyTo(guwahati);
  };

  const handleSheetDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.velocity.y < -250 || info.offset.y < -45) {
      setSheetExpanded(true);
    } else if (info.velocity.y > 250 || info.offset.y > 45) {
      setSheetExpanded(false);
    }
  };

  const handleMapEvacuate = async () => {
    await calculateEvacuation();
    setSheetExpanded(false);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between overflow-hidden">
      {/* Top Compact Mobile App Bar (Respects Android/iOS notch & status bar) */}
      <header className="pointer-events-auto px-3 pt-[max(12px,env(safe-area-inset-top))] flex flex-col gap-2">
        <div className="glass-panel rounded-2xl px-3 py-2 flex items-center justify-between gap-2 shadow-xl">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-red-500/20 p-2 rounded-xl border border-red-500/30 shrink-0">
              <Radio size={18} className="text-red-500" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-sm tracking-tight text-white truncate">SlopeGuard</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-black tracking-widest uppercase border shrink-0 ${
                    dvrEvent
                      ? 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30'
                      : 'bg-red-500/15 text-red-400 border-red-500/30'
                  }`}
                >
                  {dvrEvent ? 'REPLAY' : 'LIVE'}
                </span>
              </div>
              <p className="text-[11px] text-gray-300 font-medium truncate">
                {currentZone.name} • ZN-{currentZone.id}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowSearch((prev) => !prev);
                setShowLayers(false);
              }}
              aria-label="Search zones or cities"
              className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center border transition-transform active:scale-95 ${
                showSearch
                  ? 'bg-white/15 border-white/30 text-white'
                  : 'bg-black/40 border-white/10 text-gray-300'
              }`}
            >
              <Search size={18} />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowLayers((prev) => !prev);
                setShowSearch(false);
              }}
              aria-label="Map layers"
              className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center border transition-transform active:scale-95 ${
                showLayers
                  ? 'bg-white/15 border-white/30 text-white'
                  : 'bg-black/40 border-white/10 text-gray-300'
              }`}
            >
              <Layers size={18} />
            </button>
          </div>
        </div>

        {/* Active DVR Replay Pill */}
        {dvrEvent && (
          <div className="glass-panel rounded-xl px-3 py-2 border border-yellow-500/30 bg-yellow-500/10 flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-yellow-300 truncate">
              DVR Historical Mode: {dvrEvent}
            </span>
            <button
              type="button"
              onClick={handleExitDvr}
              className="px-2.5 py-1 rounded-lg bg-yellow-500/20 text-yellow-300 text-[10px] font-black uppercase tracking-wider active:scale-95"
            >
              Exit
            </button>
          </div>
        )}
      </header>

      {/* Mobile Search Dropdown Overlay */}
      <AnimatePresence>
        {showSearch && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: 'spring', damping: 28, stiffness: 360 }}
            className="pointer-events-auto fixed inset-x-3 top-[calc(max(12px,env(safe-area-inset-top))+68px)] z-50 glass-panel rounded-3xl p-3 shadow-2xl"
          >
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-3.5 text-gray-400" size={16} />
                <input
                  type="text"
                  autoFocus
                  placeholder="Search cities or hazard zones..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-black/50 border border-white/10 rounded-2xl py-3 pl-10 pr-4 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-red-500/50"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowSearch(false)}
                aria-label="Close search"
                className="min-w-[44px] min-h-[44px] rounded-2xl bg-white/5 flex items-center justify-center text-gray-400 active:scale-95"
              >
                <X size={18} />
              </button>
            </div>
            <SearchResults
              searchQuery={searchQuery}
              searchResults={searchResults}
              globalResults={globalResults}
              isSearching={isSearching}
              onSelectZone={handleSelectZone}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Map Layers Sheet Overlay */}
      <AnimatePresence>
        {showLayers && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: 'spring', damping: 28, stiffness: 360 }}
            className="pointer-events-auto fixed inset-x-3 top-[calc(max(12px,env(safe-area-inset-top))+68px)] z-50 glass-panel rounded-3xl p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Map Style & Overlays</span>
              <button
                type="button"
                onClick={() => setShowLayers(false)}
                aria-label="Close layers"
                className="p-2 rounded-full bg-white/5 text-gray-400 active:scale-95"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <button
                type="button"
                onClick={() => onBaseMapChange('dark')}
                className={`min-h-[48px] px-3 rounded-2xl border text-xs font-bold transition-colors ${
                  baseMap === 'dark' ? 'bg-white/15 border-blue-400/50 text-white' : 'bg-black/30 border-white/10 text-gray-400'
                }`}
              >
                Dark Raster
              </button>
              <button
                type="button"
                onClick={() => onBaseMapChange('satellite')}
                className={`min-h-[48px] px-3 rounded-2xl border text-xs font-bold transition-colors ${
                  baseMap === 'satellite' ? 'bg-white/15 border-blue-400/50 text-white' : 'bg-black/30 border-white/10 text-gray-400'
                }`}
              >
                Satellite Hybrid
              </button>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={onToggleTerrain}
                className="w-full min-h-[48px] px-3.5 rounded-2xl bg-black/30 border border-white/10 flex items-center justify-between text-xs font-semibold text-white"
              >
                <span>Terrain Susceptibility Layer</span>
                <div className={`w-11 h-6 rounded-full relative transition-colors ${showTerrainLayer ? 'bg-red-500' : 'bg-black/60'}`}>
                  <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${showTerrainLayer ? 'left-6' : 'left-1'}`} />
                </div>
              </button>
              <button
                type="button"
                onClick={onToggleFieldReports}
                className="w-full min-h-[48px] px-3.5 rounded-2xl bg-black/30 border border-white/10 flex items-center justify-between text-xs font-semibold text-white"
              >
                <span>Field Reports Pins</span>
                <div className={`w-11 h-6 rounded-full relative transition-colors ${showFieldReports ? 'bg-blue-500' : 'bg-black/60'}`}>
                  <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${showFieldReports ? 'left-6' : 'left-1'}`} />
                </div>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Dock: Map GPS Quick Action + Draggable Bottom Sheet + Fixed Bottom Nav */}
      <div className="pointer-events-none flex flex-col justify-end mt-auto">
        {/* GPS Quick Button sitting cleanly above sheet */}
        {!sheetExpanded && (
          <div className="px-3 pb-2.5 flex justify-end">
            <button
              type="button"
              onClick={onMyLocation}
              aria-label="Locate me and analyze slope"
              className="pointer-events-auto min-w-[48px] min-h-[48px] px-3.5 rounded-2xl glass-panel border border-blue-400/30 text-blue-300 flex items-center gap-2 text-xs font-bold shadow-xl active:scale-95 transition-transform"
            >
              <MapPin size={16} className="text-blue-400" />
              <span>My GPS</span>
            </button>
          </div>
        )}

        {/* Fluid Draggable Bottom Sheet */}
        <motion.section
          layout
          transition={{ type: 'spring', damping: 32, stiffness: 350 }}
          className="pointer-events-auto glass-panel rounded-t-[1.75rem] border-t border-white/15 shadow-[0_-12px_40px_rgba(0,0,0,0.65)] flex flex-col"
          style={{
            maxHeight: sheetExpanded ? '72dvh' : 'auto',
          }}
        >
          {/* Drag Handle & Peek Summary Header */}
          <motion.div
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={0.18}
            onDragEnd={handleSheetDragEnd}
            onClick={() => setSheetExpanded((prev) => !prev)}
            className="px-4 pt-2.5 pb-3 cursor-grab active:cursor-grabbing select-none touch-none"
          >
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mb-2.5" />

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-3 min-w-0">
                <div className="text-4xl font-black tracking-tight text-white tabular-nums">
                  {loading ? '—' : data ? data.final_score.toFixed(1) : '0.0'}
                </div>
                <div className="min-w-0">
                  <div className={`text-xs font-black tracking-wider uppercase ${style.title}`}>
                    {loading ? 'ANALYZING...' : `${data?.risk_level ?? 'LOW'} RISK`}
                  </div>
                  <div className="text-[11px] text-gray-400 font-medium truncate">
                    Confidence: {confidenceLabel}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {(data?.risk_level === 'HIGH' || data?.risk_level === 'CRITICAL') && !sheetExpanded && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMapEvacuate();
                    }}
                    className="min-h-[40px] px-3 rounded-xl bg-yellow-500/20 border border-yellow-500/40 text-yellow-300 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95"
                  >
                    <Navigation size={12} /> Evac
                  </button>
                )}
                <div className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-300">
                  {sheetExpanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
                </div>
              </div>
            </div>
          </motion.div>

          {/* Expanded Sheet Content */}
          {sheetExpanded && (
            <div className="px-4 pb-3 flex flex-col gap-3 overflow-y-auto overscroll-contain">
              {/* Segmented Sheet Tabs */}
              <div className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-black/50 border border-white/10 shrink-0">
                {(
                  [
                    { id: 'risk', label: 'Risk' },
                    { id: 'rain', label: 'Rain' },
                    { id: 'sensors', label: 'Sensors' },
                    { id: 'evac', label: 'Evacuate' },
                  ] as { id: SheetTab; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[40px] rounded-xl text-[11px] font-extrabold uppercase tracking-wider transition-colors ${
                      activeTab === tab.id
                        ? 'bg-white/15 text-white shadow-sm'
                        : 'text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {activeTab === 'risk' && (
                <div className="space-y-3">
                  {/* Dual AI Cards */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveModal('lstm')}
                      className="bg-black/40 border border-white/10 rounded-2xl p-3.5 text-left active:scale-[0.98] transition-transform"
                    >
                      <div className="flex items-center gap-1.5 mb-2">
                        <CloudRain size={14} className="text-blue-400" />
                        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Trigger (LSTM)</span>
                      </div>
                      <div className="text-xl font-black text-white tabular-nums">
                        {((data?.trigger_probability ?? 0) * 100).toFixed(1)}%
                      </div>
                      <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-gray-300">
                        {rainTrend.isUp ? <TrendingUp size={11} className="text-red-400" /> : rainTrend.isDown ? <TrendingDown size={11} className="text-emerald-400" /> : <Minus size={11} />}
                        {rainTrend.label}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveModal('xgb')}
                      className="bg-black/40 border border-white/10 rounded-2xl p-3.5 text-left active:scale-[0.98] transition-transform"
                    >
                      <div className="flex items-center gap-1.5 mb-2">
                        <Activity size={14} className="text-orange-400" />
                        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Terrain (XGB)</span>
                      </div>
                      <div className="text-xl font-black text-white tabular-nums">
                        {((data?.susceptibility_probability ?? 0) * 100).toFixed(1)}%
                      </div>
                      <div className="mt-1 text-[10px] font-bold text-gray-400">
                        {currentZone.slope}° slope • {currentZone.isEstimated ? 'DEM' : 'Static'}
                      </div>
                    </button>
                  </div>

                  {/* Primary Factor */}
                  <button
                    type="button"
                    onClick={() => setActiveModal('factor')}
                    className={`w-full ${style.boxBg} border ${style.boxBorder} rounded-2xl p-3.5 flex items-center gap-3 text-left active:scale-[0.99] transition-transform`}
                  >
                    <div className={`p-2 ${style.iconBg} rounded-xl shrink-0`}>
                      <AlertTriangle size={16} className={style.icon} />
                    </div>
                    <div className="min-w-0">
                      <div className={`text-[10px] font-black uppercase tracking-widest ${style.label}`}>Primary Factor</div>
                      <div className={`text-xs font-bold truncate ${style.desc}`}>
                        {data?.reason_code?.replace(/_/g, ' ') || 'AWAITING TELEMETRY'}
                      </div>
                    </div>
                  </button>

                  {/* Historical DVR Replay Quick Switcher */}
                  <div className="bg-black/35 border border-white/10 rounded-2xl p-3">
                    <div className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">
                      Simulation Mode (Live / Historical DVR)
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={handleExitDvr}
                        className={`min-h-[40px] px-2 rounded-xl text-[11px] font-bold border transition-colors ${
                          !dvrMode ? 'bg-blue-500/20 border-blue-400/50 text-blue-200' : 'bg-black/40 border-white/10 text-gray-400'
                        }`}
                      >
                        Live Feed
                      </button>
                      <button
                        type="button"
                        onClick={() => startDvrReplay('2024 Wayanad')}
                        className={`min-h-[40px] px-2 rounded-xl text-[11px] font-bold border transition-colors ${
                          dvrEvent === '2024 Wayanad' ? 'bg-yellow-500/20 border-yellow-400/50 text-yellow-200' : 'bg-black/40 border-white/10 text-gray-400'
                        }`}
                      >
                        Wayanad ’24
                      </button>
                      <button
                        type="button"
                        onClick={() => startDvrReplay('2013 Kedarnath')}
                        className={`min-h-[40px] px-2 rounded-xl text-[11px] font-bold border transition-colors ${
                          dvrEvent === '2013 Kedarnath' ? 'bg-yellow-500/20 border-yellow-400/50 text-yellow-200' : 'bg-black/40 border-white/10 text-gray-400'
                        }`}
                      >
                        Kedar ’13
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'rain' && (
                <div className="space-y-3">
                  <PrecipitationChart rainData={rainData} />
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-black/40 border border-white/10 rounded-2xl p-3">
                      <div className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">30d Total</div>
                      <div className="text-base font-black text-white tabular-nums mt-0.5">{totalRain30d.toFixed(1)}mm</div>
                    </div>
                    <div className="bg-black/40 border border-white/10 rounded-2xl p-3">
                      <div className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">7d Cumul.</div>
                      <div className="text-base font-black text-blue-300 tabular-nums mt-0.5">{recent7dRain.toFixed(1)}mm</div>
                    </div>
                    <div className="bg-black/40 border border-white/10 rounded-2xl p-3">
                      <div className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Peak 24h</div>
                      <div className="text-base font-black text-cyan-300 tabular-nums mt-0.5">{peakRain.toFixed(1)}mm</div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'sensors' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-black/50 border border-emerald-500/25 rounded-2xl p-2.5">
                      <div className="flex items-center justify-between mb-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <Wifi size={11} className="text-emerald-400" />
                      </div>
                      <div className="text-[11px] font-black text-white">NODE-A</div>
                      <div className="text-[9px] text-gray-400 uppercase font-bold">Crest</div>
                    </div>
                    <div className="bg-black/50 border border-emerald-500/25 rounded-2xl p-2.5">
                      <div className="flex items-center justify-between mb-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <Wifi size={11} className="text-emerald-400" />
                      </div>
                      <div className="text-[11px] font-black text-white">NODE-B</div>
                      <div className="text-[9px] text-gray-400 uppercase font-bold">Mid</div>
                    </div>
                    <div className="bg-red-950/30 border border-red-500/30 rounded-2xl p-2.5">
                      <div className="flex items-center justify-between mb-1">
                        <span className="w-2 h-2 rounded-full bg-red-500" />
                        <Wifi size={11} className="text-red-400 opacity-60" />
                      </div>
                      <div className="text-[11px] font-black text-gray-200">NODE-G</div>
                      <div className="text-[9px] text-red-400 uppercase font-bold">Base</div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {telemetry.length === 0 ? (
                      <div className="text-xs text-gray-400 text-center py-4 bg-black/30 rounded-2xl border border-white/5">
                        Connecting to WebSocket telemetry...
                      </div>
                    ) : (
                      telemetry.map((t) => (
                        <div
                          key={t.id}
                          className="bg-black/45 border border-white/10 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[9px] font-bold text-gray-400 uppercase">
                              <Cpu size={10} />
                              <span className="truncate">{t.node_id || 'NODE-Alpha'}</span>
                            </div>
                            <div className="text-xs font-bold text-white truncate">{t.type}</div>
                          </div>
                          <div
                            className={`text-xs font-mono font-bold px-2.5 py-1 rounded-xl border shrink-0 tabular-nums ${
                              t.status === 'warning'
                                ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
                                : 'bg-black/60 text-gray-200 border-white/10'
                            }`}
                          >
                            {t.val}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'evac' && (
                <InfrastructureCard
                  currentZone={currentZone}
                  data={data}
                  affectedInfrastructure={affectedInfra}
                  setViewState={(next) => {
                    setViewState(next);
                    setSheetExpanded(false);
                  }}
                  setActiveModal={setActiveModal}
                  calculateEvacuation={handleMapEvacuate}
                  isRouting={isRouting}
                  routeStatusMessage={routeStatusMessage}
                />
              )}
            </div>
          )}

          {/* Native-style Bottom Navigation Bar (48dp+ touch targets + safe-area-inset-bottom) */}
          <nav
            aria-label="Mobile navigation"
            className="grid grid-cols-4 border-t border-white/10 bg-black/75 px-2 pt-1.5 pb-[max(8px,env(safe-area-inset-bottom))]"
          >
            <button
              type="button"
              onClick={() => setSheetExpanded(false)}
              className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors active:scale-95 ${
                !sheetExpanded ? 'text-blue-400' : 'text-gray-400'
              }`}
            >
              <MapIcon size={18} />
              <span>Map</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('risk');
                setSheetExpanded(true);
              }}
              className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors active:scale-95 ${
                sheetExpanded && (activeTab === 'risk' || activeTab === 'rain' || activeTab === 'evac')
                  ? 'text-blue-400'
                  : 'text-gray-400'
              }`}
            >
              <ShieldAlert size={18} />
              <span>Risk AI</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('sensors');
                setSheetExpanded(true);
              }}
              className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors active:scale-95 ${
                sheetExpanded && activeTab === 'sensors' ? 'text-blue-400' : 'text-gray-400'
              }`}
            >
              <Activity size={18} />
              <span>Sensors</span>
            </button>

            <button
              type="button"
              onClick={onReportClick}
              className="min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-bold text-red-400 active:scale-95 transition-transform"
            >
              <MapPin size={18} />
              <span>Report</span>
            </button>
          </nav>
        </motion.section>
      </div>
    </div>
  );
}
