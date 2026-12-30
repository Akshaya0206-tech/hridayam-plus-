"""Pure planning arithmetic. Nothing here reads or writes operational data."""

# Scenario assumptions from the case proposal. Prevalence, sensitivity and
# specificity are planning inputs chosen so the baseline reproduces the
# proposal's 1,543 and 1,672 daily Echo figures. They are not measured results.
BASELINE = {
    "phcs": 1000,
    "screenings_per_phc": 8,
    "echo_capacity": 2000,
    "prevalence": 0.0693,
    "sensitivity": 0.863,
    "specificity": 0.857,
    "audit_fraction": 0.02,
}


def simulate(phcs: int, screenings_per_phc: float, echo_capacity: int, prevalence: float,
             sensitivity: float, specificity: float, audit_fraction: float) -> dict:
    screened = phcs * screenings_per_phc
    low_ef = screened * prevalence
    tp, fn = low_ef * sensitivity, low_ef * (1 - sensitivity)
    fp, tn = (screened - low_ef) * (1 - specificity), (screened - low_ef) * specificity
    flagged = tp + fp
    audit = (fn + tn) * audit_fraction
    demand = flagged + audit
    return {
        "simulated": True,
        "screened": round(screened),
        "true_positives": round(tp), "false_positives": round(fp),
        "false_negatives": round(fn), "true_negatives": round(tn),
        "flagged": round(flagged), "flag_rate": flagged / screened if screened else 0,
        "audit_echos": round(audit), "echo_demand": round(demand), "echo_capacity": echo_capacity,
        "utilisation": demand / echo_capacity if echo_capacity else None,
        "shortage": max(0, round(demand) - echo_capacity), "spare": max(0, echo_capacity - round(demand)),
    }
