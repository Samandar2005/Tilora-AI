import type { PrismaClient } from '@prisma/client';
import { SCENARIO_SEEDS } from './scenarios.js';

/**
 * Idempotently upserts Tilora's 14 hyper-localized Uzbekistan scenarios.
 */
export async function seedScenarios(prisma: PrismaClient): Promise<number> {
  for (const item of SCENARIO_SEEDS) {
    await prisma.scenario.upsert({
      where: { slug: item.slug },
      create: {
        slug: item.slug,
        mode: item.mode,
        cefrTarget: item.cefrTarget,
        isFreeTier: item.isFreeTier,
        sortOrder: item.sortOrder,
        titleJson: item.titleJson,
        descriptionJson: item.descriptionJson,
        personaPrompt: item.personaPrompt,
        missionTasks: item.missionTasks,
      },
      update: {
        mode: item.mode,
        cefrTarget: item.cefrTarget,
        isFreeTier: item.isFreeTier,
        sortOrder: item.sortOrder,
        titleJson: item.titleJson,
        descriptionJson: item.descriptionJson,
        personaPrompt: item.personaPrompt,
        missionTasks: item.missionTasks,
      },
    });
  }
  return SCENARIO_SEEDS.length;
}
