"""Editable cost scenario. Every figure is a proposed estimate, not spending."""

CRORE = 10_000_000

# Totals come from the case proposal.
STAGES = [
    {"key": "approvals", "name": "Approvals and validation", "budget_crore": 5.31},
    {"key": "pilot", "name": "One-district pilot", "budget_crore": None,
     "note": "The proposal does not state a separate budget for this stage."},
    {"key": "phc_250", "name": "Expansion to 250 PHCs", "budget_crore": 15.33},
    {"key": "phc_1000", "name": "Expansion to 1,000 PHCs", "budget_crore": 49.39},
]
PROPOSED_ANNUAL_CRORE = 36.94

# The proposal gives only the annual total. These unit costs are illustrative
# placeholders calibrated to add up to it, so that planners can edit them.
DEFAULTS = {
    "phcs": 1000, "working_days": 300, "ecgs_per_phc_day": 8, "echos_per_day": 1672, "follow_ups_per_day": 1543,
    "echo_unit_cost": 400, "ecg_consumable_cost": 15, "ai_cost_per_ecg": 15, "asha_cost_per_follow_up": 100,
    "training_per_phc": 15000, "equipment_per_phc": 20000, "administration_annual": 15500000,
}


def calculate(a: dict) -> dict:
    ecgs = a["phcs"] * a["ecgs_per_phc_day"] * a["working_days"]
    lines = [
        ("Echo examinations", a["echos_per_day"] * a["working_days"] * a["echo_unit_cost"]),
        ("ECG consumables", ecgs * a["ecg_consumable_cost"]),
        ("AI software", ecgs * a["ai_cost_per_ecg"]),
        ("ASHA follow-up", a["follow_ups_per_day"] * a["working_days"] * a["asha_cost_per_follow_up"]),
        ("Training", a["phcs"] * a["training_per_phc"]),
        ("Equipment upkeep", a["phcs"] * a["equipment_per_phc"]),
        ("Programme administration", a["administration_annual"]),
    ]
    total = sum(v for _, v in lines)
    return {
        "estimate": True,
        "lines": [{"name": n, "amount": v, "crore": round(v / CRORE, 2)} for n, v in lines],
        "total_crore": round(total / CRORE, 2),
        "proposed_total_crore": PROPOSED_ANNUAL_CRORE,
        "per_ecg_screening": round(total / ecgs, 2) if ecgs else None,
    }
