# My Personal Vault

Private document locker and payment manager built with React, FastAPI, and PostgreSQL.

## Deploy a free demo on Render

1. Push this repository to GitHub, including `render.yaml` and `my-personal-vault/render.Dockerfile`.
2. In Render, choose **New → Blueprint**, connect the GitHub repository, and select this repository. Render reads `render.yaml` and creates the web service and PostgreSQL database.
3. Enter a strong, unique value for `BACKUP_PASSPHRASE` when prompted, then deploy.
4. Open the generated `*.onrender.com` URL and create your owner account promptly.

This free configuration is for a demo only. Render free web services can sleep and have ephemeral filesystems, so uploaded files can disappear after a restart or redeploy. The free PostgreSQL database expires after 30 days. Use synthetic data until you move to persistent paid storage and have verified backups. [Render free plan limitations](https://render.com/docs/free)

## Deploy with Docker Compose

1. From the repository root, create the runtime configuration:

   ```sh
   cp my-personal-vault/.env.example my-personal-vault/.env
   cp my-personal-vault/backend/.env.example my-personal-vault/backend/.env
   ```

2. Generate unique secrets and set them in those files. Set `DOMAIN` to the public DNS name pointing to your server. Use `localhost` only for a local trial.
3. From `my-personal-vault/`, start the services:

   ```sh
   docker compose up -d --build
   ```

4. Visit `https://YOUR_DOMAIN`. Create the owner account immediately. Registration closes after the first account is created.
5. Back up both the PostgreSQL volume and `/data` volume. Also keep the `BACKUP_PASSPHRASE` somewhere safe; encrypted vault backups cannot be restored without it.

Ports 80 and 443 must reach the server for Caddy to issue and renew a certificate. Keep `.env` files private and do not commit them.

## Development

See [the project README](my-personal-vault/README.md) for local development instructions and security notes.
