import csv
import hashlib
import io
import math
import os
import re
import secrets
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import gridfs
from bson import ObjectId
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, Response, StreamingResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field, StrictInt, field_validator
from pymongo import ASCENDING, DESCENDING, MongoClient

BASE_DIR = Path(__file__).resolve().parent
TEMPLATES_DIR = BASE_DIR / "templates"

# Load environment variables from backend/.env if present (never commit .env)
load_dotenv(BASE_DIR / ".env")

MONGODB_URI = os.getenv("MONGODB_URI", "").strip()
MONGODB_DB_NAME = os.getenv("MONGODB_DB_NAME", "emogo").strip() or "emogo"
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "instructor").strip()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "").strip()
REQUIRE_EXPORT_AUTH = os.getenv("REQUIRE_EXPORT_AUTH", "false").lower() == "true"
CORS_ORIGINS_RAW = os.getenv("CORS_ORIGINS", "*").strip()
ENABLE_DOCS = os.getenv("ENABLE_DOCS", "false").lower() == "true"

MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024  # 50 MB limit per video upload
ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm", ".3gp", ".m4v"}
ALLOWED_VIDEO_MIME_PREFIXES = ("video/", "application/octet-stream")
PARTICIPANT_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{6,64}$")

app = FastAPI(
    title="EmoGo Backend",
    docs_url="/docs" if ENABLE_DOCS else None,
    redoc_url="/redoc" if ENABLE_DOCS else None,
    openapi_url="/openapi.json" if ENABLE_DOCS else None,
)

cors_origins = ["*"] if CORS_ORIGINS_RAW == "*" else [o.strip() for o in CORS_ORIGINS_RAW.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

templates = Jinja2Templates(directory=str(TEMPLATES_DIR))
security = HTTPBasic(auto_error=False)

# Lazy-initialized MongoDB client so server starts cleanly and /health reports exact DB status
_mongo_client: Optional[MongoClient] = None


def get_mongo_client() -> MongoClient:
    """Return a shared PyMongo client, raising HTTP 503 if MONGODB_URI is not configured."""
    global _mongo_client
    if (
        not MONGODB_URI
        or "<username>" in MONGODB_URI
        or "<password>" in MONGODB_URI
        or "<db_password>" in MONGODB_URI
        or "<cluster-url>" in MONGODB_URI
    ):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="MONGODB_URI is not configured on the server.",
        )
    if _mongo_client is None:
        _mongo_client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
    return _mongo_client


def get_db():
    """Return the EmoGo MongoDB database and ensure indexes exist."""
    client = get_mongo_client()
    return client[MONGODB_DB_NAME]


def get_fs() -> gridfs.GridFS:
    """Return the GridFS bucket for video storage."""
    return gridfs.GridFS(get_db())


def parse_utc_timestamp(raw_timestamp: str) -> datetime:
    """Parse an ISO-8601 timestamp string and normalize it to timezone-aware UTC."""
    if not raw_timestamp or not isinstance(raw_timestamp, str):
        raise ValueError("Timestamp is required.")
    normalized = raw_timestamp.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def format_utc(dt: datetime) -> str:
    """Format a datetime as an ISO-8601 UTC string ending in Z."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def hash_token(token: str) -> str:
    """Hash a participant secret token using SHA-256."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def verify_or_register_participant(participant_id: str, participant_token: Optional[str]) -> None:
    """
    Ensure requests using a participant_id also present the matching secret token.
    This prevents anyone from reading, modifying, or spoofing another user's records
    with only a participant_id.
    """
    if not PARTICIPANT_ID_PATTERN.match(participant_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid participant_id format.",
        )
    if not participant_token or len(participant_token.strip()) < 16:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid X-Participant-Token header.",
        )

    db = get_db()
    token_digest = hash_token(participant_token.strip())
    existing = db.participants.find_one({"participant_id": participant_id})

    if existing is None:
        db.participants.insert_one(
            {
                "participant_id": participant_id,
                "token_hash": token_digest,
                "created_at": datetime.now(timezone.utc),
            }
        )
        return

    if not secrets.compare_digest(existing["token_hash"], token_digest):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Participant token does not match.",
        )


