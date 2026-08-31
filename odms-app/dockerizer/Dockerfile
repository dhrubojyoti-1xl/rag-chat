# ─── Build stage ──────────────────────────────────────────────────────────────
# node:20-slim is much smaller than full node:20 (faster pull, less overhead).
FROM node:20-slim AS build
WORKDIR /app

# Accept backend API URL as a build argument (baked into the Vite bundle).
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL

# Bound the Node heap during the Vite/Rollup build so it can't balloon and get
# OOM-killed by the kernel (which takes the whole test server down). Tune via
# --build-arg NODE_BUILD_MEMORY=<MB> to match the server's available RAM.
ARG NODE_BUILD_MEMORY=2048
ENV NODE_OPTIONS=--max-old-space-size=$NODE_BUILD_MEMORY

# Install deps from the lockfile — faster & reproducible vs `npm install`,
# and skip the slow audit/fund steps that ran on every deploy.
COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# ─── Production stage ────────────────────────────────────────────────────────
FROM nginx:stable AS production
COPY --from=build /app/dist /usr/share/nginx/html
COPY ./dockerizer/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
