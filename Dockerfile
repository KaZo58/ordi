# Ordi sync server with the web app. See README.md, "Sync with your own server".
#
#   docker compose up -d          (uses docker-compose.yml)

# Debian for the build: some build tools (TypeScript 7) ship no binaries for Alpine.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# The server itself has no dependencies, so a small Alpine image is enough.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    DATA_DIR=/data
COPY package.json ./
COPY server ./server
COPY shared ./shared
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
CMD ["node", "server/index.js"]