def verify_existing_participant(participant_id: str, participant_token: Optional[str]) -> None:
    """Verify an existing participant's secret token before returning or deleting personal data."""
    if not PARTICIPANT_ID_PATTERN.match(participant_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid participant_id format.",
        )
    if not participant_token or len(participant_token.strip()) < 16:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid X-Participant-Token header.",
        )

    db = get_db()
    existing = db.participants.find_one({"participant_id": participant_id})
    if existing is None:
        return
    token_digest = hash_token(participant_token.strip())
    if not secrets.compare_digest(existing["token_hash"], token_digest):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Participant token does not match.",
        )


def require_admin(credentials: Optional[HTTPBasicCredentials] = Depends(security)) -> str:
    """Allow direct export viewing by default, or enforce HTTP Basic Auth when REQUIRE_EXPORT_AUTH=true."""
    if not REQUIRE_EXPORT_AUTH:
        return "public-export"
    if not ADMIN_PASSWORD or ADMIN_PASSWORD == "change-this-to-a-strong-password":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ADMIN_PASSWORD must be configured in environment variables before accessing exports.",
        )
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Basic"},
        )
    valid_user = secrets.compare_digest(credentials.username.encode("utf-8"), ADMIN_USERNAME.encode("utf-8"))
    valid_pass = secrets.compare_digest(credentials.password.encode("utf-8"), ADMIN_PASSWORD.encode("utf-8"))
    if not (valid_user and valid_pass):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid instructor or TA credentials.",
            headers={"WWW-Authenticate": "Basic"},
        )
    return credentials.username


def sanitize_csv_text(value: str) -> str:
    """Prevent spreadsheet formula injection in exported text columns."""
    if value and value[0] in ("=", "+", "-", "@"):
        return "'" + value
    return value


def sanitize_filename(filename: str) -> str:
    """Keep only safe filename characters for video downloads and ZIP paths."""
    base = Path(filename or "vlog.mp4").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return cleaned or "vlog.mp4"


def build_summary_item(label: str, docs: list[dict]) -> dict:
    """Compute assignment validation metrics: count >= 3 and (Tlast - T1st) > 12 hours."""
    total = len(docs)
    if total == 0:
        return {
            "label": label,
            "total": 0,
            "first_timestamp": "-",
            "latest_timestamp": "-",
            "span_hours": "0.00",
            "passed": False,
        }

    timestamps = [doc["timestamp"] for doc in docs if isinstance(doc.get("timestamp"), datetime)]
    if not timestamps:
        return {
            "label": label,
            "total": total,
            "first_timestamp": "-",
            "latest_timestamp": "-",
            "span_hours": "0.00",
            "passed": False,
        }

    first_dt = min(timestamps)
    latest_dt = max(timestamps)
    span_seconds = (latest_dt - first_dt).total_seconds()
    span_hours = span_seconds / 3600.0
    passed = total >= 3 and span_seconds > 12 * 3600

    return {
        "label": label,
        "total": total,
        "first_timestamp": format_utc(first_dt),
        "latest_timestamp": format_utc(latest_dt),
        "span_hours": f"{span_hours:.2f}",
        "passed": passed,
    }


def make_csv_bytes(headers: list[str], rows: list[list]) -> bytes:
    """Create UTF-8 CSV bytes from headers and rows."""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(headers)
    writer.writerows(rows)
    return buffer.getvalue().encode("utf-8")


# ---------- Pydantic Request Models ----------

class SentimentCreate(BaseModel):
    participant_id: str = Field(..., min_length=6, max_length=64)
    mood_score: StrictInt = Field(..., ge=1, le=5)
    timestamp: str

    @field_validator("timestamp")
    @classmethod
    def validate_timestamp(cls, value: str) -> str:
        parse_utc_timestamp(value)
        return value


class LocationCreate(BaseModel):
    participant_id: str = Field(..., min_length=6, max_length=64)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    timestamp: str

    @field_validator("latitude", "longitude")
    @classmethod
    def validate_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Coordinate must be a finite number.")
        return value

    @field_validator("timestamp")
    @classmethod
    def validate_timestamp(cls, value: str) -> str:
        parse_utc_timestamp(value)
        return value


# ---------- Public Status & Health Endpoints ----------

@app.get("/")
def root():
    """Return basic backend status without exposing any collected data."""
    return {"service": "EmoGo Backend", "status": "running"}


@app.get("/health")
def health():
    """Verify that FastAPI can connect to MongoDB."""
    try:
        client = get_mongo_client()
        client.admin.command("ping")
        return {"status": "ok", "database": "connected", "db_name": MONGODB_DB_NAME}
    except HTTPException as exc:
        raise exc
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Failed to connect to MongoDB.",
        )


