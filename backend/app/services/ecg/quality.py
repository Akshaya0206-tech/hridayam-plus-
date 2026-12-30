"""Signal-quality gate that runs before any inference adapter."""
import numpy as np
from scipy.signal import welch

from app.services.ecg.formats import Ecg

MAX_BAD_LEADS = 2


def assess(ecg: Ecg) -> dict:
    leads = {}
    for name, x in zip(ecg.leads, ecg.signal):
        issues = []
        if x.std() < 0.015 or np.mean(np.diff(x) == 0) > 0.8:
            issues.append("No signal (lead off)")
        else:
            freq, power = welch(x - x.mean(), ecg.sampling_rate, nperseg=min(len(x), ecg.sampling_rate * 2))
            total = power[freq >= 0.5].sum() or 1.0
            if power[freq > 40].sum() / total > 0.25:
                issues.append("Muscle or electrical noise")
            wander = power[freq < 0.5].sum() / power.sum()
            if wander > 0.7:
                issues.append("Unstable baseline")
        if np.mean(np.abs(x) > 4.9) > 0.01:
            issues.append("Signal clipped")
        leads[name] = issues
    bad = [name for name, issues in leads.items() if issues]
    return {
        "status": "poor" if len(bad) > MAX_BAD_LEADS else "good",
        "bad_leads": bad,
        "lead_issues": {k: v for k, v in leads.items() if v},
    }
