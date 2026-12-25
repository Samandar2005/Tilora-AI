import type { UiLang } from '../types.ts';

export const LEARNING_GOALS = [
  { id: 'IELTS', label: 'IELTS Speaking' },
  { id: 'DTM_C1', label: 'DTM B2 / C1' },
  { id: 'IT', label: 'IT / Upwork' },
  { id: 'DISPATCH', label: 'US Dispatch' },
  { id: 'VISA', label: 'US Visa / Travel' },
];

export async function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Rasmni o‘qib bo‘lmadi'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Yaroqsiz rasm formati'));
      img.onload = () => {
        const size = 220;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas mavjud emas'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const DATE_LOCALES: Record<UiLang, string> = {
  uz_latn: 'uz-Latn-UZ',
  uz_cyrl: 'uz-Cyrl-UZ',
  ru: 'ru-RU',
  en: 'en-GB',
};

/** "25-dekabr, 2026" in the language of the interface. */
export const dayText = (iso: string, uiLang: UiLang): string =>
  new Intl.DateTimeFormat(DATE_LOCALES[uiLang], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Tashkent',
  }).format(new Date(iso));
