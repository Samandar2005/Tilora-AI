import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { seedScenarios } from '../domain/seedScenarios.js';
import { FileBackedTiloraStore, PrismaTiloraStore, type TiloraStore } from './tiloraStore.js';

/**
 * Opens the data this environment works with: PostgreSQL when `DATABASE_URL` is set, otherwise the
 * local development file. The API and the standalone bot share it, so they see the same learners.
 */
export async function openStore(): Promise<{ store: TiloraStore; close: () => Promise<void> }> {
  if (env.DATABASE_URL.trim()) {
    const prisma = new PrismaClient();
    await prisma.$connect();
    const seeded = await seedScenarios(prisma);
    console.log(`[TiloraStore] PostgreSQL (Prisma) ulandi (${seeded} ssenariy sinxronlandi).`);
    return { store: new PrismaTiloraStore(prisma), close: () => prisma.$disconnect() };
  }

  const monorepoRoot = existsSync(resolve(process.cwd(), 'apps', 'api'))
    ? process.cwd()
    : resolve(process.cwd(), '..', '..');
  const devStorePath = resolve(monorepoRoot, '.data', 'tilora-dev-store.json');
  console.warn(
    `[TiloraStore] DATABASE_URL kiritilmagan — FileBackedTiloraStore (${devStorePath}) rejimida ishlamoqda.`,
  );
  return { store: new FileBackedTiloraStore(devStorePath), close: async () => undefined };
}
