import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import { env } from './config/env.js';
import { seedScenarios } from './domain/seedScenarios.js';
import { buildApp } from './server.js';
import { QuotaGuard } from './services/quotaGuard.js';
import { InMemoryTiloraStore, PrismaTiloraStore, type TiloraStore } from './store/tiloraStore.js';

async function bootstrap(): Promise<void> {
  let prisma: PrismaClient | null = null;
  let redis: Redis | null = null;
  let store: TiloraStore;

  if (env.DATABASE_URL.trim()) {
    prisma = new PrismaClient();
    await prisma.$connect();
    const seeded = await seedScenarios(prisma);
    store = new PrismaTiloraStore(prisma);
    console.log(`[TiloraAPI] PostgreSQL (Prisma) ulandi (${seeded} ssenariy sinxronlandi).`);
  } else {
    store = new InMemoryTiloraStore();
    console.warn('[TiloraAPI] DATABASE_URL kiritilmagan — InMemoryTiloraStore rejimida ishlamoqda.');
  }

  if (env.REDIS_URL.trim()) {
    redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });
    await redis.ping();
    console.log('[TiloraAPI] Redis kvota himoyasi ulandi.');
  } else {
    console.warn('[TiloraAPI] REDIS_URL kiritilmagan — DB/xotira kvota rejimida ishlamoqda.');
  }

  const quotaGuard = new QuotaGuard(store, redis);
  const app = await buildApp({ store, quotaGuard });

  const shutdown = async () => {
    await app.close();
    if (redis) await redis.quit();
    if (prisma) await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ port: env.PORT, host: env.HOST });
  console.log(`[TiloraAPI] http://${env.HOST}:${env.PORT} da ishga tushdi (@${env.TELEGRAM_BOT_USERNAME})`);
}

bootstrap().catch((err) => {
  console.error('[TiloraAPI] Startup error:', err);
  process.exit(1);
});
