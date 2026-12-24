import type { Zone } from "./types";

export const SEARCH_DB: Zone[] = [
  {
    id: '2',
    name: 'Shimla, HP',
    lat: 31.1048,
    lng: 77.1734,
    type: 'Himalayan Slopes',
    slope: 55.0,
    aspect: 220.0,
    curvature: -0.8,
    twi: 5.2,
    elevation: 2205,
    hospitalName: 'IGMC Shimla Medical Center',
    hospitalCapacity: 850,
    corridorName: 'NH-5 Kalka-Shimla Corridor',
  },
  {
    id: '3',
    name: 'Darjeeling, WB',
    lat: 27.0360,
    lng: 88.2627,
    type: 'Steep Tea Estates',
    slope: 48.0,
    aspect: 160.0,
    curvature: -0.3,
    twi: 6.1,
    elevation: 2042,
    hospitalName: 'Darjeeling Sadar Hospital',
    hospitalCapacity: 320,
    corridorName: 'NH-110 Hill Cart Road',
  },
  {
    id: '4',
    name: 'Munnar, KL',
    lat: 10.0889,
    lng: 77.0595,
    type: 'Western Ghats',
    slope: 35.0,
    aspect: 270.0,
    curvature: 0.2,
    twi: 8.5,
    elevation: 1532,
    hospitalName: 'Tata General Hospital, Munnar',
    hospitalCapacity: 180,
    corridorName: 'NH-85 Kochi-Dhanushkodi Hwy',
  },
  {
    id: '5',
    name: 'Guwahati, AS',
    lat: 26.1400,
    lng: 91.7600,
    type: 'Urban Hills',
    slope: 45.0,
    aspect: 140.0,
    curvature: -0.5,
    twi: 8.2,
    elevation: 55,
    hospitalName: 'Gauhati Medical College (GMCH)',
    hospitalCapacity: 1200,
    corridorName: 'NH-27 Guwahati Bypass',
  },
  {
    id: 'wayanad_1',
    name: 'Wayanad, KL (2024)',
    lat: 11.5549,
    lng: 76.0822,
    slope: 62.0,
    aspect: 180,
    curvature: -0.9,
    twi: 12.5,
    elevation: 980,
    type: 'Historical Event',
    isHistorical: true,
    eventName: '2024 Wayanad',
    hospitalName: "Dr. Moopen's Medical College, Meppadi",
    hospitalCapacity: 700,
    corridorName: 'NH-766 Chooralmala-Meppadi Link',
  },
  {
    id: 'kedar_1',
    name: 'Kedarnath, UK (2013)',
    lat: 30.7352,
    lng: 79.0669,
    slope: 75.0,
    aspect: 220,
    curvature: -1.2,
    twi: 14.0,
    elevation: 3583,
    type: 'Historical Event',
    isHistorical: true,
    eventName: '2013 Kedarnath',
    hospitalName: 'CHC Guptkashi / Sonprayag Base',
    hospitalCapacity: 60,
    corridorName: 'NH-107 Rudraprayag-Gaurikund Hwy',
  },
];

/**
 * Historically distinct 30-day rainfall profiles for DVR replay mode.
 * BUG-08 FIX: Differentiates sudden tropical cloudburst (Wayanad 2024)
 * from multi-day Himalayan cloudburst + GLOF accumulation (Kedarnath 2013).
 */
export const DVR_PROFILES: Record<string, { zone: Zone; rainfall: number[] }> = {
  '2024 Wayanad': {
    zone: {
      id: 'wayanad_1',
      name: 'Wayanad, KL',
      type: 'Western Ghats',
      lng: 76.0822,
      lat: 11.5549,
      slope: 62.0,
      aspect: 180,
      curvature: -0.9,
      twi: 12.5,
      elevation: 980,
      hospitalName: "Dr. Moopen's Medical College, Meppadi",
      hospitalCapacity: 700,
      corridorName: 'NH-766 Chooralmala-Meppadi Link',
      isCustom: false,
    },
    // Persistent SW monsoon saturation (~25-60mm/day) culminating in extreme 48h cloudburst (>370mm)
    rainfall: [
      22, 28, 35, 18, 24, 30, 42, 38, 25, 20,
      32, 45, 52, 48, 36, 29, 41, 55, 62, 58,
      49, 64, 72, 85, 96, 118, 145, 210, 372, 295,
    ],
  },
  '2013 Kedarnath': {
    zone: {
      id: 'kedar_1',
      name: 'Kedarnath, UK',
      type: 'Himalayan Slopes',
      lng: 79.0669,
      lat: 30.7352,
      slope: 75.0,
      aspect: 220,
      curvature: -1.2,
      twi: 14.0,
      elevation: 3583,
      hospitalName: 'CHC Guptkashi / Sonprayag Base',
      hospitalCapacity: 60,
      corridorName: 'NH-107 Rudraprayag-Gaurikund Hwy',
      isCustom: false,
    },
    // Moderate early June snowmelt/rain (~6-18mm) followed by multi-day mid-June cloudburst (>360mm)
    rainfall: [
      4, 6, 8, 5, 10, 12, 7, 9, 14, 11,
      8, 15, 18, 12, 16, 22, 19, 25, 31, 28,
      35, 42, 58, 74, 95, 130, 195, 285, 340, 368,
    ],
  },
};

