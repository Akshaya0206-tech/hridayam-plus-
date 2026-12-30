# Deployment

This prototype is not approved for real patients. Use these steps for a demonstration server with synthetic data only. Production mode does not load demo accounts or demo patients.

1. Build the frontend: `cd frontend; npm ci; npm run build`.
2. In `backend`, create a Python 3.12 environment and run `pip install -r requirements.txt`.
3. Create `backend/.env`:

   ```
   HP_ENVIRONMENT=production
   HP_SECRET_KEY=<private random value, 32+ characters>
   HP_FRONTEND_DIST=../frontend/dist
   HP_STORAGE_DIR=<folder that is backed up>
   ```

   The server refuses to start in production without a private key.
4. Create the database and first account: `python -m seed.create_admin`. That person registers facilities and staff in the app.
5. Start one process: `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`.
6. Put a reverse proxy with HTTPS in front of it. Offline use needs HTTPS.

For later updates, back up the database and storage folder, then run `python -m alembic upgrade head`.

To show the demo accounts on a private server, keep `HP_ENVIRONMENT=development`, set your own `HP_SECRET_KEY`, and restrict who can reach it. The demo passwords are public.

## PostgreSQL

Install `psycopg[binary]` and set `HP_DATABASE_URL=postgresql+psycopg://...`. The schema was written with PostgreSQL in mind but has not been tested on it. Run the full workflow there before relying on it.

## Before any clinical use

- Clinical validation and regulatory review of the model and workflow
- Clinical approval of every rule in `clinical_rules.json`
- Independent security testing and a data protection review
- Encrypted device storage and managed phones
- Shared sign-in limits, monitoring, backups and a tested restore
- Reviewed translations and signed agreements for government connections
