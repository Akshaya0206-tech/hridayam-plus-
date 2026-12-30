"""Generates synthetic 12-lead waveforms. These are drawings of an ECG, not patient data."""
import numpy as np

from app.core.rules import clinical_rules
from app.services.ecg.formats import Ecg

# Per-lead amplitudes (mV) for P, Q, R, S, T.
_SHAPE = {
    "I": (0.08, -0.05, 0.70, -0.12, 0.20), "II": (0.14, -0.07, 1.05, -0.15, 0.30),
    "III": (0.06, -0.05, 0.40, -0.10, 0.12), "aVR": (-0.10, 0.05, -0.85, 0.12, -0.25),
    "aVL": (0.04, -0.04, 0.35, -0.10, 0.08), "aVF": (0.10, -0.05, 0.72, -0.12, 0.20),
    "V1": (0.05, 0.0, 0.20, -0.85, -0.08), "V2": (0.06, 0.0, 0.40, -1.20, 0.35),
    "V3": (0.07, -0.02, 0.80, -0.80, 0.40), "V4": (0.08, -0.06, 1.35, -0.45, 0.42),
    "V5": (0.08, -0.08, 1.25, -0.20, 0.34), "V6": (0.08, -0.08, 0.95, -0.08, 0.26),
}


def generate(seed: int, heart_rate: int = 74, *, wide_qrs: bool = False, poor: bool = False,
             seconds: int = 10, rate: int = 250) -> Ecg:
    rng = np.random.default_rng(seed)
    t = np.arange(seconds * rate) / rate
    beats = np.arange(0.35, seconds + 1, 60 / heart_rate) + rng.normal(0, 0.008, len(np.arange(0.35, seconds + 1, 60 / heart_rate)))
    qrs = 1.8 if wide_qrs else 1.0
    leads = clinical_rules()["ecg"]["required_leads"]
    out = np.zeros((len(leads), len(t)))

    def bump(centre: float, width: float) -> np.ndarray:
        return np.exp(-0.5 * ((t - centre) / width) ** 2)

    for i, lead in enumerate(leads):
        p, q, r, s, tw = _SHAPE[lead]
        if wide_qrs:  # purely visual difference so the demo traces are distinguishable
            r, s, tw = r * 0.75, s * 1.35, -tw * 0.6
        for b in beats:
            out[i] += p * bump(b - 0.17, 0.022) + q * bump(b - 0.028 * qrs, 0.009 * qrs) + r * bump(b, 0.011 * qrs)
            out[i] += s * bump(b + 0.030 * qrs, 0.011 * qrs) + tw * bump(b + 0.27, 0.045)
        out[i] += 0.03 * np.sin(2 * np.pi * 0.25 * t + i) + rng.normal(0, 0.008, len(t))

    if poor:
        for i, lead in enumerate(leads):
            if lead in {"I", "aVL", "V2"}:
                out[i] = 0.0
            elif lead in {"II", "V3", "V4", "V5"}:
                out[i] += rng.normal(0, 0.55, len(t)) + 1.1 * np.sin(2 * np.pi * 50 * t)
    return Ecg(np.round(out, 3), leads, rate, "Synthetic ECG generator")
