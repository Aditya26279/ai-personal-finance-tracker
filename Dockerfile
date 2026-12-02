FROM node:22-bookworm-slim AS frontend
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY frontend frontend
RUN npm run build

FROM python:3.13-slim AS app
WORKDIR /app
ENV PYTHONUNBUFFERED=1 MODEL_DIR=/data/model
RUN useradd --create-home --uid 10001 finwise && mkdir -p /data/model && chown -R finwise /data /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --chown=finwise backend backend
COPY --chown=finwise data data
COPY --chown=finwise alembic.ini .
COPY --chown=finwise migrations migrations
COPY --from=frontend --chown=finwise /src/dist dist
USER finwise
EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn backend.main:app --host 0.0.0.0 --port 8000"]

