FROM node:22-alpine AS builder

# Prisma chooses its engine by the OpenSSL it finds
RUN apk add --no-cache openssl

WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json

RUN npm ci --workspace=@tilora/api --include-workspace-root --no-audit --no-fund

COPY apps/api ./apps/api
RUN npm --workspace=@tilora/api run prisma:generate && npm --workspace=@tilora/api run build

FROM node:22-alpine AS runner
WORKDIR /app/apps/api

RUN apk add --no-cache ffmpeg openssl

ENV NODE_ENV=production
# News about npm itself would stand among the errors
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/apps/api/package.json ./package.json
COPY --from=builder /app/apps/api/prisma ./prisma
COPY --from=builder /app/apps/api/dist ./dist

USER node
EXPOSE 3000
# `exec`: the server itself gets the signal to stop, and can end what it is doing
CMD ["sh", "-c", "npx prisma migrate deploy --schema=prisma/schema.prisma && exec node dist/index.js"]
