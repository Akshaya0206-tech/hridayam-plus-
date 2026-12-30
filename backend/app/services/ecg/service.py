"""ECG pipeline: format validation -> quality check -> adapter -> stored status."""
import re
from functools import lru_cache
from pathlib import Path

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import NotFound
from app.models import EcgInference, EcgRecording, ModelVersion, Screening, User
from app.services.ecg import quality
from app.services.ecg.adapters import CANNOT_READ, get_adapter, load_fixtures
from app.services.ecg.formats import Ecg, parse

MESSAGES = {
    "flagged": "Possible low-EF pattern identified. Requires Medical Officer review and appropriate confirmatory testing.",
    "not_flagged": "No low-EF pattern found by this tool. This does not rule out heart disease. "
                   "Continue the normal clinical pathway when indicated.",
    "cannot_read": "Cannot read: the ECG signal is unusable or unsupported. Repeat the recording if appropriate.",
    "unavailable": "Clinical model unavailable. No AI result was produced for this ECG. The doctor reviews it as usual.",
    "paused": "AI screening is paused at this facility. The doctor reviews the ECG as usual.",
}


def _path(content_hash: str) -> Path:
    folder = get_settings().storage_dir / "ecg"
    folder.mkdir(parents=True, exist_ok=True)
    return folder / f"{content_hash}.npz"


def store_waveform(ecg: Ecg) -> None:
    path = _path(ecg.content_hash)
    if not path.exists():
        np.savez_compressed(path, signal=np.rint(ecg.signal * 1000).astype(np.int32), rate=ecg.sampling_rate)


def load_waveform(recording: EcgRecording) -> dict:
    path = _path(recording.content_hash)
    if not path.is_file():
        raise NotFound("The stored waveform is missing.")
    with np.load(path) as data:
        signal = data["signal"] / 1000
    return {
        "sampling_rate": recording.sampling_rate,
        "duration_seconds": recording.duration_seconds,
        "leads": {name: [round(float(v), 3) for v in row] for name, row in zip(recording.leads, signal)},
    }


@lru_cache
def read_fixture(key: str) -> tuple[str, Ecg]:
    fixture = load_fixtures().get(key)
    if not fixture:
        raise NotFound("Demonstration ECG not found.")
    return fixture["file"], parse(fixture["file"], fixture["path"].read_bytes())


def current_model_version(db: Session) -> ModelVersion:
    info = get_adapter().info()
    row = db.scalar(select(ModelVersion).where(ModelVersion.version == info.version))
    if not row:
        row = ModelVersion(
            name=info.name, version=info.version, adapter=info.adapter, input_shape=info.input_shape,
            threshold=info.threshold, is_demo=info.is_demo, notes=info.notes,
        )
        db.add(row)
        db.flush()
    return row


def add_recording(db: Session, screening: Screening, user: User, ecg: Ecg, file_name: str, source: str) -> EcgRecording:
    """Stores the recording and runs the pipeline. Does not change the workflow status."""
    store_waveform(ecg)
    check = quality.assess(ecg)
    recording = EcgRecording(
        screening=screening, sequence=len(screening.ecgs) + 1, source=source, content_hash=ecg.content_hash,
        file_name=re.sub(r"[^\w.\- ]", "_", Path(file_name).name)[:160], sampling_rate=ecg.sampling_rate,
        duration_seconds=round(ecg.duration, 2), leads=ecg.leads, device=ecg.device or screening.facility.ecg_device,
        quality_status=check["status"], quality=check, recorded_by=user.id,
    )
    db.add(recording)
    db.flush()
    _infer(db, screening, recording, ecg)
    return recording


def _infer(db: Session, screening: Screening, recording: EcgRecording, ecg: Ecg) -> None:
    version, detail = None, {}
    if not screening.facility.ai_enabled:
        status, outcome = "paused", None
    else:
        version = current_model_version(db)
        if recording.quality_status == "poor":
            status, outcome = "completed", CANNOT_READ
        else:
            prediction = get_adapter().predict(ecg)
            outcome, detail = prediction.outcome, prediction.detail
            status = "completed" if outcome else "unavailable"
    recording.inference = EcgInference(
        ecg_id=recording.id, model_version=version, status=status, outcome=outcome,
        message=MESSAGES[outcome or status], detail=detail or None,
    )
    db.flush()
