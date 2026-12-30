# Patient workflow

```mermaid
flowchart TD
  draft[Assessment] -->|red flag| emergency[Emergency]
  draft --> eligible[Eligible] --> ecg[ECG recorded] --> review[Awaiting doctor review]
  draft --> ineligible[Not eligible]
  review -->|urgent| emergency
  review -->|repeat| repeat[Repeat ECG] --> ecg
  review -->|no referral| normal[Normal pathway] --> closed[Closed]
  review -->|approve| approved[Referral approved] --> booked[Echo booked]
  booked -->|missed| missed[Appointment missed] --> booked
  booked --> result[Result returned] --> followup[Follow-up] --> closed
  emergency --> closed
```

A patient may also withdraw before the case is closed, except during an emergency. Withdrawal cancels the booking and open follow-up tasks.

| Step | Who | Checks |
|---|---|---|
| Register | Nurse | Consent must be given. The nurse can choose any active PHC, and keeps access to the patients they register |
| Red flags | Nurse | Any red flag stops routine screening and alerts the doctor |
| Eligibility | Nurse | Symptomatic patients always qualify. High-risk patients without symptoms depend on free Echo capacity |
| ECG | Nurse | 12 named leads as CSV or JSON, with a signal quality check |
| Send | Nurse | Must choose a doctor at that PHC. Only that doctor is notified. Other doctors there can still open the case to cover |
| Review | Medical Officer | Going against a flag needs a written reason |
| Booking | Medical Officer, Nurse, Echo Doctor | Only free slots at linked facilities. Also creates the ASHA task |
| Echo result | Echo Doctor | The doctor must confirm the interpretation. A final result cannot be edited |
| Treatment | Medical Officer | Updates the plan and follow-up task |
| Follow-up | ASHA Worker | Works offline |
| Close | Medical Officer | Open follow-up tasks must be complete |

Priority targets for stable patients are P1 within 7 days, P2 within 14 days and P3 within 30 days. They are proposed scheduling goals, not clinical standards.

## Who sees the patient journey

Every login sees the same nine stages: Registration, Screening, ECG recording, Doctor review, Referral approval, Appointment booking, Echo examination, Result return and Follow-up. The server marks a stage done only when a recorded event confirms it (`backend/app/services/screening/stages.py`). **All recorded steps** opens the full list below.

| Login | Where | What is shown |
|---|---|---|
| Nurse, Medical Officer, Echo Doctor | Patient Records, then a patient's name | Every step with details |
| ASHA Worker | My Patients, then a patient | Visit, booking and follow-up steps. No symptoms, AI step or findings |
| Programme Officer | Performance, then Patient Journeys | Every step by screening ID. No patient name or details |
