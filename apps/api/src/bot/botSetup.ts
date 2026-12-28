import type { TelegramApi } from './telegramApi.js';
import { publishCommands } from './telegramBot.js';

/**
 * What people read about the bot before they write to it: `about` on its page and in shared links,
 * `description` in the empty chat. Uzbek is also for everybody whose language is not here.
 */
export const BOT_PROFILE: Record<'uz' | 'ru' | 'en', { about: string; description: string }> = {
  uz: {
    about:
      'Inglizcha ovozli suhbat: javob beradi, xatoingizni tuzatadi va talaffuzingizni baholaydi.',
    description:
      'Tilora bilan ingliz tilini gaplashib o‘rganasiz.\n\nOvozli yoki yozma xabar yuboring: suhbatdosh javob beradi, xatoingizni esa o‘z tilingizda tushuntiradi. Inglizchasini bilmasangiz, o‘zbekcha so‘rang.\n\nSuhbatdosh bilan o‘zbekcha gaplashib, bahslashsangiz ham bo‘ladi.\n\nIlovada talaffuz testi, IELTS va Milliy sertifikat sinov imtihonlari va har kungi so‘zlar bor.\n\nBoshlash uchun pastdagi tugmani bosing.',
  },
  ru: {
    about: 'Разговорный английский голосом: отвечает, исправляет ошибки и оценивает произношение.',
    description:
      'С Tilora вы учите английский, разговаривая.\n\nОтправьте голосовое или текстовое сообщение: собеседник ответит, а ошибку объяснит по-русски. Не знаете, как сказать по-английски? Спросите по-русски.\n\nА с Собеседником можно поговорить и поспорить на узбекском.\n\nВ приложении: тест произношения, пробные экзамены IELTS и Национальный сертификат, слова на каждый день.\n\nЧтобы начать, нажмите кнопку внизу.',
  },
  en: {
    about:
      'Speak English by voice: it answers, corrects your mistakes and rates your pronunciation.',
    description:
      'Learn English by talking with Tilora.\n\nSend a voice or text message: your partner answers and explains your mistakes. Not sure how to say something? Just ask.\n\nWith the Companion you can also talk and debate in Uzbek.\n\nIn the app you will find a pronunciation test, mock IELTS and National Certificate exams, and new words every day.\n\nPress the button below to start.',
  },
};

/** The bot reads nothing else, so Telegram need not send it. */
const UPDATES = ['message', 'callback_query'];

/**
 * Makes the bot ready on its server, so that nobody has to do it by hand after a new token or a new
 * address: where Telegram brings messages, the menus, and what people read before the first message.
 * Returns the name of the bot, or `null` when the token does not work.
 */
export async function setUpBot(
  api: TelegramApi,
  config: { webUrl: string; webhookSecret: string },
): Promise<string | null> {
  const me = await api.ask<{ username: string }>('getMe');
  if (!me) return null;

  const url = config.webUrl.trim().replace(/\/+$/, '');
  if (url.startsWith('https://')) {
    await api.call('setWebhook', {
      url: `${url}/api/v1/bot/webhook`,
      secret_token: config.webhookSecret,
      allowed_updates: UPDATES,
    });
    await api.call('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Tilora', web_app: { url } },
    });
  }
  await publishCommands(api);
  for (const [lang, { about, description }] of Object.entries(BOT_PROFILE)) {
    const language = lang === 'uz' ? {} : { language_code: lang };
    // Telegram allows few changes of these texts, so they are written only when they are new
    const now = await api.ask<{ description: string }>('getMyDescription', language);
    if (now && now.description !== description) {
      await api.call('setMyDescription', { description, ...language });
    }
    const short = await api.ask<{ short_description: string }>('getMyShortDescription', language);
    if (short && short.short_description !== about) {
      await api.call('setMyShortDescription', { short_description: about, ...language });
    }
  }
  return me.username;
}

/**
 * The address where this bot works already, or `null`. A copy on somebody's own computer must not take
 * the messages away from the server only because it knows the same token.
 */
export async function whereBotWorks(api: TelegramApi): Promise<string | null> {
  const info = await api.ask<{ url?: string }>('getWebhookInfo');
  return info?.url ? new URL(info.url).host : null;
}
