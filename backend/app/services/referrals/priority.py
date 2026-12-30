"""Rule-based priority suggestion. The Medical Officer always sets the final value."""
from datetime import date, timedelta

from app.core.rules import clinical_rules


def suggest(conditions: list[str], symptoms: list[str]) -> dict:
    present = set(conditions) | set(symptoms)
    for rule in clinical_rules()["priority"]:
        any_of = rule.get("any_of")
        if set(rule.get("all_of", [])) <= present and (not any_of or present & set(any_of)):
            return {"priority": rule["priority"], "reason": rule["reason"]}
    return {"priority": "P3", "reason": "Default"}


def target_date(priority: str, start: date) -> date:
    return start + timedelta(days=clinical_rules()["priority_targets_days"][priority])
