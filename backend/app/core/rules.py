"""Loads the configurable clinical rule file."""
import json
from functools import lru_cache

from app.core.config import get_settings


@lru_cache
def clinical_rules() -> dict:
    return json.loads(get_settings().clinical_rules_file.read_text(encoding="utf-8"))


def label_for(section: str, key: str) -> str:
    return next((i["label"] for i in clinical_rules()[section] if i["key"] == key), key)
