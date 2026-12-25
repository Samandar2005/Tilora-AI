import { z } from 'zod';
import { parseJsonClean } from './jsonExtractor.js';
import type { generateWithFallback, GenerateOptions } from './zeroBudgetRouter.js';

export type Generate = typeof generateWithFallback;

/** A text that must be there; a longer one is cut rather than refused. */
export const TEXT = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .transform((text) => text.slice(0, max));

/** Asks for JSON of a given shape; a provider whose answer does not fit it is passed over. */
export async function askForJson<T>(
  generate: Generate,
  schema: z.ZodType<T>,
  prompt: { system: string; user: string },
  task: Parameters<Generate>[1],
  options: GenerateOptions,
): Promise<{ data: T; provider: string }> {
  const read = (raw: string) => schema.parse(parseJsonClean(raw));
  const res = await generate(prompt.user, task, {
    systemInstruction: prompt.system,
    jsonMode: true,
    validateOutput: (raw) => {
      try {
        read(raw);
        return true;
      } catch {
        return false;
      }
    },
    ...options,
  });
  return { data: read(res.data), provider: res.provider };
}
