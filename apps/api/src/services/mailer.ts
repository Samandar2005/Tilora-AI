import { createTransport } from 'nodemailer';
import { env, type TiloraEnv } from '../config/env.js';
import type { UiLang } from '../domain/phonetics.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Sends one message, or rejects. `null` in its place means that email is not set up. */
export type SendMail = (message: MailMessage) => Promise<void>;

/**
 * Email through any SMTP service (`SMTP_URL`, `MAIL_FROM`). Without it, local development prints
 * the message to the console and every other environment reports that email is unavailable.
 */
export function createMailer(
  config: Pick<TiloraEnv, 'APP_ENV' | 'SMTP_URL' | 'MAIL_FROM'> = env,
): SendMail | null {
  if (config.SMTP_URL.trim() && config.MAIL_FROM.trim()) {
    const transport = createTransport(config.SMTP_URL.trim());
    return async (message) => {
      await transport.sendMail({ from: config.MAIL_FROM.trim(), ...message });
    };
  }
  if (config.APP_ENV !== 'development') return null;
  return async (message) => {
    console.log(`[Mailer] SMTP_URL kiritilmagan, xat yuborilmadi:\n${message.text}`);
  };
}

const RESET_MAIL: Record<UiLang, { subject: string; body: (link: string) => string }> = {
  uz_latn: {
    subject: 'Tilora: parolni tiklash',
    body: (link) =>
      `Yangi parol qo‘yish uchun havolani oching:\n${link}\n\nHavola 30 daqiqa ishlaydi va bir marta foydalaniladi. Buni siz so‘ramagan bo‘lsangiz, xatni o‘chirib tashlang, parolingiz o‘zgarmaydi.`,
  },
  uz_cyrl: {
    subject: 'Tilora: паролни тиклаш',
    body: (link) =>
      `Янги парол қўйиш учун ҳаволани очинг:\n${link}\n\nҲавола 30 дақиқа ишлайди ва бир марта фойдаланилади. Буни сиз сўрамаган бўлсангиз, хатни ўчириб ташланг, паролингиз ўзгармайди.`,
  },
  ru: {
    subject: 'Tilora: восстановление пароля',
    body: (link) =>
      `Чтобы задать новый пароль, откройте ссылку:\n${link}\n\nСсылка действует 30 минут и срабатывает один раз. Если вы этого не запрашивали, удалите письмо: пароль не изменится.`,
  },
  en: {
    subject: 'Tilora: reset your password',
    body: (link) =>
      `Open this link to set a new password:\n${link}\n\nThe link works once, for 30 minutes. If you did not ask for it, delete this email: your password will not change.`,
  },
};

export function buildPasswordResetMail(
  to: string,
  uiLang: UiLang,
  webUrl: string,
  token: string,
): MailMessage {
  // After "#" the token stays in the browser: it is not sent to the web host or in a referrer
  const link = `${webUrl.replace(/\/+$/, '')}/#reset=${token}`;
  return { to, subject: RESET_MAIL[uiLang].subject, text: RESET_MAIL[uiLang].body(link) };
}