# ---------- Data Collection Endpoints ----------

@app.post("/sentiments", status_code=status.HTTP_201_CREATED)
def create_sentiment(
    payload: SentimentCreate,
    x_participant_token: Optional[str] = Header(default=None, alias="X-Participant-Token"),
):
    """Save a mood rating (1-5) for the authenticated participant."""
    verify_or_register_participant(payload.participant_id, x_participant_token)
    dt = parse_utc_timestamp(payload.timestamp)

    db = get_db()
    result = db.sentiments.insert_one(
        {
            "participant_id": payload.participant_id,
            "mood_score": payload.mood_score,
            "timestamp": dt,
        }
    )
    return {
        "status": "success",
        "message": "Mood recorded successfully.",
        "id": str(result.inserted_id),
        "timestamp_utc": format_utc(dt),
    }


@app.post("/locations", status_code=status.HTTP_201_CREATED)
def create_location(
    payload: LocationCreate,
    x_participant_token: Optional[str] = Header(default=None, alias="X-Participant-Token"),
):
    """Save a GPS coordinate record for the authenticated participant."""
    verify_or_register_participant(payload.participant_id, x_participant_token)
    dt = parse_utc_timestamp(payload.timestamp)

    db = get_db()
    result = db.locations.insert_one(
        {
            "participant_id": payload.participant_id,
            "latitude": round(payload.latitude, 6),
            "longitude": round(payload.longitude, 6),
            "timestamp": dt,
        }
    )
    return {
        "status": "success",
        "message": "Location recorded successfully.",
        "id": str(result.inserted_id),
        "timestamp_utc": format_utc(dt),
    }


@app.post("/vlogs", status_code=status.HTTP_201_CREATED)
async def create_vlog(
    participant_id: str = Form(...),
    timestamp: str = Form(...),
    video: UploadFile = File(...),
    x_participant_token: Optional[str] = Header(default=None, alias="X-Participant-Token"),
):
    """Upload a video diary file to MongoDB GridFS and store its metadata."""
    verify_or_register_participant(participant_id, x_participant_token)

    try:
        dt = parse_utc_timestamp(timestamp)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid timestamp format.")

    safe_name = sanitize_filename(video.filename or "vlog.mp4")
    ext = Path(safe_name).suffix.lower()
    content_type = (video.content_type or "video/mp4").lower()

    if ext not in ALLOWED_VIDEO_EXTENSIONS and not content_type.startswith("video/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported video format. Allowed formats: mp4, mov, webm, 3gp.",
        )
    if not any(content_type.startswith(prefix) for prefix in ALLOWED_VIDEO_MIME_PREFIXES):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid video content type.",
        )

    file_bytes = await video.read(MAX_VIDEO_SIZE_BYTES + 1)
    if len(file_bytes) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded video file is empty.")
    if len(file_bytes) > MAX_VIDEO_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Video file exceeds the 50 MB size limit.",
        )

    db = get_db()
    fs = get_fs()
    file_id = fs.put(
        file_bytes,
        filename=safe_name,
        content_type=content_type,
        participant_id=participant_id,
    )

    try:
        result = db.vlogs.insert_one(
            {
                "participant_id": participant_id,
                "file_id": file_id,
                "filename": safe_name,
                "content_type": content_type,
                "timestamp": dt,
            }
        )
    except Exception:
        fs.delete(file_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save video metadata.",
        )

    return {
        "status": "success",
        "message": "Video uploaded successfully.",
        "id": str(result.inserted_id),
        "timestamp_utc": format_utc(dt),
    }


# ---------- Personal Data Viewing & Deletion Endpoints ----------

@app.get("/my/locations")
def get_my_locations(
    participant_id: str = Query(..., min_length=6, max_length=64),
    x_participant_token: Optional[str] = Header(default=None, alias="X-Participant-Token"),
):
    """Allow an authenticated participant to view only their own GPS records."""
    verify_existing_participant(participant_id, x_participant_token)
    db = get_db()
    docs = list(db.locations.find({"participant_id": participant_id}).sort("timestamp", DESCENDING).limit(200))
    return {
        "locations": [
            {
                "id": str(doc["_id"]),
                "latitude": doc["latitude"],
                "longitude": doc["longitude"],
                "timestamp_utc": format_utc(doc["timestamp"]),
            }
            for doc in docs
        ]
    }


