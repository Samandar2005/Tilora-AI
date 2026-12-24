import type { UiLang } from '../types.ts';
import { uz_latn, type TranslationPack } from './uz_latn.ts';

export type { TranslationPack };

/** Every other language is downloaded only by those who use it. */
const PACKS: Record<Exclude<UiLang, 'uz_latn'>, () => Promise<TranslationPack>> = {
  uz_cyrl: () => import('./uz_cyrl.ts').then((m) => m.uz_cyrl),
  ru: () => import('./ru.ts').then((m) => m.ru),
  en: () => import('./en.ts').then((m) => m.en),
};

/** The languages loaded so far. Await `loadLanguage` before showing another one. */
export const TRANSLATIONS = { uz_latn } as Record<UiLang, TranslationPack>;

export async function loadLanguage(lang: UiLang): Promise<void> {
  if (lang !== 'uz_latn') TRANSLATIONS[lang] ??= await PACKS[lang]();
}

export const LANG_LABELS: Record<UiLang, string> = {
  uz_latn: 'O‘zbekcha',
  uz_cyrl: 'Ўзбекча',
  ru: 'Русский',
  en: 'English',
};
