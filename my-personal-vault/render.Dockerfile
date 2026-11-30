FROM node:20-alpine AS frontend
WORKDIR /build/frontend
COPY my-personal-vault/frontend/package.json my-personal-vault/frontend/package-lock.json ./
RUN npm ci
COPY my-personal-vault/frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /srv
COPY my-personal-vault/backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY my-personal-vault/backend/app ./app
COPY --from=frontend /build/frontend/dist ./static
RUN useradd -m vault && mkdir -p /data && chown -R vault /data /srv
USER vault
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-10000} --proxy-headers"]
