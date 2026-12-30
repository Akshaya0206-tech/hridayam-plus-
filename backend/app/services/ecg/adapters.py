"""Replaceable inference adapters.

The clinical workflow only knows `InferenceAdapter.predict`. Swapping the demo
adapter for a partner model is a configuration change (HP_INFERENCE_ADAPTER).
"""
import json
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy.signal import butter, resample_poly, sosfiltfilt

from app.core.config import get_settings
from app.services.ecg.formats import Ecg, parse

FLAGGED, NOT_FLAGGED, CANNOT_READ = "flagged", "not_flagged", "cannot_read"


@dataclass(frozen=True)
class ModelInfo:
    name: str
    version: str
    adapter: str
    is_demo: bool
    available: bool
    input_shape: list | None = None
    threshold: float | None = None
    notes: str = ""


@dataclass(frozen=True)
class Prediction:
    """outcome None means the model cannot serve this input: never guess."""

    outcome: str | None
    detail: dict = field(default_factory=dict)


class InferenceAdapter(ABC):
    @abstractmethod
    def info(self) -> ModelInfo: ...

    @abstractmethod
    def predict(self, ecg: Ecg) -> Prediction: ...


@lru_cache
def load_fixtures() -> dict[str, dict]:
    """Bundled demonstration ECGs: key -> {file, label, outcome, hash, ...}."""
    folder = get_settings().demo_data_dir / "ecg"
    items = {}
    for entry in json.loads((folder / "manifest.json").read_text(encoding="utf-8")):
        path = folder / entry["file"]
        items[entry["key"]] = {**entry, "path": path, "hash": parse(path.name, path.read_bytes()).content_hash}
    return items


class DemoFixtureAdapter(InferenceAdapter):
    """Recognises the bundled synthetic ECGs by content hash. It analyses nothing.

    Any other waveform gets "unavailable" instead of an invented prediction.
    """

    def info(self) -> ModelInfo:
        return ModelInfo(
            name="Demonstration fixture adapter", version="demo-fixture-1.0", adapter="demo", is_demo=True, available=True,
            input_shape=[1, 12, 2500],
            notes="Simulated outputs for bundled synthetic ECGs only. Not a trained model.",
        )

    def predict(self, ecg: Ecg) -> Prediction:
        digest = ecg.content_hash
        for key, fixture in load_fixtures().items():
            if fixture["hash"] == digest and fixture["outcome"] in (FLAGGED, NOT_FLAGGED):
                return Prediction(fixture["outcome"], {"fixture": key, "simulated": True})
        return Prediction(None)


class OnnxAdapter(InferenceAdapter):
    """Runs a partner-supplied 1D CNN. All behaviour comes from its locked config file."""

    REQUIRED = {"name", "version", "sampling_rate", "seconds", "lead_order", "layout", "threshold"}

    def __init__(self, model_path: Path | None, config_path: Path | None):
        self.session, self.config, self.error = None, {}, None
        if not (model_path and config_path and model_path.is_file() and config_path.is_file()):
            self.error = "Model or configuration file not found"
            return
        try:
            import onnxruntime as ort

            self.config = json.loads(config_path.read_text(encoding="utf-8"))
            if missing := self.REQUIRED - self.config.keys():
                raise ValueError(f"Model config is missing: {', '.join(sorted(missing))}")
            if self.config["layout"] not in ("NCL", "NLC"):
                raise ValueError("layout must be NCL or NLC")
            self.session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
        except Exception as exc:  # a broken model must not take the clinic workflow down
            self.session, self.error = None, str(exc)

    def info(self) -> ModelInfo:
        c = self.config
        shape = None
        if self.session:
            samples = int(c["sampling_rate"] * c["seconds"])
            shape = [1, len(c["lead_order"]), samples] if c["layout"] == "NCL" else [1, samples, len(c["lead_order"])]
        return ModelInfo(
            name=c.get("name", "ONNX model"), version=c.get("version", "not-loaded"), adapter="onnx", is_demo=False,
            available=self.session is not None, input_shape=shape, threshold=c.get("threshold"),
            notes=self.error or c.get("notes", "Partner model. Validation status must be confirmed before clinical use."),
        )

    def preprocess(self, ecg: Ecg) -> np.ndarray:
        c = self.config
        x = ecg.signal[[ecg.leads.index(lead) for lead in c["lead_order"]]]
        target = int(c["sampling_rate"])
        if target != ecg.sampling_rate:
            x = resample_poly(x, target, ecg.sampling_rate, axis=1)
        if band := c.get("bandpass_hz"):
            x = sosfiltfilt(butter(3, band, "bandpass", fs=target, output="sos"), x, axis=1)
        n = int(target * c["seconds"])
        x = x[:, :n]
        if x.shape[1] < n:
            x = np.pad(x, ((0, 0), (0, n - x.shape[1])))
        if c.get("normalisation", "none") == "zscore":
            x = (x - x.mean(axis=1, keepdims=True)) / (x.std(axis=1, keepdims=True) + 1e-6)
        x = x if c["layout"] == "NCL" else x.T
        return x[None].astype(np.float32)

    def predict(self, ecg: Ecg) -> Prediction:
        if not self.session:
            return Prediction(None, {"reason": self.error})
        output = self.session.run(None, {self.session.get_inputs()[0].name: self.preprocess(ecg)})[0]
        score = float(np.asarray(output).ravel()[self.config.get("output_index", 0)])
        if not np.isfinite(score):
            return Prediction(None, {"reason": "Model returned an invalid value"})
        threshold = float(self.config["threshold"])
        return Prediction(FLAGGED if score >= threshold else NOT_FLAGGED, {"score": round(score, 4), "threshold": threshold})


@lru_cache
def get_adapter() -> InferenceAdapter:
    s = get_settings()
    if s.inference_adapter == "onnx":
        return OnnxAdapter(s.onnx_model_path, s.onnx_config_path)
    return DemoFixtureAdapter()
