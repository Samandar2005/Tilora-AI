import type { TiloraStore, UserProfilePatch, UserRecord } from '../store/tiloraStore.js';

/** What an account has that nobody chose. */
const USUAL_GOAL = 'IELTS';

/**
 * The profile of the one account that two become. What adds up is summed; the level is that of whoever
 * has practised more, since it was measured there.
 */
export function joinedProfile(into: UserRecord, from: UserRecord): UserProfilePatch {
  const [more, less] = from.sessionsCount > into.sessionsCount ? [from, into] : [into, from];
  const [latest] = [into, from].sort(
    (a, b) =>
      (b.lastActiveDate ?? '').localeCompare(a.lastActiveDate ?? '') ||
      b.currentStreak - a.currentStreak,
  );
  return {
    totalXp: into.totalXp + from.totalXp,
    sessionsCount: into.sessionsCount + from.sessionsCount,
    cefrLevel: more.cefrLevel,
    cefrScore: more.cefrScore,
    avgIntelligibility: more.avgIntelligibility,
    levelTestedAt: [into.levelTestedAt ?? '', from.levelTestedAt ?? ''].sort().at(-1) || undefined,
    learningGoal: into.learningGoal !== USUAL_GOAL ? into.learningGoal : from.learningGoal,
    examDate: into.examDate ?? from.examDate,
    partner: more.partner || less.partner,
    voices: { ...less.voices, ...more.voices },
    currentStreak: latest.currentStreak,
    lastActiveDate: latest.lastActiveDate,
    reminderHour: from.reminderHour ?? into.reminderHour,
  };
}

/** Gives `into` the Telegram of `from`, with everything the learner has done there. */
export async function joinAccounts(
  store: TiloraStore,
  from: UserRecord,
  into: UserRecord,
): Promise<UserRecord | null> {
  const joined = await store.joinAccounts(from.id, into.id);
  return joined && store.updateUserProfile(into.id, joinedProfile(into, from));
}
