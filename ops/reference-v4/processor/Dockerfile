# ============================================================================
# Stage 1: Build TypeScript source code
# ============================================================================
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build

# ============================================================================
# Stage 2: Production Runner with LibreOffice, Poppler & Fonts
# ============================================================================
FROM node:22-bookworm-slim AS runner
ARG SOURCE_REVISION=development
LABEL org.opencontainers.image.revision=${SOURCE_REVISION}

ENV DEBIAN_FRONTEND=noninteractive
ENV NODE_ENV=production
ENV DATA_ROOT=/data
ENV PORT=5000

# Install LibreOffice, Poppler-utils (pdftoppm), Fonts and ZIP tools
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libreoffice \
        libreoffice-impress \
        poppler-utils \
        librsvg2-bin \
        ca-certificates \
        fonts-liberation \
        fonts-dejavu \
        unzip \
        zip \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package descriptors and install production-only dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy compiled JavaScript output from builder stage
COPY --from=builder /app/dist ./dist
COPY assets/ ./assets/
COPY assets/fonts/*.ttf /usr/local/share/fonts/truetype/outdeck/
COPY assets/fonts/*.txt /usr/local/share/fonts/truetype/outdeck/
RUN rm -f /usr/local/share/fonts/truetype/outdeck/Manrope-Variable.ttf /usr/local/share/fonts/truetype/outdeck/Montserrat-Variable.ttf && chmod -R a+rX /app/assets /usr/local/share/fonts/truetype/outdeck && fc-cache -f /usr/local/share/fonts/truetype/outdeck \
    && fc-match 'Anton' | grep -q 'Anton' \
    && fc-match 'DM Serif Display' | grep -q 'DM Serif Display' \
    && fc-match 'Manrope' | grep -q 'Manrope' \
    && fc-match 'Poppins' | grep -q 'Poppins' \
    && fc-match 'Montserrat' | grep -q 'Montserrat' \
    && fc-match 'Barlow Condensed' | grep -q 'Barlow Condensed'

# Create dedicated non-root user and prepare /data volume permissions
RUN groupadd --gid 1001 processor \
    && useradd \
        --uid 1001 \
        --gid 1001 \
        --create-home \
        --shell /usr/sbin/nologin \
        processor \
    && mkdir -p /data/assets /data/scratch /data/generated \
    && chown -R processor:processor /app /data

USER processor

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
