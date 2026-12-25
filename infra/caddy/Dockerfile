# The site, built, inside the web server that gives it out
FROM node:22-alpine AS site
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/tma-web/package.json ./apps/tma-web/package.json
RUN npm ci --workspace=@tilora/tma-web --include-workspace-root --no-audit --no-fund
COPY apps/tma-web ./apps/tma-web
# No VITE_API_BASE_URL: the API is on the same address. Types are checked before a push; the tests need
# files of the API, which are not here
RUN cd apps/tma-web && npx vite build

FROM caddy:2-alpine
COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=site /app/apps/tma-web/dist /srv
