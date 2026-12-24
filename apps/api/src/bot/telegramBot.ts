import type { UiLang } from '../domain/phonetics.js';
import { UZBEK_L1_RULES } from '../domain/phonetics.js';
import type { QuotaGuard } from '../services/quotaGuard.js';
import type { TiloraStore } from '../store/tiloraStore.js';

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number; type: string };
    from?: { id: number; first_name?: string; language_code?: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number; first_name?: string; language_code?: string };
    message?: { chat: { id: number }; message_id: number };
    data?: string;
  };
}

export interface BotReplyAction {
  method: 'sendMessage' | 'answerCallbackQuery';
  payload: Record<string, unknown>;
}

const BOT_COPY: Record<
  UiLang,
  {
    welcome: string;
    openTmaBtn: string;
    rulesHeader: string;
    quotaText: (testsLeft: number, voiceLeft: number, isPro: boolean) => string;
    waitlistText: (count: number) => string;
    langUpdated: string;
  }
> = {
  uz_latn: {
    welcome:
      "Assalomu alaykum! 🎙️ Tilora AI ga xush kelibsiz.\n\n«Inglizchada erkin va sof aksentda gapir»\n\nO'rnatishsiz 60 soniyalik Aksent Rentgenidan o'ting, 12 ta o'zbekcha talaffuz xatosini aniqlang va DTM/IELTS/Dispatch/Viza suhbatlarini mashq qiling:",
    openTmaBtn: '🚀 60s Aksent Rentgenini Boshlash',
    rulesHeader: "🎯 Top-12 O'zbekcha L1 Fonetik Xatolar:",
    quotaText: (t, v, pro) =>
      pro
        ? '✨ Sizda Tilora PRO faol (cheksiz test va suhbat).'
        : `📊 Bugungi bepul kvotangiz (Toshkent vaqti):\n• Aksent testi: ${t} ta qoldi\n• Jonli suhbat: ${v} soniya qoldi`,
    waitlistText: (c) =>
      `⏳ Tilora Pro Waitlist da hozirda ${c} kishi navbatda (60+ kishi to'plangach Payme/Click/Uzum yoqiladi).`,
    langUpdated: "Interfeys tili O'zbek (Lotin) ga sozlandi.",
  },
  uz_cyrl: {
    welcome:
      'Ассалому алайкум! 🎙️ Tilora AI га хуш келибсиз.\n\n«Инглизчада эркин ва соф акцентда гапир»\n\nЎрнатишсиз 60 сониялик Акцент Рентгенидан ўтинг ва 12 та ўзбекча талаффуз хатосини аниқланг:',
    openTmaBtn: '🚀 60с Акцент Рентгенини Бошлаш',
    rulesHeader: '🎯 Топ-12 Ўзбекча L1 Фонетик Хатолар:',
    quotaText: (t, v, pro) =>
      pro
        ? '✨ Сизда Tilora PRO фаол (чексиз тест ва суҳбат).'
        : `📊 Бугунги бепул квотангиз:\n• Акцент тести: ${t} та қолди\n• Жонли суҳбат: ${v} сония қолди`,
    waitlistText: (c) =>
      `⏳ Tilora Pro Waitlist да ҳозирда ${c} киши навбатда.`,
    langUpdated: 'Интерфейс тили Ўзбек (Кирилл) га созланди.',
  },
  ru: {
    welcome:
      'Здравствуйте! 🎙️ Добро пожаловать в Tilora AI.\n\n«Чистый английский акцент с AI»\n\nПройдите 60-секундный Рентген акцента без установки и отработайте 12 ключевых звуков, IELTS, ДТМ и US Dispatch:',
    openTmaBtn: '🚀 Начать 60с Рентген Акцента',
    rulesHeader: '🎯 Топ-12 фонетических ошибок:',
    quotaText: (t, v, pro) =>
      pro
        ? '✨ У вас активен Tilora PRO (безлимитный доступ).'
        : `📊 Ваш дневной лимит:\n• Тестов акцента осталось: ${t}\n• Голосовой практики осталось: ${v} сек`,
    waitlistText: (c) => `⏳ В листе ожидания Tilora Pro сейчас ${c} человек.`,
    langUpdated: 'Язык интерфейса изменён на Русский.',
  },
  en: {
    welcome:
      'Welcome to Tilora AI! 🎙️\n\n“Find your true English voice”\n\nRun your instant 60-second Accent X-Ray to fix Top-12 Uzbek L1 pronunciation patterns and practice IELTS, DTM, US Dispatch, and Visa interviews:',
    openTmaBtn: '🚀 Launch 60s Accent X-Ray',
    rulesHeader: '🎯 Top-12 Uzbek L1 Phonetic Targets:',
    quotaText: (t, v, pro) =>
      pro
        ? '✨ Your Tilora PRO plan is active (unlimited access).'
        : `📊 Remaining daily free quota:\n• Accent tests left: ${t}\n• Speaking seconds left: ${v}s`,
    waitlistText: (c) => `⏳ ${c} users are currently on the Tilora Pro waitlist.`,
    langUpdated: 'Interface language set to English.',
  },
};