/**
 * Haversine distance between two points (km).
 */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Find the nearest predefined zone to a given lat/lng.
 * Returns null if SEARCH_DB is empty.
 */
export function findNearestZone(lat: number, lng: number): Zone | null {
  if (SEARCH_DB.length === 0) return null;
  let best: Zone | null = null;
  let bestDist = Infinity;
  for (const z of SEARCH_DB) {
    const d = haversineKm(lat, lng, z.lat, z.lng);
    if (d < bestDist) {
      bestDist = d;
      best = z;
    }
  }
  return best;
}

/**
 * BUG-02 / BUG-17 FIX: Fetch real Copernicus DEM elevation and compute local slope/aspect
 * via 5-point finite differences using Open-Meteo Elevation API.
 * Falls back safely to flat-terrain parameters (slope 3°, TWI 4.5) if offline.
 */
export async function fetchRealTerrainEstimate(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<{ elevation: number; slope: number; aspect: number; curvature: number; twi: number; isEstimated: boolean }> {
  const d = 0.0015; // ~167m grid spacing
  try {
    const lats = [lat, lat + d, lat - d, lat, lat].map((v) => v.toFixed(5)).join(',');
    const lngs = [lng, lng, lng, lng + d, lng - d].map((v) => v.toFixed(5)).join(',');
    const res = await fetch(
      `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`,
      { signal }
    );
    if (!res.ok) throw new Error('Elevation API error');
    const json = await res.json();
    const elevs: number[] = json?.elevation ?? [];
    if (elevs.length < 5 || elevs.some((v) => typeof v !== 'number' || Number.isNaN(v))) {
      throw new Error('Invalid elevation array');
    }

    const [e0, eN, eS, eE, eW] = elevs;
    const dyMeters = 2 * 111320 * d;
    const dxMeters = Math.max(1, 2 * 111320 * Math.cos((lat * Math.PI) / 180) * d);

    const dzDy = (eN - eS) / dyMeters;
    const dzDx = (eE - eW) / dxMeters;
    const grad = Math.sqrt(dzDx * dzDx + dzDy * dzDy);

    const slopeDeg = Math.min(85, Math.max(0.5, Number(((Math.atan(grad) * 180) / Math.PI).toFixed(1))));
    const aspectDeg = Number((((Math.atan2(-dzDx, dzDy) * 180) / Math.PI + 360) % 360).toFixed(1));
    // Concavity estimate from 2nd derivative Laplacian
    const laplacian = ((eN + eS + eE + eW - 4 * e0) / (d * 111320)) * 10;
    const curvature = Math.max(-2.0, Math.min(2.0, Number(laplacian.toFixed(2))));
    // Conservative TWI derived from slope & elevation (flatter valleys trap more moisture than ridges)
    const twi = Math.max(2.0, Math.min(16.0, Number((Math.log(150 / Math.max(0.02, grad + 0.02))).toFixed(1))));

    return {
      elevation: Math.round(e0),
      slope: slopeDeg,
      aspect: aspectDeg,
      curvature,
      twi,
      isEstimated: true,
    };
  } catch {
    // Safe flat-terrain fallback (never pretend a searched city has 40° steep terrain)
    return {
      elevation: 100,
      slope: 3.0,
      aspect: 180.0,
      curvature: 0.0,
      twi: 4.5,
      isEstimated: true,
    };
  }
}

/**
 * Special "custom location" marker id used when the user submits from
 * an arbitrary GPS point that isn't near any predefined zone.
 */
export const CUSTOM_LOCATION_ID = "custom";

export function isCustomZone(id: string | undefined): boolean {
  return id === CUSTOM_LOCATION_ID;
}
