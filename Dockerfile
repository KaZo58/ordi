# Ordi sync server with the web app. See README.md, "Sync with your own server".
#
#   docker compose up -d          (uses docker-compose.yml)

# Debian for the build: some build tools (TypeScript 7) ship no binaries for Alpine.
# The result is the same for every processor type, so it is built once on the native one.
FROM --platform=$BUILDPLATFORM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && mkdir /data

# The server itself has no dependencies, so a small Alpine image is enough.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    DATA_DIR=/data
COPY package.json LICENSE NOTICE ./
COPY server ./server
COPY shared ./shared
# The server shares the rules for deadlines and the texts with the app. Node runs TypeScript directly.
COPY src/types.ts ./src/
COPY src/lib ./src/lib
COPY src/i18n ./src/i18n
COPY --from=build /app/THIRD-PARTY-NOTICES.md ./
COPY --from=build /app/dist ./dist
COPY --from=build --chown=node:node /data /data
USER node
VOLUME ["/data"]
EXPOSE 8080
CMD ["node", "server/index.js"]