function inferLang(code?: string): UiLang {
  if (!code) return 'uz_latn';
  const low = code.toLowerCase();
  if (low.startsWith('ru')) return 'ru';
  if (low.startsWith('en')) return 'en';
  if (low.includes('cyrl')) return 'uz_cyrl';
  return 'uz_latn';
}

function buildMainKeyboard(lang: UiLang, tmaUrl?: string): Record<string, unknown> {
  const copy = BOT_COPY[lang];
  const rows: Array<Array<Record<string, unknown>>> = [];

  if (tmaUrl && tmaUrl.startsWith('https://')) {
    rows.push([{ text: copy.openTmaBtn, web_app: { url: tmaUrl } }]);
  }

  rows.push([
    { text: 'O‘z (Lot)', callback_data: 'lang:uz_latn' },
    { text: 'Ўз (Кир)', callback_data: 'lang:uz_cyrl' },
    { text: 'Рус', callback_data: 'lang:ru' },
    { text: 'Eng', callback_data: 'lang:en' },
  ]);

  rows.push([
    { text: '📊 Quota', callback_data: 'cmd:quota' },
    { text: '🎯 12 Rules', callback_data: 'cmd:rules' },
    { text: '⏳ Pro Waitlist', callback_data: 'cmd:waitlist' },
  ]);

  return { inline_keyboard: rows };
}

/**
 * Pure update processor for `@tiloraAi_bot` (testable without hitting live Telegram servers).
 */
export async function handleTelegramUpdate(
  update: TelegramUpdate,
  deps: { store: TiloraStore; quotaGuard: QuotaGuard; tmaWebUrl?: string; allowDevPro?: boolean },
): Promise<BotReplyAction[]> {
  const actions: BotReplyAction[] = [];

  if (update.callback_query?.from) {
    const cq = update.callback_query;
    const data = cq.data ?? '';
    const chatId = cq.message?.chat.id ?? cq.from.id;
    const tgId = BigInt(cq.from.id);
    const user = await deps.store.upsertTelegramUser({
      telegramId: tgId,
      uiLang: inferLang(cq.from.language_code),
      displayName: cq.from.first_name,
    });

    actions.push({
      method: 'answerCallbackQuery',
      payload: { callback_query_id: cq.id },
    });

    if (data.startsWith('lang:')) {
      const nextLang = data.slice(5) as UiLang;
      if (['uz_latn', 'uz_cyrl', 'ru', 'en'].includes(nextLang)) {
        // Saved on the account, so later bot replies and the Mini App use it too
        await deps.store.updateUserProfile(user.id, { uiLang: nextLang });
        actions.push({
          method: 'sendMessage',
          payload: {
            chat_id: chatId,
            text: `${BOT_COPY[nextLang].langUpdated}\n\n${BOT_COPY[nextLang].welcome}`,
            reply_markup: buildMainKeyboard(nextLang, deps.tmaWebUrl),
          },
        });
      }
      return actions;
    }

    if (data === 'cmd:quota') {
      const q = await deps.quotaGuard.getQuotaState(user.id, user.isPro);
      actions.push({
        method: 'sendMessage',
        payload: {
          chat_id: chatId,
          text: BOT_COPY[user.uiLang].quotaText(
            q.accentTestsRemaining,
            q.voiceSecRemaining,
            q.isPro,
          ),
        },
      });
      return actions;
    }

    if (data === 'cmd:rules') {
      const lines = UZBEK_L1_RULES.slice(0, 6).map(
        (r) => `${r.id}. ${r.ipa} — ${r.title[user.uiLang]}`,
      );
      actions.push({
        method: 'sendMessage',
        payload: {
          chat_id: chatId,
          text: `${BOT_COPY[user.uiLang].rulesHeader}\n${lines.join('\n')}`,
        },
      });
      return actions;
    }

    if (data === 'cmd:waitlist') {
      const count = await deps.store.getWaitlistCount();
      actions.push({
        method: 'sendMessage',
        payload: {
          chat_id: chatId,
          text: BOT_COPY[user.uiLang].waitlistText(count),
        },
      });
      return actions;
    }
  }

  const msg = update.message;
  if (!msg?.from || !msg.text) {
    return actions;
  }

  const tgId = BigInt(msg.from.id);
  const lang = inferLang(msg.from.language_code);
  const user = await deps.store.upsertTelegramUser({
    telegramId: tgId,
    uiLang: lang,
    displayName: msg.from.first_name,
  });
  const text = msg.text.trim();

  if (deps.allowDevPro && text.startsWith('/devpro')) {
    await deps.store.setUserPro?.(user.id, true);
    const updatedUser = (await deps.store.getUserById(user.id)) ?? { ...user, isPro: true };
    const q = await deps.quotaGuard.getQuotaState(updatedUser.id, updatedUser.isPro);
    actions.push({
      method: 'sendMessage',
      payload: {
        chat_id: msg.chat.id,
        text: BOT_COPY[updatedUser.uiLang].quotaText(
          q.accentTestsRemaining,
          q.voiceSecRemaining,
          q.isPro,
        ),
      },
    });
    return actions;
  }

  if (text.startsWith('/quota')) {
    const q = await deps.quotaGuard.getQuotaState(user.id, user.isPro);
    actions.push({
      method: 'sendMessage',
      payload: {
        chat_id: msg.chat.id,
        text: BOT_COPY[user.uiLang].quotaText(
          q.accentTestsRemaining,
          q.voiceSecRemaining,
          q.isPro,
        ),
      },
    });
    return actions;
  }

  if (text.startsWith('/rules')) {
    const lines = UZBEK_L1_RULES.map((r) => `${r.id}. ${r.ipa} — ${r.title[user.uiLang]}`);
    actions.push({
      method: 'sendMessage',
      payload: {
        chat_id: msg.chat.id,
        text: `${BOT_COPY[user.uiLang].rulesHeader}\n${lines.join('\n')}`,
      },
    });
    return actions;
  }

  if (text.startsWith('/waitlist')) {
    const count = await deps.store.getWaitlistCount();
    actions.push({
      method: 'sendMessage',
      payload: {
        chat_id: msg.chat.id,
        text: BOT_COPY[user.uiLang].waitlistText(count),
      },
    });
    return actions;
  }

  // Default /start or /help welcome card
  actions.push({
    method: 'sendMessage',
    payload: {
      chat_id: msg.chat.id,
      text: BOT_COPY[user.uiLang].welcome,
      reply_markup: buildMainKeyboard(user.uiLang, deps.tmaWebUrl),
    },
  });
  return actions;
}

