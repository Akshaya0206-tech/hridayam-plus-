# API reference

The live, complete reference with request and response fields is at `/api/docs` while the server runs. This page lists every route.

- Base path: `/api/v1`
- Sign in with `POST /auth/login` (`identifier`, `password`), then send `Authorization: Bearer <access_token>`.
- Lists return `items`, `total`, `page` and `page_size`. Send `page` and `page_size`.
- Errors return `{"error": {"code", "message", "details"}}`. A step taken out of order returns 409 with the current status.
- The server checks role and facility on every route. Records outside your facility return 404.
- Times are Indian Standard Time without an offset.

## AI monitoring

| Method | Path |
|---|---|
| POST | `/facilities/{facility_id}/ai` |
| GET | `/monitoring` |

## Appointment booking

| Method | Path |
|---|---|
| GET | `/appointments` |
| POST | `/appointments/{appointment_id}/cancel` |
| POST | `/appointments/{appointment_id}/missed` |
| POST | `/appointments/{appointment_id}/reschedule` |
| POST | `/referrals/{referral_id}/book` |
| GET | `/referrals/{referral_id}/slots` |
| POST | `/referrals/{referral_id}/waitlist` |
| GET | `/slots` |
| PATCH | `/slots/{slot_id}` |

## Audit logs

| Method | Path |
|---|---|
| GET | `/audit-logs` |

## Authentication

| Method | Path |
|---|---|
| GET | `/auth/demo-accounts` |
| POST | `/auth/demo-login` |
| POST | `/auth/login` |
| POST | `/auth/logout` |
| GET | `/auth/me` |
| PATCH | `/auth/me` |
| POST | `/auth/me/password` |

## Capacity management

| Method | Path |
|---|---|
| GET | `/capacity` |
| PUT | `/capacity/policy` |
| DELETE | `/capacity/policy/{echo_facility_id}` |
| POST | `/capacity/simulator` |
| GET | `/capacity/simulator/baseline` |
| GET | `/echo/capacity` |

## Consent

| Method | Path |
|---|---|
| POST | `/screenings` |
| POST | `/screenings/{screening_id}/withdraw` |

## Dashboards

| Method | Path |
|---|---|
| GET | `/dashboards/doctor` |
| GET | `/dashboards/echo` |
| GET | `/dashboards/nurse` |

## Development

| Method | Path |
|---|---|
| POST | `/dev/reset-demo-data` |

## Doctor review

| Method | Path |
|---|---|
| POST | `/screenings/{screening_id}/close` |
| POST | `/screenings/{screening_id}/review` |
| POST | `/screenings/{screening_id}/treatment` |

## ECG inference

| Method | Path |
|---|---|
| GET | `/ecg/model` |

## ECG upload

| Method | Path |
|---|---|
| GET | `/ecg/fixtures` |
| GET | `/ecg/fixtures/{key}/file` |
| GET | `/ecg/recordings` |
| GET | `/ecg/recordings/{ecg_id}/waveform` |
| POST | `/screenings/{screening_id}/ecg` |
| POST | `/screenings/{screening_id}/ecg/demo` |

## Echo results

| Method | Path |
|---|---|
| GET | `/echo-results` |
| PUT | `/referrals/{referral_id}/result` |
| POST | `/referrals/{referral_id}/result/finalise` |
| POST | `/referrals/{referral_id}/result/report` |
| GET | `/referrals/{referral_id}/result/report` |

## Eligibility

| Method | Path |
|---|---|
| GET | `/screenings/allowance` |
| POST | `/screenings/{screening_id}/eligibility` |

## Emergency escalation

| Method | Path |
|---|---|
| GET | `/emergencies` |
| POST | `/screenings/{screening_id}/emergency/resolve` |
| POST | `/screenings/{screening_id}/red-flags` |

## Facility management

| Method | Path |
|---|---|
| GET | `/districts` |
| GET | `/facilities` |
| POST | `/facilities` |
| PATCH | `/facilities/{facility_id}` |
| PUT | `/facilities/{facility_id}/echo-links` |
| PUT | `/facilities/{facility_id}/echo-service` |

## Follow-up tasks

| Method | Path |
|---|---|
| GET | `/follow-ups` |
| GET | `/follow-ups/summary` |
| GET | `/follow-ups/{task_id}` |
| POST | `/follow-ups/{task_id}/actions` |

## Guideline retrieval

| Method | Path |
|---|---|
| GET | `/guidelines/documents` |
| POST | `/guidelines/documents` |
| DELETE | `/guidelines/documents/{document_id}` |
| POST | `/guidelines/draft-referral-note` |
| POST | `/guidelines/search` |

## Integrations

| Method | Path |
|---|---|
| GET | `/integrations` |

## Notifications

| Method | Path |
|---|---|
| GET | `/notifications` |
| POST | `/notifications/read-all` |
| GET | `/notifications/unread-count` |
| POST | `/notifications/{notification_id}/read` |

## Offline synchronisation

| Method | Path |
|---|---|
| POST | `/sync/batch` |
| GET | `/sync/records` |

## Patients

| Method | Path |
|---|---|
| GET | `/patients` |
| GET | `/patients/{patient_id}` |
| PUT | `/patients/{patient_id}/identity` |

## Programme analytics

| Method | Path |
|---|---|
| GET | `/analytics/overview` |
| GET | `/analytics/referrals` |
| GET | `/analytics/screening` |
| GET | `/costs` |
| POST | `/costs/calculate` |
| GET | `/reports/{kind}.csv` |

## Referral management

| Method | Path |
|---|---|
| GET | `/referrals` |
| GET | `/referrals/{referral_id}` |

## Screening

| Method | Path |
|---|---|
| GET | `/config/clinical-rules` |
| GET | `/screenings` |
| GET | `/screenings/phcs` |
| GET | `/screenings/{screening_id}` |
| GET | `/screenings/{screening_id}/doctors` |
| PUT | `/screenings/{screening_id}/assessment` |
| POST | `/screenings/{screening_id}/submit` |

## System

| Method | Path |
|---|---|
| GET | `/health` |
| GET | `/meta` |

## User management

| Method | Path |
|---|---|
| GET | `/roles` |
| GET | `/users` |
| POST | `/users` |
| PATCH | `/users/{user_id}` |
