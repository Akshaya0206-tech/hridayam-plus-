"""Parses and validates structured digital ECG files (JSON or CSV)."""
import csv
import hashlib
import io
import json
import math
from dataclasses import dataclass
from functools import cached_property

import numpy as np

from app.core.errors import AppError
from app.core.rules import clinical_rules


class EcgFormatError(AppError):
    status, code = 422, "invalid_ecg"


@dataclass
class Ecg:
    signal: np.ndarray  # shape (leads, samples), millivolts
    leads: list[str]
    sampling_rate: int
    device: str | None = None

    @property
    def duration(self) -> float:
        return self.signal.shape[1] / self.sampling_rate

    @cached_property
    def content_hash(self) -> str:
        """Identity of the waveform itself, so CSV and JSON copies match."""
        microvolts = np.rint(self.signal * 1000).astype("<i4")
        return hashlib.sha256(str(self.sampling_rate).encode() + b"|" + microvolts.tobytes()).hexdigest()


def parse(file_name: str, content: bytes) -> Ecg:
    suffix = file_name.lower().rsplit(".", 1)[-1] if "." in file_name else ""
    if suffix in {"pdf", "jpg", "jpeg", "png", "heic", "bmp", "tif", "tiff", "webp"} or content[:4] in (b"%PDF", b"\x89PNG"):
        raise EcgFormatError(
            "A photo or PDF of an ECG cannot be read by the waveform tool. Upload the digital signal as CSV or JSON.",
            code="unsupported_ecg_file", status=415,
        )
    if suffix not in {"json", "csv"}:
        raise EcgFormatError("Upload a digital ECG file in CSV or JSON format.", code="unsupported_ecg_file", status=415)
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise EcgFormatError("The file is not readable text. Export the ECG again as CSV or JSON.")
    meta, columns = _read_json(text) if suffix == "json" else _read_csv(text)
    return _validate(meta, columns)


def _read_json(text: str) -> tuple[dict, dict]:
    try:
        data = json.loads(text)
    except ValueError:
        raise EcgFormatError("The JSON file is damaged or incomplete.")
    if not isinstance(data, dict) or not isinstance(data.get("leads"), dict):
        raise EcgFormatError("The JSON file must contain a 'leads' object with one list per lead.")
    return data, data["leads"]


def _read_csv(text: str) -> tuple[dict, dict]:
    meta, rows = {}, []
    for line in text.splitlines():
        if line.startswith("#"):
            key, _, value = line[1:].partition("=")
            meta[key.strip()] = value.strip()
        elif line.strip():
            rows.append(line)
    table = list(csv.reader(io.StringIO("\n".join(rows))))
    if len(table) < 2:
        raise EcgFormatError("The CSV file contains no ECG samples.")
    header = [h.strip() for h in table[0]]
    if any(len(r) != len(header) for r in table):
        raise EcgFormatError("Some CSV rows have missing or extra values.")
    return meta, {h: [r[i] for r in table[1:]] for i, h in enumerate(header) if h.lower() not in {"time", "t"}}


def _validate(meta: dict, columns: dict) -> Ecg:
    rules = clinical_rules()["ecg"]
    required = rules["required_leads"]
    missing = [lead for lead in required if lead not in columns]
    if missing:
        raise EcgFormatError(
            f"A 12-lead ECG is required. Found {len(columns)} lead(s); missing: {', '.join(missing)}.",
            details={"missing_leads": missing},
        )
    try:
        rate = float(meta.get("sampling_rate"))
    except (TypeError, ValueError):
        raise EcgFormatError("The file does not state its sampling rate (sampling_rate).")
    if rate not in rules["sampling_rates"]:
        raise EcgFormatError(f"Sampling rate must be one of {rules['sampling_rates']} Hz.")
    if str(meta.get("unit", "")).lower() != "mv":
        raise EcgFormatError("The signal unit must be stated as mV.")
    if len({len(columns[lead]) for lead in required if isinstance(columns[lead], list)}) != 1:
        raise EcgFormatError("All 12 leads must have the same number of samples.")
    try:
        signal = np.array([[float(v) for v in columns[lead]] for lead in required], dtype=float)
    except (TypeError, ValueError):
        raise EcgFormatError("The ECG contains values that are not numbers.")
    if not np.isfinite(signal).all():
        raise EcgFormatError("The ECG contains missing or infinite values.")
    if np.abs(signal).max() > 50:
        raise EcgFormatError("Signal values are outside the possible range for mV. Check the unit.")
    duration = signal.shape[1] / rate
    if not rules["minimum_seconds"] <= duration <= rules["maximum_seconds"] or math.isnan(duration):
        raise EcgFormatError(
            f"Recording must last {rules['minimum_seconds']} to {rules['maximum_seconds']} seconds. This one lasts {duration:.1f}."
        )
    device = meta.get("device")
    return Ecg(np.round(signal, 3), list(required), int(rate), str(device)[:80] if device else None)
