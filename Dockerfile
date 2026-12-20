FROM node:22-bookworm-slim

# Minimal runtime deps for ffmpeg (optional fallback / pre-encoding) and node-datachannel TLS/native support
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts || npm install --omit=dev

COPY dist ./dist
COPY scripts ./scripts
COPY media ./media
COPY THIRD_PARTY_NOTICES.md LICENSE ./

ENV NODE_ENV=production
ENV PORT=3000

CMD ["node", "--max-old-space-size=384", "--optimize-for-size", "--expose-gc", "dist/server.js"]
