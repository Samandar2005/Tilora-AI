FROM node:22-alpine AS builder

WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json

RUN npm ci --workspace=@tilora/api --include-workspace-root

COPY apps/api ./apps/api
RUN npm --workspace=@tilora/api run prisma:generate && npm --workspace=@tilora/api run build

FROM node:22-alpine AS runner
WORKDIR /app/apps/api

RUN apk add --no-cache ffmpeg

ENV NODE_ENV=production
COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/apps/api/package.json ./package.json
COPY --from=builder /app/apps/api/prisma ./prisma
COPY --from=builder /app/apps/api/dist ./dist

EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy --schema=prisma/schema.prisma && node dist/index.js"]
