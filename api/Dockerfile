# Build context: repository root (or a staging dir) containing api/ and packages/deck-model/.
#   docker build -f api/Dockerfile -t outdeck-api:<tag> .
FROM rust:1-bookworm AS design-native
WORKDIR /src
COPY design-core/ design-core/
RUN cargo build --locked --release --manifest-path design-core/Cargo.toml
COPY design-renderer/ design-renderer/
COPY design-export/ design-export/
RUN cargo build --locked --release --manifest-path design-export/Cargo.toml

FROM node:22-bookworm-slim AS base
WORKDIR /app

FROM base AS build
COPY packages/deck-model/package*.json packages/deck-model/
RUN cd packages/deck-model && npm ci
COPY packages/deck-model/tsconfig.json packages/deck-model/
COPY packages/deck-model/src packages/deck-model/src
RUN cd packages/deck-model && npm run build
COPY packages/design-model/package*.json packages/design-model/
RUN cd packages/design-model && npm ci
COPY packages/design-model/tsconfig.json packages/design-model/
COPY packages/design-model/src packages/design-model/src
RUN cd packages/design-model && npm run build
COPY api/package*.json api/
RUN cd api && npm ci --install-links
COPY api/tsconfig.json api/
COPY api/src api/src
RUN cd api && npm run build && npm prune --omit=dev --install-links

FROM base AS production
ARG SOURCE_REVISION=development
LABEL org.opencontainers.image.revision=${SOURCE_REVISION}
ENV NODE_ENV=production
ENV DESIGN_CORE_BIN=/app/bin/design-core
ENV DESIGN_EXPORT_BIN=/app/bin/outdeck-export
ENV DESIGN_FONT_CATALOG_ROOT=/app/design-fonts
ENV DESIGN_GOOGLE_FONT_ROOT=/app/design-google-fonts
ENV DESIGN_FLOWBITE_ROOT=/app/design-illustrations
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 apiuser
WORKDIR /app/api
COPY --from=build /app/api/dist ./dist
COPY --from=build /app/api/node_modules ./node_modules
COPY --from=build /app/api/package.json ./
COPY api/scripts/ ./scripts/
COPY --from=design-native /src/design-core/target/release/design-core /app/bin/design-core
COPY --from=design-native /src/design-export/target/release/outdeck-export /app/bin/outdeck-export
COPY ops/reference-v4/processor/assets/fonts/ /app/design-fonts/
COPY api/assets/design-fonts/ /app/design-google-fonts/
COPY pptx-studio/apps/processor/assets/flowbite/ /app/design-illustrations/assets/flowbite/
USER apiuser
EXPOSE 8084
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8084/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
