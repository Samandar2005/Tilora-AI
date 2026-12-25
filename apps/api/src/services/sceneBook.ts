import { ownSceneId, sceneOfCatalog, sceneOfOwn, type Scene } from '../domain/scenes.js';
import type { TiloraStore } from '../store/tiloraStore.js';

/** A scene of the catalogue, or one the learner made. */
export async function findScene(
  store: TiloraStore,
  userId: string,
  slug: string,
): Promise<Scene | null> {
  const ownId = ownSceneId(slug);
  if (ownId !== null) {
    const own = await store.getOwnScene(userId, ownId);
    return own && sceneOfOwn(own);
  }
  const scenario = await store.getScenarioBySlug(slug);
  return scenario && sceneOfCatalog(scenario);
}

/** What a scene is about, for an AI that looks back on it. */
export const describeScene = (scene: Scene): string =>
  [
    `A role-play: ${scene.titleJson.en}. ${scene.descriptionJson.en}`,
    `The partner played: ${scene.personaPrompt}`,
    scene.goals.length > 0 &&
      `The learner wanted to get this done: ${scene.goals.map((goal) => goal.en).join('; ')}.`,
  ]
    .filter(Boolean)
    .join('\n');
