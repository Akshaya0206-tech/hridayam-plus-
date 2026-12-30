---
title: Hridayam Pulse Application Workflow Guide
publisher: Team DADA (internal prototype document, not a clinical guideline)
kind: application_guide
---
# Page 1: Purpose and core principle
Hridayam Pulse is a demonstration prototype for early screening of reduced heart pumping ability. The core principle is: AI flags, doctor decides, Echo confirms, treatment begins. The tool never makes a diagnosis and never creates a referral by itself.

# Page 2: Consent and who can be screened
Consent must be recorded before any screening data is saved. Patients under 18 are excluded from the AI screening pathway. Adults with symptoms are always eligible for assessment. Adults without symptoms may be screened when they have a listed risk factor and the PHC has additional high-risk screening allowance left for the day.

# Page 3: Emergency red flags
If a red flag is present, routine AI screening stops at once and the Medical Officer is alerted for urgent clinical assessment. The patient is not placed in the routine Echo waiting queue. The red-flag list in the prototype is a demonstration list and needs clinician approval before real use.

# Page 4: ECG recording and signal quality
The ECG must be a digital 12-lead recording in CSV or JSON format lasting 8 to 60 seconds. Photographs and PDF files cannot be analysed. When signal quality is poor the result is "Cannot read". Check electrode contact, ask the patient to lie still and repeat the ECG recording.

# Page 5: Meaning of the AI screening result
There are three results: flagged, not flagged and cannot read. Flagged means a possible low-EF pattern that needs Medical Officer review and confirmatory testing. Not flagged does not rule out heart disease, and the normal clinical pathway continues when indicated. In this prototype all AI results are simulated.

# Page 6: Doctor review and override
The Medical Officer can approve an Echo referral, continue the normal clinical pathway, request a repeat ECG or escalate for urgent assessment. The doctor may override the AI suggestion in either direction. A written reason is required for every override.

# Page 7: Referral priority and Echo booking
The proposed scheduling targets for stable patients are P1 within 7 days, P2 within 14 days and P3 within 30 days. The Medical Officer confirms the priority. Book the Echo appointment before the patient leaves the PHC. These targets must never delay emergency assessment.

# Page 8: Missed appointments and ASHA follow-up
When an Echo appointment is missed, the ASHA worker receives a task to contact the patient, record the reason and ask for a new date. ASHA workers can record contact, reminders, transport difficulty and completion. They cannot change AI results, diagnoses or referrals.

# Page 9: Echo result and closing the journey
The Echo physician enters the measured EF, findings and a clinician-confirmed interpretation. The finalised result returns to the referring PHC. The Medical Officer records the treatment plan or next action, the ASHA worker completes follow-up, and the Medical Officer closes the patient journey.

# Page 10: Pausing AI screening
A Programme Officer can pause AI at a facility and must give a reason. Pausing AI does not stop clinical care: ECGs can still be recorded and doctors can still refer patients.
