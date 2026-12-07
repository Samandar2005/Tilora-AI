import { PrismaClient } from '@prisma/client';
import { seedScenarios } from '../src/domain/seedScenarios.js';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const count = await seedScenarios(prisma);
  console.log(`Seeded ${count} Tilora scenarios cleanly.`);
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
