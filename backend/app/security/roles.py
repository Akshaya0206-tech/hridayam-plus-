NURSE = "nurse"
DOCTOR = "medical_officer"
ECHO = "echo_doctor"
ASHA = "asha"
ADMIN = "programme_officer"

ROLE_NAMES = {
    NURSE: "PHC Nurse",
    DOCTOR: "PHC Medical Officer",
    ECHO: "Echo Doctor / Physician",
    ASHA: "ASHA Worker",
    ADMIN: "Programme Officer / Admin",
}
# Which facility types each role may be assigned to (None = programme-wide).
ROLE_FACILITY_TYPES = {NURSE: {"PHC"}, DOCTOR: {"PHC"}, ASHA: {"PHC"}, ECHO: {"CHC", "DH"}, ADMIN: None}