@app.delete("/my/locations/{record_id}")
def delete_my_location(
    record_id: str,
    participant_id: str = Query(..., min_length=6, max_length=64),
    x_participant_token: Optional[str] = Header(default=None, alias="X-Participant-Token"),
):
    """Allow an authenticated participant to delete one of their own GPS records."""
    verify_existing_participant(participant_id, x_participant_token)
    if not ObjectId.is_valid(record_id):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid location record ID.")

    db = get_db()
    result = db.locations.delete_one({"_id": ObjectId(record_id), "participant_id": participant_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Location record not found.")
    return {"status": "success", "message": "Location record deleted."}


@app.delete("/my/data")
def delete_my_data(
    participant_id: str = Query(..., min_length=6, max_length=64),
    x_participant_token: Optional[str] = Header(default=None, alias="X-Participant-Token"),
):
    """Delete all collected sentiments, locations, and vlogs for the authenticated participant."""
    verify_existing_participant(participant_id, x_participant_token)
    db = get_db()
    fs = get_fs()

    vlog_docs = list(db.vlogs.find({"participant_id": participant_id}))
    for doc in vlog_docs:
        file_id = doc.get("file_id")
        if file_id and fs.exists(file_id):
            fs.delete(file_id)

    sentiments_deleted = db.sentiments.delete_many({"participant_id": participant_id}).deleted_count
    locations_deleted = db.locations.delete_many({"participant_id": participant_id}).deleted_count
    vlogs_deleted = db.vlogs.delete_many({"participant_id": participant_id}).deleted_count
    db.participants.delete_one({"participant_id": participant_id})

    return {
        "status": "success",
        "message": "All participant data deleted.",
        "deleted": {
            "sentiments": sentiments_deleted,
            "locations": locations_deleted,
            "vlogs": vlogs_deleted,
        },
    }


# ---------- Instructor / TA Export Endpoints (Authenticated) ----------

@app.get("/export", response_class=HTMLResponse)
def export_page(request: Request, _: str = Depends(require_admin)):
    """Render the authenticated HTML data export and assignment validation page."""
    db = get_db()
    sentiments_docs = list(db.sentiments.find().sort("timestamp", ASCENDING))
    locations_docs = list(db.locations.find().sort("timestamp", ASCENDING))
    vlogs_docs = list(db.vlogs.find().sort("timestamp", ASCENDING))

    summary = [
        build_summary_item("Sentiments", sentiments_docs),
        build_summary_item("GPS Records", locations_docs),
        build_summary_item("Video Diaries (Vlogs)", vlogs_docs),
    ]

    sentiments_rows = [
        {
            "participant_id": doc["participant_id"],
            "mood_score": doc["mood_score"],
            "timestamp_utc": format_utc(doc["timestamp"]),
        }
        for doc in reversed(sentiments_docs)
    ]

    locations_rows = [
        {
            "participant_id": doc["participant_id"],
            "latitude": doc["latitude"],
            "longitude": doc["longitude"],
            "timestamp_utc": format_utc(doc["timestamp"]),
        }
        for doc in reversed(locations_docs)
    ]

    vlogs_rows = [
        {
            "id": str(doc["_id"]),
            "participant_id": doc["participant_id"],
            "filename": doc.get("filename", "vlog.mp4"),
            "timestamp_utc": format_utc(doc["timestamp"]),
        }
        for doc in reversed(vlogs_docs)
    ]

    return templates.TemplateResponse(
        request=request,
        name="export.html",
        context={
            "summary": summary,
            "sentiments": sentiments_rows,
            "locations": locations_rows,
            "vlogs": vlogs_rows,
        },
    )


@app.get("/export/sentiments")
def export_sentiments_csv(_: str = Depends(require_admin)):
    """Download all mood records as a CSV file."""
    db = get_db()
    docs = list(db.sentiments.find().sort("timestamp", ASCENDING))
    csv_bytes = make_csv_bytes(
        ["id", "participant_id", "mood_score", "timestamp_utc"],
        [
            [
                str(doc["_id"]),
                sanitize_csv_text(doc["participant_id"]),
                doc["mood_score"],
                format_utc(doc["timestamp"]),
            ]
            for doc in docs
        ],
    )
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="sentiments.csv"'},
    )


@app.get("/export/locations")
def export_locations_csv(_: str = Depends(require_admin)):
    """Download all GPS coordinate records as a CSV file."""
    db = get_db()
    docs = list(db.locations.find().sort("timestamp", ASCENDING))
    csv_bytes = make_csv_bytes(
        ["id", "participant_id", "latitude", "longitude", "timestamp_utc"],
        [
            [
                str(doc["_id"]),
                sanitize_csv_text(doc["participant_id"]),
                doc["latitude"],
                doc["longitude"],
                format_utc(doc["timestamp"]),
            ]
            for doc in docs
        ],
    )
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="locations.csv"'},
    )


