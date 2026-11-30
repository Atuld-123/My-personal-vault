# My Personal Vault

Private document locker and payment manager. React + TypeScript + Tailwind PWA, FastAPI, PostgreSQL.

## Deploy (home server or VPS)
1. `cp .env.example .env` (set DB_PASSWORD and DOMAIN) and `cp backend/.env.example backend/.env` (set the three secrets).
2. `docker compose up -d --build`
3. Open `https://YOUR_DOMAIN` (Caddy gets the HTTPS certificate automatically; DNS must point at the server and ports 80/443 must be open). For a local trial use `DOMAIN=localhost` and accept the local certificate.
4. Create the owner account on the first screen ("First time? Create the owner account"). Registration closes afterwards.
5. On your Android phone open the site in Chrome, then menu > "Install app" / "Add to Home screen".

## Develop
Backend: `cd backend && pip install -r requirements.txt` and set env vars from `.env.example`.
Frontend: `cd frontend && npm install && npm run dev` (proxies /api to localhost:8000).

## Security notes
- Files are stored per user under random names on a private volume and served only through authenticated endpoints.
- Back up the `.vault` files AND remember BACKUP_PASSPHRASE. Keep copies off the server.
- PIN / biometric / auto-lock protect the app on the device. Biometric uses the phone's WebAuthn platform authenticator and needs HTTPS.
- Password reset: POST /api/auth/reset-password with your email and RESET_SECRET (only you hold it).
- Schema is created on startup. Add Alembic before changing the schema later.
