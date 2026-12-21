# My Personal Vault

Private document locker and payment manager. React + TypeScript + Tailwind PWA, FastAPI, PostgreSQL.

## Deploy (home server or VPS)
From this directory, copy `.env.example` to `.env` and `backend/.env.example` to `backend/.env`. Replace every `replace-...` value with a unique, randomly generated secret; never deploy the sample values. Set `DOMAIN` to a hostname whose DNS points to the server (use `localhost` only for a local trial).

Run `docker compose up -d --build`. Caddy obtains HTTPS automatically when DNS is correct and ports 80/443 are reachable. Create the owner account immediately after the first startup; registration closes after the first account is created. Keep both env files private.

On Android, open the site in Chrome and choose **Install app** or **Add to Home screen** from the menu.

## Develop
Backend: `cd backend && pip install -r requirements.txt` and set env vars from `.env.example`.
Frontend: `cd frontend && npm install && npm run dev` (proxies /api to localhost:8000).

## Security notes
- Files are stored per user under random names on a private volume and served only through authenticated endpoints.
- Back up the `.vault` files AND remember BACKUP_PASSPHRASE. Keep copies off the server.
- PIN, biometric prompt, and auto-lock are convenience gates in the browser; the active bearer token remains in browser storage. They are not a replacement for signing out or securing the device.
- Password reset: POST /api/auth/reset-password with your email and RESET_SECRET (only you hold it).
- Schema is created on startup. Add Alembic before changing the schema later.

## Clients, dues and SMS reminders
- Open **Clients** from the app menu to add clients and track billed and received amounts.
- Schedule one-time or repeating reminders. At the due time, choose SMS or WhatsApp to open the phone app with the message ready, then send it there. WhatsApp is manual; it does not send automatically.
- Automatic SMS is optional and requires Twilio credentials in the hosting environment (`SMS_PROVIDER=twilio`, `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM`). It stays disabled by default.
- Client records, entries and reminders are included in encrypted backups. On Render Free, scheduled reminders may run late while the service is asleep.

## Website service requests
- The Adv. Chandan Dubey website posts client requests and document uploads to `/api/public/service-requests` on this vault. Requests are stored under the vault owner's account; files are only downloadable after admin sign-in.
- In the vault, open **Clients → Website service requests** to review requests and download individual files, or use **Download CSV** for the request register.
- Add the website origin to `CORS_ORIGINS` in the hosting environment (for GitHub Pages this is normally `https://atuld-123.github.io`; include any custom domain too), then redeploy the vault backend. Public uploads are rate limited and accept up to 10 supported files per request, subject to the configured per-file size limit.
