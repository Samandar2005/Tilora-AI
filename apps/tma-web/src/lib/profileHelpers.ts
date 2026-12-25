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

/** Browsers know Russian and English dates; most of them do not know Uzbek ones. */
const UZBEK_DATES = {
  uz_latn: {
    months: 'yanvar fevral mart aprel may iyun iyul avgust sentabr oktabr noyabr dekabr',
    days: 'yakshanba dushanba seshanba chorshanba payshanba juma shanba',
    short: 'Ya Du Se Cho Pa Ju Sha',
    date: (day: number, month: string, year: number) => `${day}-${month}, ${year}`,
  },
  uz_cyrl: {
    months: 'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь',
    days: 'якшанба душанба сешанба чоршанба пайшанба жума шанба',
    short: 'Як Ду Се Чо Па Жу Ша',
    date: (day: number, month: string, year: number) => `${day} ${month}, ${year}`,
  },
};
const LOCALES = { ru: 'ru-RU', en: 'en-GB' };
const TASHKENT_MS = 5 * 60 * 60 * 1000;

/** "25-dekabr, 2026" in the language of the interface, for the day it was in Tashkent. */
export function dayText(iso: string, uiLang: UiLang): string {
  if (uiLang === 'ru' || uiLang === 'en') {
    return new Intl.DateTimeFormat(LOCALES[uiLang], {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Tashkent',
    }).format(new Date(iso));
  }
  const names = UZBEK_DATES[uiLang];
  const day = new Date(Date.parse(iso) + TASHKENT_MS);
  const month = names.months.split(' ')[day.getUTCMonth()];
  return names.date(day.getUTCDate(), month, day.getUTCFullYear());
}

/** "28-dekabr" for "2026-12-28": enough for a day that is near. */
export const nearDayText = (dateKey: string, uiLang: UiLang): string =>
  dayText(`${dateKey}T07:00:00Z`, uiLang).replace(/,?\s\d{4}(\sг\.)?$/, '');

/** "dushanba" or "Du" for a day like "2026-12-25". */
export function weekdayText(dateKey: string, uiLang: UiLang, length: 'long' | 'short'): string {
  const day = new Date(`${dateKey}T00:00:00Z`);
  if (uiLang === 'ru' || uiLang === 'en') {
    const format = new Intl.DateTimeFormat(LOCALES[uiLang], { weekday: length, timeZone: 'UTC' });
    return format.format(day);
  }
  const names = UZBEK_DATES[uiLang];
  return (length === 'long' ? names.days : names.short).split(' ')[day.getUTCDay()];
}
