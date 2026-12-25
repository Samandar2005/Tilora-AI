import { env } from '../config/env.js';
import { readJoinCode, type GroupRecord } from '../domain/homework.js';
import type { TiloraStore } from '../store/tiloraStore.js';

const MAX_STUDENTS = 60;

export type Invitation =
  | { ok: true; group: GroupRecord; teacherName: string }
  | { ok: false; why: 'WRONG_CODE' | 'OWN_GROUP' | 'GROUP_FULL' };

/** Whose group a code belongs to, and whether this learner can join it. */
export async function readInvitation(
  store: TiloraStore,
  userId: string,
  typed: string,
): Promise<Invitation> {
  const group = await store.getGroupByCode(readJoinCode(typed));
  if (!group) return { ok: false, why: 'WRONG_CODE' };
  if (group.teacherId === userId) return { ok: false, why: 'OWN_GROUP' };
  const members = await store.listMembers(group.id);
  if (members.length >= MAX_STUDENTS && !members.some((member) => member.id === userId)) {
    return { ok: false, why: 'GROUP_FULL' };
  }
  const teacher = await store.getUserById(group.teacherId);
  return { ok: true, group, teacherName: teacher?.displayName ?? '' };
}

/** A link that opens the bot with the invitation; `null` on a server without a bot. */
export const inviteLink = (code: string): string | null =>
  env.TELEGRAM_BOT_TOKEN.trim() && env.TELEGRAM_BOT_USERNAME
    ? `https://t.me/${env.TELEGRAM_BOT_USERNAME.replace(/^@/, '')}?start=join_${code}`
    : null;
