export type ModalType = 'lstm' | 'xgb' | 'factor' | 'hospital' | 'bridge';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface Zone {
  id: string;
  name: string;
  lat: number;
  lng: number;
  type: string;
  slope: number;
  aspect: number;
  curvature: number;
  twi: number;
  elevation?: number;
  isEstimated?: boolean;
  isCustom?: boolean;
  isGlobal?: boolean;
  isHistorical?: boolean;
  eventName?: string;
  hospitalName?: string;
  hospitalCapacity?: number;
  corridorName?: string;
}

export interface ViewState {
  longitude: number;
  latitude: number;
  zoom: number;
}

export interface SimulationResult {
  susceptibility_probability: number;
  trigger_probability: number;
  final_score: number;
  confidence?: number;
  risk_level: RiskLevel;
  reason_code: string;
  risk_score_id?: string;
}

export interface TelemetryEvent {
  id: string;
  node_id: string;
  type: string;
  val: string;
  status: string;
  time: string;
}

export interface FieldReportItem {
  id: string;
  zone_id: number | null;
  lng: number;
  lat: number;
  reporter_id: string;
  crack_width?: number | null;
  seepage?: boolean | null;
  vegetation?: string | null;
  notes?: string | null;
  photo_url?: string | null;
  reported_at?: string | null;
}

export interface AffectedInfraItem {
  name: string;
  type: string;
  lng?: number;
  lat?: number;
  distance_km?: number;
}

export interface EvacuationRouteFeature {
  type: 'Feature';
  geometry: {
    type: string;
    coordinates: number[] | number[][];
  };
  properties: {
    type: 'route' | 'safezone';
    name?: string;
    isFallback?: boolean;
  };
}

export interface EvacuationRouteGeoJSON {
  type: 'FeatureCollection';
  features: EvacuationRouteFeature[];
}

export interface RiskStyleEntry {
  title: string;
  boxBg: string;
  boxBorder: string;
  icon: string;
  iconBg: string;
  label: string;
  desc: string;
}
