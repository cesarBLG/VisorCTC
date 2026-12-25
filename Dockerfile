# --- Build the client ---
FROM docker.io/node:alpine AS client-build
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# --- Runtime ---
FROM docker.io/node:alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js numerador.js zonas.js convertSvg.js rutas.js usuarios.js enrutador.js planificador.js horario.js ./
COPY --from=client-build /app/client/dist ./client/dist
USER node
CMD ["node", "server.js"]