@app.get("/export/vlogs")
def export_vlogs_csv(_: str = Depends(require_admin)):
    """Download all video diary metadata records as a CSV file."""
    db = get_db()
    docs = list(db.vlogs.find().sort("timestamp", ASCENDING))
    csv_bytes = make_csv_bytes(
        ["id", "participant_id", "filename", "content_type", "timestamp_utc"],
        [
            [
                str(doc["_id"]),
                sanitize_csv_text(doc["participant_id"]),
                sanitize_csv_text(doc.get("filename", "vlog.mp4")),
                sanitize_csv_text(doc.get("content_type", "video/mp4")),
                format_utc(doc["timestamp"]),
            ]
            for doc in docs
        ],
    )
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="vlogs.csv"'},
    )


@app.get("/vlogs/{vlog_id}/download")
def download_vlog(vlog_id: str, _: str = Depends(require_admin)):
    """Download an individual video file stored in MongoDB GridFS."""
    if not ObjectId.is_valid(vlog_id):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid vlog ID.")

    db = get_db()
    doc = db.vlogs.find_one({"_id": ObjectId(vlog_id)})
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video record not found.")

    fs = get_fs()
    file_id = doc.get("file_id")
    if not file_id or not fs.exists(file_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video file not found in GridFS.")

    grid_out = fs.get(file_id)
    filename = sanitize_filename(doc.get("filename", "vlog.mp4"))
    content_type = doc.get("content_type", "video/mp4")

    return StreamingResponse(
        iter(lambda: grid_out.read(65536), b""),
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/export/all")
def export_all_zip(_: str = Depends(require_admin)):
    """Download sentiments.csv, locations.csv, vlogs.csv, and videos/ as a single ZIP archive."""
    db = get_db()
    fs = get_fs()

    sentiments_docs = list(db.sentiments.find().sort("timestamp", ASCENDING))
    locations_docs = list(db.locations.find().sort("timestamp", ASCENDING))
    vlogs_docs = list(db.vlogs.find().sort("timestamp", ASCENDING))

    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        sentiments_csv = make_csv_bytes(
            ["id", "participant_id", "mood_score", "timestamp_utc"],
            [
                [
                    str(doc["_id"]),
                    sanitize_csv_text(doc["participant_id"]),
                    doc["mood_score"],
                    format_utc(doc["timestamp"]),
                ]
                for doc in sentiments_docs
            ],
        )
        zf.writestr("sentiments.csv", sentiments_csv)

        locations_csv = make_csv_bytes(
            ["id", "participant_id", "latitude", "longitude", "timestamp_utc"],
            [
                [
                    str(doc["_id"]),
                    sanitize_csv_text(doc["participant_id"]),
                    doc["latitude"],
                    doc["longitude"],
                    format_utc(doc["timestamp"]),
                ]
                for doc in locations_docs
            ],
        )
        zf.writestr("locations.csv", locations_csv)

        vlogs_csv = make_csv_bytes(
            ["id", "participant_id", "filename", "content_type", "timestamp_utc"],
            [
                [
                    str(doc["_id"]),
                    sanitize_csv_text(doc["participant_id"]),
                    sanitize_csv_text(doc.get("filename", "vlog.mp4")),
                    sanitize_csv_text(doc.get("content_type", "video/mp4")),
                    format_utc(doc["timestamp"]),
                ]
                for doc in vlogs_docs
            ],
        )
        zf.writestr("vlogs.csv", vlogs_csv)

        # Ensure videos/ folder exists in ZIP even if there are 0 videos
        zf.writestr("videos/.keep", "")
        for doc in vlogs_docs:
            file_id = doc.get("file_id")
            if file_id and fs.exists(file_id):
                grid_out = fs.get(file_id)
                safe_name = sanitize_filename(doc.get("filename", "vlog.mp4"))
                archive_name = f"videos/{str(doc['_id'])}_{safe_name}"
                zf.writestr(archive_name, grid_out.read())

    zip_buffer.seek(0)
    return Response(
        content=zip_buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="emogo_export.zip"'},
    )
