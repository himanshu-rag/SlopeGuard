from fastapi import FastAPI, HTTPException, Depends, WebSocket, WebSocketDisconnect, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from api_ml import risk_engine  # Fail fast at startup if models not found # top-level
from pydantic import BaseModel, validator
from typing import List, Optional, Union
from datetime import datetime, timezone
import asyncio
import base64
import json
import math
import random
import re
import uuid
import os

app = FastAPI(
    title="SlopeGuard API",
    description="AI-Powered Landslide Risk Prediction and Early Warning System",
    version="2.0.0",
)

UPLOAD_DIR = os.path.join(os.path.dirname(__file__), "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://10.154.148.46:8000",
        "https://slope-guard-phi.vercel.app",
        "capacitor://localhost",
        "ionic://localhost",
        "https://localhost",
        "http://localhost",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─────────────────────────────────────────────────────────────
# OPTIONAL API-KEY AUTH (enabled when API_KEY env var is set)
# ─────────────────────────────────────────────────────────────
API_KEY = os.getenv("API_KEY", "")


async def verify_api_key(x_api_key: Optional[str] = Header(None)):
    """Enforce API key on write endpoints when API_KEY is configured.
    If API_KEY is not set, auth is bypassed (dev mode)."""
    if not API_KEY:
        return True  # auth disabled
    if x_api_key != API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing API key")
    return True


# ─────────────────────────────────────────────────────────────
# DATABASE DEPENDENCY
# ─────────────────────────────────────────────────────────────
from sqlalchemy.orm import Session
from database import SessionLocal, IS_POSTGRES, get_db, Base, engine
import models  # Register all ORM models before create_all

Base.metadata.create_all(bind=engine)


@app.get("/")
async def root():
    return {"message": "SlopeGuard API v2 is running. All systems online."}


@app.get("/health")
async def health_check():
    return {"status": "ok", "timestamp": datetime.now(timezone.utc).isoformat()}


# ─────────────────────────────────────────────────────────────
# ML SIMULATION ENDPOINT
# ─────────────────────────────────────────────────────────────
class SimulationRequest(BaseModel):
    zone_id:     Optional[Union[int, str]] = None
    slope_deg:   float
    aspect_deg:  float
    curvature:   float
    twi:         float
    rainfall_seq: List[float]  # 1–30 days (FIX #3: no longer hard-crashes on < 30)

    @validator('slope_deg')
    def slope_in_range(cls, v):
        if not (0 <= v <= 90):
            raise ValueError('slope_deg must be between 0 and 90')
        return v

    @validator('twi')
    def twi_in_range(cls, v):
        if not (0 <= v <= 20):
            raise ValueError('twi must be between 0 and 20')
        return v


@app.post("/simulate")
async def simulate_risk(req: SimulationRequest, db: Session = Depends(get_db)):
    # BUG-01 FIX: Removed verify_api_key from /simulate — this is a read-only
    # prediction endpoint called by the frontend, which doesn't send API keys.
    try:
        from api_ml import risk_engine  # Imported at module level; any failure raises at startup
        from models import RiskScore, TerrainZone

        susc_prob   = risk_engine.predict_susceptibility(
            req.slope_deg, req.aspect_deg, req.curvature, req.twi
        )
        trig_prob   = risk_engine.predict_trigger(req.rainfall_seq)
        final_score, risk_level, reason = risk_engine.calculate_final_risk(susc_prob, trig_prob)

        # BUG-19 / BUG-10 FIX: Confidence measures classifier decisiveness (distance from 0.5 boundary),
        # scaled by data completeness (30-day window) and whether trained ML models vs heuristic ran.
        susc_decisiveness = abs(2.0 * susc_prob - 1.0)
        trig_decisiveness = abs(2.0 * trig_prob - 1.0)
        data_coverage = min(1.0, max(0.25, len(req.rainfall_seq) / 30.0))
        model_factor = 1.0 if (risk_engine.susc_model and risk_engine.trig_session) else 0.7
        confidence = round(min(99.5, max(15.0, ((susc_decisiveness + trig_decisiveness) / 2.0) * data_coverage * model_factor * 100.0)), 1)

        # BUG-25 FIX: Accept int or string zone_id safely; only persist FK if TerrainZone row exists
        db_zone_id = None
        if req.zone_id is not None:
            zone_str = str(req.zone_id)
            if zone_str.isdigit():
                candidate_id = int(zone_str)
                if db.query(TerrainZone.id).filter(TerrainZone.id == candidate_id).first():
                    db_zone_id = candidate_id

        risk_record = RiskScore(
            zone_id=db_zone_id,
            computed_at=datetime.now(timezone.utc),
            susceptibility=susc_prob,
            trigger_prob=trig_prob,
            final_score=final_score,
            confidence=confidence,
            reason_code=reason,
            risk_level=risk_level,
        )
        db.add(risk_record)
        db.commit()
        db.refresh(risk_record)

        return {
            "susceptibility_probability": round(susc_prob, 3),
            "trigger_probability":        round(trig_prob, 3),
            "final_score":                final_score,
            "confidence":                 confidence,
            "risk_level":                 risk_level,
            "reason_code":                reason,
            "risk_score_id": str(risk_record.id),
        }
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        # FIX #8: Was returning {"error": str(e)} with HTTP 200 — now returns HTTP 500
        raise HTTPException(status_code=500, detail=f"Simulation engine error: {str(e)}")


# ─────────────────────────────────────────────────────────────
# ZONES — FIX #10: Return centroid coordinates so frontend
# can render zones on the map without hardcoded SEARCH_DB
# ─────────────────────────────────────────────────────────────
@app.get("/zones")
async def list_zones(db: Session = Depends(get_db)):
    """Returns all terrain zones with centroid coordinates for map display."""
    from models import TerrainZone
    from sqlalchemy import text

    zones = db.query(TerrainZone).limit(100).all()

    results = []
    for z in zones:
        lat, lng = None, None

        if IS_POSTGRES:
            # PostGIS: compute centroid from geometry
            centroid = db.execute(
                text("SELECT ST_X(ST_Centroid(geom)), ST_Y(ST_Centroid(geom)) FROM terrain_zones WHERE id = :id"),
                {"id": z.id}
            ).fetchone()
            if centroid:
                lng, lat = round(centroid[0], 6), round(centroid[1], 6)
        else:
            # SQLite: no SpatiaLite — parse WKT POLYGON centroid as average of vertices
            try:
                import re
                wkt = z.geom or ""
                coords = re.findall(r"([\d.-]+)\s([\d.-]+)", wkt)
                if coords:
                    lons = [float(c[0]) for c in coords]
                    lats = [float(c[1]) for c in coords]
                    lng = round(sum(lons) / len(lons), 6)
                    lat = round(sum(lats) / len(lats), 6)
            except Exception:
                lat, lng = None, None

        results.append({
            "id":        z.id,
            "slope":     z.slope_deg,
            "twi":       z.twi,
            "aspect":    z.aspect_deg,
            "curvature": z.curvature,
            "lng":       lng,
            "lat":       lat,
        })

    return results


# ─────────────────────────────────────────────────────────────
# RAINFALL TIME SERIES
# ─────────────────────────────────────────────────────────────
@app.get("/zones/{zone_id}/rainfall")
async def get_zone_rainfall(zone_id: int, db: Session = Depends(get_db)):
    from models import RainfallObservation
    observations = (
        db.query(RainfallObservation)
          .filter(RainfallObservation.zone_id == zone_id)
          .order_by(RainfallObservation.observed_at.asc())
          .limit(30)
          .all()
    )
    if not observations:
        raise HTTPException(status_code=404, detail=f"No rainfall data found for zone {zone_id}")
    return [obs.rainfall_mm for obs in observations]


def _parse_wkt_point(wkt: str) -> Optional[tuple[float, float]]:
    """Parse POINT(lng lat) or SRID=4326;POINT(lng lat) into (lng, lat)."""
    if not wkt:
        return None
    m = re.search(r"POINT\s*\(\s*([\d.-]+)\s+([\d.-]+)\s*\)", wkt)
    if not m:
        return None
    return float(m.group(1)), float(m.group(2))


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return r * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


# ─────────────────────────────────────────────────────────────
# INFRASTRUCTURE IMPACT ANALYSIS
# ─────────────────────────────────────────────────────────────
@app.get("/zones/{zone_id}/impact")
async def get_zone_impact(zone_id: int, db: Session = Depends(get_db)):
    """Finds infrastructure intersecting or near the given terrain zone."""
    from sqlalchemy import text
    from models import TerrainZone, Infrastructure

    if IS_POSTGRES:
        query = text("""
            SELECT i.name, i.type, ST_X(i.geom), ST_Y(i.geom)
            FROM infrastructure i
            JOIN terrain_zones z ON ST_DWithin(i.geom::geography, z.geom::geography, 15000)
            WHERE z.id = :zone_id
        """)
        result = db.execute(query, {"zone_id": zone_id}).fetchall()
        return {
            "zone_id": zone_id,
            "affected_infrastructure": [
                {"name": r[0], "type": r[1], "lng": round(r[2], 6), "lat": round(r[3], 6)}
                for r in result
            ],
        }
    else:
        # BUG-16 FIX: SQLite spatial proximity fallback using WKT centroid + haversine
        zone = db.query(TerrainZone).filter(TerrainZone.id == zone_id).first()
        if not zone:
            return {"zone_id": zone_id, "affected_infrastructure": []}
        coords = re.findall(r"([\d.-]+)\s([\d.-]+)", zone.geom or "")
        if not coords:
            return {"zone_id": zone_id, "affected_infrastructure": []}
        z_lng = sum(float(c[0]) for c in coords) / len(coords)
        z_lat = sum(float(c[1]) for c in coords) / len(coords)

        matched = []
        for item in db.query(Infrastructure).all():
            pt = _parse_wkt_point(item.geom)
            if pt:
                dist = _haversine_km(z_lat, z_lng, pt[1], pt[0])
                if dist <= 100.0:
                    matched.append({
                        "name": item.name,
                        "type": item.type,
                        "lng": round(pt[0], 6),
                        "lat": round(pt[1], 6),
                        "distance_km": round(dist, 1),
                    })
        return {
            "zone_id": zone_id,
            "affected_infrastructure": matched,
        }


# ─────────────────────────────────────────────────────────────
# FIELD REPORTS
# ─────────────────────────────────────────────────────────────
class FieldReportCreate(BaseModel):
    longitude:      float
    latitude:       float
    zone_id:        Optional[Union[int, str]] = None   # null or custom string for arbitrary locations
    reporter_id:    str
    crack_width:    Optional[float] = None
    seepage:        Optional[bool]  = False
    vegetation:     Optional[str]   = None
    notes:          Optional[str]   = None
    photo_data_url: Optional[str]   = None


def _save_photo_data_url(data_url: Optional[str]) -> Optional[str]:
    """BUG-23 FIX: Persist uploaded base64 data URL image to uploads/ and return served path."""
    if not data_url:
        return None
    m = re.match(r"^data:image/(png|jpeg|jpg|webp);base64,(.+)$", data_url, re.IGNORECASE)
    if not m:
        return None
    ext = m.group(1).lower().replace("jpeg", "jpg")
    raw_b64 = m.group(2)
    try:
        img_bytes = base64.b64decode(raw_b64, validate=True)
        if len(img_bytes) > 5 * 1024 * 1024:
            return None
        filename = f"{uuid.uuid4().hex}.{ext}"
        with open(os.path.join(UPLOAD_DIR, filename), "wb") as f:
            f.write(img_bytes)
        return f"/uploads/{filename}"
    except Exception:
        return None


@app.get("/reports")
async def list_field_reports(db: Session = Depends(get_db)):
    """BUG-13 FIX: Return persisted field reports with coordinates for map rendering."""
    from models import FieldReport
    from sqlalchemy import text

    reports = db.query(FieldReport).order_by(FieldReport.reported_at.desc()).limit(100).all()
    results = []
    for r in reports:
        lng, lat = None, None
        if IS_POSTGRES:
            pt = db.execute(
                text("SELECT ST_X(geom), ST_Y(geom) FROM field_reports WHERE id = :id"),
                {"id": r.id}
            ).fetchone()
            if pt:
                lng, lat = round(pt[0], 6), round(pt[1], 6)
        else:
            parsed = _parse_wkt_point(r.geom)
            if parsed:
                lng, lat = round(parsed[0], 6), round(parsed[1], 6)

        if lng is not None and lat is not None:
            results.append({
                "id": str(r.id),
                "zone_id": r.zone_id,
                "lng": lng,
                "lat": lat,
                "reporter_id": r.reporter_id,
                "crack_width": r.crack_width,
                "seepage": r.seepage,
                "vegetation": r.vegetation,
                "notes": r.notes,
                "photo_url": r.photo_url,
                "reported_at": r.reported_at.isoformat() if r.reported_at else None,
            })
    return results


@app.post("/reports")
async def submit_field_report(report: FieldReportCreate, db: Session = Depends(get_db), _auth: bool = Depends(verify_api_key)):
    """Accepts a field report from the mobile/web app."""
    from models import FieldReport, TerrainZone

    db_zone_id: Optional[int] = None
    if report.zone_id is not None and str(report.zone_id).isdigit():
        candidate_id = int(str(report.zone_id))
        zone = db.query(TerrainZone).filter(TerrainZone.id == candidate_id).first()
        if zone:
            db_zone_id = candidate_id

    # BUG-22 FIX: Store plain WKT on SQLite, EWKT on PostGIS
    geom_str = (
        f"SRID=4326;POINT({report.longitude} {report.latitude})"
        if IS_POSTGRES
        else f"POINT({report.longitude} {report.latitude})"
    )

    photo_url = _save_photo_data_url(report.photo_data_url)

    new_report = FieldReport(
        zone_id=db_zone_id,
        geom=geom_str,
        reporter_id=report.reporter_id,
        photo_url=photo_url,
        crack_width=report.crack_width,
        seepage=report.seepage,
        vegetation=report.vegetation,
        notes=report.notes,
        reported_at=datetime.now(timezone.utc),
    )
    db.add(new_report)
    db.commit()
    db.refresh(new_report)
    return {"status": "success", "report_id": str(new_report.id), "photo_url": photo_url}


# ─────────────────────────────────────────────────────────────
# WEBSOCKET: REAL-TIME IOT TELEMETRY
# FIX #7: WebSocket now accepts zone_id and generates sensor
# readings calibrated to the zone's actual terrain properties.
# ─────────────────────────────────────────────────────────────
@app.websocket("/ws/telemetry/{zone_id}")
async def websocket_endpoint(websocket: WebSocket, zone_id: str):
    await websocket.accept()

    # Read optional terrain query params (used for global / custom DEM zones)
    q_slope = websocket.query_params.get("slope")
    q_twi = websocket.query_params.get("twi")

    db = SessionLocal()
    try:
        from models import TerrainZone
        if q_slope is not None and q_twi is not None:
            try:
                slope = float(q_slope)
                twi = float(q_twi)
            except ValueError:
                slope, twi = 10.0, 5.0
        elif zone_id.startswith("global_") or zone_id == "custom":
            slope = 3.0
            twi = 4.5
        elif zone_id.lstrip('-').isdigit():
            zone = db.query(TerrainZone).filter(TerrainZone.id == int(zone_id)).first()
            slope = zone.slope_deg if zone else 35.0
            twi   = zone.twi       if zone else 7.0
        else:
            slope = 50.0
            twi = 10.0
    finally:
        db.close()

    # Calibrate sensor ranges to real terrain
    # Steeper slopes → higher inclinometer readings
    # Higher TWI    → higher soil moisture baseline
    inclinometer_max = max(0.01, slope / 1000)          # e.g., 55° slope → 0.055°/h max
    moisture_baseline = min(80.0, 25.0 + twi * 4.0)     # e.g., TWI=8 → 57% moisture baseline

    node_ids = ["NODE-Alpha (Crest)", "NODE-Beta (Mid-Slope)", "NODE-Gamma (Base)"]
    node_weights = [0.4, 0.4, 0.2]  # NODE-Gamma is offline, rarely sends

    try:
        while True:
            # Simulate NODE-Gamma occasionally going offline (20% chance it sends)
            node = random.choices(node_ids, weights=node_weights)[0]

            sensor_type = random.choice(['Inclinometer', 'Soil Moisture', 'GPS Displacement'])

            if sensor_type == 'Inclinometer':
                val    = f"{random.uniform(0.001, inclinometer_max):.3f}°/h"
                status = "warning" if float(val[:-3]) > inclinometer_max * 0.75 else "normal"
            elif sensor_type == 'Soil Moisture':
                reading = random.gauss(moisture_baseline, 5.0)
                reading = max(10.0, min(99.0, reading))
                val     = f"{reading:.1f}%"
                status  = "warning" if reading > 70.0 else "normal"
            else:  # GPS Displacement
                # Higher slope → more likely to have displacement
                disp_max = max(0.5, slope / 20.0)
                reading  = random.uniform(0.0, disp_max)
                val      = f"{reading:.2f}mm"
                status   = "warning" if reading > disp_max * 0.7 else "normal"

            event = {
                "id":      str(uuid.uuid4()),
                "node_id": node,
                "type":    sensor_type,
                "val":     val,
                "status":  status,
                "time":    "Just now",
            }
            await websocket.send_text(json.dumps(event))
            await asyncio.sleep(4)

    except WebSocketDisconnect:
        print(f"[WS] Client disconnected from zone {zone_id} telemetry feed.")
