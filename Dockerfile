ARG BASE_IMAGES=docker.io/library

# The Astro output is static, so build it on the runner's native architecture.
FROM --platform=$BUILDPLATFORM ${BASE_IMAGES}/node:24-alpine AS build

WORKDIR /app

# Install pnpm
RUN npm install -g pnpm@latest-11

# Copy dependency files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Install dependencies
RUN pnpm install --frozen-lockfile

# Copy rest of the project
COPY . .

# Build the app
RUN pnpm run build

FROM ${BASE_IMAGES}/caddy:2-alpine AS caddy

FROM ${BASE_IMAGES}/node:24-bookworm-slim

LABEL org.opencontainers.image.title="Moodist" \
      org.opencontainers.image.description="Ambient sound mixing and LAN speaker playback" \
      org.opencontainers.image.source="https://github.com/MaxMicron/moodist-sleep" \
      org.opencontainers.image.licenses="MIT"

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3-venv tini \
    && python3 -m venv /opt/moodist \
    && rm -rf /var/lib/apt/lists/*
ENV PATH="/opt/moodist/bin:${PATH}" \
    MOODIST_API_BIND=127.0.0.1 \
    MOODIST_API_PORT=18090 \
    MOODIST_API_UPSTREAM=127.0.0.1:18090
WORKDIR /app

COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY server/requirements.txt ./server/
RUN pip install --no-cache-dir -r server/requirements.txt
COPY server/library.mjs server/library.py server/mix.mjs server/sleep.mjs server/speakers.mjs server/lan-speakers.py server/run.mjs ./server/
COPY ./Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /var/www/html
ENV MOODIST_PUBLIC_DIR=/var/www/html

EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini", "-g", "--"]
CMD ["node", "server/run.mjs"]
