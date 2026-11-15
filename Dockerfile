# --- Build the React client --------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
COPY e2e/package.json e2e/
RUN npm ci --workspace client --include-workspace-root
COPY client client
RUN npm run build --workspace client

# --- Runtime: Node server (runs TypeScript directly) + built client ------------------------
FROM node:22-alpine
ENV NODE_ENV=production PORT=3000 DB_PATH=/data/chat.db CLIENT_DIST=/app/client/dist
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
COPY e2e/package.json e2e/
RUN npm ci --omit=dev --workspace server && npm cache clean --force
COPY server/src server/src
COPY --from=build /app/client/dist client/dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO- http://localhost:3000/health || exit 1
# JWT_SECRET (32+ characters) is required in production.
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.ts"]
