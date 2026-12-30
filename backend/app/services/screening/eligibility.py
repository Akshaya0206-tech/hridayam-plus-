"""Rule-based eligibility. No AI is involved in deciding who gets an ECG."""
from app.core.rules import clinical_rules, label_for


def assess(age: int, conditions: list[str], symptoms: list[str], remaining_allowance: int) -> dict:
    """
    Symptomatic patients are always eligible: capacity is not even looked at.
    The allowance only limits *additional* screening of people without symptoms.
    """
    rules = clinical_rules()["high_risk"]
    if symptoms:
        names = [label_for("symptoms", s) if s != "other" else "Other relevant symptom" for s in symptoms]
        return {"eligible": True, "category": "symptomatic", "code": "symptomatic",
                "reason": "Symptoms reported: " + "; ".join(names) + ".", "capacity_applied": False}

    risks = [c for c in rules["any_of"] if c in conditions]
    if not risks:
        return {"eligible": False, "category": None, "code": "no_criteria",
                "reason": "No symptoms or listed risk factors. Continue the normal clinical pathway.",
                "capacity_applied": False}
    if age < rules["minimum_age"]:
        return {"eligible": False, "category": None, "code": "below_risk_age",
                "reason": f"High-risk screening without symptoms starts at age {rules['minimum_age']}.",
                "capacity_applied": False}

    risk_text = ", ".join(label_for("history", r) for r in risks)
    if remaining_allowance <= 0:
        return {"eligible": False, "category": None, "code": "allowance_used",
                "reason": f"High-risk ({risk_text}) without symptoms, but today's additional screening allowance is "
                          "used. Recheck on the next working day. If symptoms develop, screen immediately.",
                "capacity_applied": True}
    return {"eligible": True, "category": "high_risk", "code": "high_risk",
            "reason": f"No symptoms, eligible high-risk patient: {risk_text}.", "capacity_applied": True}