export async function dispatchTelegramActions(
  botToken: string,
  actions: BotReplyAction[],
): Promise<void> {
  if (!botToken.trim()) return;
  for (const action of actions) {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/${action.method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action.payload),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.warn(`[TelegramBot] ${action.method} failed (${res.status}): ${errBody}`);
    }
  }
}

/**
 * Starts Telegram Bot API long-polling loop sharing the provided store & quotaGuard.
 * Clears any stale webhook first and stops cleanly when `signal` aborts.
 */
export async function startTelegramPolling(params: {
  botToken: string;
  botUsername: string;
  store: TiloraStore;
  quotaGuard: QuotaGuard;
  tmaWebUrl?: string;
  allowDevPro?: boolean;
  signal: AbortSignal;
}): Promise<void> {
  if (!params.botToken.trim()) return;

  try {
    await fetch(
      `https://api.telegram.org/bot${params.botToken}/deleteWebhook?drop_pending_updates=false`,
      { signal: params.signal },
    );
  } catch {
    // Non-fatal startup webhook clear
  }

  let offset = 0;
  console.log(`[@${params.botUsername}] Long-polling faollashdi (Telegramda /start yuboring).`);

  while (!params.signal.aborted) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${params.botToken}/getUpdates?timeout=25&offset=${offset}`,
        { signal: params.signal },
      );
      if (res.status === 409) {
        console.warn('[TelegramBot] 409 Conflict — boshqa polling/webhook faol, 5s kutilmoqda...');
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      const data = (await res.json()) as { ok: boolean; result?: TelegramUpdate[] };
      if (data.ok && data.result) {
        for (const update of data.result) {
          offset = update.update_id + 1;
          const actions = await handleTelegramUpdate(update, {
            store: params.store,
            quotaGuard: params.quotaGuard,
            tmaWebUrl: params.tmaWebUrl,
            allowDevPro: params.allowDevPro,
          });
          await dispatchTelegramActions(params.botToken, actions);
        }
      }
    } catch (err) {
      if (params.signal.aborted) break;
      console.error('[TelegramBot] Polling error:', err);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
