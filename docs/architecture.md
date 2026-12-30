# Architecture

```
Browser (React)  ->  /api/v1 (FastAPI)  ->  services  ->  SQLite or PostgreSQL
     |                                         |
 offline queue (IndexedDB)              inference adapter: demo | ONNX
```

## Where to change things

Each role can change without touching the others. They meet only at the API and the workflow table.

| To change | Edit |
|---|---|
| A role's pages | `frontend/src/pages/<role>` |
| Who can do which step, and when | `backend/app/services/screening/workflow.py` |
| Symptoms, red flags, eligibility and priority targets | `backend/app/core/clinical_rules.json` |
| The AI model | `backend/app/services/ecg/adapters.py`, or the `HP_ONNX_*` settings |
| Echo capacity rules | `backend/app/services/capacity/engine.py` |
| Government connections | `backend/app/services/integrations/adapters.py` |
| Colours, fonts, spacing | `@theme` in `frontend/src/index.css`. Tailwind's own colours are switched off, so only these exist |
| Shared components | `frontend/src/components` |
| Sidebar, top bar, phone menu | `frontend/src/layouts/AppLayout.tsx` |
| Translations | `frontend/src/locales` |

## Main decisions

**One workflow table.** Every status change goes through `workflow.advance`. It checks the role and current status, then adds a journey event. A step cannot be skipped by calling the API directly.

**The AI cannot act.** An inference is stored next to the ECG and changes no status. Only a Medical Officer can approve a referral. The nurse sees signal quality, not the flag.

**The demonstration adapter does not guess.** It identifies sample files by a hash of the waveform. Unknown ECGs return "no result" and still go to the doctor.

**Capacity limits only extra screening.** It never blocks a symptomatic patient, rejects a referral or changes a threshold.

**The database prevents double booking.** A unique index allows one active appointment per slot, so two simultaneous bookings cannot both succeed.

**Repeated offline sends are safe.** Each action has a reference created on the device. The server applies it once. If the record changed in the meantime, the user sees a conflict instead of a silent overwrite.

**The audit log is append-only.** The application and database triggers both reject changes. Entries hold record IDs and staff names, not patient names.

**Identity is stored separately.** Name, phone and village are in their own table. Analytics never read it.

**Read query results fully before writing.** Use `.all()` on queries. On SQLite, a half-read query makes the next write fail with "database is locked" if another request has just written. `tests/test_screening.py` covers this.

## Connecting a partner model

Set `HP_INFERENCE_ADAPTER=onnx`, `HP_ONNX_MODEL_PATH` and `HP_ONNX_CONFIG_PATH`. The config file states the lead order, sampling rate, input shape, output and threshold. The adapter refuses to run if the model and config do not match. The tests exercise it with a tiny throwaway model, not a clinical one.
