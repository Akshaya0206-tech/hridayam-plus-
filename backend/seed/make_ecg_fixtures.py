"""Regenerates demo-data/ecg. Run: python -m seed.make_ecg_fixtures"""
import json

from app.core.config import get_settings
from app.services.ecg.synthetic import generate

FIXTURES = [
    ("flagged_a", "flagged_a.json", "Flagged ECG (sample A)", "flagged", dict(seed=11, heart_rate=82, wide_qrs=True)),
    ("flagged_b", "flagged_b.csv", "Flagged ECG (sample B)", "flagged", dict(seed=12, heart_rate=91, wide_qrs=True)),
    ("not_flagged_a", "not_flagged_a.json", "Not-flagged ECG (sample A)", "not_flagged", dict(seed=21, heart_rate=72)),
    ("not_flagged_b", "not_flagged_b.csv", "Not-flagged ECG (sample B)", "not_flagged", dict(seed=22, heart_rate=66)),
    ("poor_quality", "poor_quality.json", "Poor-quality ECG", "cannot_read", dict(seed=31, heart_rate=78, poor=True)),
    ("unknown_valid", "unknown_valid.csv", "Valid ECG with no simulated result", "unavailable", dict(seed=41, heart_rate=76)),
]


def as_json(ecg) -> str:
    return json.dumps({
        "format": "hridayam-ecg-v1", "synthetic": True, "sampling_rate": ecg.sampling_rate, "unit": "mV",
        "device": ecg.device, "leads": {n: row.tolist() for n, row in zip(ecg.leads, ecg.signal)},
    }, separators=(",", ":"))


def as_csv(ecg) -> str:
    head = [f"# sampling_rate={ecg.sampling_rate}", "# unit=mV", f"# device={ecg.device}", "# synthetic=true", ",".join(ecg.leads)]
    return "\n".join(head + [",".join(f"{v:.3f}" for v in row) for row in ecg.signal.T]) + "\n"


def main():
    folder = get_settings().demo_data_dir / "ecg"
    folder.mkdir(parents=True, exist_ok=True)
    manifest = []
    for key, file, label, outcome, args in FIXTURES:
        ecg = generate(**args)
        (folder / file).write_text(as_json(ecg) if file.endswith("json") else as_csv(ecg), encoding="utf-8", newline="\n")
        manifest.append({"key": key, "file": file, "label": label, "outcome": outcome})
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    bad = generate(seed=51)
    text = json.loads(as_json(bad))
    for lead in ("V4", "V5", "V6"):
        del text["leads"][lead]
    (folder / "invalid_missing_leads.json").write_text(json.dumps(text, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
